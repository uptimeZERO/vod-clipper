@echo off
setlocal
cd /d "%~dp0.."
for /f "usebackq tokens=*" %%i in (`"%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do set "VS=%%i"
if not defined VS exit /b 1
call "%VS%\VC\Auxiliary\Build\vcvars64.bat"
if errorlevel 1 exit /b 1
set "PATH=%CD%\.local\cmake\bin;%CD%\.local\ninja;%PATH%"
set "LIBCLANG_PATH=%CD%\.local\clang\runtimes\win-x64\native"
set "WHISPER_DONT_GENERATE_BINDINGS="
set CMAKE_GENERATOR=Ninja
set CMAKE_BUILD_PARALLEL_LEVEL=4
set GGML_NATIVE=OFF
if "%~1"=="cuda" (
  set "CUDA_PATH=%CD%\.local\cuda"
  set "PATH=%CD%\.local\cuda\bin;%PATH%"
  node scripts\build-cuda.ts
  if errorlevel 1 exit /b 1
  exit /b 0
)
cargo build --locked --release --manifest-path worker\Cargo.toml --target-dir worker\target\cpu
