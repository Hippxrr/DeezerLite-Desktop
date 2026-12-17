@echo off
setlocal EnableExtensions
cd /d "%~dp0"
title Deezer Lite - Build

rem ============================================================
rem  Builds the application.
rem    build.bat          -> menu: [1] Setup (installer)  [2] Dev
rem    build.bat setup    -> Windows installer (version of Cargo.toml)
rem    build.bat dev      -> development build, fast
rem  Neither build opens a console window.
rem  The files are copied to the "dist" folder.
rem ============================================================

set "MODE=%~1"
if /i "%MODE%"=="setup" goto run
if /i "%MODE%"=="dev" goto run
if not "%MODE%"=="" (
    echo [ERROR] Unknown mode: "%MODE%". Use "setup" or "dev".
    goto fin_erreur
)

:menu
echo.
echo  ==========================================
echo    Deezer Lite - Build
echo  ==========================================
echo.
echo    [1] Setup : Windows INSTALLER
echo                ^(Deezer-Lite-Setup.exe, ~5 min^)
echo    [2] Dev   : DEVELOPMENT build
echo                ^(fast build, for testing^)
echo.
choice /c 12 /n /m "  Your choice (1 or 2): "
if errorlevel 2 (set "MODE=dev") else (set "MODE=setup")

:run
where cargo >nul 2>&1
if errorlevel 1 (
    echo.
    echo [ERROR] "cargo" was not found. Install Rust: https://rustup.rs
    goto fin_erreur
)

if /i "%MODE%"=="setup" goto setup

rem ---------------- Dev ----------------
rem A running exe cannot be replaced: offer to close it.
tasklist /fi "imagename eq deezer-lite.exe" 2>nul | find /i "deezer-lite.exe" >nul
if not errorlevel 1 (
    echo.
    echo  Deezer Lite is running: it must be closed to build.
    choice /c YN /n /m "  Close it now? (Y = yes, N = no): "
    if errorlevel 2 (
        echo  Build cancelled.
        goto fin
    )
    taskkill /f /im deezer-lite.exe >nul 2>&1
    timeout /t 1 /nobreak >nul
)

echo.
echo  Building in dev mode ...
echo.
cargo build -p deezer-lite
if errorlevel 1 (
    echo.
    echo [FAILED] The build failed. See the messages above.
    goto fin_erreur
)

set "EXE=%CD%\target\debug\deezer-lite.exe"
if not exist "%EXE%" (
    echo [ERROR] File not found: %EXE%
    goto fin_erreur
)

if not exist "dist" mkdir "dist"
copy /y "%EXE%" "dist\deezer-lite-dev.exe" >nul

echo.
echo  ==========================================
echo    Build succeeded  (dev)
echo  ==========================================
echo    %EXE%
echo    dist\deezer-lite-dev.exe
echo.
choice /c YN /n /m "  Launch the app now? (Y = yes, N = no): "
if errorlevel 2 goto fin
start "" "%EXE%"
goto fin

rem ---------------- Setup ----------------
:setup
cargo tauri --version >nul 2>&1
if errorlevel 1 (
    echo  Installing tauri-cli ^(only once, ~3 min^) ...
    cargo install tauri-cli --version "^2" --locked
    if errorlevel 1 goto fin_erreur
)

rem The version is written in one place only: Cargo.toml.
set "VER="
for /f "tokens=2 delims== " %%v in ('findstr /b /c:"version = " Cargo.toml') do set "VER=%%~v"
if "%VER%"=="" (
    echo [ERROR] Version not found in Cargo.toml.
    goto fin_erreur
)

echo.
echo  Building the setup, version %VER% ...
echo.
taskkill /f /im deezer-lite.exe >nul 2>&1
pushd src-tauri
cargo tauri build
set "RC=%errorlevel%"
popd
if not "%RC%"=="0" (
    echo.
    echo [FAILED] The setup build failed. See the messages above.
    goto fin_erreur
)
if not exist "dist" mkdir "dist"
copy /y "target\release\bundle\nsis\Deezer Lite_%VER%_x64-setup.exe" "dist\Deezer-Lite-Setup.exe" >nul
if errorlevel 1 (
    echo [ERROR] Installer not found for version %VER%.
    goto fin_erreur
)
echo.
echo  ==========================================
echo    Setup created  (version %VER%)
echo  ==========================================
echo    dist\Deezer-Lite-Setup.exe
echo.
rem Double-click: the window stays open to show the result.
if "%~1"=="" pause
goto fin

:fin_erreur
echo.
pause
endlocal
exit /b 1

:fin
endlocal
exit /b 0
