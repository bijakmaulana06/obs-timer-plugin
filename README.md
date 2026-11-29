# PulseFade Studio — OBS Timer, Digital Clock, Custom Alarm & Advanced Scene Switcher Suite

Aplikasi web statis (siap di-host di GitHub Pages, Netlify, Vercel, Cloudflare Pages, atau lokal) yang dirancang khusus untuk **OBS Studio (v28+)** dan **Advanced Scene Switcher**, dengan tampilan yang sepenuhnya responsif untuk **OBS Custom Browser Dock**.

---

## Fitur Utama
- **4 Mode Waktu Pro**:
  1. **Countdown Timer** — Hitung mundur standar (`HH:MM:SS`) dengan preset cepat & live adjust (`+1m`, `-15s`, dll).
  2. **Digital Clock (Jam Digital)** — Jam real-time `24 Jam` / `12 Jam`, hari & tanggal (Indonesia / English), zona waktu otomatis (`WIB`/`WITA`/`WIT`), serta tombol **Copy Dedicated Clock Link**.
  3. **Target Time** — Hitung mundur otomatis menuju jam tertentu (contoh: `20:00 WIB`).
  4. **Stopwatch (Count-Up)** — Hitung maju dengan opsi *Goal Alarm*.
- **16 Template Desain Broadcast + 7 Palet Warna**:
  - *Modern*: `Glass Studio`, `Split Tiles 3D`, `Orbital Dial` (60-tick watch bezel), `Lower-Third`.
  - *Gaming / HUD*: `Minimal Neon`, `Cyberpunk HUD`, `Esports Skew`, `Hacker Terminal`.
  - *Retro / 80s*: `Retro 8-Bit`, `7-Segment LED`, `Synthwave 80s`, `Neo-Brutalist`.
  - *Clean / Cozy*: `Cozy Lo-Fi`, `Luxury Serif`, `Cinema Bold`, `Ultra-Minimal`.
- **Full Customizer & Show / Hide Setiap Bagian**:
  - Toggle independen untuk **12 bagian template**: *Card/Frame Bg, Header Label, Live Dot, Decor/Frame FX, Progress Bar/Dial, Main Digits, Seconds, Day & Date, Timezone, AM/PM, End Text, Tenths*.
  - Pengaturan **Font Family (9 font)**, **Corner Radius**, **Glow Intensity**, **Glass Blur**, **Letter Spacing**, **Text Outline Stroke**, **OBS Screen Anchor (Center / 4 Sudut + Margin)**, dan **Custom CSS**.
  - **Saved Profiles** & **Export / Import JSON**.
- **Custom Alarm (Full Uncut Audio) & Warning Cues**:
  - 6 preset audio WAV bawaan + **Custom Audio URL** + **Upload File Audio Lokal** (`.mp3`/`.wav`/`.ogg`/`.m4a`) yang diputar 100% penuh tanpa terpotong dan tersinkron otomatis ke OBS Browser Source.
  - Opsi **Countdown Tick Sound** (5 atau 10 detik terakhir) dan **Pre-End Warning Message** ke Advanced Scene Switcher.
- **Integrasi OBS WebSocket v5 & Advanced Scene Switcher (2-Arah)**:
  - Mengirim trigger (`timer_fade_now` setelah alarm selesai penuh, `timer_ended`, `timer_started`, `timer_reset`, dan warning cue) ke *Advanced Scene Switcher*.
  - Aksi OBS langsung: **Hide/Show Source**, **Switch Scene dengan Fade**, dan **Enable/Disable/Toggle OBS Source Filter**.

---

## Quick Tutorial — Panduan Dasar Penggunaan di OBS

### 1. Jalankan / Host Aplikasi
- **Lokal di PC**: Jalankan `start-local-preview.bat` (membuka `http://127.0.0.1:8765`).
- **Online (Hosted)**: Upload repository ini ke **GitHub Pages** (*Settings -> Pages -> Branch: `main` / `(root)`*), Vercel, Netlify, atau Cloudflare Pages.

### 2. Pasang Overlay di OBS (Browser Source)
1. Buka aplikasi (`index.html`), atur template, warna, dan alarm.
2. Klik **Copy Link** di pojok kanan atas.
3. Di OBS Studio: **Sources -> `+` -> Browser**, paste URL tersebut, atur **Width `1920` & Height `1080`**.
4. **Penting**: Jangan centang *Shutdown source when not visible* agar audio alarm selalu selesai diputar penuh saat berpindah scene.

### 3. Pasang Panel Kontrol di OBS Dock
1. Di tab **Style**, salin **OBS Custom Browser Dock Link** (`index.html?dock=1`).
2. Di OBS Studio: **Docks -> Custom Browser Docks**, beri nama (misal `TIMER`), paste URL, lalu klik **Apply**.
3. Tampilan otomatis menyesuaikan lebar dock dengan 6 tab ringkas: **Control | Alarm | OBS | Style | Log | Guide**.

### 4. Hubungkan OBS WebSocket & Advanced Scene Switcher
1. Di OBS Studio: **Tools -> WebSocket Server Settings** -> aktifkan **Enable WebSocket server** (port `4455`).
2. Buka tab **OBS** di panel PulseFade -> isi password jika ada -> klik **Connect** (status menjadi hijau **OBS OK**).
3. Di OBS: **Tools -> Advanced Scene Switcher -> Macros** -> klik **`+`** buat macro baru:
   - **Condition (`If`)**: `Websocket` -> *Received message* = `timer_fade_now` *(dipicu tepat setelah audio alarm selesai diputar penuh)*.
   - **Action (`Then`)**: Pilih `Scene` (pindah scene dengan transisi **Fade**) atau `Scene Item Visibility` (Hide source Fade/Timer).

### 5. Troubleshooting Audio OBS
- Jika Anda mencentang **Control audio via OBS** di Browser Source dan suara tidak terdengar di headphone Anda (hanya masuk ke rekaman/stream):
  - Klik ikon **Gear** di **OBS Audio Mixer -> Advanced Audio Properties** -> ubah **Audio Monitoring** pada Browser Source menjadi **`Monitor and Output`**.

### Keyboard Shortcuts (Saat Panel/Dock Aktif)
| Tombol | Fungsi |
| :--- | :--- |
| `Space` | Start / Pause Timer atau Stopwatch |
| `R` | Reset Timer / Stopwatch |
| `M` | Stop / Mute Alarm |
| `F` | Toggle Fade Overlay secara manual |
