/**
 * Control Studio & OBS Custom Dock Controller (`index.html`)
 */
(function () {
  'use strict';

  const params = new URLSearchParams(window.location.search);
  const forcedDock = params.get('dock') === '1' || Boolean(window.obsstudio);
  const isDockLayout = () => forcedDock || window.innerWidth <= 920;
  let currentDockTab = 'colControl';
  let currentDesktopTab = 'tabAlarmFade';
  let lastObsState = 'disconnected';

  const obs = new window.ObsWsClient();
  const bus = new window.StateSync.SyncBus('control', obs);
  const alarm = new window.AudioModule.AlarmEngine();
  const previewRenderer = new window.OverlayRenderer(
    document.getElementById('livePreviewMount'),
    { isPreview: true }
  );

  let overlayPeerLastSeen = 0;
  let obsInventory = { scenes: [], itemsByScene: {}, transitions: [] };
  let handledEndRunId = null;
  let handledFadeRunId = null;
  let postAlarmTimer = null;
  let toastTimer = null;

  // DOM helpers
  const $ = (id) => document.getElementById(id);

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.remove('show'), 2300);
  }

  function logEvent(message, level = 'info') {
    const box = $('eventLog');
    if (!box) return;
    const now = new Date();
    const t = now.toTimeString().slice(0, 8);
    const row = document.createElement('div');
    row.className = 'log-entry';
    row.innerHTML = `<span class="log-time">[${t}]</span><span class="log-msg ${level}"></span>`;
    row.querySelector('.log-msg').textContent = message;
    box.appendChild(row);
    while (box.children.length > 80) box.removeChild(box.firstChild);
    box.scrollTop = box.scrollHeight;
  }

  async function copyText(text, label = 'Copied to clipboard!') {
    try {
      await navigator.clipboard.writeText(text);
      showToast(label);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = text;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
      showToast(label);
    }
  }

  function isOverlayPeerActive() {
    return Date.now() - overlayPeerLastSeen < 8000;
  }

  function shouldPlayAudioInControl() {
    const target = bus.config.audioOutputTarget || 'overlay_preferred';
    if (target === 'overlay_only') return false;
    if (target === 'control_only' || target === 'both') return true;
    // 'overlay_preferred': play in OBS overlay if open, otherwise play here so preview/testing works!
    return !isOverlayPeerActive();
  }

  function updatePeerBadge() {
    const chip = $('peerStatusChip');
    const txt = $('peerStatusText');
    const compact = isDockLayout();
    if (isOverlayPeerActive()) {
      chip.className = 'status-chip connected';
      txt.textContent = compact ? 'Synced' : 'OBS Overlay Synced';
    } else {
      chip.className = 'status-chip';
      txt.textContent = compact ? 'Standby' : 'Overlay Standby';
    }
  }

  function updateObsBadgeText() {
    const txt = $('obsStatusText');
    if (!txt) return;
    const compact = isDockLayout();
    if (lastObsState === 'connected') txt.textContent = compact ? 'OBS OK' : 'OBS Connected';
    else if (lastObsState === 'connecting') txt.textContent = compact ? 'OBS...' : 'OBS Connecting...';
    else if (lastObsState === 'error') txt.textContent = compact ? 'OBS Err' : 'OBS Blocked / Error';
    else txt.textContent = compact ? 'OBS Off' : 'OBS Disconnected';
  }

  function applyResponsiveDockLayout() {
    const dock = isDockLayout();
    document.body.classList.toggle('is-dock-layout', dock);
    $('headerCopyOverlayBtn').textContent = dock ? 'Copy Link' : 'Copy OBS Link';
    updatePeerBadge();
    updateObsBadgeText();

    if (dock) {
      document.querySelectorAll('#dockTabsNav .dock-tab-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.dockTab === currentDockTab);
      });

      const showControl = currentDockTab === 'colControl';
      const showLog = currentDockTab === 'tabTelemetryLog';
      $('colControl').classList.toggle('dock-active', showControl);
      $('colRight').classList.toggle('dock-active', !showControl);
      $('tabTelemetryLog').classList.toggle('dock-active', showLog);

      document.querySelectorAll('.tab-pane').forEach((p) => {
        p.classList.toggle('active', !showControl && !showLog && p.id === currentDockTab);
      });
    } else {
      $('colControl').classList.add('dock-active');
      $('colRight').classList.add('dock-active');
      $('tabTelemetryLog').classList.remove('dock-active');
      document.querySelectorAll('#desktopTabsNav .tab-btn').forEach((b) => {
        b.classList.toggle('active', b.dataset.tab === currentDesktopTab);
      });
      document.querySelectorAll('.tab-pane').forEach((p) => {
        p.classList.toggle('active', p.id === currentDesktopTab);
      });
    }

    previewRenderer.render(bus.config, bus.runtime);
  }

  let activeGalleryCat = 'all';

  function renderTemplateGallery() {
    const grid = $('themeSelector');
    if (!grid) return;
    const catalog = window.StateSync.TEMPLATE_CATALOG || [];
    const current = bus.config.theme || 'glass';
    grid.innerHTML = '';

    catalog
      .filter((t) => activeGalleryCat === 'all' || t.category === activeGalleryCat)
      .forEach((t) => {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.className = `tpl-card${t.id === current ? ' active' : ''}`;
        btn.dataset.theme = t.id;
        btn.innerHTML = `
          <span class="tpl-swatch-bar" style="background:linear-gradient(90deg, ${t.preview[0]}, ${t.preview[1]});"></span>
          <span class="tpl-name">${t.name}</span>
          <span class="tpl-desc">${t.desc}</span>
        `;
        btn.addEventListener('click', () => {
          bus.updateConfig({ theme: t.id });
          renderTemplateGallery();
          refreshGeneratedLinks();
          previewRenderer.render(bus.config, bus.runtime);
        });
        grid.appendChild(btn);
      });
  }

  function renderPalettePicker() {
    const row = $('palettePickerRow');
    if (!row) return;
    const palettes = window.StateSync.COLOR_PALETTES || [];
    row.innerHTML = '';
    palettes.forEach((p) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'palette-chip';
      btn.innerHTML = `
        <span class="palette-dots">
          <i style="background:${p.accent}"></i>
          <i style="background:${p.secondary}"></i>
        </span>
        <span>${p.name}</span>
      `;
      btn.addEventListener('click', () => {
        bus.updateConfig({
          accentColor: p.accent,
          secondaryColor: p.secondary,
          textColor: p.text
        });
        syncFormFromConfig();
        previewRenderer.render(bus.config, bus.runtime);
      });
      row.appendChild(btn);
    });
  }

  // Populate Alarm Preset select
  function initAlarmSelect() {
    const sel = $('selAlarmPreset');
    sel.innerHTML = '';
    for (const p of window.AudioModule.ALARM_PRESETS) {
      const opt = document.createElement('option');
      opt.value = p.id;
      opt.textContent = p.name;
      sel.appendChild(opt);
    }
    window.AudioModule.loadCustomAudioBlob().then((rec) => {
      if (rec && rec.name) {
        $('lblUploadedAudioName').textContent = `Loaded: ${rec.name} (Click to replace)`;
      }
    });
  }

  function refreshGeneratedLinks() {
    const includePassword = $('chkLinkIncludePw').checked;
    const autoStart = $('chkLinkAutostart').checked;
    const overlayUrl = window.StateSync.buildOverlayUrl(bus.config, {
      includePassword,
      autoStart,
      basePath: 'overlay.html'
    });
    const dockUrl = window.StateSync.buildDockUrl(bus.config);

    $('overlayLinkInput').value = overlayUrl;
    $('openOverlayPreviewBtn').href = overlayUrl;
    $('inpDockUrlFull').value = dockUrl;
    $('guideTriggerCode').textContent = bus.config.advssMsgAfterAlarm || 'timer_fade_now';
  }

  function syncFormFromConfig() {
    const c = bus.config;
    const mode = c.widgetMode || 'timer';
    $('btnModeTimer').classList.toggle('active', mode === 'timer');
    $('btnModeClock').classList.toggle('active', mode === 'clock');
    $('btnModeTarget').classList.toggle('active', mode === 'target');
    $('btnModeStopwatch').classList.toggle('active', mode === 'stopwatch');

    $('timerControlsGroup').style.display = mode === 'timer' ? 'flex' : 'none';
    $('clockControlsGroup').style.display = mode === 'clock' ? 'flex' : 'none';
    $('targetControlsGroup').style.display = mode === 'target' ? 'flex' : 'none';
    $('stopwatchControlsGroup').style.display = mode === 'stopwatch' ? 'flex' : 'none';

    $('inpTargetClockTime').value = c.targetClockTime || '20:00';
    $('inpSwGoalSec').value = c.stopwatchGoalSec || 0;

    $('selClockFormat').value = c.clockUse24Hour === false ? '12' : '24';
    $('selClockLocale').value = c.clockDateLocale || 'id-ID';
    $('inpClockTitle').value = c.clockTitleText ?? 'ON AIR';
    $('inpClockZone').value = c.clockZoneLabel ?? 'AUTO';
    $('chkClockSeconds').checked = c.clockShowSeconds !== false;
    $('chkClockDate').checked = c.clockShowDate !== false;
    $('chkClockBlink').checked = Boolean(c.clockBlinkColon);

    const totalSec = Math.max(1, Number(c.durationSec) || 300);
    $('inpHours').value = Math.floor(totalSec / 3600);
    $('inpMinutes').value = Math.floor((totalSec % 3600) / 60);
    $('inpSeconds').value = totalSec % 60;

    document.querySelectorAll('#presetChips .chip-btn').forEach((btn) => {
      btn.classList.toggle('active', Number(btn.dataset.sec) === totalSec);
    });

    $('inpTitleText').value = c.titleText ?? '';
    $('inpEndText').value = c.endText ?? '';
    $('chkLinkAutostart').checked = Boolean(c.autoStartOnLoad);

    // Alarm
    $('chkAlarmEnabled').checked = Boolean(c.alarmEnabled);
    $('selAlarmPreset').value = c.alarmPreset || 'prism_chime';
    $('boxCustomAudioUrl').style.display = c.alarmPreset === 'custom_url' ? '' : 'none';
    $('boxCustomAudioFile').style.display = c.alarmPreset === 'custom_file' ? '' : 'none';
    $('inpCustomAudioUrl').value = c.customAudioUrl || '';

    const volPct = Math.round((Number(c.alarmVolume ?? 0.8)) * 100);
    $('rngAlarmVolume').value = volPct;
    $('lblAlarmVolume').textContent = `${volPct}%`;

    const safeMode = c.alarmPlayMode === 'repeat' ? 'repeat' : 'once';
    $('selAlarmPlayMode').value = safeMode;
    $('boxRepeatCount').style.display = safeMode === 'repeat' ? '' : 'none';
    $('boxAlarmDuration').style.display = 'none';
    $('inpAlarmRepeats').value = c.alarmRepeatCount || 1;
    $('inpAlarmDurationSec').value = c.alarmDurationSec || 5;
    $('selAudioTarget').value = c.audioOutputTarget || 'overlay_preferred';

    // Fade & Timing
    $('selTriggerTiming').value = c.triggerTiming || 'after_alarm';
    $('inpExtraDelayMs').value = c.extraDelayMs ?? 300;
    $('selOverlayEndEffect').value = c.overlayEndEffect || 'fade_out_timer';
    $('inpOverlayFadeMs').value = c.overlayFadeDurationMs || 1200;

    // OBS & AdvSS
    $('chkObsEnabled').checked = Boolean(c.obsEnabled);
    $('inpObsUrl').value = c.obsUrl || 'ws://127.0.0.1:4455';
    $('inpObsPassword').value = c.obsPassword || '';

    $('chkAdvssEnabled').checked = Boolean(c.advssEnabled);
    $('inpAdvssAfterAlarm').value = c.advssMsgAfterAlarm ?? 'timer_fade_now';
    $('inpAdvssOnEnd').value = c.advssMsgOnEnd ?? 'timer_ended';
    $('inpAdvssOnStart').value = c.advssMsgOnStart ?? 'timer_started';
    $('inpAdvssOnReset').value = c.advssMsgOnReset ?? 'timer_reset';
    $('chkAdvssIncoming').checked = Boolean(c.advssListenIncoming);

    // Direct OBS actions
    $('selDirectSourceAction').value = c.obsDirectSourceAction || 'none';
    $('inpTargetScene').value = c.obsTargetScene || '';
    $('inpTargetSource').value = c.obsTargetSource || '';
    $('chkDirectSceneSwitch').checked = Boolean(c.obsDirectSceneSwitch);
    $('boxDirectSceneSwitch').style.display = c.obsDirectSceneSwitch ? '' : 'none';
    $('inpSwitchToScene').value = c.obsSwitchToScene || '';
    $('inpTransitionName').value = c.obsTransitionName || 'Fade';
    $('inpTransitionMs').value = c.obsTransitionDurationMs || 800;

    // Theme & Granular Part Visibility
    renderTemplateGallery();
    $('clrAccent').value = c.accentColor || '#6366f1';
    $('lblClrAccent').textContent = c.accentColor || '#6366f1';
    $('clrSecondary').value = c.secondaryColor || '#22d3ee';
    $('lblClrSecondary').textContent = c.secondaryColor || '#22d3ee';
    $('clrText').value = c.textColor || '#f8fafc';
    $('lblClrText').textContent = c.textColor || '#f8fafc';

    const opPct = Math.round((Number(c.cardOpacity ?? 0.78)) * 100);
    $('rngCardOpacity').value = opPct;
    $('lblCardOpacity').textContent = `${opPct}%`;

    const scPct = Math.round((Number(c.scale ?? 1)) * 100);
    $('rngScale').value = scPct;
    $('lblScale').textContent = `${scPct}%`;

    $('chkPartCardBg').checked = c.showCardBg !== false;
    $('chkPartLabel').checked = c.showLabel !== false;
    $('chkPartLiveDot').checked = c.showLiveDot !== false;
    $('chkPartDecor').checked = c.showDecorations !== false;
    $('chkShowProgress').checked = c.showProgress !== false;
    $('chkPartDigits').checked = c.showDigits !== false;
    $('chkPartSeconds').checked = c.clockShowSeconds !== false;
    $('chkPartDate').checked = c.clockShowDate !== false;
    $('chkPartZone').checked = c.showZoneBadge !== false;
    $('chkPartAmPm').checked = c.showAmPm !== false;
    $('chkPartEndText').checked = c.showEndText !== false;

    $('chkPulseLow').checked = Boolean(c.pulseWhenLow);
    $('chkAutoRestartObs').checked = Boolean(c.autoRestartOnObsVisible);
    $('chkShowTenths').checked = Boolean(c.showTenthsUnder10s);
    $('inpChannelId').value = c.channelId || '';

    // Warning cues & OBS filter
    $('selTickWarning').value = String(c.tickWarningSec || 0);
    $('inpAdvssWarnSec').value = c.advssWarningSec || 60;
    $('inpAdvssWarnMsg').value = c.advssMsgOnWarning || '';
    $('selObsFilterAction').value = c.obsFilterAction || 'none';
    $('inpObsFilterSource').value = c.obsFilterSource || '';
    $('inpObsFilterName').value = c.obsFilterName || '';

    // Deep Style Customizer
    $('selFontFamily').value = c.fontFamily || 'default';
    $('selPositionAnchor').value = c.positionAnchor || 'center';
    const rad = Number.isFinite(Number(c.borderRadius)) ? Number(c.borderRadius) : -1;
    $('rngBorderRadius').value = rad;
    $('lblBorderRadius').textContent = rad < 0 ? 'Auto' : `${rad}px`;
    const glow = Number.isFinite(Number(c.glowIntensity)) ? Number(c.glowIntensity) : 100;
    $('rngGlowIntensity').value = glow;
    $('lblGlowIntensity').textContent = `${glow}%`;
    const blur = Number.isFinite(Number(c.backdropBlur)) ? Number(c.backdropBlur) : 18;
    $('rngBackdropBlur').value = blur;
    $('lblBackdropBlur').textContent = `${blur}px`;
    const ls = Number(c.letterSpacing) || 0;
    $('rngLetterSpacing').value = ls;
    $('lblLetterSpacing').textContent = `${ls}px`;
    const pad = Number.isFinite(Number(c.positionPadding)) ? Number(c.positionPadding) : 32;
    $('rngPositionPad').value = pad;
    $('lblPositionPad').textContent = `${pad}px`;
    $('chkTextOutline').checked = Boolean(c.textOutline);
    $('txtCustomCss').value = c.customCss || '';

    if (window.location.protocol === 'https:') {
      $('httpsNoticeBox').style.display = '';
    }

    refreshGeneratedLinks();
  }

  function updateTransportButtons() {
    const st = bus.runtime.status;
    const btn = $('btnStartPause');
    if (st === 'running') {
      btn.textContent = 'Pause Timer';
      btn.className = 'btn btn-success';
    } else if (st === 'paused') {
      btn.textContent = 'Resume Timer';
      btn.className = 'btn btn-primary';
    } else {
      btn.textContent = 'Start Timer';
      btn.className = 'btn btn-primary';
    }

    $('btnQuickMuteAlarm').style.display =
      bus.runtime.alarmPlaying || alarm.isPlaying ? '' : 'none';
  }

  // Execute OBS + Advanced Scene Switcher actions
  async function executeObsActions(stage) {
    const cfg = bus.config;
    if (!cfg.obsEnabled) return;
    if (!obs.identified) {
      if (stage === 'fade_trigger') {
        logEvent('OBS WebSocket not connected — skipped OBS/AdvSS request (overlay CSS fade still ran).', 'warn');
      }
      return;
    }

    // 1. Advanced Scene Switcher Collaboration
    if (cfg.advssEnabled) {
      let msgToSend = '';
      if (stage === 'start') msgToSend = cfg.advssMsgOnStart;
      else if (stage === 'end_00') msgToSend = cfg.advssMsgOnEnd;
      else if (stage === 'fade_trigger') msgToSend = cfg.advssMsgAfterAlarm;
      else if (stage === 'reset') msgToSend = cfg.advssMsgOnReset;

      if (msgToSend) {
        try {
          await obs.sendAdvancedSceneSwitcherMessage(msgToSend);
          logEvent(`Sent to Advanced Scene Switcher -> "${msgToSend}"`, 'ok');
        } catch (err) {
          logEvent(`Adv. Scene Switcher message failed: ${err.message}`, 'err');
        }
      }
    }

    // 2. Direct OBS Fade / Hide Source & Scene Switch on `fade_trigger`
    if (stage === 'fade_trigger') {
      if (
        cfg.obsDirectSourceAction &&
        cfg.obsDirectSourceAction !== 'none' &&
        cfg.obsTargetScene &&
        cfg.obsTargetSource
      ) {
        try {
          const newVis = await obs.setSourceVisibility(
            cfg.obsTargetScene,
            cfg.obsTargetSource,
            cfg.obsDirectSourceAction
          );
          logEvent(
            `OBS Source "${cfg.obsTargetSource}" in "${cfg.obsTargetScene}" -> ${newVis ? 'Visible' : 'Hidden/Faded'}`,
            'ok'
          );
        } catch (err) {
          logEvent(`OBS Source action error: ${err.message}`, 'err');
        }
      }

      if (cfg.obsDirectSceneSwitch && cfg.obsSwitchToScene) {
        try {
          await obs.switchSceneWithFade(
            cfg.obsSwitchToScene,
            cfg.obsTransitionName || 'Fade',
            cfg.obsTransitionDurationMs || 800
          );
          logEvent(
            `Switched OBS Scene -> "${cfg.obsSwitchToScene}" (${cfg.obsTransitionName || 'Fade'})`,
            'ok'
          );
        } catch (err) {
          logEvent(`OBS Scene switch error: ${err.message}`, 'err');
        }
      }

      if (cfg.obsFilterAction && cfg.obsFilterAction !== 'none' && cfg.obsFilterSource && cfg.obsFilterName) {
        try {
          const enabled = await obs.setSourceFilterState(
            cfg.obsFilterSource,
            cfg.obsFilterName,
            cfg.obsFilterAction
          );
          logEvent(
            `OBS Filter "${cfg.obsFilterName}" on "${cfg.obsFilterSource}" -> ${enabled ? 'Enabled' : 'Disabled'}`,
            'ok'
          );
        } catch (err) {
          logEvent(`OBS Filter error: ${err.message}`, 'err');
        }
      }
    }
  }

  function triggerFadeSequence(runId) {
    if (handledFadeRunId === runId) return;
    handledFadeRunId = runId;

    const delay = Math.max(0, Number(bus.config.extraDelayMs) || 0);
    clearTimeout(postAlarmTimer);
    postAlarmTimer = setTimeout(() => {
      bus.updateRuntime({ fadedOut: true }, true);
      previewRenderer.render(bus.config, bus.runtime);
      logEvent(`Triggered Fade / Hide effect (${bus.config.overlayEndEffect})`, 'ok');
      executeObsActions('fade_trigger');
    }, delay);
  }

  function handleCountdownFinished() {
    const runId = bus.runtime.runId || `run_${Date.now()}`;
    if (handledEndRunId === runId) return;
    handledEndRunId = runId;

    const willAlarm = Boolean(bus.config.alarmEnabled);
    bus.updateRuntime(
      {
        status: 'ended',
        remainingMs: 0,
        targetEndEpochMs: null,
        alarmPlaying: willAlarm
      },
      true
    );
    updateTransportButtons();
    previewRenderer.render(bus.config, bus.runtime);
    logEvent('Countdown reached 00:00!', 'info');

    executeObsActions('end_00');

    if (bus.config.triggerTiming === 'on_end') {
      triggerFadeSequence(runId);
    }

    if (!willAlarm) {
      if (bus.config.triggerTiming === 'after_alarm') {
        triggerFadeSequence(runId);
      }
      return;
    }

    if (shouldPlayAudioInControl()) {
      logEvent(`Playing alarm (${bus.config.alarmPreset})...`, 'info');
      alarm.play(bus.config, () => {
        bus.updateRuntime({ alarmPlaying: false }, true);
        updateTransportButtons();
        previewRenderer.render(bus.config, bus.runtime);
        logEvent('Alarm finished playing.', 'info');
        if (bus.config.triggerTiming === 'after_alarm') {
          triggerFadeSequence(runId);
        }
      });
      updateTransportButtons();
    } else {
      logEvent('Alarm delegated to active OBS Browser Source overlay...', 'info');
    }
  }

  // Timer transport operations
  function startOrPauseTimer() {
    if (bus.runtime.status === 'running') {
      const rem = Math.max(0, (bus.runtime.targetEndEpochMs || Date.now()) - Date.now());
      bus.updateRuntime({
        status: 'paused',
        remainingMs: rem,
        targetEndEpochMs: null
      });
      updateTransportButtons();
      previewRenderer.render(bus.config, bus.runtime);
      logEvent(`Timer paused at ${window.StateSync.formatTime(rem, true)}`, 'info');
      return;
    }

    clearTimeout(postAlarmTimer);
    alarm.stop(false);
    bus.sendCommand('stop_alarm');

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
    updateTransportButtons();
    previewRenderer.render(bus.config, bus.runtime);
    logEvent(`Timer started (${window.StateSync.formatTime(rem, bus.config.showHours)})`, 'ok');
    executeObsActions('start');
  }

  function resetTimer(autoStart = false) {
    clearTimeout(postAlarmTimer);
    alarm.stop(false);
    bus.sendCommand('stop_alarm');
    handledEndRunId = null;
    handledFadeRunId = null;

    const totalMs = bus.config.durationSec * 1000;
    if (autoStart) {
      const runId = `run_${Date.now()}`;
      bus.updateRuntime({
        runId,
        status: 'running',
        remainingMs: totalMs,
        totalMs,
        targetEndEpochMs: Date.now() + totalMs,
        alarmPlaying: false,
        fadedOut: false
      });
      executeObsActions('start');
      logEvent('Timer restarted!', 'ok');
    } else {
      bus.updateRuntime({
        runId: null,
        status: 'idle',
        remainingMs: totalMs,
        totalMs,
        targetEndEpochMs: null,
        alarmPlaying: false,
        fadedOut: false
      });
      executeObsActions('reset');
      logEvent('Timer reset & fade restored.', 'info');
    }
    updateTransportButtons();
    previewRenderer.render(bus.config, bus.runtime);
  }

  function nudgeTimerSeconds(deltaSec) {
    const deltaMs = deltaSec * 1000;
    if (bus.runtime.status === 'running' && bus.runtime.targetEndEpochMs) {
      const nextEnd = Math.max(Date.now() + 500, bus.runtime.targetEndEpochMs + deltaMs);
      const rem = Math.max(0, nextEnd - Date.now());
      bus.updateRuntime({
        targetEndEpochMs: nextEnd,
        remainingMs: rem,
        totalMs: Math.max(bus.runtime.totalMs, rem)
      });
    } else {
      const rem = Math.max(1000, (bus.runtime.remainingMs || 0) + deltaMs);
      bus.updateRuntime({
        status: bus.runtime.status === 'ended' ? 'idle' : bus.runtime.status,
        remainingMs: rem,
        totalMs: Math.max(bus.runtime.totalMs, rem),
        fadedOut: false
      });
    }
    previewRenderer.render(bus.config, bus.runtime);
  }

  function setNewBaseDuration(seconds) {
    const sec = Math.max(1, Math.round(seconds));
    bus.updateConfig({ durationSec: sec });
    if (bus.runtime.status !== 'running') {
      bus.updateRuntime({
        status: 'idle',
        remainingMs: sec * 1000,
        totalMs: sec * 1000,
        targetEndEpochMs: null,
        fadedOut: false
      });
    }
    syncFormFromConfig();
    previewRenderer.render(bus.config, bus.runtime);
  }

  // Populate OBS Scene / Source datalists
  async function loadObsInventory() {
    if (!obs.identified) {
      showToast('Connect to OBS WebSocket first');
      return;
    }
    try {
      obsInventory = await obs.fetchObsInventory();
      const dlScenes = $('dlObsScenes');
      dlScenes.innerHTML = '';
      obsInventory.scenes.forEach((name) => {
        const opt = document.createElement('option');
        opt.value = name;
        dlScenes.appendChild(opt);
      });

      if (!$('inpTargetScene').value && obsInventory.currentProgramSceneName) {
        $('inpTargetScene').value = obsInventory.currentProgramSceneName;
        bus.updateConfig({ obsTargetScene: obsInventory.currentProgramSceneName });
      }
      refreshSourceDatalist($('inpTargetScene').value);

      const dlTrans = $('dlObsTransitions');
      if (obsInventory.transitions.length) {
        dlTrans.innerHTML = '';
        obsInventory.transitions.forEach((t) => {
          const opt = document.createElement('option');
          opt.value = t;
          dlTrans.appendChild(opt);
        });
      }

      logEvent(`Loaded ${obsInventory.scenes.length} scenes from OBS Studio.`, 'ok');
      showToast(`Loaded ${obsInventory.scenes.length} OBS scenes!`);
    } catch (err) {
      logEvent(`Failed loading OBS scenes: ${err.message}`, 'err');
    }
  }

  function refreshSourceDatalist(sceneName) {
    const dlSources = $('dlObsSources');
    dlSources.innerHTML = '';
    const items = obsInventory.itemsByScene[sceneName] || [];
    items.forEach((item) => {
      const opt = document.createElement('option');
      opt.value = item.sourceName;
      dlSources.appendChild(opt);
    });
  }

  // Bind UI Events
  function bindEvents() {
    // Desktop Tabs
    document.querySelectorAll('#desktopTabsNav .tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentDesktopTab = btn.dataset.tab;
        currentDockTab = btn.dataset.tab;
        applyResponsiveDockLayout();
      });
    });

    // Unified OBS Dock 6-Tab Bar
    document.querySelectorAll('#dockTabsNav .dock-tab-btn').forEach((btn) => {
      btn.addEventListener('click', () => {
        currentDockTab = btn.dataset.dockTab;
        if (
          currentDockTab === 'tabAlarmFade' ||
          currentDockTab === 'tabObsAdvss' ||
          currentDockTab === 'tabThemeLinks' ||
          currentDockTab === 'tabGuide'
        ) {
          currentDesktopTab = currentDockTab;
        }
        applyResponsiveDockLayout();
        window.scrollTo({ top: 0, behavior: 'instant' });
      });
    });

    // Collapsible Live Preview Canvas inside compact OBS Docks
    const savedCollapsed = localStorage.getItem('obs_dock_preview_collapsed') === '1';
    if (savedCollapsed) {
      $('previewStageContainer').classList.add('collapsed');
      $('btnTogglePreviewStage').textContent = 'Show Preview';
    }
    $('btnTogglePreviewStage').addEventListener('click', () => {
      const isHidden = $('previewStageContainer').classList.toggle('collapsed');
      $('btnTogglePreviewStage').textContent = isHidden ? 'Show Preview' : 'Hide Preview';
      try {
        localStorage.setItem('obs_dock_preview_collapsed', isHidden ? '1' : '0');
      } catch {}
      if (!isHidden) previewRenderer.render(bus.config, bus.runtime);
    });

    window.addEventListener('resize', applyResponsiveDockLayout);

    // Copy link buttons
    $('copyOverlayUrlBtn').addEventListener('click', () =>
      copyText($('overlayLinkInput').value, 'OBS Browser Source link copied!')
    );
    $('headerCopyOverlayBtn').addEventListener('click', () =>
      copyText($('overlayLinkInput').value, 'OBS Browser Source link copied!')
    );
    $('copyDockUrlBtn').addEventListener('click', () =>
      copyText($('inpDockUrlFull').value, 'OBS Custom Dock link copied!')
    );
    $('btnCopyDock2').addEventListener('click', () =>
      copyText($('inpDockUrlFull').value, 'OBS Custom Dock link copied!')
    );
    $('chkLinkIncludePw').addEventListener('change', refreshGeneratedLinks);
    $('chkLinkAutostart').addEventListener('change', (e) => {
      bus.updateConfig({ autoStartOnLoad: e.target.checked });
      refreshGeneratedLinks();
    });

    document.querySelectorAll('[data-copy-target]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const val = $(btn.dataset.copyTarget)?.value || '';
        copyText(val, `Copied "${val}"!`);
      });
    });

    // Transport
    $('btnStartPause').addEventListener('click', startOrPauseTimer);
    $('btnReset').addEventListener('click', () => resetTimer(false));
    $('btnSimulateEnd').addEventListener('click', () => {
      clearTimeout(postAlarmTimer);
      alarm.stop(false);
      const runId = `run_sim_${Date.now()}`;
      handledEndRunId = null;
      handledFadeRunId = null;
      bus.updateRuntime({
        runId,
        status: 'running',
        remainingMs: 2000,
        totalMs: Math.max(2000, bus.config.durationSec * 1000),
        targetEndEpochMs: Date.now() + 2000,
        alarmPlaying: false,
        fadedOut: false
      });
      updateTransportButtons();
      logEvent('Simulating final 2 seconds to test alarm + OBS fade...', 'warn');
    });

    $('btnManualFadeToggle').addEventListener('click', () => {
      const next = !bus.runtime.fadedOut;
      bus.updateRuntime({ fadedOut: next });
      previewRenderer.render(bus.config, bus.runtime);
      logEvent(`Manual overlay fade toggled -> ${next ? 'Faded/Veiled' : 'Visible'}`, 'info');
    });

    const stopAlarmEverywhere = () => {
      alarm.stop(true);
      bus.sendCommand('stop_alarm');
      bus.updateRuntime({ alarmPlaying: false });
      updateTransportButtons();
    };
    $('btnQuickMuteAlarm').addEventListener('click', stopAlarmEverywhere);
    $('btnStopAlarm').addEventListener('click', stopAlarmEverywhere);

    $('btnTestAlarm').addEventListener('click', async () => {
      const testCfg = { ...bus.config, alarmEnabled: true };
      if (bus.config.audioOutputTarget !== 'overlay_only' || !isOverlayPeerActive()) {
        alarm.play(testCfg, () => updateTransportButtons());
        updateTransportButtons();
      }
      if (bus.config.alarmPreset === 'custom_file' && isOverlayPeerActive() && !overlayHasLatestAudio) {
        await pushCustomAudioToOverlay(null);
      }
      bus.sendCommand('test_alarm');
      logEvent(`Testing alarm sound (${bus.config.alarmPreset})`, 'info');
    });

    // Presets & Nudge
    document.querySelectorAll('#presetChips .chip-btn').forEach((btn) => {
      btn.addEventListener('click', () => setNewBaseDuration(Number(btn.dataset.sec)));
    });
    document.querySelectorAll('[data-nudge]').forEach((btn) => {
      btn.addEventListener('click', () => nudgeTimerSeconds(Number(btn.dataset.nudge)));
    });
    $('btnApplyDuration').addEventListener('click', () => {
      const h = parseInt($('inpHours').value || '0', 10) || 0;
      const m = parseInt($('inpMinutes').value || '0', 10) || 0;
      const s = parseInt($('inpSeconds').value || '0', 10) || 0;
      const total = Math.max(1, h * 3600 + m * 60 + s);
      setNewBaseDuration(total);
      showToast(`Duration set to ${window.StateSync.formatTime(total * 1000, h > 0)}`);
    });

    // Labels
    $('inpTitleText').addEventListener('input', (e) => {
      bus.updateConfig({ titleText: e.target.value });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('inpEndText').addEventListener('input', (e) => {
      bus.updateConfig({ endText: e.target.value });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });

    // Mode Switcher & Digital Clock Controls
    const setWidgetMode = (mode) => {
      bus.updateConfig({ widgetMode: mode });
      syncFormFromConfig();
      previewRenderer.render(bus.config, bus.runtime);
      logEvent(
        `Switched overlay mode -> ${mode === 'clock' ? 'Digital Clock (Jam Digital)' : 'Countdown Timer'}`,
        'info'
      );
    };
    $('btnModeTimer').addEventListener('click', () => setWidgetMode('timer'));
    $('btnModeClock').addEventListener('click', () => setWidgetMode('clock'));
    $('btnModeTarget').addEventListener('click', () => setWidgetMode('target'));
    $('btnModeStopwatch').addEventListener('click', () => setWidgetMode('stopwatch'));

    // Target Time Mode ("Count down to HH:MM")
    const computeTargetRemainingMs = (hhmm) => {
      const [hStr, mStr] = String(hhmm || '20:00').split(':');
      const h = parseInt(hStr || '0', 10);
      const m = parseInt(mStr || '0', 10);
      const now = new Date();
      const target = new Date(now);
      target.setHours(h, m, 0, 0);
      if (target.getTime() <= now.getTime() + 1000) {
        target.setDate(target.getDate() + 1);
      }
      return Math.max(1000, target.getTime() - now.getTime());
    };

    const startTargetCountdown = (hhmmOverride) => {
      const hhmm = hhmmOverride || $('inpTargetClockTime').value || '20:00';
      $('inpTargetClockTime').value = hhmm;
      bus.updateConfig({ widgetMode: 'target', targetClockTime: hhmm });
      const remMs = computeTargetRemainingMs(hhmm);
      clearTimeout(postAlarmTimer);
      alarm.stop(false);
      bus.sendCommand('stop_alarm');
      const runId = `run_target_${Date.now()}`;
      handledEndRunId = null;
      handledFadeRunId = null;
      lastWarnRunId = null;
      lastTickSecond = -1;
      bus.updateRuntime({
        runId,
        status: 'running',
        remainingMs: remMs,
        totalMs: remMs,
        targetEndEpochMs: Date.now() + remMs,
        alarmPlaying: false,
        fadedOut: false
      });
      syncFormFromConfig();
      updateTransportButtons();
      previewRenderer.render(bus.config, bus.runtime);
      logEvent(`Target countdown started -> ${hhmm} (${window.StateSync.formatTime(remMs, true)})`, 'ok');
      executeObsActions('start');
    };

    $('inpTargetClockTime').addEventListener('change', (e) => {
      bus.updateConfig({ targetClockTime: e.target.value });
      refreshGeneratedLinks();
    });
    $('btnStartTargetCountdown').addEventListener('click', () => startTargetCountdown());
    document.querySelectorAll('[data-target-offset]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const mins = Number(btn.dataset.targetOffset) || 10;
        const t = new Date(Date.now() + mins * 60000);
        const hhmm = `${String(t.getHours()).padStart(2, '0')}:${String(t.getMinutes()).padStart(2, '0')}`;
        startTargetCountdown(hhmm);
      });
    });
    $('btnTargetNextHour').addEventListener('click', () => {
      const t = new Date();
      t.setHours(t.getHours() + 1, 0, 0, 0);
      const hhmm = `${String(t.getHours()).padStart(2, '0')}:00`;
      startTargetCountdown(hhmm);
    });

    // Stopwatch Mode
    const updateStopwatchBtn = () => {
      const btn = $('btnSwStartPause');
      if (!btn) return;
      if (bus.runtime.swStatus === 'running') {
        btn.textContent = 'Pause Stopwatch';
        btn.className = 'btn btn-success';
      } else {
        btn.textContent = bus.runtime.elapsedMs > 0 ? 'Resume' : 'Start Stopwatch';
        btn.className = 'btn btn-primary';
      }
    };

    $('btnSwStartPause').addEventListener('click', () => {
      if (bus.runtime.swStatus === 'running') {
        const elapsed = Math.max(0, Date.now() - (bus.runtime.swStartEpochMs || Date.now()));
        bus.updateRuntime({ swStatus: 'paused', elapsedMs: elapsed, swStartEpochMs: null });
      } else {
        const base = Number(bus.runtime.elapsedMs) || 0;
        handledEndRunId = null;
        handledFadeRunId = null;
        bus.updateRuntime({
          runId: `sw_${Date.now()}`,
          swStatus: 'running',
          swStartEpochMs: Date.now() - base,
          elapsedMs: base,
          fadedOut: false
        });
      }
      updateStopwatchBtn();
    });
    $('btnSwReset').addEventListener('click', () => {
      alarm.stop(false);
      bus.sendCommand('stop_alarm');
      handledEndRunId = null;
      handledFadeRunId = null;
      bus.updateRuntime({ swStatus: 'idle', swStartEpochMs: null, elapsedMs: 0, alarmPlaying: false, fadedOut: false });
      updateStopwatchBtn();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('btnSwAddMin').addEventListener('click', () => {
      if (bus.runtime.swStatus === 'running' && bus.runtime.swStartEpochMs) {
        bus.updateRuntime({ swStartEpochMs: bus.runtime.swStartEpochMs - 60000 });
      } else {
        bus.updateRuntime({ elapsedMs: (Number(bus.runtime.elapsedMs) || 0) + 60000 });
      }
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('inpSwGoalSec').addEventListener('change', (e) => {
      bus.updateConfig({ stopwatchGoalSec: Math.max(0, parseInt(e.target.value, 10) || 0) });
      refreshGeneratedLinks();
    });

    // Warning cues & OBS Filter bindings
    $('selTickWarning').addEventListener('change', (e) => {
      bus.updateConfig({ tickWarningSec: parseInt(e.target.value, 10) || 0 });
      refreshGeneratedLinks();
    });
    $('inpAdvssWarnSec').addEventListener('change', (e) => {
      bus.updateConfig({ advssWarningSec: Math.max(1, parseInt(e.target.value, 10) || 60) });
      refreshGeneratedLinks();
    });
    $('inpAdvssWarnMsg').addEventListener('input', (e) => {
      bus.updateConfig({ advssMsgOnWarning: e.target.value.trim() });
      refreshGeneratedLinks();
    });
    $('selObsFilterAction').addEventListener('change', (e) => {
      bus.updateConfig({ obsFilterAction: e.target.value });
      refreshGeneratedLinks();
    });
    $('inpObsFilterSource').addEventListener('input', (e) => {
      bus.updateConfig({ obsFilterSource: e.target.value.trim() });
      refreshGeneratedLinks();
    });
    $('inpObsFilterName').addEventListener('input', (e) => {
      bus.updateConfig({ obsFilterName: e.target.value.trim() });
      refreshGeneratedLinks();
    });

    // Deep Customizer bindings
    $('selFontFamily').addEventListener('change', (e) => {
      bus.updateConfig({ fontFamily: e.target.value });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('selPositionAnchor').addEventListener('change', (e) => {
      bus.updateConfig({ positionAnchor: e.target.value });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('rngBorderRadius').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('lblBorderRadius').textContent = v < 0 ? 'Auto' : `${v}px`;
      bus.updateConfig({ borderRadius: v });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('rngGlowIntensity').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('lblGlowIntensity').textContent = `${v}%`;
      bus.updateConfig({ glowIntensity: v });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('rngBackdropBlur').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('lblBackdropBlur').textContent = `${v}px`;
      bus.updateConfig({ backdropBlur: v });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('rngLetterSpacing').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('lblLetterSpacing').textContent = `${v}px`;
      bus.updateConfig({ letterSpacing: v });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('rngPositionPad').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('lblPositionPad').textContent = `${v}px`;
      bus.updateConfig({ positionPadding: v });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('chkTextOutline').addEventListener('change', (e) => {
      bus.updateConfig({ textOutline: e.target.checked });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('txtCustomCss').addEventListener('input', (e) => {
      bus.updateConfig({ customCss: e.target.value });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('btnResetDeepStyle').addEventListener('click', () => {
      bus.updateConfig({
        fontFamily: 'default',
        borderRadius: -1,
        glowIntensity: 100,
        backdropBlur: 18,
        letterSpacing: 0,
        textOutline: false,
        positionAnchor: 'center',
        positionPadding: 32,
        customCss: ''
      });
      syncFormFromConfig();
      previewRenderer.render(bus.config, bus.runtime);
      showToast('Deep style effects reset!');
    });

    // Saved Profiles & JSON Export / Import
    const PROFILES_KEY = 'obs_timer_saved_profiles_v1';
    const readProfiles = () => {
      try {
        return JSON.parse(localStorage.getItem(PROFILES_KEY) || '[]');
      } catch {
        return [];
      }
    };
    const renderProfiles = () => {
      const list = $('profileList');
      if (!list) return;
      const items = readProfiles();
      if (!items.length) {
        list.innerHTML = '<div style="font-size:0.72rem;color:var(--text-muted);text-align:center;padding:8px;">Belum ada profile tersimpan. Ketik nama di atas lalu klik Save Profile.</div>';
        return;
      }
      list.innerHTML = '';
      items.forEach((p, idx) => {
        const row = document.createElement('div');
        row.className = 'profile-item';
        row.innerHTML = `
          <div class="profile-item-info">
            <strong></strong>
            <span>${p.config.widgetMode || 'timer'} &bull; ${p.config.theme || 'glass'}</span>
          </div>
          <div class="panel-head-actions">
            <button class="btn btn-sm btn-cyan" type="button">Load</button>
            <button class="btn btn-sm btn-danger" type="button">&times;</button>
          </div>
        `;
        row.querySelector('strong').textContent = p.name;
        const [btnLoad, btnDel] = row.querySelectorAll('button');
        btnLoad.addEventListener('click', () => {
          bus.updateConfig({ ...p.config, channelId: bus.config.channelId });
          syncFormFromConfig();
          previewRenderer.render(bus.config, bus.runtime);
          showToast(`Loaded profile "${p.name}"`);
        });
        btnDel.addEventListener('click', () => {
          const next = readProfiles().filter((_, i) => i !== idx);
          localStorage.setItem(PROFILES_KEY, JSON.stringify(next));
          renderProfiles();
        });
        list.appendChild(row);
      });
    };
    renderProfiles();

    $('btnSaveProfile').addEventListener('click', () => {
      const name = $('inpProfileName').value.trim() || `Preset ${new Date().toLocaleTimeString().slice(0, 5)}`;
      const items = readProfiles();
      items.unshift({ name, savedAt: Date.now(), config: { ...bus.config } });
      localStorage.setItem(PROFILES_KEY, JSON.stringify(items.slice(0, 20)));
      $('inpProfileName').value = '';
      renderProfiles();
      showToast(`Saved profile "${name}"!`);
    });

    $('btnExportJson').addEventListener('click', () => {
      const blob = new Blob([JSON.stringify(bus.config, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `pulsefade-config-${bus.config.theme || 'preset'}.json`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      showToast('Exported config JSON!');
    });

    $('inpImportJson').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      try {
        const text = await file.text();
        const parsed = JSON.parse(text);
        if (parsed && typeof parsed === 'object') {
          bus.updateConfig({ ...parsed, channelId: bus.config.channelId });
          syncFormFromConfig();
          previewRenderer.render(bus.config, bus.runtime);
          showToast(`Imported "${file.name}"!`);
          logEvent(`Imported JSON configuration from "${file.name}"`, 'ok');
        }
      } catch (err) {
        logEvent(`Invalid JSON file: ${err.message}`, 'err');
      } finally {
        e.target.value = '';
      }
    });

    // Global Keyboard Shortcuts (Space = Start/Pause, R = Reset, M = Mute, F = Toggle Fade)
    window.addEventListener('keydown', (e) => {
      const tag = (e.target?.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'textarea' || tag === 'select' || e.ctrlKey || e.metaKey || e.altKey) {
        return;
      }
      if (e.code === 'Space') {
        e.preventDefault();
        if (bus.config.widgetMode === 'stopwatch') $('btnSwStartPause').click();
        else startOrPauseTimer();
      } else if (e.key === 'r' || e.key === 'R') {
        if (bus.config.widgetMode === 'stopwatch') $('btnSwReset').click();
        else resetTimer(false);
      } else if (e.key === 'm' || e.key === 'M') {
        stopAlarmEverywhere();
      } else if (e.key === 'f' || e.key === 'F') {
        $('btnManualFadeToggle').click();
      }
    });

    $('selClockFormat').addEventListener('change', (e) => {
      bus.updateConfig({ clockUse24Hour: e.target.value === '24' });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('selClockLocale').addEventListener('change', (e) => {
      bus.updateConfig({ clockDateLocale: e.target.value });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('inpClockTitle').addEventListener('input', (e) => {
      bus.updateConfig({ clockTitleText: e.target.value });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('inpClockZone').addEventListener('input', (e) => {
      bus.updateConfig({ clockZoneLabel: e.target.value });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('chkClockSeconds').addEventListener('change', (e) => {
      if ($('chkPartSeconds')) $('chkPartSeconds').checked = e.target.checked;
      bus.updateConfig({ clockShowSeconds: e.target.checked });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('chkClockDate').addEventListener('change', (e) => {
      if ($('chkPartDate')) $('chkPartDate').checked = e.target.checked;
      bus.updateConfig({ clockShowDate: e.target.checked });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('chkClockBlink').addEventListener('change', (e) => {
      bus.updateConfig({ clockBlinkColon: e.target.checked });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('btnCopyClockOnlyUrl').addEventListener('click', () => {
      const clockOnlyCfg = {
        ...bus.config,
        widgetMode: 'clock',
        channelId: `${bus.config.channelId}-clk`
      };
      const url = window.StateSync.buildOverlayUrl(clockOnlyCfg, {
        includePassword: false,
        autoStart: false,
        basePath: 'overlay.html'
      });
      copyText(url, 'Dedicated Digital Clock OBS link copied!');
    });

    // Alarm inputs
    $('chkAlarmEnabled').addEventListener('change', (e) => {
      bus.updateConfig({ alarmEnabled: e.target.checked });
      refreshGeneratedLinks();
    });
    $('selAlarmPreset').addEventListener('change', (e) => {
      const val = e.target.value;
      bus.updateConfig({ alarmPreset: val });
      $('boxCustomAudioUrl').style.display = val === 'custom_url' ? '' : 'none';
      $('boxCustomAudioFile').style.display = val === 'custom_file' ? '' : 'none';
      refreshGeneratedLinks();
    });
    $('inpCustomAudioUrl').addEventListener('input', (e) => {
      bus.updateConfig({ customAudioUrl: e.target.value.trim() });
      refreshGeneratedLinks();
    });
    $('inpAudioFile').addEventListener('change', async (e) => {
      const file = e.target.files?.[0];
      if (!file) return;
      $('lblUploadedAudioName').textContent = `Loading "${file.name}"...`;
      try {
        const rec = await window.AudioModule.saveCustomAudioBlob(file);
        overlayHasLatestAudio = false;
        const durLabel = rec.durationSec ? ` (${rec.durationSec.toFixed(1)}s)` : '';
        $('lblUploadedAudioName').textContent = `Loaded: ${file.name}${durLabel} — Click to replace`;
        $('selAlarmPreset').value = 'custom_file';
        $('selAlarmPlayMode').value = 'once';
        $('boxRepeatCount').style.display = 'none';
        $('boxAlarmDuration').style.display = 'none';

        bus.updateConfig({
          alarmPreset: 'custom_file',
          customAudioName: file.name,
          alarmPlayMode: 'once'
        });
        refreshGeneratedLinks();
        showToast(`Imported full audio: ${file.name}${durLabel}`);
        logEvent(`Imported custom alarm "${file.name}"${durLabel} — set to play full audio uncut`, 'ok');

        // Preview full audio until end!
        alarm.play(
          { ...bus.config, alarmEnabled: true, alarmPreset: 'custom_file', alarmPlayMode: 'once' },
          () => updateTransportButtons()
        );
        updateTransportButtons();

        await pushCustomAudioToOverlay(rec);
      } catch (err) {
        $('lblUploadedAudioName').textContent = 'Import failed — click to try another audio file';
        logEvent(`Audio import error: ${err.message}`, 'err');
      } finally {
        e.target.value = '';
      }
    });
    $('rngAlarmVolume').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('lblAlarmVolume').textContent = `${v}%`;
      bus.updateConfig({ alarmVolume: v / 100 });
      refreshGeneratedLinks();
    });
    $('selAlarmPlayMode').addEventListener('change', (e) => {
      const mode = e.target.value;
      bus.updateConfig({ alarmPlayMode: mode });
      $('boxRepeatCount').style.display = mode === 'repeat' ? '' : 'none';
      $('boxAlarmDuration').style.display = mode === 'duration' ? '' : 'none';
      refreshGeneratedLinks();
    });
    $('inpAlarmRepeats').addEventListener('change', (e) => {
      bus.updateConfig({ alarmRepeatCount: Math.max(1, parseInt(e.target.value, 10) || 1) });
      refreshGeneratedLinks();
    });
    $('inpAlarmDurationSec').addEventListener('change', (e) => {
      bus.updateConfig({ alarmDurationSec: Math.max(1, Number(e.target.value) || 5) });
      refreshGeneratedLinks();
    });
    $('selAudioTarget').addEventListener('change', (e) => {
      bus.updateConfig({ audioOutputTarget: e.target.value });
      refreshGeneratedLinks();
    });

    // Fade behavior
    $('selTriggerTiming').addEventListener('change', (e) => {
      bus.updateConfig({ triggerTiming: e.target.value });
      refreshGeneratedLinks();
    });
    $('inpExtraDelayMs').addEventListener('change', (e) => {
      bus.updateConfig({ extraDelayMs: Math.max(0, Number(e.target.value) || 0) });
      refreshGeneratedLinks();
    });
    $('selOverlayEndEffect').addEventListener('change', (e) => {
      bus.updateConfig({ overlayEndEffect: e.target.value });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('inpOverlayFadeMs').addEventListener('change', (e) => {
      bus.updateConfig({ overlayFadeDurationMs: Math.max(100, Number(e.target.value) || 1200) });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });

    // OBS Connection & AdvSS
    const saveObsCreds = () => {
      bus.updateConfig({
        obsEnabled: $('chkObsEnabled').checked,
        obsUrl: $('inpObsUrl').value.trim() || 'ws://127.0.0.1:4455',
        obsPassword: $('inpObsPassword').value
      });
      refreshGeneratedLinks();
    };
    $('chkObsEnabled').addEventListener('change', () => {
      saveObsCreds();
      if (bus.config.obsEnabled) obs.connect(bus.config.obsUrl, bus.config.obsPassword, true);
      else obs.disconnect(true);
    });
    $('inpObsUrl').addEventListener('change', saveObsCreds);
    $('inpObsPassword').addEventListener('input', saveObsCreds);

    $('btnObsConnect').addEventListener('click', () => {
      saveObsCreds();
      obs.connect(bus.config.obsUrl, bus.config.obsPassword, true);
    });
    $('btnObsDisconnect').addEventListener('click', () => obs.disconnect(true));

    $('chkAdvssEnabled').addEventListener('change', (e) => {
      bus.updateConfig({ advssEnabled: e.target.checked });
      refreshGeneratedLinks();
    });
    const bindAdvssInput = (id, key) => {
      $(id).addEventListener('input', (e) => {
        bus.updateConfig({ [key]: e.target.value.trim() });
        refreshGeneratedLinks();
      });
    };
    bindAdvssInput('inpAdvssAfterAlarm', 'advssMsgAfterAlarm');
    bindAdvssInput('inpAdvssOnEnd', 'advssMsgOnEnd');
    bindAdvssInput('inpAdvssOnStart', 'advssMsgOnStart');
    bindAdvssInput('inpAdvssOnReset', 'advssMsgOnReset');

    $('chkAdvssIncoming').addEventListener('change', (e) => {
      bus.updateConfig({ advssListenIncoming: e.target.checked });
      refreshGeneratedLinks();
    });

    $('btnTestAdvssFade').addEventListener('click', async () => {
      if (!obs.identified) {
        showToast('Connect to OBS WebSocket first!');
        logEvent('Cannot send test trigger: OBS WebSocket is not connected.', 'warn');
        return;
      }
      const msg = bus.config.advssMsgAfterAlarm || 'timer_fade_now';
      try {
        await obs.sendAdvancedSceneSwitcherMessage(msg);
        showToast(`Sent "${msg}" to Adv. Scene Switcher!`);
        logEvent(`Test trigger sent -> "${msg}"`, 'ok');
      } catch (err) {
        logEvent(`AdvSS error (is Advanced Scene Switcher installed?): ${err.message}`, 'err');
      }
    });

    // Direct OBS actions
    $('btnRefreshObsLists').addEventListener('click', loadObsInventory);
    $('selDirectSourceAction').addEventListener('change', (e) => {
      bus.updateConfig({ obsDirectSourceAction: e.target.value });
      refreshGeneratedLinks();
    });
    $('inpTargetScene').addEventListener('input', (e) => {
      const val = e.target.value.trim();
      bus.updateConfig({ obsTargetScene: val });
      refreshSourceDatalist(val);
      refreshGeneratedLinks();
    });
    $('inpTargetSource').addEventListener('input', (e) => {
      bus.updateConfig({ obsTargetSource: e.target.value.trim() });
      refreshGeneratedLinks();
    });
    $('chkDirectSceneSwitch').addEventListener('change', (e) => {
      bus.updateConfig({ obsDirectSceneSwitch: e.target.checked });
      $('boxDirectSceneSwitch').style.display = e.target.checked ? '' : 'none';
      refreshGeneratedLinks();
    });
    $('inpSwitchToScene').addEventListener('input', (e) => {
      bus.updateConfig({ obsSwitchToScene: e.target.value.trim() });
      refreshGeneratedLinks();
    });
    $('inpTransitionName').addEventListener('input', (e) => {
      bus.updateConfig({ obsTransitionName: e.target.value.trim() });
      refreshGeneratedLinks();
    });
    $('inpTransitionMs').addEventListener('change', (e) => {
      bus.updateConfig({ obsTransitionDurationMs: Number(e.target.value) || 800 });
      refreshGeneratedLinks();
    });
    $('btnTestDirectObs').addEventListener('click', () => executeObsActions('fade_trigger'));

    // Gallery Category Filters
    document.querySelectorAll('#galleryFilters .filter-pill').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeGalleryCat = btn.dataset.cat || 'all';
        document.querySelectorAll('#galleryFilters .filter-pill').forEach((b) =>
          b.classList.toggle('active', b === btn)
        );
        renderTemplateGallery();
      });
    });

    const bindColor = (id, lblId, key) => {
      $(id).addEventListener('input', (e) => {
        $(lblId).textContent = e.target.value;
        bus.updateConfig({ [key]: e.target.value });
        refreshGeneratedLinks();
        previewRenderer.render(bus.config, bus.runtime);
      });
    };
    bindColor('clrAccent', 'lblClrAccent', 'accentColor');
    bindColor('clrSecondary', 'lblClrSecondary', 'secondaryColor');
    bindColor('clrText', 'lblClrText', 'textColor');

    $('rngCardOpacity').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('lblCardOpacity').textContent = `${v}%`;
      bus.updateConfig({ cardOpacity: v / 100 });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('rngScale').addEventListener('input', (e) => {
      const v = Number(e.target.value);
      $('lblScale').textContent = `${v}%`;
      bus.updateConfig({ scale: v / 100 });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });

    // Per-Part Show / Hide Controls
    const bindPartToggle = (id, key, mirrorId = null) => {
      $(id).addEventListener('change', (e) => {
        const val = e.target.checked;
        if (mirrorId && $(mirrorId)) $(mirrorId).checked = val;
        bus.updateConfig({ [key]: val });
        refreshGeneratedLinks();
        previewRenderer.render(bus.config, bus.runtime);
      });
    };
    bindPartToggle('chkPartCardBg', 'showCardBg');
    bindPartToggle('chkPartLabel', 'showLabel');
    bindPartToggle('chkPartLiveDot', 'showLiveDot');
    bindPartToggle('chkPartDecor', 'showDecorations');
    bindPartToggle('chkShowProgress', 'showProgress');
    bindPartToggle('chkPartDigits', 'showDigits');
    bindPartToggle('chkPartSeconds', 'clockShowSeconds', 'chkClockSeconds');
    bindPartToggle('chkPartDate', 'clockShowDate', 'chkClockDate');
    bindPartToggle('chkPartZone', 'showZoneBadge');
    bindPartToggle('chkPartAmPm', 'showAmPm');
    bindPartToggle('chkPartEndText', 'showEndText');

    $('btnPartsShowAll').addEventListener('click', () => {
      bus.updateConfig({
        showCardBg: true,
        showLabel: true,
        showLiveDot: true,
        showDecorations: true,
        showProgress: true,
        showDigits: true,
        clockShowSeconds: true,
        clockShowDate: true,
        showZoneBadge: true,
        showAmPm: true,
        showEndText: true
      });
      syncFormFromConfig();
      previewRenderer.render(bus.config, bus.runtime);
      showToast('All template parts visible!');
    });

    $('btnPartsMinimal').addEventListener('click', () => {
      bus.updateConfig({
        showCardBg: false,
        showLabel: false,
        showLiveDot: false,
        showDecorations: false,
        showProgress: false,
        showDigits: true,
        clockShowSeconds: true,
        clockShowDate: false,
        showZoneBadge: false,
        showAmPm: false,
        showEndText: true
      });
      syncFormFromConfig();
      previewRenderer.render(bus.config, bus.runtime);
      showToast('Digits-only minimal mode enabled!');
    });

    $('chkPulseLow').addEventListener('change', (e) => {
      bus.updateConfig({ pulseWhenLow: e.target.checked });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });
    $('chkAutoRestartObs').addEventListener('change', (e) => {
      bus.updateConfig({ autoRestartOnObsVisible: e.target.checked });
      refreshGeneratedLinks();
    });
    $('chkShowTenths').addEventListener('change', (e) => {
      bus.updateConfig({ showTenthsUnder10s: e.target.checked });
      refreshGeneratedLinks();
      previewRenderer.render(bus.config, bus.runtime);
    });

    $('inpChannelId').addEventListener('change', (e) => {
      const val = e.target.value.trim() || window.StateSync.randomChannelId();
      bus.updateConfig({ channelId: val });
      syncFormFromConfig();
    });
    $('btnNewChannel').addEventListener('click', () => {
      bus.updateConfig({ channelId: window.StateSync.randomChannelId() });
      syncFormFromConfig();
      showToast('Generated new sync channel ID');
    });

    $('btnClearLog').addEventListener('click', () => {
      $('eventLog').innerHTML = '';
    });
  }

  // OBS WebSocket event hooks
  obs.on('status', (st) => {
    const chip = $('obsStatusChip');
    lastObsState = st.state;
    if (st.state === 'connected') {
      chip.className = 'status-chip connected';
      updateObsBadgeText();
      logEvent(`Connected to OBS WebSocket (${obs.url})`, 'ok');
      loadObsInventory();
    } else if (st.state === 'connecting') {
      chip.className = 'status-chip connecting';
      updateObsBadgeText();
    } else if (st.state === 'error') {
      chip.className = 'status-chip error';
      updateObsBadgeText();
      logEvent(`OBS WebSocket error: ${st.reason}`, 'err');
    } else {
      chip.className = 'status-chip';
      updateObsBadgeText();
      if (st.wasIdentified || st.code === 4009) {
        logEvent(`OBS WebSocket: ${st.reason}`, st.code === 4009 ? 'err' : 'warn');
      }
    }
  });

  // Incoming Advanced Scene Switcher Macro Commands -> Control Timer
  obs.on('advss', (data) => {
    if (!bus.config.advssListenIncoming) return;
    const raw =
      typeof data?.eventData === 'string'
        ? data.eventData
        : data?.eventData?.message || data?.message || '';
    const cmd = String(raw).trim().toLowerCase();
    if (!cmd) return;

    logEvent(`Received from Adv. Scene Switcher <- "${raw}"`, 'ok');

    if (cmd === 'start' || cmd === 'play' || cmd === 'resume') {
      if (bus.runtime.status !== 'running') startOrPauseTimer();
    } else if (cmd === 'pause') {
      if (bus.runtime.status === 'running') startOrPauseTimer();
    } else if (cmd === 'toggle') {
      startOrPauseTimer();
    } else if (cmd === 'reset') {
      resetTimer(false);
    } else if (cmd === 'restart') {
      resetTimer(true);
    } else if (cmd === 'stop_alarm' || cmd === 'mute') {
      alarm.stop(true);
      bus.sendCommand('stop_alarm');
      bus.updateRuntime({ alarmPlaying: false });
      updateTransportButtons();
    } else if (cmd === 'fade' || cmd === 'trigger_fade' || cmd === 'hide_fade') {
      bus.updateRuntime({ fadedOut: true });
      previewRenderer.render(bus.config, bus.runtime);
    } else if (cmd === 'unfade' || cmd === 'show') {
      bus.updateRuntime({ fadedOut: false });
      previewRenderer.render(bus.config, bus.runtime);
    } else if (cmd === 'mode:clock' || cmd === 'clock') {
      bus.updateConfig({ widgetMode: 'clock' });
      syncFormFromConfig();
    } else if (cmd === 'mode:timer' || cmd === 'timer') {
      bus.updateConfig({ widgetMode: 'timer' });
      syncFormFromConfig();
    } else if (cmd.startsWith('set:')) {
      const sec = window.StateSync.parseDurationInput(cmd.slice(4));
      if (sec > 0) setNewBaseDuration(sec);
    } else if (cmd.startsWith('add:') || cmd.startsWith('+')) {
      const sec = parseInt(cmd.replace(/^add:|^\+/, ''), 10);
      if (Number.isFinite(sec)) nudgeTimerSeconds(sec);
    }
  });

  let isPushingAudio = false;
  let overlayHasLatestAudio = false;
  async function pushCustomAudioToOverlay(recordOrNull) {
    if (isPushingAudio) return;
    const rec = recordOrNull || (await window.AudioModule.loadCustomAudioRecord());
    if (!rec || !rec.dataUrl) return;
    isPushingAudio = true;
    try {
      const syncId = `sync_${Date.now()}`;
      const CHUNK_SIZE = 45000;
      const total = Math.ceil(rec.dataUrl.length / CHUNK_SIZE);
      logEvent(`Syncing full audio "${rec.name}" (${total} chunks) to OBS Overlay...`, 'info');
      await bus.sendCommand('sync_audio_start', {
        syncId,
        name: rec.name || 'custom-alarm',
        durationSec: rec.durationSec || 0,
        expectedLength: rec.dataUrl.length,
        updatedAt: rec.updatedAt || Date.now(),
        total
      });
      for (let i = 0; i < total; i++) {
        const chunk = rec.dataUrl.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE);
        await bus.sendCommand('sync_audio_chunk', { syncId, index: i, chunk });
        if (total > 4 && i % 5 === 0) {
          const pct = Math.round(((i + 1) / total) * 100);
          $('lblUploadedAudioName').textContent = `Syncing "${rec.name}" to OBS... ${pct}%`;
        }
      }
      const durLabel = rec.durationSec ? ` (${rec.durationSec.toFixed(1)}s)` : '';
      $('lblUploadedAudioName').textContent = `Loaded: ${rec.name}${durLabel} — Click to replace`;
    } finally {
      isPushingAudio = false;
    }
  }

  // SyncBus peer hooks
  bus.on('peer_active', async (info) => {
    if (info.role === 'overlay') {
      const wasActive = isOverlayPeerActive();
      overlayPeerLastSeen = Date.now();
      updatePeerBadge();
      if (!wasActive) {
        logEvent('OBS Browser Source overlay connected & synced!', 'ok');
        if (bus.config.alarmPreset === 'custom_file') {
          pushCustomAudioToOverlay(null);
        }
      } else if (info.hasCustomAudio === false && bus.config.alarmPreset === 'custom_file') {
        pushCustomAudioToOverlay(null);
      }
    }
  });

  bus.on('command', (cmd) => {
    if (cmd.action === 'overlay_alarm_finished') {
      bus.updateRuntime({ alarmPlaying: false }, true);
      updateTransportButtons();
      previewRenderer.render(bus.config, bus.runtime);
      logEvent('OBS Overlay finished playing alarm.', 'info');
      if (bus.config.triggerTiming === 'after_alarm') {
        triggerFadeSequence(cmd.runId || bus.runtime.runId || 'synced_run');
      }
    } else if (cmd.action === 'overlay_audio_synced') {
      overlayHasLatestAudio = true;
      const durTxt = cmd.durationSec ? ` (${Number(cmd.durationSec).toFixed(1)}s)` : '';
      logEvent(`Full custom audio "${cmd.name}"${durTxt} synced to OBS Browser Source!`, 'ok');
    }
  });

  bus.on('runtime', () => {
    updateTransportButtons();
    previewRenderer.render(bus.config, bus.runtime);
  });

  // Heartbeat to keep Overlay informed that Control Studio is driving
  setInterval(() => {
    bus.sendPacket('presence_ping', {});
    updatePeerBadge();
  }, 3000);

  let lastWarnRunId = null;
  let lastTickSecond = -1;

  // 60fps smooth render loop (Countdown, Target Time, Stopwatch, & Live Digital Clock)
  function tick() {
    if (bus.config.widgetMode === 'stopwatch') {
      if (bus.runtime.swStatus === 'running' && bus.runtime.swStartEpochMs) {
        const elapsed = Math.max(0, Date.now() - bus.runtime.swStartEpochMs);
        bus.runtime.elapsedMs = elapsed;
        const goalMs = (Number(bus.config.stopwatchGoalSec) || 0) * 1000;
        if (goalMs > 0 && elapsed >= goalMs && handledEndRunId !== bus.runtime.runId) {
          handleCountdownFinished();
        }
        previewRenderer.render(bus.config, bus.runtime);
      }
    } else if (bus.runtime.status === 'running' && bus.runtime.targetEndEpochMs) {
      const rem = Math.max(0, bus.runtime.targetEndEpochMs - Date.now());
      bus.runtime.remainingMs = rem;
      const secLeft = Math.ceil(rem / 1000);

      // Soft countdown ticks in last N seconds
      const tickLim = Number(bus.config.tickWarningSec) || 0;
      if (tickLim > 0 && secLeft > 0 && secLeft <= tickLim && secLeft !== lastTickSecond) {
        lastTickSecond = secLeft;
        if (shouldPlayAudioInControl()) {
          window.AudioModule.playSoftTick(bus.config.alarmVolume ?? 0.8);
        }
        bus.sendCommand('play_tick');
      }

      // Pre-end Advanced Scene Switcher warning trigger
      const warnSec = Number(bus.config.advssWarningSec) || 0;
      const warnMsg = bus.config.advssMsgOnWarning;
      if (
        warnMsg &&
        warnSec > 0 &&
        secLeft > 0 &&
        secLeft <= warnSec &&
        lastWarnRunId !== bus.runtime.runId
      ) {
        lastWarnRunId = bus.runtime.runId;
        if (obs.identified && bus.config.advssEnabled) {
          obs
            .sendAdvancedSceneSwitcherMessage(warnMsg)
            .then(() => logEvent(`Sent AdvSS warning cue -> "${warnMsg}" (${secLeft}s left)`, 'warn'))
            .catch(() => {});
        }
      }

      if (rem <= 0) {
        handleCountdownFinished();
      } else {
        previewRenderer.render(bus.config, bus.runtime);
      }
    } else if (bus.config.widgetMode === 'clock') {
      previewRenderer.render(bus.config, bus.runtime);
    }
    requestAnimationFrame(tick);
  }

  // Initialize Studio
  initAlarmSelect();
  renderPalettePicker();
  syncFormFromConfig();
  bindEvents();
  updateTransportButtons();
  applyResponsiveDockLayout();
  logEvent('PulseFade Studio ready. Copy the OBS Link above into an OBS Browser Source!', 'info');

  if (bus.config.obsEnabled) {
    obs.connect(bus.config.obsUrl, bus.config.obsPassword, true);
  }
  requestAnimationFrame(tick);
})();
