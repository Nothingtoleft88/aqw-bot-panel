@echo off
title AQW Bot Panel
cd /d "%~dp0"

call :panel_ready
if errorlevel 1 (
  echo [AQW Bot Panel] Building UI...
  call npm.cmd run build
  if errorlevel 1 goto launch_failed
  echo [AQW Bot Panel] Menyalakan server + socket engine...
  start "AQW Bot Panel Server" /min node server/index.js
  powershell -NoProfile -Command "for ($i = 0; $i -lt 15; $i++) { try { if ((Invoke-RestMethod -Uri 'http://127.0.0.1:3100/api/health' -TimeoutSec 1).ok) { exit 0 } } catch {}; Start-Sleep -Milliseconds 500 }; exit 1"
  if errorlevel 1 goto launch_failed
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

:panel_ready
powershell -NoProfile -Command "try { if ((Invoke-RestMethod -Uri 'http://127.0.0.1:3100/api/health' -TimeoutSec 2).ok) { exit 0 } } catch {}; exit 1"
exit /b %errorlevel%

:launch_failed
echo AQW Bot Panel gagal dimulai. Periksa output build dan server.
pause >nul
exit /b 1
