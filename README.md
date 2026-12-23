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

## Menjalankan Lokal (Mode Simulator — Default)
Persyaratan: **Node.js 22.5+ / 24+** (memakai built-in `node:sqlite`, tanpa compile native).

```bash
npm install
npm run build
npm start
```

Buka `http://127.0.0.1:3100`.
Login default (jika `.env` belum diubah): `operator` / `changeme123` — segera ubah di **Profil & Akun**.

## Menjalankan dengan Worker Socket AQW (`ENGINE_MODE=external`)
1. Salin `.env.example` menjadi `.env`:
   ```env
   ENGINE_MODE=external
   EXTERNAL_WORKER_URL=http://127.0.0.1:3200
   EXTERNAL_WORKER_TOKEN=isi-token-rahasia-panjang
   PANEL_URL=http://127.0.0.1:3100
   ```
2. Terminal 1 — jalankan worker socket:
   ```bash
   npm run worker
   ```
3. Terminal 2 — jalankan panel web:
   ```bash
   npm run build
   npm start
   ```
4. Buka **Profil & Akun → Vault Karakter**, tambahkan username & password AQW asli lo (tersimpan terenkripsi AES-256-GCM lokal), lalu jalankan bot dari `/bots/:id`.

## Test (<10 detik)
- Smoke test panel (mode simulator, saat server berjalan di `3100`):
  ```bash
  npm test
  ```
- Integration test worker socket end-to-end (memakai local mock HTTP login + mock TCP SmartFoxServer, tidak menyentuh akun/server asli):
  ```bash
  npm run test:worker
  ```
