@echo off
title AQW Bot Panel
cd /d "%~dp0"

if not exist "dist\index.html" (
  echo [AQW Bot Panel] Building UI pertama kali...
  call npm run build
  if errorlevel 1 (
    echo Build gagal. Tekan tombol apa saja untuk keluar.
    pause >nul
    exit /b 1
  )
)

powershell -NoProfile -Command "try { $r = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3100/api/health' -TimeoutSec 2; if ($r.StatusCode -eq 200) { exit 0 } else { exit 1 } } catch { exit 1 }"
if errorlevel 1 (
  echo [AQW Bot Panel] Menyalakan server + socket engine...
  start "AQW Bot Panel Server" /min cmd /c "cd /d \"%~dp0\" && node server/index.js"
  timeout /t 2 /nobreak >nul
)

set "CHROME=%ProgramFiles%\Google\Chrome\Application\chrome.exe"
set "EDGE=%ProgramFiles(x86)%\Microsoft\Edge\Application\msedge.exe"

if exist "%CHROME%" (
  start "" "%CHROME%" --app=http://127.0.0.1:3100 --window-size=1280,860
) else if exist "%EDGE%" (
  start "" "%EDGE%" --app=http://127.0.0.1:3100 --window-size=1280,860
) else (
  start "" http://127.0.0.1:3100
)
exit /b 0
