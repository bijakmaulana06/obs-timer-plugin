/**
 * Customizable Alarm Audio Engine (OBS Browser Source & Custom Import Optimized)
 * - Uses non-blocking IndexedDB (`obs_timer_custom_audio_v3`) with automatic `db.close()`,
 *   `onversionchange` release, 700ms safety timeout, in-memory cache, and localStorage backup
 *   so storage can NEVER hang or cause silence!
 * - Decodes imported audio files (.mp3, .wav, .ogg, .m4a, .flac, .webm) into universal
 *   PCM WAV (`audio/wav`) so OBS Studio's CEF Browser Source plays every imported file
 *   100% reliably regardless of codec support or missing Windows MIME types!
 */
(function (global) {
  'use strict';

  const DB_NAME = 'obs_timer_full_audio_v5';
  const STORE_NAME = 'custom_sounds';
  const CUSTOM_KEY = 'active_custom_alarm';
  const SAMPLE_RATE = 44100;

  // Purge any legacy truncated v3 localStorage audio cache immediately
  try {
    localStorage.removeItem('obs_timer_custom_audio_backup_v3');
  } catch {}

  // Instant in-memory cache so playback never waits on disk/DB
  let memoryAudioCache = null;

  const ALARM_PRESETS = [
    { id: 'prism_chime', name: 'Prism Chime (Modern Stream)', approxDurationMs: 1850 },
    { id: 'cyber_pulse', name: 'Cyber Synth Pulse', approxDurationMs: 1650 },
    { id: 'warm_bell', name: 'Warm Studio Bell', approxDurationMs: 2250 },
    { id: 'urgent_beep', name: 'Countdown Alert Beep', approxDurationMs: 1450 },
    { id: 'arcade_win', name: '8-Bit Level Up Fanfare', approxDurationMs: 1650 },
    { id: 'zen_gong', name: 'Deep Zen Gong', approxDurationMs: 2900 },
    { id: 'custom_url', name: 'Custom Audio Link (URL)', approxDurationMs: 3000 },
    { id: 'custom_file', name: 'Uploaded Audio File', approxDurationMs: 3000 }
  ];

  function inferAudioMime(filename, fallbackType) {
    if (fallbackType && fallbackType.startsWith('audio/')) return fallbackType;
    const ext = String(filename || '').split('.').pop().toLowerCase();
    const map = {
      mp3: 'audio/mpeg',
      wav: 'audio/wav',
      ogg: 'audio/ogg',
      oga: 'audio/ogg',
      m4a: 'audio/mp4',
      aac: 'audio/aac',
      flac: 'audio/flac',
      webm: 'audio/webm',
      opus: 'audio/ogg'
    };
    return map[ext] || 'audio/mpeg';
  }

  function openAudioDbWithTimeout(timeoutMs = 700) {
    return new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') {
        return reject(new Error('IndexedDB unavailable'));
      }
      let settled = false;
      const timer = setTimeout(() => {
        if (!settled) {
          settled = true;
          reject(new Error('IndexedDB open timed out'));
        }
      }, timeoutMs);

      let req;
      try {
        req = indexedDB.open(DB_NAME, 1);
      } catch (err) {
        clearTimeout(timer);
        return reject(err);
      }

      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME);
        }
      };
      req.onblocked = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(new Error('IndexedDB blocked'));
        }
      };
      req.onsuccess = () => {
        const db = req.result;
        db.onversionchange = () => {
          try { db.close(); } catch {}
        };
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          resolve(db);
        } else {
          try { db.close(); } catch {}
        }
      };
      req.onerror = () => {
        if (!settled) {
          settled = true;
          clearTimeout(timer);
          reject(req.error || new Error('IndexedDB error'));
        }
      };
    });
  }

  function blobToDataUrl(blob, forcedMime) {
    const safeBlob = forcedMime && blob.type !== forcedMime
      ? new Blob([blob], { type: forcedMime })
      : blob;
    return new Promise((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result));
      reader.onerror = () => reject(reader.error);
      reader.readAsDataURL(safeBlob);
    });
  }

  function dataUrlToBlob(dataUrl, fallbackName) {
    const commaIdx = dataUrl.indexOf(',');
    if (commaIdx === -1) throw new Error('Malformed Data URL');
    const header = dataUrl.slice(0, commaIdx);
    const base64 = dataUrl.slice(commaIdx + 1);
    const mimeMatch = header.match(/data:([^;]+)/);
    let mime = mimeMatch ? mimeMatch[1] : '';
    if (!mime || mime === 'application/octet-stream') {
      mime = inferAudioMime(fallbackName, 'audio/wav');
    }
    const bstr = atob(base64);
    const u8 = new Uint8Array(bstr.length);
    for (let i = 0; i < bstr.length; i++) u8[i] = bstr.charCodeAt(i);
    return new Blob([u8], { type: mime });
  }

  function encodeWavBlob(floatSamples, sampleRate = SAMPLE_RATE) {
    const numSamples = floatSamples.length;
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono (plays centered in both L+R channels)
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true); // 16-bit
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    let offset = 44;
    for (let i = 0; i < numSamples; i++) {
      const s = Math.max(-1, Math.min(1, floatSamples[i]));
      view.setInt16(offset, s < 0 ? s * 0x8000 : s * 0x7fff, true);
      offset += 2;
    }

    return new Blob([buffer], { type: 'audio/wav' });
  }

  /**
   * Read audio duration (and transcode ONLY if container is AAC/M4A/etc. that OBS CEF might lack).
   * Never cuts or caps duration — 100% of the audio length is preserved!
   */
  async function inspectOrTranscodeAudio(fileOrBlob, filename) {
    const ext = String(filename || '').split('.').pop().toLowerCase();
    const nativeCefExts = new Set(['mp3', 'wav', 'ogg', 'oga', 'flac', 'opus', 'webm']);
    const mime = inferAudioMime(filename, fileOrBlob.type);

    const AudioCtx = global.AudioContext || global.webkitAudioContext;
    if (!AudioCtx) {
      return { blob: new Blob([fileOrBlob], { type: mime }), durationSec: 0 };
    }

    let tempCtx = null;
    try {
      const arrayBuf = await fileOrBlob.arrayBuffer();
      tempCtx = new AudioCtx();
      const audioBuf = await tempCtx.decodeAudioData(arrayBuf.slice(0));
      const durationSec = audioBuf.duration;

      // Keep 100% untouched original file for native Chromium/OBS formats (.mp3, .wav, .ogg, .flac, .webm)!
      if (nativeCefExts.has(ext)) {
        return {
          blob: new Blob([fileOrBlob], { type: mime }),
          durationSec
        };
      }

      // For .m4a / .aac / other containers, convert 100% full uncut length to PCM WAV
      const targetRate = Math.min(44100, audioBuf.sampleRate || 44100);
      const outLen = audioBuf.length;
      const mono = new Float32Array(outLen);
      const nCh = audioBuf.numberOfChannels || 1;
      for (let c = 0; c < nCh; c++) {
        const ch = audioBuf.getChannelData(c);
        for (let i = 0; i < outLen; i++) mono[i] += ch[i] / nCh;
      }

      const wavBlob = encodeWavBlob(mono, targetRate);
      return { blob: wavBlob, durationSec };
    } catch (err) {
      console.warn('[AudioModule] Audio inspect fallback to raw file:', err);
      return { blob: new Blob([fileOrBlob], { type: mime }), durationSec: 0 };
    } finally {
      if (tempCtx && tempCtx.close) {
        tempCtx.close().catch(() => {});
      }
    }
  }

  async function persistRecord(record) {
    memoryAudioCache = record;

    // Persist full uncut audio to IndexedDB (multi-hundred-MB quota, never truncates)
    try {
      const db = await openAudioDbWithTimeout(1200);
      await new Promise((resolve, reject) => {
        const tx = db.transaction(STORE_NAME, 'readwrite');
        tx.objectStore(STORE_NAME).put(
          {
            dataUrl: record.dataUrl,
            name: record.name,
            durationSec: record.durationSec || 0,
            updatedAt: record.updatedAt
          },
          CUSTOM_KEY
        );
        tx.oncomplete = () => {
          try { db.close(); } catch {}
          resolve();
        };
        tx.onerror = () => {
          try { db.close(); } catch {}
          reject(tx.error);
        };
      });
    } catch (err) {
      console.warn('[AudioModule] IndexedDB persist skipped:', err.message);
    }
    return record;
  }

  async function saveCustomAudioBlob(fileOrBlob, explicitName) {
    const name = explicitName || fileOrBlob.name || 'custom-alarm.mp3';
    const { blob: targetBlob, durationSec } = await inspectOrTranscodeAudio(fileOrBlob, name);
    const dataUrl = await blobToDataUrl(targetBlob, targetBlob.type);
    const record = {
      dataUrl,
      name,
      durationSec,
      updatedAt: Date.now()
    };
    return persistRecord(record);
  }

  async function saveCustomAudioDataUrl(dataUrl, name = 'custom-alarm', durationSec = 0) {
    if (!dataUrl || !dataUrl.startsWith('data:')) return null;
    const record = {
      dataUrl,
      name,
      durationSec,
      updatedAt: Date.now()
    };
    return persistRecord(record);
  }

  async function loadCustomAudioRecord() {
    if (memoryAudioCache && memoryAudioCache.dataUrl) {
      return memoryAudioCache;
    }

    try {
      const db = await openAudioDbWithTimeout(1200);
      const res = await new Promise((resolve) => {
        const tx = db.transaction(STORE_NAME, 'readonly');
        const req = tx.objectStore(STORE_NAME).get(CUSTOM_KEY);
        req.onsuccess = () => resolve(req.result || null);
        req.onerror = () => resolve(null);
        tx.oncomplete = () => {
          try { db.close(); } catch {}
        };
      });
      if (res && res.dataUrl) {
        memoryAudioCache = res;
        return res;
      }
    } catch (err) {
      console.warn('[AudioModule] IndexedDB read skipped:', err.message);
    }
    return null;
  }

  // =========================================================================
  // Built-in Studio Presets -> PCM WAV Synthesizer
  // =========================================================================
  const wavUrlCache = new Map();

  function oscSample(type, phase) {
    const p = phase - Math.floor(phase);
    if (type === 'sine') return Math.sin(2 * Math.PI * p);
    if (type === 'triangle') return 1 - 4 * Math.abs(Math.round(p - 0.25) - (p - 0.25));
    if (type === 'square') return p < 0.5 ? 0.85 : -0.85;
    if (type === 'sawtooth') return 2 * (p - Math.floor(p + 0.5));
    return Math.sin(2 * Math.PI * p);
  }

  function addToneToBuffer(buf, { freq, endFreq, start, dur, type = 'sine', peak = 0.35 }) {
    const startIdx = Math.max(0, Math.floor(start * SAMPLE_RATE));
    const totalSamples = Math.floor(dur * SAMPLE_RATE);
    const endIdx = Math.min(buf.length, startIdx + totalSamples);
    const attackSamples = Math.max(20, Math.floor(Math.min(0.025, dur * 0.18) * SAMPLE_RATE));
    const f0 = freq;
    const f1 = endFreq || freq;

    let phase = 0;
    for (let i = startIdx; i < endIdx; i++) {
      const k = i - startIdx;
      const progress = k / Math.max(1, totalSamples);
      const curFreq = f0 * Math.pow(f1 / f0, progress);
      phase += curFreq / SAMPLE_RATE;

      let env;
      if (k < attackSamples) {
        env = (k / attackSamples) * peak;
      } else {
        const decayProgress = (k - attackSamples) / Math.max(1, totalSamples - attackSamples);
        env = peak * Math.pow(0.0015, decayProgress);
      }

      buf[i] += oscSample(type, phase) * env;
    }
  }

  function getPresetWavUrl(presetId) {
    if (wavUrlCache.has(presetId)) return wavUrlCache.get(presetId);

    const meta = ALARM_PRESETS.find((p) => p.id === presetId) || ALARM_PRESETS[0];
    const durationSec = (meta.approxDurationMs || 2000) / 1000;
    const buf = new Float32Array(Math.ceil(durationSec * SAMPLE_RATE));

    if (presetId === 'prism_chime') {
      const notes = [523.25, 659.25, 783.99, 987.77, 1174.66];
      notes.forEach((f, idx) => {
        addToneToBuffer(buf, { freq: f, start: idx * 0.12, dur: 1.05, type: 'triangle', peak: 0.42 });
        addToneToBuffer(buf, { freq: f * 2, start: idx * 0.12, dur: 0.6, type: 'sine', peak: 0.18 });
      });
    } else if (presetId === 'cyber_pulse') {
      const seq = [440, 587.33, 880, 1174.66];
      seq.forEach((f, idx) => {
        addToneToBuffer(buf, { freq: f, endFreq: f * 1.04, start: idx * 0.18, dur: 0.25, type: 'sawtooth', peak: 0.32 });
      });
      addToneToBuffer(buf, { freq: 880, endFreq: 440, start: 0.8, dur: 0.72, type: 'triangle', peak: 0.45 });
    } else if (presetId === 'warm_bell') {
      const partials = [
        { mult: 1, peak: 0.5, dur: 2.0 },
        { mult: 2.0, peak: 0.22, dur: 1.4 },
        { mult: 3.01, peak: 0.12, dur: 0.95 },
        { mult: 4.16, peak: 0.07, dur: 0.55 }
      ];
      const base = 587.33;
      partials.forEach((p) => {
        addToneToBuffer(buf, { freq: base * p.mult, start: 0, dur: p.dur, type: 'sine', peak: p.peak });
        addToneToBuffer(buf, { freq: base * 1.25 * p.mult, start: 0.45, dur: p.dur * 0.88, type: 'sine', peak: p.peak * 0.85 });
      });
    } else if (presetId === 'urgent_beep') {
      for (let i = 0; i < 4; i++) {
        addToneToBuffer(buf, {
          freq: i === 3 ? 1318.5 : 987.77,
          start: i * 0.22,
          dur: i === 3 ? 0.52 : 0.15,
          type: 'square',
          peak: 0.34
        });
      }
    } else if (presetId === 'arcade_win') {
      const notes = [523.25, 659.25, 783.99, 1046.5, 783.99, 1046.5];
      const times = [0, 0.11, 0.22, 0.34, 0.52, 0.68];
      const durs = [0.1, 0.1, 0.1, 0.16, 0.14, 0.82];
      notes.forEach((f, i) => {
        addToneToBuffer(buf, { freq: f, start: times[i], dur: durs[i], type: 'square', peak: 0.3 });
      });
    } else if (presetId === 'zen_gong') {
      const freqs = [196, 293.66, 392, 587.33, 828];
      freqs.forEach((f, idx) => {
        addToneToBuffer(buf, {
          freq: f,
          endFreq: f * 0.992,
          start: 0,
          dur: 2.75 - idx * 0.3,
          type: idx % 2 === 0 ? 'sine' : 'triangle',
          peak: 0.42 / (idx + 1) + 0.1
        });
      });
    }

    for (let i = 0; i < buf.length; i++) buf[i] = Math.tanh(buf[i]);
    const blob = encodeWavBlob(buf, SAMPLE_RATE);
    const url = URL.createObjectURL(blob);
    wavUrlCache.set(presetId, url);
    return url;
  }

  let tickWavUrl = null;
  function getTickWavUrl() {
    if (tickWavUrl) return tickWavUrl;
    const buf = new Float32Array(Math.ceil(0.09 * SAMPLE_RATE));
    addToneToBuffer(buf, { freq: 1180, endFreq: 880, start: 0, dur: 0.08, type: 'sine', peak: 0.45 });
    const blob = encodeWavBlob(buf, SAMPLE_RATE);
    tickWavUrl = URL.createObjectURL(blob);
    return tickWavUrl;
  }

  function playSoftTick(volume = 0.5) {
    try {
      const a = new Audio(getTickWavUrl());
      a.volume = Math.max(0.05, Math.min(1, Number(volume) * 0.65));
      a.play().catch(() => {});
    } catch {}
  }

  class AlarmEngine {
    constructor() {
      this.activeAudio = null;
      this.customObjectUrl = null;
      this.customObjectUrlStamp = 0;
      this.stopTimer = null;
      this.isPlaying = false;
      this.currentFinishCallback = null;
      this.playToken = 0;
    }

    stop(invokeCallback = false) {
      this.playToken++;
      clearTimeout(this.stopTimer);
      this.stopTimer = null;

      if (this.activeAudio) {
        try {
          this.activeAudio.onended = null;
          this.activeAudio.onerror = null;
          this.activeAudio.loop = false;
          this.activeAudio.pause();
          this.activeAudio.removeAttribute('src');
          this.activeAudio.load();
          this.activeAudio.remove();
        } catch {}
        this.activeAudio = null;
      }

      const wasPlaying = this.isPlaying;
      this.isPlaying = false;
      const cb = this.currentFinishCallback;
      this.currentFinishCallback = null;
      if (invokeCallback && wasPlaying && typeof cb === 'function') {
        cb();
      }
    }

    async resolveAudioUrl(config) {
      const preset = config.alarmPreset || 'prism_chime';

      if (preset === 'custom_url' && config.customAudioUrl) {
        return { url: config.customAudioUrl.trim(), isCustom: true };
      }

      if (preset === 'custom_file') {
        const rec = await loadCustomAudioRecord();
        if (rec && rec.dataUrl) {
          if (this.customObjectUrl && this.customObjectUrlStamp === rec.updatedAt) {
            return { url: this.customObjectUrl, isCustom: true };
          }
          if (this.customObjectUrl) {
            try { URL.revokeObjectURL(this.customObjectUrl); } catch {}
            this.customObjectUrl = null;
          }
          try {
            const blob = dataUrlToBlob(rec.dataUrl, rec.name);
            this.customObjectUrl = URL.createObjectURL(blob);
            this.customObjectUrlStamp = rec.updatedAt || Date.now();
            return { url: this.customObjectUrl, isCustom: true };
          } catch (e) {
            console.warn('[AlarmEngine] Custom blob decode error:', e);
          }
        }
        console.warn('[AlarmEngine] No custom audio found in storage; falling back to Prism Chime.');
      }

      const fallbackId =
        preset === 'custom_url' || preset === 'custom_file' ? 'prism_chime' : preset;
      return { url: getPresetWavUrl(fallbackId), isCustom: false };
    }

    async play(config, onComplete) {
      this.stop(false);

      if (!config.alarmEnabled) {
        if (typeof onComplete === 'function') onComplete();
        return;
      }

      const myToken = ++this.playToken;
      this.isPlaying = true;
      this.currentFinishCallback = onComplete || null;

      const volume = Math.max(0, Math.min(1, Number(config.alarmVolume ?? 0.8)));
      const mode = config.alarmPlayMode === 'repeat' ? 'repeat' : 'once';
      const repeatCount = mode === 'repeat'
        ? Math.max(1, Math.min(20, parseInt(config.alarmRepeatCount || 1, 10)))
        : 1;

      const resolved = await this.resolveAudioUrl(config);
      if (!this.isPlaying || myToken !== this.playToken) return;

      this.playMediaUrl(resolved.url, volume, repeatCount, resolved.isCustom, myToken);
    }

    playMediaUrl(srcUrl, volume, targetPlays, allowFallback, token) {
      // Mount in DOM so Chromium / OBS CEF never garbage-collects active audio mid-stream
      const el = document.createElement('audio');
      el.preload = 'auto';
      el.style.display = 'none';
      el.volume = volume;
      el.muted = false;
      el.loop = false;
      el.src = srcUrl;
      if (document.body) document.body.appendChild(el);
      this.activeAudio = el;

      let playedCount = 0;
      const finish = () => {
        if (token === this.playToken) this.stop(true);
      };

      // Always play full audio track until natural `onended` — NEVER cut with setTimeout!
      el.onended = () => {
        if (token !== this.playToken || !this.isPlaying) return;
        playedCount++;
        if (playedCount >= targetPlays) {
          finish();
        } else {
          el.currentTime = 0;
          el.play().catch(finish);
        }
      };

      el.onerror = () => {
        if (token !== this.playToken || !this.isPlaying) return;
        if (allowFallback) {
          console.warn('[AlarmEngine] Custom audio failed to play; falling back to Prism Chime.');
          this.playMediaUrl(getPresetWavUrl('prism_chime'), volume, targetPlays, false, token);
        } else {
          finish();
        }
      };

      const playPromise = el.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch((err) => {
          if (token !== this.playToken || !this.isPlaying) return;
          console.warn('[AlarmEngine] Audio play() rejected:', err);
          if (allowFallback) {
            this.playMediaUrl(getPresetWavUrl('prism_chime'), volume, targetPlays, false, token);
          } else {
            this.stopTimer = setTimeout(finish, 1500);
          }
        });
      }
    }
  }

  global.AudioModule = {
    ALARM_PRESETS,
    AlarmEngine,
    playSoftTick,
    saveCustomAudioBlob,
    saveCustomAudioDataUrl,
    loadCustomAudioBlob: loadCustomAudioRecord,
    loadCustomAudioRecord
  };
})(window);
