@echo off
setlocal
cd /d "%~dp0"
echo Set up local speech recognition for Windows.
echo 1. NVIDIA CUDA with automatic GPU detection and CPU fallback (about 750 MB of build tools)
echo 2. CPU only (about 100 MB of build tools)
choice /c 12 /m "Choose the build"
if errorlevel 2 (
  call npm.cmd run setup:cpu
) else (
  call npm.cmd run setup:speech
)
if errorlevel 1 (
  echo Setup failed. Check the output above.
) else (
  echo Ready. Open VOD Clipper to select a recording and model.
)
pause
