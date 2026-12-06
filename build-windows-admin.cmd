@echo off
cd /d "%~dp0"

net session >nul 2>&1
if %errorlevel% neq 0 (
  echo Fordere Administrator-Rechte an...
  powershell -NoProfile -Command "Start-Process -FilePath '%~f0' -Verb RunAs"
  exit /b
)

echo === Quick Files Windows Build (Electron) ===
echo Beende ggf. laufende Quick Files Instanzen...
taskkill /F /IM "Quick Files.exe" /T >nul 2>&1
taskkill /F /IM "quick-files.exe" /T >nul 2>&1

if exist "dist" (
  echo Entferne alten Frontend-Build ^(dist^)...
  rmdir /s /q "dist"
)
if exist "release" (
  echo Entferne bestehenden Export ^(release^)...
  rmdir /s /q "release"
  if exist "release" (
    echo [FEHLER] Der Ordner "release" konnte nicht geloescht werden ^(Dateien noch geoeffnet?^).
    pause
    exit /b 1
  )
)

call npm install
if %errorlevel% neq 0 goto :fail

if not exist "node_modules\electron-builder" (
  call npm install --no-save electron electron-builder
  if %errorlevel% neq 0 goto :fail
)

set CSC_IDENTITY_AUTO_DISCOVERY=false
call npm run electron:build
if %errorlevel% neq 0 goto :fail

echo.
echo Fertig! Alter Export wurde ersetzt. Neuer Build liegt im Ordner "release".
pause
exit /b 0

:fail
echo.
echo Build fehlgeschlagen! Siehe Fehler oben.
pause
exit /b 1
