/**
 * Zero-dependency OBS WebSocket v5 Client + Pure-JS SHA-256
 * Works over both http://localhost and file:// (OBS Local File Browser Source)
 * Includes native Advanced Scene Switcher vendor messaging & CustomEvent sync.
 */
(function (global) {
  'use strict';

  // Pure-JS SHA-256 -> Uint8Array (ensures auth works even on file:// origins where crypto.subtle is unavailable)
  function sha256Bytes(asciiStr) {
    const encoder = new TextEncoder();
    const msg = encoder.encode(asciiStr);

    const K = new Uint32Array([
      0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
      0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
      0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
      0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
      0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
      0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
      0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
      0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
    ]);

    const H = new Uint32Array([
      0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a,
      0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19
    ]);

    const bitLen = msg.length * 8;
    const padLen = ((msg.length + 9 + 63) & ~63);
    const padded = new Uint8Array(padLen);
    padded.set(msg);
    padded[msg.length] = 0x80;

    const view = new DataView(padded.buffer);
    view.setUint32(padLen - 8, Math.floor(bitLen / 0x100000000), false);
    view.setUint32(padLen - 4, bitLen >>> 0, false);

    const W = new Uint32Array(64);
    const rotr = (x, n) => (x >>> n) | (x << (32 - n));

    for (let offset = 0; offset < padLen; offset += 64) {
      for (let i = 0; i < 16; i++) {
        W[i] = view.getUint32(offset + i * 4, false);
      }
      for (let i = 16; i < 64; i++) {
        const s0 = rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3);
        const s1 = rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
      }

      let [a, b, c, d, e, f, g, h] = H;
      for (let i = 0; i < 64; i++) {
        const S1 = rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25);
        const ch = (e & f) ^ (~e & g);
        const temp1 = (h + S1 + ch + K[i] + W[i]) >>> 0;
        const S0 = rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22);
        const maj = (a & b) ^ (a & c) ^ (b & c);
        const temp2 = (S0 + maj) >>> 0;

        h = g;
        g = f;
        f = e;
        e = (d + temp1) >>> 0;
        d = c;
        c = b;
        b = a;
        a = (temp1 + temp2) >>> 0;
      }

      H[0] = (H[0] + a) >>> 0;
      H[1] = (H[1] + b) >>> 0;
      H[2] = (H[2] + c) >>> 0;
      H[3] = (H[3] + d) >>> 0;
      H[4] = (H[4] + e) >>> 0;
      H[5] = (H[5] + f) >>> 0;
      H[6] = (H[6] + g) >>> 0;
      H[7] = (H[7] + h) >>> 0;
    }

    const out = new Uint8Array(32);
    const outView = new DataView(out.buffer);
    for (let i = 0; i < 8; i++) {
      outView.setUint32(i * 4, H[i], false);
    }
    return out;
  }

  function bytesToBase64(bytes) {
    let binary = '';
    for (let i = 0; i < bytes.length; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return btoa(binary);
  }

  function computeObsAuth(password, salt, challenge) {
    const base64Secret = bytesToBase64(sha256Bytes(password + salt));
    return bytesToBase64(sha256Bytes(base64Secret + challenge));
  }

  class ObsWsClient {
    constructor() {
      this.ws = null;
      this.connected = false;
      this.identified = false;
      this.url = 'ws://127.0.0.1:4455';
      this.password = '';
      this.autoReconnect = true;
      this.reconnectTimer = null;
      this.reqCounter = 1;
      this.pending = new Map();
      this.listeners = new Map();
    }

    on(event, fn) {
      if (!this.listeners.has(event)) this.listeners.set(event, new Set());
      this.listeners.get(event).add(fn);
      return () => this.listeners.get(event)?.delete(fn);
    }

    emit(event, payload) {
      const set = this.listeners.get(event);
      if (!set) return;
      for (const fn of set) {
        try {
          fn(payload);
        } catch (err) {
          console.error('[ObsWsClient] Listener error:', err);
        }
      }
    }

    connect(url, password = '', autoReconnect = true) {
      this.disconnect(false);
      this.url = (url || 'ws://127.0.0.1:4455').trim();
      this.password = password || '';
      this.autoReconnect = autoReconnect;

      this.emit('status', { state: 'connecting', url: this.url });

      try {
        this.ws = new WebSocket(this.url, 'obswebsocket.json');
      } catch (err) {
        this.emit('status', { state: 'error', reason: err.message });
        this.scheduleReconnect();
        return;
      }

      this.ws.onopen = () => {
        this.connected = true;
      };

      this.ws.onmessage = (ev) => {
        let packet;
        try {
          packet = JSON.parse(ev.data);
        } catch {
          return;
        }
        this.handlePacket(packet);
      };

      this.ws.onerror = () => {
        // Error details arrive in onclose
      };

      this.ws.onclose = (ev) => {
        const wasIdentified = this.identified;
        this.connected = false;
        this.identified = false;
        this.ws = null;

        for (const [, entry] of this.pending) {
          clearTimeout(entry.timer);
          entry.reject(new Error('OBS WebSocket closed'));
        }
        this.pending.clear();

        let reason = ev.reason || `Closed (code ${ev.code})`;
        if (ev.code === 4009) reason = 'Authentication failed (check OBS WebSocket password)';
        this.emit('status', { state: 'disconnected', code: ev.code, reason, wasIdentified });

        if (this.autoReconnect && ev.code !== 4009) {
          this.scheduleReconnect();
        }
      };
    }

    scheduleReconnect() {
      clearTimeout(this.reconnectTimer);
      if (!this.autoReconnect) return;
      this.reconnectTimer = setTimeout(() => {
        if (!this.connected && this.autoReconnect) {
          this.connect(this.url, this.password, true);
        }
      }, 4000);
    }

    disconnect(disableAuto = true) {
      if (disableAuto) {
        this.autoReconnect = false;
      }
      clearTimeout(this.reconnectTimer);
      if (this.ws) {
        try {
          this.ws.onclose = null;
          this.ws.close();
        } catch {}
        this.ws = null;
      }
      this.connected = false;
      this.identified = false;
      if (disableAuto) {
        this.emit('status', { state: 'disconnected', reason: 'Disconnected manually' });
      }
    }

    handlePacket(packet) {
      const { op, d } = packet;

      // OpCode 0: Hello
      if (op === 0) {
        let authString;
        if (d.authentication) {
          authString = computeObsAuth(
            this.password,
            d.authentication.salt,
            d.authentication.challenge
          );
        }

        // Subscribe to all standard non-high-volume events including Vendors (512) & General/CustomEvent (1) => 1023
        const identifyPayload = {
          op: 1,
          d: {
            rpcVersion: 1,
            eventSubscriptions: 1023
          }
        };
        if (authString) {
          identifyPayload.d.authentication = authString;
        }
        this.ws?.send(JSON.stringify(identifyPayload));
        return;
      }

      // OpCode 2: Identified
      if (op === 2) {
        this.identified = true;
        this.emit('status', { state: 'connected', negotiatedRpcVersion: d.negotiatedRpcVersion });
        this.emit('identified', d);
        return;
      }

      // OpCode 5: Event
      if (op === 5) {
        const { eventType, eventData } = d;
        this.emit('event', { eventType, eventData });

        if (eventType === 'VendorEvent' && eventData?.vendorName === 'AdvancedSceneSwitcher') {
          this.emit('advss', eventData);
        }
        if (eventType === 'CustomEvent') {
          this.emit('customEvent', eventData);
        }
        return;
      }

      // OpCode 7: RequestResponse
      if (op === 7) {
        const entry = this.pending.get(d.requestId);
        if (!entry) return;
        clearTimeout(entry.timer);
        this.pending.delete(d.requestId);

        if (d.requestStatus?.result) {
          entry.resolve(d.responseData || {});
        } else {
          const comment = d.requestStatus?.comment || `OBS error code ${d.requestStatus?.code}`;
          entry.reject(new Error(comment));
        }
      }
    }

    request(requestType, requestData = {}, timeoutMs = 6000) {
      if (!this.ws || !this.identified) {
        return Promise.reject(new Error('Not connected to OBS WebSocket'));
      }
      const requestId = `req_${Date.now()}_${this.reqCounter++}`;
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          this.pending.delete(requestId);
          reject(new Error(`Request ${requestType} timed out`));
        }, timeoutMs);

        this.pending.set(requestId, { resolve, reject, timer });
        this.ws.send(
          JSON.stringify({
            op: 6,
            d: {
              requestType,
              requestId,
              requestData
            }
          })
        );
      });
    }

    /**
     * Send a message directly to Advanced Scene Switcher's Websocket Macro Condition
     */
    async sendAdvancedSceneSwitcherMessage(message) {
      if (!message) return null;
      return this.request('CallVendorRequest', {
        vendorName: 'AdvancedSceneSwitcher',
        requestType: 'AdvancedSceneSwitcherMessage',
        requestData: { message: String(message) }
      });
    }

    /**
     * Broadcast a custom event across all OBS WebSocket clients (syncs external browser <-> OBS Browser Source)
     */
    async broadcastCustomEvent(eventData) {
      if (!this.identified) return;
      try {
        await this.request('BroadcastCustomEvent', { eventData });
      } catch {
        // Ignore transient broadcast failures
      }
    }

    /**
     * Fetch scenes, scene items, and transitions for easy dropdown selection
     */
    async fetchObsInventory() {
      const [sceneRes, transRes] = await Promise.all([
        this.request('GetSceneList'),
        this.request('GetSceneTransitionList').catch(() => ({ transitions: [] }))
      ]);

      const scenes = (sceneRes.scenes || []).map((s) => s.sceneName).reverse();
      const itemsByScene = {};

      for (const sceneName of scenes) {
        try {
          const itemRes = await this.request('GetSceneItemList', { sceneName });
          itemsByScene[sceneName] = (itemRes.sceneItems || []).map((item) => ({
            sceneItemId: item.sceneItemId,
            sourceName: item.sourceName,
            enabled: item.sceneItemEnabled
          }));
        } catch {
          itemsByScene[sceneName] = [];
        }
      }

      return {
        currentProgramSceneName: sceneRes.currentProgramSceneName,
        scenes,
        itemsByScene,
        transitions: (transRes.transitions || []).map((t) => t.transitionName),
        currentTransition: transRes.currentSceneTransitionName
      };
    }

    /**
     * Show, Hide, or Toggle a source (Scene Item) inside a scene.
     * Tip: If the source has a Show/Hide Transition ("Fade") in OBS, hiding/showing it smoothly fades!
     */
    async setSourceVisibility(sceneName, sourceName, visibleMode = 'hide') {
      if (!sceneName || !sourceName) {
        throw new Error('Scene name and Source name are required');
      }
      const { sceneItemId } = await this.request('GetSceneItemId', {
        sceneName,
        sourceName
      });

      let targetEnabled = false;
      if (visibleMode === 'show') {
        targetEnabled = true;
      } else if (visibleMode === 'hide') {
        targetEnabled = false;
      } else if (visibleMode === 'toggle') {
        const cur = await this.request('GetSceneItemEnabled', { sceneName, sceneItemId });
        targetEnabled = !cur.sceneItemEnabled;
      }

      await this.request('SetSceneItemEnabled', {
        sceneName,
        sceneItemId,
        sceneItemEnabled: targetEnabled
      });
      return targetEnabled;
    }

    /**
     * Switch OBS scene using a specific transition (e.g., "Fade") and optional duration in ms
     */
    async switchSceneWithFade(targetSceneName, transitionName = 'Fade', durationMs = 800) {
      if (!targetSceneName) throw new Error('Target scene name is required');
      if (transitionName) {
        try {
          await this.request('SetCurrentSceneTransition', { transitionName });
        } catch {}
      }
      if (durationMs && Number(durationMs) > 0) {
        try {
          await this.request('SetCurrentSceneTransitionDuration', {
            transitionDuration: Math.max(50, Number(durationMs))
          });
        } catch {}
      }
      await this.request('SetCurrentProgramScene', { sceneName: targetSceneName });
    }

    /**
     * Enable, disable, or toggle an OBS Source Filter (e.g. Blur, Color Correction, Move filter)
     */
    async setSourceFilterState(sourceName, filterName, mode = 'enable') {
      if (!sourceName || !filterName) {
        throw new Error('Source name and Filter name are required');
      }
      let targetEnabled = mode === 'enable';
      if (mode === 'toggle') {
        const res = await this.request('GetSourceFilter', { sourceName, filterName });
        targetEnabled = !res.filterEnabled;
      }
      await this.request('SetSourceFilterEnabled', {
        sourceName,
        filterName,
        filterEnabled: targetEnabled
      });
      return targetEnabled;
    }
  }

  global.ObsWsClient = ObsWsClient;
})(window);
