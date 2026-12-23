# AQW Bot Panel (Self-Hosted)

Panel kontrol bot AQW pribadi — dark medieval RPG theme dengan **Vue 3 + Tailwind CSS v4 + Vite + Express + SQLite (`node:sqlite`)** plus **worker socket SmartFoxServer 1.x TCP (`worker/`)**.
Tanpa WhatsApp OTP, tanpa shop/billing, tanpa kode redeem, dan tanpa batas durasi bot.

## Fitur
- **Auth lokal** (`scrypt` password hashing + `HttpOnly` session cookie).
- **Dashboard (`/dashboard`)** — Daftar bot bebas jumlah, status real-time, quick Start/Stop/Delete, dan tambah slot bot langsung.
- **Monitor Bot (`/bots/:id`)**:
  - Konfigurasi Start (13 server, pilih script, pilih akun karakter, toggle loop & auto-reconnect)
  - Panel *Hasil sesi ini* (progress bar step + Gold, Exp, Kill, Mati, Quest)
  - Live Log console (`GET /api/bots/:id/live?after=<seq>&run=<run_id>`)
  - Gold & ACs, **41 Reputation factions** (searchable), dan **Inventory** (15 filter kategori + search + tanda AC emas / `dipakai` / `member` / `Rank`)
- **Script Manager (`/scripts`)** — Import file `.gbot` Grimoire, JSON sederhana, atau DSL baris (`join`, `kill`, `quest`, `complete`, `drop`, `delay`).
- **Profil & Vault Karakter (`/settings/profile`)** — Edit profil, ganti password, simpan akun karakter dengan enkripsi **AES-256-GCM** lokal.
- **Real Socket Worker (`worker/`)**:
  - `worker/aqw-api.js` — HTTP login ke `AQW_LOGIN_URL` (`https://game.aq.com/game/api/login/now`)
  - `worker/sfs-client.js` — TCP SmartFoxServer 1.x null-byte (`\0`) framing, XML handshake (`verChk` → `apiOK` → `rndK` → `login`), parser `%xt%` & JSON
  - `worker/bot-session.js` — Eksekutor `.gbot` live (`tfer`, `moveToCell`, `acceptQuest`, `gar`, `getDrop`, `tryQuestComplete`, `retrieveInventory`), auto-reconnect, redaksi token/password di log, sinkronisasi ke panel via `POST /api/bots/:id/ingest`

## Menjalankan Sekali Klik (Mode Aplikasi Windows)
Cukup klik shortcut **`AQW Bot Panel`** di Desktop / Start Menu, atau double-click **`JALANKAN_AQW_BOT.bat`**.
- Otomatis build UI bila `dist/` belum ada
- Otomatis menyalakan **1 server terpadu** (web panel + SQLite + **real SmartFoxServer 1.x TCP socket engine** dalam satu proses, `ENGINE_MODE=live`)
- Otomatis membuka jendela aplikasi Chrome/Edge (`--app=http://127.0.0.1:3100`)

Untuk menghentikan server background: double-click **`STOP_AQW_BOT.bat`**.

## Menjalankan Manual (Opsional)
Persyaratan: **Node.js 22.5+ / 24+** (memakai built-in `node:sqlite`, tanpa compile native).

```bash
npm install
npm run build
npm start
```

Buka `http://127.0.0.1:3100`.
Login awal panel: `operator` / `changeme123` — segera ubah di **Profil & Akun**.

Mode alternatif (`.env`):
- `ENGINE_MODE=live` *(default)* — socket AQW langsung menyatu di server panel.
- `ENGINE_MODE=simulator` — data simulasi lokal tanpa koneksi game.
- `ENGINE_MODE=external` — worker terpisah via `npm run worker` + `EXTERNAL_WORKER_URL`.

## Test (<10 detik)
- Smoke test panel (mode simulator, saat server berjalan di `3100`):
  ```bash
  npm test
  ```
- Integration test worker socket end-to-end (memakai local mock HTTP login + mock TCP SmartFoxServer, tidak menyentuh akun/server asli):
  ```bash
  npm run test:worker
  ```
