@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

where cargo >nul 2>&1
if %errorlevel% neq 0 (
  echo Rust / Cargo wurde nicht gefunden. Installieren via: winget install Rustlang.Rustup
  pause
  exit /b 1
)

set "HAS_MSVC=0"
where link.exe >nul 2>&1 && set "HAS_MSVC=1"
if "!HAS_MSVC!"=="0" (
  set "VSWHERE=%ProgramFiles(x86)%\Microsoft Visual Studio\Installer\vswhere.exe"
  if exist "!VSWHERE!" (
    for /f "usebackq delims=" %%i in (`"!VSWHERE!" -latest -products * -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath`) do (
      if exist "%%i\VC\Tools\MSVC" set "HAS_MSVC=1"
    )
  )
)

if "!HAS_MSVC!"=="0" (
  echo [FEHLER] Microsoft C++ Build Tools ^(link.exe^) fehlen!
  echo Installieren mit:
  echo   winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
  pause
  exit /b 1
)

call node ensure-icons.cjs
if not exist "node_modules\@tauri-apps\cli" (
  call npm install
)

set CARGO_BUILD_JOBS=2
start "" /belownormal /b /wait cmd /c "npx tauri dev"
