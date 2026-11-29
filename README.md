# PulseFade Studio — Hosted OBS Timer, Custom Alarm & Advanced Scene Switcher Controller

A zero-build, static-hostable web app built specifically for **OBS Studio (v28+)** and **Advanced Scene Switcher**.

## Features
- **Ready-to-Use Shareable Links**: Every customization (duration, visual theme, colors, alarm preset or custom audio URL, fade timing, OBS WebSocket credentials, and Advanced Scene Switcher triggers) is automatically encoded into a single copy-pasteable `overlay.html?...` link.
- **Customizable Alarm**:
  - 6 synthesized Web Audio studio presets (zero external asset failures when hosted)
  - Custom direct audio URL (`.mp3`, `.wav`, `.ogg`) embedded in shareable links
  - Local audio file upload stored in IndexedDB
  - Volume, Play Once / Repeat `N` times / Play for `X` seconds
- **OBS Fade & Hide Automation**:
  - **Built-in Browser Source Fade Effects**: Smoothly fade out the timer, fade to black, or **Hide the Fade Veil** (starts veiled while counting down, then fades out the veil after the alarm finishes).
  - **Advanced Scene Switcher Collaboration (Bidirectional)**:
    - Sends `CallVendorRequest` (`vendorName: "AdvancedSceneSwitcher"`, `requestType: "AdvancedSceneSwitcherMessage"`) at `00:00` (`timer_ended`) and right after the alarm finishes (`timer_fade_now`).
    - Listens for incoming `AdvancedSceneSwitcher` vendor events (`start`, `pause`, `reset`, `restart`, `stop_alarm`, `fade`, `unfade`, `add:60`, `set:300`).
  - **Direct OBS WebSocket v5 Actions**: Hide/show/toggle any OBS source (triggers OBS native Show/Hide *Fade* transition) or switch scenes using OBS's *Fade* transition.

---

## Hosting Anywhere (Zero Build Step)
Upload this folder directly to **GitHub Pages**, **Cloudflare Pages**, **Vercel**, **Netlify**, or any static web server:
- Main Control Studio: `https://your-domain.com/` (`index.html`)
- OBS Custom Dock URL: `https://your-domain.com/index.html?dock=1`
- OBS Browser Source Overlay: `https://your-domain.com/overlay.html?...` (generated automatically in the top bar!)

---

## OBS + Advanced Scene Switcher Setup

### 1. Enable OBS WebSocket Server
1. In OBS Studio, open **Tools -> WebSocket Server Settings**.
2. Check **Enable WebSocket server** (default port `4455`).
3. If Server Password is enabled, enter it in **Tab 2 (OBS & Adv. Scene Switcher)** of PulseFade Studio (`ws://127.0.0.1:4455`).

### 2. Add Overlay to OBS
1. Customize your timer, alarm, and theme in `index.html`.
2. Click **Copy Link** in the top **Ready-to-Use OBS Browser Source Link** bar.
3. In OBS, add a **Browser Source**, paste the URL, and set Width `1920` & Height `1080` (optional: check *Control audio via OBS* if you want OBS's Audio Mixer to control the alarm).
4. *(Recommended)* Add the Control Panel directly inside OBS via **Docks -> Custom Browser Docks** using the **Copy Dock URL** button!

### 3. Collaborate with Advanced Scene Switcher
1. In OBS, open **Tools -> Advanced Scene Switcher -> Macros** and click **+** to create a macro.
2. **Condition (`If`)**: Select **Websocket** -> *Received message* equals `timer_fade_now` (or `timer_ended`).
3. **Action (`Then`)**:
   - **To Trigger Scene Fade**: Select **Scene** -> Switch to your Live scene using **Fade** transition.
   - **To Hide a Fade Source**: Select **Scene Item Visibility** -> **Hide** your Fade/Overlay source (right-click that source in OBS -> *Hide Transition -> Fade* for a smooth fade-out!).
