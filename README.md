# AQW Bot Panel (Self-Hosted)

Panel kontrol bot AQW pribadi — dark medieval RPG theme dengan **Vue 3 + Tailwind CSS v4 + Vite + Express + SQLite (`node:sqlite`)** plus **worker socket SmartFoxServer 1.x TCP (`worker/`)**.
Tanpa WhatsApp OTP, tanpa shop/billing, tanpa kode redeem, dan tanpa batas durasi buatan panel PC.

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
- Membangun UI sebelum menyalakan server baru. Jika server lama masih aktif, launcher membukanya tanpa restart.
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
Pada instalasi PC baru untuk mode live, atur `ADMIN_PASSWORD` di `.env` sebelum start pertama. Pada database yang sudah ada, ganti password lewat **Profil & Akun**. Mode simulator mendukung akun demo lokal.

Mode alternatif (`.env`):
- `ENGINE_MODE=live` *(default)* — socket AQW langsung menyatu di server panel.
- `ENGINE_MODE=simulator` — data simulasi lokal tanpa koneksi game.
- `ENGINE_MODE=external` — worker terpisah via `npm run worker` + `EXTERNAL_WORKER_URL`.

## Android standalone

Build memakai JDK 17+, Android SDK platform 35, dan Build Tools 35.0.0. Jalankan `npm ci` di root, lalu `powershell -File android/build-apk.ps1`. APK berada di `android/dist/AQWBotPanel.apk`.

- Pakai keystore yang sama untuk memasang pembaruan di atas APK lama. Build membaca `AQW_APK_KEYSTORE`, `AQW_APK_KEY_ALIAS`, `AQW_APK_STORE_PASSWORD`, dan `AQW_APK_KEY_PASSWORD` untuk signer yang disediakan operator.
- Login awal Android memakai `operator` / `1234` di WebView bawaan. Akun dengan sandi yang sudah diganti tetap berlaku.
- Aplikasi memeriksa rilis publik GitHub dan mengunduh update saat dibuka. **Periksa update APK** di Login atau Profil dapat dipakai untuk memeriksa lagi. Ketuk **Pasang** lalu konfirmasi lewat Android.
- Untuk rilis berikutnya, naikkan `versionCode`, gunakan signer yang sama, lalu unggah `AQWBotPanel.apk` bersama `android-update.json` ke GitHub Release. File JSON dibuat otomatis dari APK yang lolos verifikasi.
- Sesi bot di Android 14+ memakai foreground service `specialUse`. Selama bot aktif, partial WakeLock menjaga CPU tanpa menyalakan layar. Di Profil, buka **Bot saat layar mati** untuk mengatur pengecualian optimasi baterai Android.
- Setelah menekan Start, layar boleh dimatikan atau buka aplikasi lain. Menyapu panel dari Recent Apps atau memilih **Stop Semua** akan menghentikan sesi.
- Verifikasi Quest membaca respons AQW pada PC dan APK. Cache bank mode live hanya diperbarui setelah konfirmasi dari AQW.

## Verifikasi lokal

Jalankan tes simulator terhadap port dan database percobaan, dengan `TEST_BASE_URL` mengarah ke server simulator tersebut. Smoke dan features test membuat serta mengubah data fixture.

```bash
npm run build
node scripts/smoke-test.mjs
node scripts/features-test.mjs
node scripts/worker-test.mjs
node scripts/panel-regression.mjs
```

Worker test memakai mock login HTTP dan SmartFox TCP lokal. Panel regression test memakai database dan worker mock terisolasi. Build APK memverifikasi tanda tangan v2/v3, alignment, dan isi aset.
