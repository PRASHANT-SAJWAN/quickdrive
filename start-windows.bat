@echo off
rem Gapline for Windows: serves the game at http://localhost:8090 and opens it.
cd /d "%~dp0"
set PORT=8090
start "" http://localhost:%PORT%
echo Gapline is running at http://localhost:%PORT%  (close this window to stop)
py -m http.server %PORT% --bind 127.0.0.1 || python -m http.server %PORT% --bind 127.0.0.1
pause
