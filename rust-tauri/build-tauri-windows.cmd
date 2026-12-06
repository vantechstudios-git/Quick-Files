@echo off
setlocal enabledelayedexpansion
cd /d "%~dp0"

echo === Quick Files (Rust / Tauri Edition) Windows Build ===

where cargo >nul 2>&1
if %errorlevel% neq 0 (
  echo [FEHLER] Rust / Cargo wurde nicht gefunden!
  echo Installiere Rust zuerst per:
  echo   winget install Rustlang.Rustup
  pause
  exit /b 1
)

rem Pruefen ob Visual Studio C++ Build Tools (link.exe) vorhanden sind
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
  echo.
  echo [FEHLER] Microsoft C++ Build Tools ^(link.exe^) fehlen!
  echo Ohne diese bricht der Rust-Linker sofort ab.
  echo.
  echo Installiere sie einmalig mit diesem Befehl in PowerShell/CMD:
  echo   winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"
  echo.
  echo Danach PC oder Terminal neu starten und dieses Skript erneut ausfuehren.
  pause
  exit /b 1
)

echo Beende ggf. laufende Quick Files Instanzen...
taskkill /F /IM "Quick Files.exe" /T >nul 2>&1
taskkill /F /IM "quick-files-tauri.exe" /T >nul 2>&1

if exist "..\dist" (
  echo Entferne alten Frontend-Build ^(dist^)...
  rmdir /s /q "..\dist"
)
if exist "target\release\bundle" (
  echo Entferne alten Tauri-Installer ^(bundle^)...
  rmdir /s /q "target\release\bundle"
)
if exist "target\release\quick-files-tauri.exe" del /f /q "target\release\quick-files-tauri.exe" >nul 2>&1
if exist "target\release\Quick Files.exe" del /f /q "target\release\Quick Files.exe" >nul 2>&1

call node ensure-icons.cjs
if %errorlevel% neq 0 goto :fail

pushd ..
call npm install
if %errorlevel% neq 0 (
  popd
  goto :fail
)
popd

if not exist "node_modules\@tauri-apps\cli" (
  echo Installiere vorkompiliertes Tauri CLI ^(schnell, ohne Cargo-Kompilierung^)...
  call npm install
  if %errorlevel% neq 0 goto :fail
)

rem Begrenze parallele Rust-Jobs und senke Prioritaet, damit Windows fluessig bleibt
set CARGO_BUILD_JOBS=2
echo Starte Tauri Build ^(CARGO_BUILD_JOBS=2, PC bleibt reaktionsfaehig^)...
start "" /belownormal /b /wait cmd /c "npx tauri build"
if %errorlevel% neq 0 goto :fail

echo.
echo Fertig! Alter Export wurde ersetzt. Die neue .exe und der Installer liegen unter:
echo   rust-tauri\target\release\
pause
exit /b 0

:fail
echo.
echo Tauri-Build fehlgeschlagen! Siehe Fehler oben.
pause
exit /b 1
