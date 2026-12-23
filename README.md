# AQW Bot Panel (Self-Hosted)

Panel kontrol bot AQW pribadi — dark medieval RPG theme dengan **Vue 3 + Tailwind CSS v4 + Vite + Express + SQLite (`node:sqlite`)**.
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
- **Pluggable Bot Engine** — Default berjalan di mode `simulator` (langsung hidup di first run); mendukung `ENGINE_MODE=external` untuk disambungkan ke worker socket AQW buatan sendiri via `EXTERNAL_WORKER_URL` + `POST /api/bots/:id/ingest`.

## Menjalankan Lokal
Persyaratan: **Node.js 22.5+ / 24+** (memakai built-in `node:sqlite`, tanpa compile native).

```bash
npm install
npm run build
npm start
```

Buka `http://127.0.0.1:3100`.
Login default (jika `.env` belum diubah): `operator` / `changeme123` — segera ubah di **Profil & Akun**.

Untuk mode development (HMR):
```bash
npm run dev
```

## Smoke Test
Saat server berjalan di `http://127.0.0.1:3100`:
```bash
npm test
```

## Konfigurasi (`.env`)
Salin `.env.example` ke `.env` bila ingin mengubah port, akun awal, `ALLOW_REGISTER`, atau menyambungkan `ENGINE_MODE=external`.
