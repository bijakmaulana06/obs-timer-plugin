/**
 * Shared Overlay DOM Renderer (16 Broadcast Templates + Granular Per-Part Show/Hide)
 * Used identically inside Control Studio Live Preview AND `overlay.html` in OBS!
 */
(function (global) {
  'use strict';

  const VALID_THEMES = new Set([
    'glass', 'flip', 'ring', 'pill', 'neon', 'cyber', 'esports', 'terminal',
    'retro', 'led', 'vapor', 'brutal', 'cozy', 'editorial', 'cinema', 'compact'
  ]);

  function detectAutoZoneLabel(now) {
    const offsetMin = -now.getTimezoneOffset();
    if (offsetMin === 420) return 'WIB';
    if (offsetMin === 480) return 'WITA';
    if (offsetMin === 540) return 'WIT';
    const sign = offsetMin >= 0 ? '+' : '-';
    const absH = Math.floor(Math.abs(offsetMin) / 60);
    const absM = Math.abs(offsetMin) % 60;
    return absM ? `UTC${sign}${absH}:${String(absM).padStart(2, '0')}` : `UTC${sign}${absH}`;
  }

  function formatClockParts(now, config) {
    const use24 = config.clockUse24Hour !== false;
    let h = now.getHours();
    let ampm = '';
    if (!use24) {
      ampm = h >= 12 ? 'PM' : 'AM';
      h = h % 12 || 12;
    }
    const hh = String(h).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const ms = now.getMilliseconds();

    let dateStr = '';
    if (config.clockShowDate !== false) {
      const locale = config.clockDateLocale || 'id-ID';
      try {
        dateStr = now
          .toLocaleDateString(locale, {
            weekday: 'long',
            day: '2-digit',
            month: 'short',
            year: 'numeric'
          })
          .toUpperCase();
      } catch {
        dateStr = now.toDateString().toUpperCase();
      }
    }

    const rawZone = String(config.clockZoneLabel ?? 'AUTO').trim();
    const zoneStr = rawZone.toUpperCase() === 'AUTO' ? detectAutoZoneLabel(now) : rawZone;

    return {
      hh,
      mm,
      ss,
      ampm,
      dateStr,
      zoneStr,
      secProgress: (now.getSeconds() + ms / 1000) / 60,
      blinkOff: Boolean(config.clockBlinkColon) && ms >= 500
    };
  }

  function buildWatchTicksSvg() {
    let lines = '';
    for (let i = 0; i < 60; i++) {
      const angle = i * 6;
      const isMajor = i % 5 === 0;
      const y1 = isMajor ? 10 : 12;
      const y2 = isMajor ? 19 : 16;
      const cls = isMajor ? 'ot-bezel-tick major' : 'ot-bezel-tick';
      lines += `<line class="${cls}" x1="145" y1="${y1}" x2="145" y2="${y2}" transform="rotate(${angle} 145 145)" />`;
    }
    return lines;
  }

  function buildDecorPrefix(theme, mode) {
    if (theme === 'cyber') return '<div class="ot-decor ot-cyber-corners"></div>';
    if (theme === 'vapor') return '<div class="ot-decor ot-vapor-grid"></div>';
    if (theme === 'terminal') {
      const cmd = mode === 'clock' ? 'obs-clock --live' : 'obs-timer --watch';
      return `
        <div class="ot-decor ot-term-chrome">
          <span class="ot-term-dots">
            <i style="background:#ef4444"></i>
            <i style="background:#f59e0b"></i>
            <i style="background:#10b981"></i>
          </span>
          <span>pulsefade@obs:~$ ${cmd}</span>
        </div>
      `;
    }
    return '';
  }

  class OverlayRenderer {
    constructor(mountEl, options = {}) {
      this.mountEl = mountEl;
      this.isPreview = Boolean(options.isPreview);
      this.currentKey = null;
      this.buildScaffold();
    }

    buildScaffold() {
      this.mountEl.innerHTML = `
        <div class="ot-root${this.isPreview ? ' is-preview-root' : ''}">
          <div class="ot-screen-veil"></div>
          <div class="ot-widget-scaler">
            <div class="ot-card-host"></div>
          </div>
        </div>
      `;
      this.rootEl = this.mountEl.querySelector('.ot-root');
      this.veilEl = this.mountEl.querySelector('.ot-screen-veil');
      this.scalerEl = this.mountEl.querySelector('.ot-widget-scaler');
      this.cardHostEl = this.mountEl.querySelector('.ot-card-host');
    }

    ensureDom(mode, rawTheme) {
      const theme = VALID_THEMES.has(rawTheme) ? rawTheme : 'glass';
      const key = `${mode}__${theme}`;
      if (this.currentKey === key) return;
      this.currentKey = key;

      if (mode === 'clock') {
        this.buildClockDom(theme);
      } else {
        this.buildTimerDom(theme);
      }
    }

    buildClockDom(theme) {
      if (theme === 'ring') {
        const r = 114;
        this.ringCircumference = 2 * Math.PI * r;
        this.cardHostEl.innerHTML = `
          <div class="ot-card theme-ring is-clock-mode">
            <svg class="ot-ring-svg ot-clock-ring-svg" viewBox="0 0 290 290">
              <defs>
                <linearGradient id="otRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="var(--ot-accent)" />
                  <stop offset="100%" stop-color="var(--ot-accent-2)" />
                </linearGradient>
              </defs>
              <g class="ot-bezel-group">${buildWatchTicksSvg()}</g>
              <circle class="ot-ring-bg" cx="145" cy="145" r="${r}" transform="rotate(-90 145 145)" />
              <circle class="ot-ring-fg" cx="145" cy="145" r="${r}" transform="rotate(-90 145 145)"
                stroke-dasharray="${this.ringCircumference}" stroke-dashoffset="0" />
            </svg>
            <div class="ot-ring-inner">
              <div class="ot-label"><span class="ot-live-pip"></span><span class="ot-label-text"></span></div>
              <div class="ot-clk-time-row">
                <span class="ot-clk-hm"><span class="ot-clk-hh">00</span><span class="ot-clk-colon">:</span><span class="ot-clk-mm">00</span></span>
                <span class="ot-clk-sec-badge">00</span>
              </div>
              <div class="ot-clk-meta-row">
                <span class="ot-clk-ampm"></span>
                <span class="ot-clk-date"></span>
                <span class="ot-clk-zone"></span>
              </div>
            </div>
          </div>
        `;
      } else if (theme === 'flip') {
        this.cardHostEl.innerHTML = `
          <div class="ot-card theme-flip is-clock-mode">
            <div class="ot-flip-header">
              <div class="ot-label"><span class="ot-live-pip"></span><span class="ot-label-text"></span></div>
              <div class="ot-clk-badges">
                <span class="ot-clk-ampm"></span>
                <span class="ot-clk-zone"></span>
              </div>
            </div>
            <div class="ot-flip-tiles">
              <div class="ot-flip-tile"><span class="ot-clk-hh">00</span><span class="ot-tile-caption">HRS</span></div>
              <div class="ot-flip-sep ot-clk-colon"><span></span><span></span></div>
              <div class="ot-flip-tile"><span class="ot-clk-mm">00</span><span class="ot-tile-caption">MIN</span></div>
              <div class="ot-flip-sep ot-clk-sec-sep ot-clk-colon"><span></span><span></span></div>
              <div class="ot-flip-tile ot-flip-tile-sec"><span class="ot-clk-sec-badge">00</span><span class="ot-tile-caption">SEC</span></div>
            </div>
            <div class="ot-clk-footer">
              <span class="ot-clk-date"></span>
              <div class="ot-progress-track"><div class="ot-progress-fill"></div></div>
            </div>
          </div>
        `;
      } else if (theme === 'pill') {
        this.cardHostEl.innerHTML = `
          <div class="ot-card theme-pill is-clock-mode">
            <div class="ot-clk-time-row">
              <span class="ot-clk-hm"><span class="ot-clk-hh">00</span><span class="ot-clk-colon">:</span><span class="ot-clk-mm">00</span></span>
              <div class="ot-clk-side-stack">
                <span class="ot-clk-sec-badge">00</span>
                <span class="ot-clk-ampm"></span>
              </div>
            </div>
            <div class="ot-pill-divider"></div>
            <div class="ot-pill-meta">
              <div class="ot-clk-top-tags">
                <div class="ot-label"><span class="ot-live-pip"></span><span class="ot-label-text"></span></div>
                <span class="ot-clk-zone"></span>
              </div>
              <span class="ot-clk-date"></span>
              <div class="ot-progress-track"><div class="ot-progress-fill"></div></div>
            </div>
          </div>
        `;
      } else {
        const decor = buildDecorPrefix(theme, 'clock');
        const innerTime =
          theme === 'led'
            ? `<div class="ot-clk-time-row">
                 <div class="ot-led-screen">
                   <span class="ot-decor ot-led-ghost" aria-hidden="true">88:88</span>
                   <span class="ot-clk-hm"><span class="ot-clk-hh">00</span><span class="ot-clk-colon">:</span><span class="ot-clk-mm">00</span></span>
                 </div>
                 <span class="ot-clk-sec-badge">00</span>
               </div>`
            : `<div class="ot-clk-time-row">
                 <span class="ot-clk-hm"><span class="ot-clk-hh">00</span><span class="ot-clk-colon">:</span><span class="ot-clk-mm">00</span></span>
                 <span class="ot-clk-sec-badge">00</span>
               </div>`;

        const coreContent = `
          <div class="ot-clk-top-bar">
            <div class="ot-label"><span class="ot-live-pip"></span><span class="ot-label-text"></span></div>
            <div class="ot-clk-badges">
              <span class="ot-clk-ampm"></span>
              <span class="ot-clk-zone"></span>
            </div>
          </div>
          ${innerTime}
          <div class="ot-clk-date-ribbon"><span class="ot-clk-date"></span></div>
          <div class="ot-progress-track"><div class="ot-progress-fill"></div></div>
        `;

        const wrappedBody =
          theme === 'terminal' ? `<div class="ot-term-body">${coreContent}</div>` : coreContent;

        this.cardHostEl.innerHTML = `
          <div class="ot-card theme-${theme} is-clock-mode">
            ${decor}
            ${wrappedBody}
          </div>
        `;
      }

      this.cacheCommonEls();
    }

    buildTimerDom(theme) {
      if (theme === 'ring') {
        const r = 114;
        const circumference = 2 * Math.PI * r;
        this.ringCircumference = circumference;
        this.cardHostEl.innerHTML = `
          <div class="ot-card theme-ring">
            <svg class="ot-ring-svg" viewBox="0 0 260 260">
              <defs>
                <linearGradient id="otRingGrad" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stop-color="var(--ot-accent)" />
                  <stop offset="100%" stop-color="var(--ot-accent-2)" />
                </linearGradient>
              </defs>
              <circle class="ot-ring-bg" cx="130" cy="130" r="${r}" />
              <circle class="ot-ring-fg" cx="130" cy="130" r="${r}"
                stroke-dasharray="${circumference}" stroke-dashoffset="0" />
            </svg>
            <div class="ot-ring-inner">
              <div class="ot-label"><span class="ot-live-pip"></span><span class="ot-label-text"></span></div>
              <div class="ot-digits">05:00</div>
            </div>
          </div>
        `;
      } else if (theme === 'flip') {
        this.cardHostEl.innerHTML = `
          <div class="ot-card theme-flip">
            <div class="ot-flip-header">
              <div class="ot-label"><span class="ot-live-pip"></span><span class="ot-label-text"></span></div>
            </div>
            <div class="ot-digits ot-flip-timer-digits">05:00</div>
            <div class="ot-progress-track"><div class="ot-progress-fill"></div></div>
          </div>
        `;
      } else if (theme === 'pill') {
        this.cardHostEl.innerHTML = `
          <div class="ot-card theme-pill">
            <div class="ot-digits">05:00</div>
            <div class="ot-pill-meta">
              <div class="ot-label"><span class="ot-live-pip"></span><span class="ot-label-text"></span></div>
              <div class="ot-progress-track"><div class="ot-progress-fill"></div></div>
            </div>
          </div>
        `;
      } else {
        const decor = buildDecorPrefix(theme, 'timer');
        const digitsBlock =
          theme === 'led'
            ? `<div class="ot-led-screen">
                 <span class="ot-decor ot-led-ghost" aria-hidden="true">88:88</span>
                 <div class="ot-digits">05:00</div>
               </div>`
            : `<div class="ot-digits">05:00</div>`;

        const coreContent = `
          <div class="ot-label"><span class="ot-live-pip"></span><span class="ot-label-text"></span></div>
          ${digitsBlock}
          <div class="ot-progress-track"><div class="ot-progress-fill"></div></div>
        `;
        const wrappedBody =
          theme === 'terminal' ? `<div class="ot-term-body">${coreContent}</div>` : coreContent;

        this.cardHostEl.innerHTML = `
          <div class="ot-card theme-${theme}">
            ${decor}
            ${wrappedBody}
          </div>
        `;
      }

      this.cacheCommonEls();
    }

    cacheCommonEls() {
      this.cardEl = this.cardHostEl.querySelector('.ot-card');
      this.labelWrapEl = this.cardHostEl.querySelector('.ot-label');
      this.labelTextEl = this.cardHostEl.querySelector('.ot-label-text');
      this.digitsEl = this.cardHostEl.querySelector('.ot-digits');
      this.clkHhEl = this.cardHostEl.querySelector('.ot-clk-hh');
      this.clkMmEl = this.cardHostEl.querySelector('.ot-clk-mm');
      this.clkColons = this.cardHostEl.querySelectorAll('.ot-clk-colon');
      this.clkSecEl = this.cardHostEl.querySelector('.ot-clk-sec-badge');
      this.clkAmpmEl = this.cardHostEl.querySelector('.ot-clk-ampm');
      this.clkDateEl = this.cardHostEl.querySelector('.ot-clk-date');
      this.clkZoneEl = this.cardHostEl.querySelector('.ot-clk-zone');
      this.progressTrackEl = this.cardHostEl.querySelector('.ot-progress-track');
      this.progressFillEl = this.cardHostEl.querySelector('.ot-progress-fill');
      this.ringFgEl = this.cardHostEl.querySelector('.ot-ring-fg');
    }

    applyPartVisibility(config) {
      if (!this.cardEl) return;
      this.cardEl.classList.toggle('hide-card-bg', config.showCardBg === false);
      this.cardEl.classList.toggle('hide-label', config.showLabel === false);
      this.cardEl.classList.toggle('hide-live-dot', config.showLiveDot === false);
      this.cardEl.classList.toggle('hide-decorations', config.showDecorations === false);
      this.cardEl.classList.toggle('hide-progress', config.showProgress === false);
      this.cardEl.classList.toggle('hide-digits', config.showDigits === false);
      this.cardEl.classList.toggle('hide-seconds', config.clockShowSeconds === false);
      this.cardEl.classList.toggle('hide-date', config.clockShowDate === false);
      this.cardEl.classList.toggle('hide-zone', config.showZoneBadge === false);
      this.cardEl.classList.toggle('hide-ampm', config.showAmPm === false);
    }

    applyCustomStyles(config) {
      if (!this.cardEl) return;

      // Font family override
      const ff = config.fontFamily && config.fontFamily !== 'default' ? `'${config.fontFamily}', sans-serif` : '';
      this.cardEl.classList.toggle('has-font-override', Boolean(ff));
      this.rootEl.style.setProperty('--ot-font-override', ff || 'inherit');

      // Border radius override (-1 = template default)
      const rad = Number(config.borderRadius);
      const hasRad = Number.isFinite(rad) && rad >= 0;
      this.cardEl.classList.toggle('has-radius-override', hasRad);
      if (hasRad) this.rootEl.style.setProperty('--ot-radius-override', `${rad}px`);

      // Backdrop blur override
      const blurPx = Number.isFinite(Number(config.backdropBlur)) ? Number(config.backdropBlur) : 18;
      this.rootEl.style.setProperty('--ot-blur', `${blurPx}px`);

      // Letter spacing override
      const ls = Number(config.letterSpacing) || 0;
      this.cardEl.classList.toggle('has-ls-override', ls !== 0);
      this.rootEl.style.setProperty('--ot-ls-override', `${ls}px`);

      // Glow intensity (0..200%)
      const glow = Number.isFinite(Number(config.glowIntensity)) ? Number(config.glowIntensity) : 100;
      if (glow === 100) {
        this.cardHostEl.style.filter = '';
      } else if (glow <= 0) {
        this.cardHostEl.style.filter = 'none';
      } else {
        const px = Math.round((glow / 100) * 18);
        this.cardHostEl.style.filter = `drop-shadow(0 0 ${px}px color-mix(in srgb, var(--ot-accent) 60%, transparent))`;
      }

      // Text outline for legibility over bright gameplay
      this.cardEl.classList.toggle('has-text-outline', Boolean(config.textOutline));

      // Screen position anchor (applied in actual OBS overlay, centered in Dock preview)
      if (!this.isPreview) {
        const anchor = config.positionAnchor || 'center';
        const pad = Math.max(0, Number(config.positionPadding) || 0);
        this.rootEl.dataset.anchor = anchor;
        this.rootEl.style.padding = `${pad}px`;
      } else {
        this.rootEl.dataset.anchor = 'center';
        this.rootEl.style.padding = '0px';
      }

      // Custom CSS injection (cached by string to avoid DOM thrash at 60fps)
      const rawCss = String(config.customCss || '');
      if (this._lastCustomCss !== rawCss) {
        this._lastCustomCss = rawCss;
        let styleEl = document.getElementById('otUserCustomCss');
        if (!styleEl && rawCss.trim()) {
          styleEl = document.createElement('style');
          styleEl.id = 'otUserCustomCss';
          document.head.appendChild(styleEl);
        }
        if (styleEl) styleEl.textContent = rawCss;
      }
    }

    render(config, runtime) {
      const mode = config.widgetMode === 'clock' ? 'clock' : 'timer';
      const theme = config.theme || 'glass';
      this.ensureDom(mode, theme);

      this.rootEl.style.setProperty('--ot-accent', config.accentColor || '#6366f1');
      this.rootEl.style.setProperty('--ot-accent-2', config.secondaryColor || '#22d3ee');
      this.rootEl.style.setProperty('--ot-text', config.textColor || '#f8fafc');
      this.rootEl.style.setProperty('--ot-card-alpha', String(config.cardOpacity ?? 0.78));
      this.rootEl.style.setProperty('--ot-fade-ms', `${Number(config.overlayFadeDurationMs) || 1200}ms`);

      this.applyPartVisibility(config);
      this.applyCustomStyles(config);

      if (mode === 'clock') {
        this.renderClock(config, runtime);
      } else {
        this.renderTimer(config, runtime);
      }

      // Compute exact scale AFTER content & visibility are rendered so preview ALWAYS fits 100% centered
      let effectiveScale = Number(config.scale) || 1;
      if (this.isPreview && this.cardEl) {
        const cw = this.mountEl.clientWidth || 320;
        const ch = this.mountEl.clientHeight || 132;
        const cardW = Math.max(180, this.cardEl.offsetWidth || 420);
        const cardH = Math.max(80, this.cardEl.offsetHeight || 190);
        const fitW = (cw - 24) / cardW;
        const fitH = (ch - 22) / cardH;
        const maxFit = Math.max(0.2, Math.min(0.68, fitW, fitH));
        // Gently reflect user's scale slider (0.85x..1.0x of maxFit) without ever clipping edges
        const sliderFactor = Math.max(0.75, Math.min(1.0, 0.8 + 0.14 * effectiveScale));
        effectiveScale = maxFit * sliderFactor;
      }
      this.rootEl.style.setProperty('--ot-scale', String(effectiveScale));
    }

    renderClock(config, runtime) {
      const now = new Date();
      const parts = formatClockParts(now, config);

      if (this.labelTextEl) {
        const title = String(config.clockTitleText ?? '').trim();
        this.labelTextEl.textContent = title;
        if (!title && this.labelWrapEl) this.labelWrapEl.style.display = 'none';
        else if (this.labelWrapEl) this.labelWrapEl.style.display = '';
      }

      if (this.clkHhEl) this.clkHhEl.textContent = parts.hh;
      if (this.clkMmEl) this.clkMmEl.textContent = parts.mm;
      if (this.clkSecEl) this.clkSecEl.textContent = parts.ss;

      if (this.clkColons) {
        this.clkColons.forEach((c) => c.classList.toggle('dimmed', parts.blinkOff));
      }

      if (this.clkAmpmEl) {
        this.clkAmpmEl.textContent = parts.ampm;
        this.clkAmpmEl.style.display = parts.ampm ? '' : 'none';
      }

      if (this.clkZoneEl) {
        this.clkZoneEl.textContent = parts.zoneStr;
        this.clkZoneEl.style.display = parts.zoneStr ? '' : 'none';
      }

      if (this.clkDateEl) {
        this.clkDateEl.textContent = parts.dateStr;
      }

      if (this.progressFillEl) {
        this.progressFillEl.style.width = `${(parts.secProgress * 100).toFixed(2)}%`;
      }
      if (this.ringFgEl) {
        const offset = this.ringCircumference * (1 - parts.secProgress);
        this.ringFgEl.style.strokeDashoffset = `${offset.toFixed(2)}`;
      }

      this.veilEl.classList.remove('visible');
      this.scalerEl.classList.toggle('faded-out', Boolean(runtime?.fadedOut));
    }

    renderTimer(config, runtime) {
      if (this.labelTextEl) {
        const title = String(config.titleText || '').trim();
        this.labelTextEl.textContent = title;
        if (!title && this.labelWrapEl) this.labelWrapEl.style.display = 'none';
        else if (this.labelWrapEl) this.labelWrapEl.style.display = '';
      }

      const isStopwatch = config.widgetMode === 'stopwatch';
      if (isStopwatch) {
        const elapsedMs = Math.max(0, Number(runtime.elapsedMs || 0));
        const goalMs = Math.max(0, (Number(config.stopwatchGoalSec) || 0) * 1000);
        this.digitsEl.classList.remove('ot-end-text');
        this.digitsEl.textContent = global.StateSync.formatTime(
          elapsedMs,
          config.showHours || elapsedMs >= 3600000,
          false
        );

        const pct = goalMs > 0 ? Math.min(1, elapsedMs / goalMs) : ((elapsedMs / 1000) % 60) / 60;
        if (this.progressFillEl) this.progressFillEl.style.width = `${(pct * 100).toFixed(2)}%`;
        if (this.ringFgEl) {
          this.ringFgEl.style.strokeDashoffset = `${(this.ringCircumference * (1 - pct)).toFixed(2)}`;
        }
        this.cardEl.classList.remove('is-low');
        this.cardEl.classList.toggle('is-alarming', Boolean(runtime.alarmPlaying));
        this.veilEl.classList.remove('visible');
        this.scalerEl.classList.toggle('faded-out', Boolean(runtime.fadedOut));
        return;
      }

      const remMs = Math.max(0, Number(runtime.remainingMs ?? config.durationSec * 1000));
      const totalMs = Math.max(1000, Number(runtime.totalMs || config.durationSec * 1000));
      const isEnded = runtime.status === 'ended' || remMs <= 0;

      if (isEnded && config.showEndText !== false && String(config.endText || '').trim()) {
        this.digitsEl.textContent = config.endText;
        this.digitsEl.classList.add('ot-end-text');
      } else {
        this.digitsEl.classList.remove('ot-end-text');
        this.digitsEl.textContent = global.StateSync.formatTime(
          remMs,
          config.showHours,
          config.showTenthsUnder10s
        );
      }

      const pct = Math.max(0, Math.min(1, remMs / totalMs));
      if (this.progressFillEl) {
        this.progressFillEl.style.width = `${(pct * 100).toFixed(2)}%`;
      }
      if (this.ringFgEl) {
        const offset = this.ringCircumference * (1 - pct);
        this.ringFgEl.style.strokeDashoffset = `${offset.toFixed(2)}`;
      }

      const lowSec = Number(config.lowThresholdSec) || 15;
      const isLow = config.pulseWhenLow && !isEnded && remMs > 0 && remMs <= lowSec * 1000;
      this.cardEl.classList.toggle('is-low', isLow);
      this.cardEl.classList.toggle('is-alarming', Boolean(runtime.alarmPlaying));

      const effect = config.overlayEndEffect || 'fade_out_timer';
      const faded = Boolean(runtime.fadedOut);

      if (effect === 'fade_out_timer') {
        this.veilEl.classList.remove('visible');
        this.scalerEl.classList.toggle('faded-out', faded);
      } else if (effect === 'fade_to_black_veil') {
        this.scalerEl.classList.toggle('faded-out', faded);
        this.veilEl.classList.toggle('visible', faded);
      } else if (effect === 'unveil_from_black') {
        this.veilEl.classList.toggle('visible', !faded);
        this.scalerEl.classList.toggle('faded-out', faded);
      } else {
        this.veilEl.classList.remove('visible');
        this.scalerEl.classList.remove('faded-out');
      }
    }
  }

  global.OverlayRenderer = OverlayRenderer;
})(window);
