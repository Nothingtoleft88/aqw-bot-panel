# AQW Bot Panel

Panel lokal untuk menjalankan dan memantau bot AdventureQuest Worlds di Windows dan Android. Proyek ini dikembangkan sebagai besutan dari [**KannaKiwek / Akiwek**](https://github.com/KannaKiwek/Akiwek). APK Android menjalankan bot langsung di HP, termasuk saat layar mati jika pengaturan baterai mengizinkan. Windows menjalankan engine melalui Node.js dan membuka panel di browser.

**[Unduh APK Android](https://github.com/Nothingtoleft88/aqw-bot-panel/releases/latest/download/AQWBotPanel.apk)** · [Catatan rilis](https://github.com/Nothingtoleft88/aqw-bot-panel/releases) · [Cara menjalankan di Windows](#windows)

![Monitor bot di desktop menampilkan status sesi, progres skrip, dan statistik farming](docs/preview/monitor.png)

*Monitor bot di desktop. Tangkapan layar memakai data simulator.*

<details>
<summary>Lihat dasbor dan tampilan seluler</summary>

### Dasbor Windows

![Dasbor dengan dua bot, status berjalan, dan tombol Start dan Stop](docs/preview/dashboard.png)

### Otomasi di layar HP

<img src="docs/preview/otomasi-mobile.png" width="350" alt="Halaman Otomasi di layar ponsel, dengan formulir jadwal dan navigasi bawah">

</details>

## Fitur

| Area | Yang bisa dilakukan |
| --- | --- |
| Monitor bot | Start dan Stop, lihat progres skrip, statistik farming, dan log langsung lewat SSE. |
| Skrip | Impor `.gbot`, JSON, DSL teks, serta **Akiwek C# (`.cs`)** via compiler Roslyn & `//cs_include`, lengkap dengan **Story Saga Pack**. |
| Inventory dan Bank | Lihat item, saldo, dan reputasi. Kelola Bank dan filter drop sesuai konfigurasi bot. |
| Otomasi | Jadwalkan sesi harian, mingguan, atau berkala. Kirim notifikasi melalui Discord atau Telegram. |
| Akun | Simpan kredensial karakter di Vault lokal terenkripsi. |

## Android

1. [Unduh APK terbaru](https://github.com/Nothingtoleft88/aqw-bot-panel/releases/latest/download/AQWBotPanel.apk) dan pasang. Untuk memperbarui instalasi lama, pasang di atas aplikasi yang sudah ada.
2. Masuk dengan akun panel. Login awal bawaan memakai `operator` dan PIN `1234`. Sandi yang sudah pernah diganti tetap berlaku.
3. Untuk sesi saat layar mati, buka **Profil → Bot saat layar mati**. Izinkan AQW Bot Panel berjalan dengan pengaturan baterai **Tanpa batas** atau **Jangan optimalkan**.
4. Pilih karakter dan skrip, tekan **Start**, lalu matikan layar. HP tetap perlu internet. Menyapu aplikasi dari **Recent Apps** menghentikan bot.

APK memeriksa rilis GitHub saat dibuka. Android meminta konfirmasi sebelum memasang pembaruan.

## Windows

Untuk memakai source yang sama dengan rilis pada preview, gunakan tag [`android-v1.0.5`](https://github.com/Nothingtoleft88/aqw-bot-panel/tree/android-v1.0.5). Pasang **Node.js 22.5+** atau **Node.js 24+**, lalu jalankan dari PowerShell.

```powershell
git clone --branch android-v1.0.5 --single-branch https://github.com/Nothingtoleft88/aqw-bot-panel.git
cd aqw-bot-panel
npm ci
Copy-Item .env.example .env
```

Atur `ADMIN_PASSWORD` di `.env` sebelum menjalankan server live pertama kali. Buka `JALANKAN_AQW_BOT.bat` atau jalankan perintah berikut.

```powershell
npm run build
npm start
```

Buka [panel lokal](http://127.0.0.1:3100). Gunakan `ENGINE_MODE=simulator` di `.env` untuk mencoba panel tanpa login ke akun AQW. Mode `external` menjalankan worker terpisah.

## Pengembangan

Frontend memakai Vue 3, Tailwind CSS, dan Vite. Backend Windows memakai Express dan SQLite melalui `node:sqlite`, dipadukan dengan `AkiwekRunner.Host` (Roslyn `.cs`). APK memadukan WebView, server HTTP loopback, engine SmartFox TCP native, dan `AkiwekRunner.Android` (.NET CoreCLR + Roslyn in-process). Engine C# script pada panel ini merupakan adaptasi dari [KannaKiwek/Akiwek](https://github.com/KannaKiwek/Akiwek).

Untuk membangun APK dari tag rilis, gunakan JDK 17+, Android SDK Platform 35, dan Build Tools 35.0.0. Jalankan `npm ci`, lalu `powershell -File android/build-apk.ps1`. Script menghasilkan APK dan manifest update di `android/dist/`. Pembaruan APK harus memakai sertifikat yang sama dengan instalasi sebelumnya.

<details>
<summary>Perintah pengujian</summary>

Jalankan smoke test dan features test pada server simulator dengan database fixture. Set `TEST_BASE_URL` jika memakai port selain `3100`.

```powershell
npm run build
node scripts/smoke-test.mjs
node scripts/features-test.mjs
node scripts/worker-test.mjs
node scripts/panel-regression.mjs
```

Worker test memakai mock login HTTP dan SmartFox TCP lokal. Panel regression memakai database dan worker mock terisolasi.

</details>

[Laporkan masalah di GitHub](https://github.com/Nothingtoleft88/aqw-bot-panel/issues/new). AQW Bot Panel adalah proyek independen dari Artix Entertainment.
