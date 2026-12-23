@echo off
echo [AQW Bot Panel] Menghentikan server...
powershell -NoProfile -Command "Get-CimInstance Win32_Process | Where-Object { $_.Name -eq 'node.exe' -and $_.CommandLine -like '*aqw-bot-panel*server/index.js*' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }"
echo Selesai.
timeout /t 2 >nul
