@echo off
setlocal
cd /d "%~dp0"
if "%PORT%"=="" set PORT=8123
set "URL=http://127.0.0.1:%PORT%/"

where node >nul 2>nul
if not errorlevel 1 (
  echo Starting Tripo Lab at %URL%
  start "" "%URL%"
  node tools\serve.mjs
  goto :eof
)

where py >nul 2>nul
if not errorlevel 1 (
  echo Starting Python static server at %URL%
  start "" "%URL%"
  py -m http.server %PORT%
  goto :eof
)

echo Node.js or Python was not found. Please install Node.js 18+ or run any static server in this folder.
pause
