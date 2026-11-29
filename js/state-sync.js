/**
 * State, URL Link Codec & Multi-Transport Sync Engine
 * Makes the hosted web app 100% link-ready for OBS Browser Source & Custom Docks.
 * Syncs across:
 *   1. Shareable URL Parameters / Base64URL Config (?cfg=... & human-readable query overrides)
 *   2. BroadcastChannel + localStorage (same-origin tabs & OBS Dock <-> OBS Browser Source)
 *   3. OBS WebSocket BroadcastCustomEvent (Chrome/Edge <-> OBS Browser Source live control)
 */
(function (global) {
  'use strict';

  const STORAGE_KEY_CONFIG = 'obs_timer_studio_config_v1';
  const STORAGE_KEY_RUNTIME = 'obs_timer_studio_runtime_v1';

  function randomChannelId() {
    const chars = 'abcdefghjkmnpqrstuvwxyz23456789';
    let out = 'st-';
    for (let i = 0; i < 6; i++) {
      out += chars[Math.floor(Math.random() * chars.length)];
    }
    return out;
  }

  const TEMPLATE_CATALOG = [
    { id: 'glass', name: 'Glass Studio', category: 'modern', desc: 'Frosted dark glass + top beam', preview: ['#6366f1', '#22d3ee'] },
    { id: 'flip', name: 'Split Tiles 3D', category: 'modern', desc: '3D mechanical flip-card tiles', preview: ['#3b82f6', '#38bdf8'] },
    { id: 'ring', name: 'Orbital Dial', category: 'modern', desc: '60-tick circular watch bezel', preview: ['#6366f1', '#22d3ee'] },
    { id: 'pill', name: 'Lower-Third', category: 'modern', desc: 'TV & esports horizontal pill', preview: ['#06b6d4', '#818cf8'] },
    { id: 'neon', name: 'Minimal Neon', category: 'gaming', desc: 'Floating dual-bloom neon glow', preview: ['#ec4899', '#22d3ee'] },
    { id: 'cyber', name: 'Cyberpunk HUD', category: 'gaming', desc: 'Tactical chamfered HUD + brackets', preview: ['#facc15', '#22d3ee'] },
    { id: 'esports', name: 'Esports Skew', category: 'gaming', desc: 'Slanted pro tournament banner', preview: ['#ef4444', '#f59e0b'] },
    { id: 'terminal', name: 'Hacker Terminal', category: 'gaming', desc: 'Linux console window + cursor', preview: ['#10b981', '#34d399'] },
    { id: 'retro', name: 'Retro 8-Bit', category: 'retro', desc: 'Pixel arcade frame + CRT glow', preview: ['#f59e0b', '#fb7185'] },
    { id: 'led', name: '7-Segment LED', category: 'retro', desc: 'Classic digital wall-clock LCD', preview: ['#ef4444', '#fb923c'] },
    { id: 'vapor', name: 'Synthwave 80s', category: 'retro', desc: 'Outrun sunset grid + chrome', preview: ['#f43f5e', '#c084fc'] },
    { id: 'brutal', name: 'Neo-Brutalist', category: 'retro', desc: 'Bold thick frame + hard shadow', preview: ['#facc15', '#a855f7'] },
    { id: 'cozy', name: 'Cozy Lo-Fi', category: 'clean', desc: 'Warm pastel cream frosted card', preview: ['#f97316', '#f43f5e'] },
    { id: 'editorial', name: 'Luxury Serif', category: 'clean', desc: 'Refined editorial hairline frame', preview: ['#eab308', '#fde68a'] },
    { id: 'cinema', name: 'Cinema Bold', category: 'clean', desc: 'Stark oversized display type', preview: ['#ffffff', '#6366f1'] },
    { id: 'compact', name: 'Ultra-Minimal', category: 'clean', desc: 'Whisper-clean corner HUD strip', preview: ['#94a3b8', '#22d3ee'] }
  ];

  const COLOR_PALETTES = [
    { name: 'Indigo Cyan', accent: '#6366f1', secondary: '#22d3ee', text: '#f8fafc' },
    { name: 'Cyber Pink', accent: '#ec4899', secondary: '#22d3ee', text: '#ffffff' },
    { name: 'Esports Gold', accent: '#f59e0b', secondary: '#ef4444', text: '#fefce8' },
    { name: 'Matrix Green', accent: '#10b981', secondary: '#34d399', text: '#ecfdf5' },
    { name: 'Crimson LED', accent: '#ef4444', secondary: '#fb7185', text: '#fff1f2' },
    { name: 'Cozy Warm', accent: '#f97316', secondary: '#fb7185', text: '#1e293b' },
    { name: 'Monochrome', accent: '#e2e8f0', secondary: '#94a3b8', text: '#ffffff' }
  ];

  const DEFAULT_CONFIG = {
    channelId: '',
    // Widget Mode: 'timer' | 'clock' | 'target' | 'stopwatch'
    widgetMode: 'timer',

    // Target Time Mode ("Count down to HH:MM") & Stopwatch Mode
    targetClockTime: '20:00',
    stopwatchGoalSec: 0, // 0 = no alarm goal

    // Digital Clock settings
    clockUse24Hour: true,
    clockShowSeconds: true,
    clockShowDate: true,
    clockDateLocale: 'id-ID', // 'id-ID' | 'en-US'
    clockBlinkColon: true,
    clockZoneLabel: 'AUTO', // 'AUTO' (WIB/WITA/WIT/UTC) or custom badge or ''
    clockTitleText: 'ON AIR',

    // Timer settings
    durationSec: 300, // 5:00 default
    titleText: 'STARTING SOON',
    endText: 'WE ARE LIVE',
    showHours: false,
    showTenthsUnder10s: false,
    autoStartOnLoad: false,
    autoRestartOnObsVisible: true,

    // Visual / Overlay design (16 templates + Deep Customizer)
    theme: 'glass',
    fontFamily: 'default', // 'default' | 'JetBrains Mono' | 'Orbitron' | 'Outfit' | 'Chakra Petch' | 'Space Grotesk' | 'Press Start 2P' | 'Playfair Display' | 'Quicksand'
    accentColor: '#6366f1',
    secondaryColor: '#22d3ee',
    textColor: '#f8fafc',
    cardOpacity: 0.78,
    scale: 1.0,
    borderRadius: -1, // -1 = template default, 0..44 px override
    glowIntensity: 100, // 0..200%
    backdropBlur: 18, // 0..32 px
    letterSpacing: 0, // -4..12 px
    textOutline: false,
    positionAnchor: 'center', // 'center' | 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right'
    positionPadding: 32, // px
    customCss: '',
    pulseWhenLow: true,
    lowThresholdSec: 15,

    // Warning Cue / Countdown Ticks before 00:00
    tickWarningSec: 0, // 0 = off, 5 / 10 = soft tick sound in last N seconds
    advssWarningSec: 60,
    advssMsgOnWarning: '', // e.g. 'timer_warning_1m'

    // Granular Template Part Visibility (Every single part can be shown or hidden!)
    showCardBg: true,
    showLabel: true,
    showLiveDot: true,
    showDecorations: true,
    showProgress: true,
    showDigits: true,
    showZoneBadge: true,
    showAmPm: true,
    showEndText: true,

    // Customizable Alarm
    alarmEnabled: true,
    alarmPreset: 'prism_chime', // 'prism_chime' | 'cyber_pulse' | 'warm_bell' | 'urgent_beep' | 'arcade_win' | 'zen_gong' | 'custom_url' | 'custom_file'
    customAudioUrl: '',
    customAudioName: '',
    alarmVolume: 0.8,
    alarmPlayMode: 'once', // 'once' (full audio until end) | 'repeat' | 'duration'
    alarmRepeatCount: 1,
    alarmDurationSec: 10,
    audioOutputTarget: 'overlay_preferred', // 'overlay_only' | 'control_only' | 'both' | 'overlay_preferred'

    // Fade / Hide & OBS Collaboration Timing
    triggerTiming: 'after_alarm', // 'on_end' (00:00 immediately) | 'after_alarm' (when alarm finishes)
    extraDelayMs: 300,

    // Visual Overlay Fade inside Browser Source
    overlayEndEffect: 'fade_out_timer', // 'none' | 'fade_out_timer' | 'fade_to_black_veil' | 'unveil_from_black'
    overlayFadeDurationMs: 1200,

    // OBS WebSocket Connection
    obsEnabled: true,
    obsUrl: 'ws://127.0.0.1:4455',
    obsPassword: '',

    // Advanced Scene Switcher Collaboration
    advssEnabled: true,
    advssMsgOnStart: 'timer_started',
    advssMsgOnEnd: 'timer_ended',
    advssMsgAfterAlarm: 'timer_fade_now',
    advssMsgOnReset: 'timer_reset',
    advssListenIncoming: true,

    // Direct OBS WebSocket Fade / Hide Actions (optional alongside AdvSS)
    obsDirectSourceAction: 'none', // 'none' | 'hide' | 'show' | 'toggle'
    obsTargetScene: '',
    obsTargetSource: '',
    obsDirectSceneSwitch: false,
    obsSwitchToScene: '',
    obsTransitionName: 'Fade',
    obsTransitionDurationMs: 800,
    obsFilterAction: 'none', // 'none' | 'enable' | 'disable' | 'toggle'
    obsFilterSource: '',
    obsFilterName: ''
  };

  const DEFAULT_RUNTIME = {
    status: 'idle', // 'idle' | 'running' | 'paused' | 'ended'
    remainingMs: 300 * 1000,
    totalMs: 300 * 1000,
    targetEndEpochMs: null,
    alarmPlaying: false,
    fadedOut: false,
    updatedAt: Date.now()
  };

  // UTF-8 safe Base64URL encode/decode for shareable hosted links
  function toBase64Url(obj) {
    const json = JSON.stringify(obj);
    const bytes = new TextEncoder().encode(json);
    let binary = '';
    for (let i = 0; i < bytes.length; i++) binary += String.fromCharCode(bytes[i]);
    return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  }

  function fromBase64Url(str) {
    try {
      const padded = str.replace(/-/g, '+').replace(/_/g, '/');
      const padLen = (4 - (padded.length % 4)) % 4;
      const binary = atob(padded + '='.repeat(padLen));
      const bytes = new Uint8Array(binary.length);
      for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
      return JSON.parse(new TextDecoder().decode(bytes));
    } catch (e) {
      console.warn('[StateSync] Invalid cfg parameter:', e);
      return null;
    }
  }

  /**
   * Compact diff encoding so generated OBS URLs stay short & clean!
   */
  function buildOverlayUrl(config, options = {}) {
    const {
      includePassword = true,
      autoStart = config.autoStartOnLoad,
      basePath = 'overlay.html'
    } = options;

    const base = new URL(basePath, global.location.href);
    base.search = '';
    base.hash = '';

    // Build minimal diff against DEFAULT_CONFIG to keep the URL sleek
    const compact = {};
    for (const [k, v] of Object.entries(config)) {
      if (k === 'obsPassword' && !includePassword) continue;
      if (k === 'autoStartOnLoad') continue;
      if (v !== DEFAULT_CONFIG[k] && v !== '' && v !== null && v !== undefined) {
        compact[k] = v;
      } else if (k === 'channelId' && v) {
        compact[k] = v;
      } else if (k === 'durationSec') {
        compact[k] = v;
      }
    }
    if (autoStart) compact.autoStartOnLoad = true;

    if (config.channelId) {
      base.searchParams.set('ch', config.channelId);
    }
    base.searchParams.set('v', '9');
    base.searchParams.set('cfg', toBase64Url(compact));
    return base.toString();
  }

  function buildDockUrl(config) {
    const base = new URL('index.html', global.location.href);
    base.search = '';
    base.hash = '';
    base.searchParams.set('dock', '1');
    if (config.channelId) base.searchParams.set('ch', config.channelId);
    const compact = {};
    for (const [k, v] of Object.entries(config)) {
      if (v !== DEFAULT_CONFIG[k]) compact[k] = v;
    }
    base.searchParams.set('cfg', toBase64Url(compact));
    return base.toString();
  }

  /**
   * Parse URL parameters: supports both `?cfg=<base64url>` AND friendly manual query params
   * like `?t=300&title=BRB&theme=neon&accent=22d3ee&autostart=1&advss=hide_fade`
   */
  function parseUrlOverrides() {
    const params = new URLSearchParams(global.location.search);
    let parsed = {};

    const cfgParam = params.get('cfg');
    if (cfgParam) {
      const decoded = fromBase64Url(cfgParam);
      if (decoded && typeof decoded === 'object') {
        parsed = { ...decoded };
      }
    }

    if (params.get('ch')) parsed.channelId = params.get('ch');
    if (['clock', 'timer', 'target', 'stopwatch'].includes(params.get('mode'))) {
      parsed.widgetMode = params.get('mode');
    }
    if (params.get('to')) parsed.targetClockTime = params.get('to');
    if (params.get('pos')) parsed.positionAnchor = params.get('pos');
    if (params.get('format') === '12') parsed.clockUse24Hour = false;
    if (params.get('format') === '24') parsed.clockUse24Hour = true;
    if (params.get('t') || params.get('duration')) {
      const raw = params.get('t') || params.get('duration');
      const sec = parseDurationInput(raw);
      if (sec > 0) parsed.durationSec = sec;
    }
    if (params.get('title') !== null) parsed.titleText = params.get('title');
    if (params.get('end') !== null) parsed.endText = params.get('end');
    if (params.get('theme')) parsed.theme = params.get('theme');
    if (params.get('accent')) {
      const c = params.get('accent');
      parsed.accentColor = c.startsWith('#') ? c : `#${c}`;
    }
    if (params.get('alarm')) parsed.alarmPreset = params.get('alarm');
    if (params.get('audioUrl')) {
      parsed.alarmPreset = 'custom_url';
      parsed.customAudioUrl = params.get('audioUrl');
    }
    if (params.get('autostart') === '1' || params.get('autostart') === 'true') {
      parsed.autoStartOnLoad = true;
    }
    if (params.get('ws')) parsed.obsUrl = params.get('ws');
    if (params.get('pw')) parsed.obsPassword = params.get('pw');
    if (params.get('advss')) parsed.advssMsgAfterAlarm = params.get('advss');

    return parsed;
  }

  function parseDurationInput(str) {
    if (typeof str === 'number') return Math.max(1, Math.round(str));
    const s = String(str || '').trim().toLowerCase();
    if (!s) return 0;
    // e.g. "5m30s", "10m", "90s"
    const hmMatch = s.match(/^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/);
    if (hmMatch && (hmMatch[1] || hmMatch[2] || hmMatch[3])) {
      const h = parseInt(hmMatch[1] || '0', 10);
      const m = parseInt(hmMatch[2] || '0', 10);
      const sec = parseInt(hmMatch[3] || '0', 10);
      return h * 3600 + m * 60 + sec;
    }
    // e.g. "05:00" or "01:05:00"
    if (s.includes(':')) {
      const parts = s.split(':').map((n) => parseInt(n, 10) || 0);
      if (parts.length === 3) return parts[0] * 3600 + parts[1] * 60 + parts[2];
      if (parts.length === 2) return parts[0] * 60 + parts[1];
    }
    const num = parseInt(s, 10);
    return Number.isFinite(num) && num > 0 ? num : 0;
  }

  function formatTime(ms, showHours = false, showTenths = false) {
    const clamped = Math.max(0, ms);
    const totalTenths = Math.ceil(clamped / 100);
    const totalSeconds = showTenths && clamped < 10000 && clamped > 0
      ? Math.floor(clamped / 1000)
      : Math.ceil(clamped / 1000);

    const hours = Math.floor(totalSeconds / 3600);
    const minutes = Math.floor((totalSeconds % 3600) / 60);
    const seconds = totalSeconds % 60;
    const tenths = Math.floor((clamped % 1000) / 100);

    const pad = (n) => String(n).padStart(2, '0');

    if (showTenths && clamped > 0 && clamped < 10000) {
      return `${pad(minutes)}:${pad(seconds)}.${tenths}`;
    }
    if (showHours || hours > 0) {
      return `${pad(hours)}:${pad(minutes)}:${pad(seconds)}`;
    }
    return `${pad(minutes)}:${pad(seconds)}`;
  }

  class SyncBus {
    constructor(role = 'control', obsClient = null) {
      this.role = role; // 'control' | 'overlay'
      this.obsClient = obsClient;
      this.senderId = `${role}_${Math.random().toString(36).slice(2, 9)}`;
      this.listeners = new Map();

      const savedConfig = this.readStorage(STORAGE_KEY_CONFIG) || {};
      const urlOverrides = parseUrlOverrides();

      this.config = {
        ...DEFAULT_CONFIG,
        ...savedConfig,
        ...urlOverrides
      };

      if (!this.config.channelId) {
        this.config.channelId = randomChannelId();
      }

      // Persist merged config if in control mode
      if (this.role === 'control') {
        this.writeStorage(STORAGE_KEY_CONFIG, this.config);
      }

      const savedRuntime = this.readStorage(STORAGE_KEY_RUNTIME);
      const hasExplicitUrlCfg = new URLSearchParams(global.location.search).has('cfg') ||
        new URLSearchParams(global.location.search).has('t');

      if (savedRuntime && (!hasExplicitUrlCfg || savedConfig.channelId === this.config.channelId)) {
        this.runtime = { ...DEFAULT_RUNTIME, ...savedRuntime };
      } else {
        this.runtime = {
          ...DEFAULT_RUNTIME,
          remainingMs: this.config.durationSec * 1000,
          totalMs: this.config.durationSec * 1000
        };
      }

      this.setupBroadcastChannel();
      this.setupStorageListener();
      if (this.obsClient) {
        this.attachObsClient(this.obsClient);
      }
    }

    readStorage(key) {
      try {
        const raw = localStorage.getItem(key);
        return raw ? JSON.parse(raw) : null;
      } catch {
        return null;
      }
    }

    writeStorage(key, val) {
      try {
        localStorage.setItem(key, JSON.stringify(val));
      } catch {}
    }

    setupBroadcastChannel() {
      if (this.bc) {
        try { this.bc.close(); } catch {}
      }
      if (typeof BroadcastChannel !== 'undefined') {
        this.bc = new BroadcastChannel(`obs_timer_sync_${this.config.channelId}`);
        this.bc.onmessage = (ev) => {
          if (ev.data && ev.data.senderId !== this.senderId) {
            this.handleIncomingPacket(ev.data);
          }
        };
      }
    }

    setupStorageListener() {
      global.addEventListener('storage', (ev) => {
        if (ev.key === STORAGE_KEY_CONFIG && ev.newValue) {
          try {
            const nextCfg = JSON.parse(ev.newValue);
            if (nextCfg.channelId === this.config.channelId) {
              this.config = { ...this.config, ...nextCfg };
              this.emit('config', this.config);
            }
          } catch {}
        }
        if (ev.key === STORAGE_KEY_RUNTIME && ev.newValue) {
          try {
            const nextRt = JSON.parse(ev.newValue);
            this.runtime = { ...this.runtime, ...nextRt };
            this.emit('runtime', this.runtime);
          } catch {}
        }
      });
    }

    attachObsClient(obsClient) {
      this.obsClient = obsClient;
      obsClient.on('customEvent', (data) => {
        if (
          data &&
          data._app === 'obs-timer-studio' &&
          data.channelId === this.config.channelId &&
          data.senderId !== this.senderId
        ) {
          this.handleIncomingPacket(data);
        }
      });

      obsClient.on('identified', () => {
        // Announce presence so active peers sync immediately
        this.sendPacket('hello_sync', {
          role: this.role,
          config: this.role === 'control' ? this.config : undefined,
          runtime: this.role === 'control' ? this.runtime : undefined
        });
      });
    }

    on(type, fn) {
      if (!this.listeners.has(type)) this.listeners.set(type, new Set());
      this.listeners.get(type).add(fn);
      return () => this.listeners.get(type)?.delete(fn);
    }

    emit(type, data) {
      const set = this.listeners.get(type);
      if (!set) return;
      for (const fn of set) {
        try { fn(data); } catch (e) { console.error(e); }
      }
    }

    sendPacket(type, payload = {}) {
      const packet = {
        _app: 'obs-timer-studio',
        channelId: this.config.channelId,
        senderId: this.senderId,
        role: this.role,
        type,
        payload,
        ts: Date.now()
      };

      if (this.bc) {
        try { this.bc.postMessage(packet); } catch {}
      }
      if (this.obsClient && this.obsClient.identified) {
        return this.obsClient.broadcastCustomEvent(packet);
      }
      return Promise.resolve();
    }

    handleIncomingPacket(packet) {
      const { type, payload } = packet;
      if (type === 'config_update') {
        const prevChannel = this.config.channelId;
        this.config = { ...this.config, ...payload };
        if (this.config.channelId !== prevChannel) {
          this.setupBroadcastChannel();
        }
        this.emit('config', this.config);
      } else if (type === 'runtime_update') {
        this.runtime = { ...this.runtime, ...payload };
        this.emit('runtime', this.runtime);
      } else if (type === 'command') {
        this.emit('command', payload);
      } else if (type === 'presence_ping') {
        this.emit('peer_active', { role: packet.role, ts: packet.ts });
      } else if (type === 'hello_sync') {
        this.emit('peer_active', { role: packet.role, ts: packet.ts, ...(payload || {}) });
        if (this.role === 'control') {
          // Push authoritative state to newly connected overlay
          this.sendPacket('config_update', this.config);
          this.sendPacket('runtime_update', this.runtime);
        } else if (payload.config && packet.role === 'control') {
          this.config = { ...this.config, ...payload.config };
          this.emit('config', this.config);
          if (payload.runtime) {
            this.runtime = { ...this.runtime, ...payload.runtime };
            this.emit('runtime', this.runtime);
          }
        }
      }
    }

    updateConfig(partial, broadcast = true) {
      const prevChannel = this.config.channelId;
      this.config = { ...this.config, ...partial };
      if (this.config.channelId !== prevChannel) {
        this.setupBroadcastChannel();
      }
      this.writeStorage(STORAGE_KEY_CONFIG, this.config);
      this.emit('config', this.config);
      if (broadcast) {
        this.sendPacket('config_update', this.config);
      }
    }

    updateRuntime(partial, broadcast = true) {
      this.runtime = { ...this.runtime, ...partial, updatedAt: Date.now() };
      this.writeStorage(STORAGE_KEY_RUNTIME, this.runtime);
      this.emit('runtime', this.runtime);
      if (broadcast) {
        this.sendPacket('runtime_update', this.runtime);
      }
    }

    sendCommand(action, data = {}) {
      return this.sendPacket('command', { action, ...data });
    }
  }

  global.StateSync = {
    TEMPLATE_CATALOG,
    COLOR_PALETTES,
    DEFAULT_CONFIG,
    DEFAULT_RUNTIME,
    SyncBus,
    buildOverlayUrl,
    buildDockUrl,
    parseDurationInput,
    formatTime,
    randomChannelId
  };
})(window);
