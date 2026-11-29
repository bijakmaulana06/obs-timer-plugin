/**
 * OBS Browser Source Overlay Runtime (`overlay.html`)
 * - Plays synthesized PCM WAV & custom audio reliably via HTML5 <audio> inside OBS CEF
 * - Receives custom uploaded audio files automatically from Control Studio over BroadcastChannel / OBS WebSocket
 * - Eliminates race conditions that could prematurely silence the alarm
 */
(function () {
  'use strict';

  const obs = new window.ObsWsClient();
  const bus = new window.StateSync.SyncBus('overlay', obs);
  const alarm = new window.AudioModule.AlarmEngine();
  const mount = document.getElementById('overlayMount');
  const renderer = new window.OverlayRenderer(mount, { isPreview: false });

  let controlPeerLastSeen = 0;
  let handledEndRunId = null;
  let handledFadeRunId = null;
  let postAlarmTimer = null;
  let incomingAudioChunks = null;

  function isControlDriving() {
    return Date.now() - controlPeerLastSeen < 8000;
  }

  function shouldPlayAudioHere() {
    const target = bus.config.audioOutputTarget || 'overlay_preferred';
    // In OBS Browser Source, ALWAYS play unless the user explicitly forced "Control Panel Only"
    return target !== 'control_only';
  }

  function connectObsIfNeeded() {
    if (!bus.config.obsEnabled) {
      obs.disconnect(true);
      return;
    }
    if (
      !obs.connected ||
      obs.url !== bus.config.obsUrl ||
      obs.password !== bus.config.obsPassword
    ) {
      obs.connect(bus.config.obsUrl, bus.config.obsPassword, true);
    }
  }

  async function executeObsPostActions(stage) {
    const cfg = bus.config;
    if (!cfg.obsEnabled || !obs.identified) return;

    if (cfg.advssEnabled) {
      if (stage === 'start' && cfg.advssMsgOnStart) {
        obs.sendAdvancedSceneSwitcherMessage(cfg.advssMsgOnStart).catch(() => {});
      } else if (stage === 'end_00' && cfg.advssMsgOnEnd) {
        obs.sendAdvancedSceneSwitcherMessage(cfg.advssMsgOnEnd).catch(() => {});
      } else if (stage === 'fade_trigger' && cfg.advssMsgAfterAlarm) {
        obs.sendAdvancedSceneSwitcherMessage(cfg.advssMsgAfterAlarm).catch(() => {});
      } else if (stage === 'reset' && cfg.advssMsgOnReset) {
        obs.sendAdvancedSceneSwitcherMessage(cfg.advssMsgOnReset).catch(() => {});
      }
    }

    if (stage === 'fade_trigger') {
      if (
        cfg.obsDirectSourceAction &&
        cfg.obsDirectSourceAction !== 'none' &&
        cfg.obsTargetScene &&
        cfg.obsTargetSource
      ) {
        obs
          .setSourceVisibility(cfg.obsTargetScene, cfg.obsTargetSource, cfg.obsDirectSourceAction)
          .catch((e) => console.warn('[Overlay OBS Source Action]', e));
      }

      if (cfg.obsDirectSceneSwitch && cfg.obsSwitchToScene) {
        obs
          .switchSceneWithFade(
            cfg.obsSwitchToScene,
            cfg.obsTransitionName || 'Fade',
            cfg.obsTransitionDurationMs || 800
          )
          .catch((e) => console.warn('[Overlay OBS Scene Switch]', e));
      }

      if (cfg.obsFilterAction && cfg.obsFilterAction !== 'none' && cfg.obsFilterSource && cfg.obsFilterName) {
        obs
          .setSourceFilterState(cfg.obsFilterSource, cfg.obsFilterName, cfg.obsFilterAction)
          .catch((e) => console.warn('[Overlay OBS Filter]', e));
      }
    }
  }

  function triggerFadeSequence(runId, authoritative) {
    if (handledFadeRunId === runId) return;
    handledFadeRunId = runId;

    const delay = Math.max(0, Number(bus.config.extraDelayMs) || 0);
    clearTimeout(postAlarmTimer);
    postAlarmTimer = setTimeout(() => {
      bus.runtime.fadedOut = true;
      renderer.render(bus.config, bus.runtime);
      if (authoritative) {
        bus.updateRuntime({ fadedOut: true }, true);
        executeObsPostActions('fade_trigger');
      }
    }, delay);
  }

  function playEndAlarmForRun(runId, authoritative) {
    if (handledEndRunId === runId || alarm.isPlaying) return;
    handledEndRunId = runId;

    if (bus.config.alarmEnabled && shouldPlayAudioHere()) {
      alarm.play(bus.config, () => {
        bus.runtime.alarmPlaying = false;
        renderer.render(bus.config, bus.runtime);
        if (authoritative) {
          bus.updateRuntime({ alarmPlaying: false }, true);
          if (bus.config.triggerTiming === 'after_alarm') {
            triggerFadeSequence(runId, true);
          }
        } else {
          // Notify Control Studio that OBS Overlay finished playing the alarm!
          bus.sendCommand('overlay_alarm_finished', { runId });
        }
      });
    } else if (authoritative && bus.config.triggerTiming === 'after_alarm') {
      triggerFadeSequence(runId, true);
    }
  }

  function onTimerReachedZero() {
    const runId = bus.runtime.runId || 'standalone_run';
    const authoritative = !isControlDriving();

    bus.runtime.status = 'ended';
    bus.runtime.remainingMs = 0;
    bus.runtime.targetEndEpochMs = null;
    bus.runtime.alarmPlaying = Boolean(bus.config.alarmEnabled);

    if (authoritative) {
      bus.updateRuntime(
        {
          status: 'ended',
          remainingMs: 0,
          targetEndEpochMs: null,
          alarmPlaying: Boolean(bus.config.alarmEnabled)
        },
        true
      );
      executeObsPostActions('end_00');
    }

    renderer.render(bus.config, bus.runtime);

    if (bus.config.triggerTiming === 'on_end') {
      triggerFadeSequence(runId, authoritative);
    }

    playEndAlarmForRun(runId, authoritative);
  }

  // Standalone / Synced local commands
  function startTimer() {
    clearTimeout(postAlarmTimer);
    alarm.stop(false);
    let rem = bus.runtime.remainingMs;
    if (bus.runtime.status === 'ended' || rem <= 0) {
      rem = bus.config.durationSec * 1000;
    }
    const runId = `run_${Date.now()}`;
    handledEndRunId = null;
    handledFadeRunId = null;

    bus.updateRuntime({
      runId,
      status: 'running',
      remainingMs: rem,
      totalMs: Math.max(rem, bus.runtime.totalMs || bus.config.durationSec * 1000),
      targetEndEpochMs: Date.now() + rem,
      alarmPlaying: false,
      fadedOut: false
    });
    executeObsPostActions('start');
  }

  function pauseTimer() {
    if (bus.runtime.status !== 'running') return;
    const rem = Math.max(0, (bus.runtime.targetEndEpochMs || Date.now()) - Date.now());
    bus.updateRuntime({
      status: 'paused',
      remainingMs: rem,
      targetEndEpochMs: null
    });
  }

  function resetTimer(autoStart = false) {
    clearTimeout(postAlarmTimer);
    alarm.stop(false);
    handledEndRunId = null;
    handledFadeRunId = null;
    const total = bus.config.durationSec * 1000;
    if (autoStart) {
      const runId = `run_${Date.now()}`;
      bus.updateRuntime({
        runId,
        status: 'running',
        remainingMs: total,
        totalMs: total,
        targetEndEpochMs: Date.now() + total,
        alarmPlaying: false,
        fadedOut: false
      });
      executeObsPostActions('start');
    } else {
      bus.updateRuntime({
        runId: null,
        status: 'idle',
        remainingMs: total,
        totalMs: total,
        targetEndEpochMs: null,
        alarmPlaying: false,
        fadedOut: false
      });
      executeObsPostActions('reset');
    }
  }

  // Handle commands & chunked custom audio sync from Control Studio
  bus.on('command', async (cmd) => {
    controlPeerLastSeen = Date.now();
    if (cmd.action === 'test_alarm') {
      if (shouldPlayAudioHere()) {
        alarm.play(bus.config, () => {});
      }
    } else if (cmd.action === 'play_tick') {
      if (shouldPlayAudioHere()) {
        window.AudioModule.playSoftTick(bus.config.alarmVolume ?? 0.8);
      }
    } else if (cmd.action === 'stop_alarm') {
      alarm.stop(true);
    } else if (cmd.action === 'manual_fade') {
      bus.runtime.fadedOut = !bus.runtime.fadedOut;
      renderer.render(bus.config, bus.runtime);
    } else if (cmd.action === 'sync_audio_start') {
      incomingAudioChunks = {
        syncId: cmd.syncId || '',
        name: cmd.name || 'custom-alarm',
        durationSec: cmd.durationSec || 0,
        expectedLength: Number(cmd.expectedLength) || 0,
        updatedAt: cmd.updatedAt || Date.now(),
        total: Number(cmd.total) || 1,
        received: 0,
        parts: new Array(Number(cmd.total) || 1).fill(null)
      };
    } else if (cmd.action === 'sync_audio_chunk' && incomingAudioChunks) {
      if (cmd.syncId && incomingAudioChunks.syncId && cmd.syncId !== incomingAudioChunks.syncId) {
        return;
      }
      const idx = Number(cmd.index);
      if (idx >= 0 && idx < incomingAudioChunks.total && incomingAudioChunks.parts[idx] === null) {
        incomingAudioChunks.parts[idx] = cmd.chunk;
        incomingAudioChunks.received++;
      }
      if (incomingAudioChunks.received >= incomingAudioChunks.total) {
        const fullDataUrl = incomingAudioChunks.parts.join('');
        const { name, durationSec, expectedLength } = incomingAudioChunks;
        incomingAudioChunks = null;
        if (!expectedLength || fullDataUrl.length === expectedLength) {
          await window.AudioModule.saveCustomAudioDataUrl(fullDataUrl, name, durationSec);
          bus.sendCommand('overlay_audio_synced', {
            name,
            durationSec,
            bytes: fullDataUrl.length
          });
        } else {
          console.error('[Overlay] Audio sync length mismatch:', fullDataUrl.length, 'vs', expectedLength);
        }
      }
    }
  });

  bus.on('peer_active', (info) => {
    if (info.role === 'control') {
      controlPeerLastSeen = Date.now();
    }
  });

  bus.on('config', () => {
    connectObsIfNeeded();
    renderer.render(bus.config, bus.runtime);
  });

  bus.on('runtime', (rt) => {
    // Reset run tracking if a brand new run started or reset to idle
    if (rt.status === 'running' || rt.status === 'idle') {
      if (rt.runId !== handledEndRunId) {
        handledEndRunId = null;
        handledFadeRunId = null;
      }
    }
    // IMPORTANT: Do NOT kill `alarm` on generic runtime updates! Only stop on explicit `stop_alarm` command or reset.
    if (rt.status === 'ended' && rt.alarmPlaying) {
      playEndAlarmForRun(rt.runId || 'synced_run', false);
    }
    renderer.render(bus.config, bus.runtime);
  });

  // Listen to incoming Advanced Scene Switcher messages when standalone
  obs.on('advss', (data) => {
    if (!bus.config.advssListenIncoming) return;
    if (isControlDriving()) return;

    const raw =
      typeof data?.eventData === 'string'
        ? data.eventData
        : data?.eventData?.message || data?.message || '';
    const cmd = String(raw).trim().toLowerCase();
    if (!cmd) return;

    if (cmd === 'start' || cmd === 'play' || cmd === 'resume') startTimer();
    else if (cmd === 'pause') pauseTimer();
    else if (cmd === 'toggle') {
      bus.runtime.status === 'running' ? pauseTimer() : startTimer();
    } else if (cmd === 'reset') resetTimer(false);
    else if (cmd === 'restart') resetTimer(true);
    else if (cmd === 'stop_alarm' || cmd === 'mute') alarm.stop(true);
    else if (cmd === 'fade' || cmd === 'trigger_fade' || cmd === 'hide_fade') {
      bus.updateRuntime({ fadedOut: true });
    } else if (cmd === 'unfade' || cmd === 'show') {
      bus.updateRuntime({ fadedOut: false });
    } else if (cmd === 'mode:clock' || cmd === 'clock') {
      bus.updateConfig({ widgetMode: 'clock' });
    } else if (cmd === 'mode:timer' || cmd === 'timer') {
      bus.updateConfig({ widgetMode: 'timer' });
    } else if (cmd.startsWith('set:')) {
      const sec = window.StateSync.parseDurationInput(cmd.slice(4));
      if (sec > 0) {
        bus.updateConfig({ durationSec: sec });
        resetTimer(false);
      }
    } else if (cmd.startsWith('add:') || cmd.startsWith('+')) {
      const sec = parseInt(cmd.replace(/^add:|^\+/, ''), 10);
      if (Number.isFinite(sec)) {
        const deltaMs = sec * 1000;
        if (bus.runtime.status === 'running' && bus.runtime.targetEndEpochMs) {
          const nextEnd = bus.runtime.targetEndEpochMs + deltaMs;
          const rem = Math.max(0, nextEnd - Date.now());
          bus.updateRuntime({
            targetEndEpochMs: nextEnd,
            remainingMs: rem,
            totalMs: Math.max(bus.runtime.totalMs, rem)
          });
        } else {
          const rem = Math.max(0, bus.runtime.remainingMs + deltaMs);
          bus.updateRuntime({
            remainingMs: rem,
            totalMs: Math.max(bus.runtime.totalMs, rem)
          });
        }
      }
    }
  });

  // OBS Browser Source native visibility lifecycle (`window.obsstudio`)
  // Note: We intentionally do NOT stop the alarm when hidden so the full audio finishes playing uncut!
  window.addEventListener('obsSourceVisibleChanged', (ev) => {
    if (ev.detail?.visible && bus.config.autoRestartOnObsVisible && !isControlDriving() && !alarm.isPlaying) {
      resetTimer(true);
    }
  });

  // Presence heartbeat & initial custom audio check
  setInterval(() => {
    bus.sendPacket('presence_ping', {});
  }, 3000);

  window.AudioModule.loadCustomAudioRecord().then((rec) => {
    bus.sendPacket('hello_sync', {
      role: 'overlay',
      hasCustomAudio: Boolean(rec && rec.dataUrl),
      customAudioUpdatedAt: rec?.updatedAt || 0
    });
  });

  // 60fps smooth countdown, target time, stopwatch & digital clock render loop
  function tick() {
    if (bus.config.widgetMode === 'stopwatch') {
      if (bus.runtime.swStatus === 'running' && bus.runtime.swStartEpochMs) {
        bus.runtime.elapsedMs = Math.max(0, Date.now() - bus.runtime.swStartEpochMs);
        renderer.render(bus.config, bus.runtime);
      }
    } else if (bus.runtime.status === 'running' && bus.runtime.targetEndEpochMs) {
      const rem = Math.max(0, bus.runtime.targetEndEpochMs - Date.now());
      bus.runtime.remainingMs = rem;
      if (rem <= 0) {
        onTimerReachedZero();
      } else {
        renderer.render(bus.config, bus.runtime);
      }
    } else if (bus.config.widgetMode === 'clock') {
      renderer.render(bus.config, bus.runtime);
    }
    requestAnimationFrame(tick);
  }

  // Boot
  connectObsIfNeeded();
  if (bus.config.autoStartOnLoad && !isControlDriving()) {
    resetTimer(true);
  } else {
    renderer.render(bus.config, bus.runtime);
  }
  requestAnimationFrame(tick);
})();
