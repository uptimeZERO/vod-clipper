@echo off
cd /d "%~dp0"
if not exist "node_modules\@tauri-apps\api\package.json" (
  call npm.cmd ci
  if errorlevel 1 goto failed
)
call npm.cmd start
if not errorlevel 1 exit /b 0
:failed
echo VOD Clipper could not start. Check Node.js 24, Rust, Visual Studio C++ tools and WebView2.
pause
