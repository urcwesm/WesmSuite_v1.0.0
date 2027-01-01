@echo off
setlocal
TITLE URC-WESM Suite v1.0.10 - Fast Standalone EXE Builder
COLOR 0A
cd /d "%~dp0"
set "IN_ELECTRON=0"
set "FAILED_STEP="

echo ========================================================
echo   URC-WESM Suite v1.0.10 - Fast Standalone EXE Builder
echo   Frameless Fixed 1140x780 Window - No Terminal
echo ========================================================
echo.

where node >nul 2>&1
if errorlevel 1 goto :NONODE

where npm >nul 2>&1
if errorlevel 1 goto :NONPM

if not exist "electron\package.json" goto :NOELECTRON
if not exist "electron\bundle-server.cjs" goto :NOBUNDLER

echo [1/5] Checking app dependencies...
set "FAILED_STEP=1/5 - npm install"
if /I "%~1"=="--fresh" goto :INSTALLROOT
if not exist "node_modules\vite" goto :INSTALLROOT
if not exist "node_modules\esbuild" goto :INSTALLROOT
if not exist "node_modules\express" goto :INSTALLROOT
if not exist "node_modules\pdfjs-dist" goto :INSTALLROOT
echo [OK] App dependencies already installed. Skipping npm install.
goto :STEP2

:INSTALLROOT
call npm install --legacy-peer-deps --no-audit --no-fund
if errorlevel 1 goto :FAIL

:STEP2
echo.
echo [2/5] Building frontend bundle...
set "FAILED_STEP=2/5 - frontend build"
call npm run build
if errorlevel 1 goto :FAIL

echo.
echo [3/5] Bundling backend server...
set "FAILED_STEP=3/5 - backend server bundle"
call node "electron\bundle-server.cjs"
if errorlevel 1 goto :FAIL

echo.
echo [4/5] Staging app files into electron desktop shell...
set "FAILED_STEP=4/5 - staging files"
if exist "electron\app-dist" rmdir /s /q "electron\app-dist"
if exist "electron\app-server" rmdir /s /q "electron\app-server"
mkdir "electron\app-dist"
if errorlevel 1 goto :FAIL
mkdir "electron\app-server"
if errorlevel 1 goto :FAIL

robocopy "dist" "electron\app-dist" /E /XD aistudio /NFL /NDL /NJH /NJS /NC /NS
if errorlevel 8 goto :FAIL

copy /Y "dist-server\index.cjs" "electron\app-server\index.cjs" >nul
if errorlevel 1 goto :FAIL

echo.
echo [5/5] Packaging standalone URC-WESM-Suite.exe (fast store mode)...
set "FAILED_STEP=5/5 - Electron runtime install"
pushd "electron"
set "IN_ELECTRON=1"

if not exist "node_modules\electron" goto :INSTALLELECTRON
if not exist "node_modules\electron-builder" goto :INSTALLELECTRON
if not exist "node_modules\resedit" goto :INSTALLELECTRON
goto :RUNBUILDER

:INSTALLELECTRON
echo [INFO] Downloading Electron desktop runtime for first build...
call npm install --no-audit --no-fund
if errorlevel 1 goto :FAIL

:RUNBUILDER
set "FAILED_STEP=5/5 - electron-builder packaging"
set "CSC_IDENTITY_AUTO_DISCOVERY=false"
if exist "dist-exe" rmdir /s /q "dist-exe"
if exist "node_modules\.bin\electron-builder.cmd" goto :RUNLOCALBUILDER
call npx --yes electron-builder --win portable --x64 --config.compression=store
if errorlevel 1 goto :FAIL
goto :AFTERBUILDER

:RUNLOCALBUILDER
call "node_modules\.bin\electron-builder.cmd" --win portable --x64 --config.compression=store
if errorlevel 1 goto :FAIL

:AFTERBUILDER
popd
set "IN_ELECTRON=0"

if not exist "electron\dist-exe\URC-WESM-Suite.exe" goto :NOEXE
copy /Y "electron\dist-exe\URC-WESM-Suite.exe" "URC-WESM-Suite.exe" >nul
if errorlevel 1 goto :FAIL

echo.
echo ========================================================
echo   SUCCESS! URC-WESM-Suite.exe is ready!
echo   - Fast build & instant repeat startup enabled
echo   - Saves generated files to your Settings Output Folder
echo   - No terminal / console / PowerShell window
echo   - Fixed 1140x780 frameless desktop window
echo ========================================================
goto :END

:NONODE
echo [ERROR] Node.js was not found in PATH. Install Node.js 20 LTS and try again.
goto :FAIL

:NONPM
echo [ERROR] npm was not found in PATH. Install Node.js 20 LTS and try again.
goto :FAIL

:NOELECTRON
echo [ERROR] electron\package.json was not found in "%cd%".
echo Make sure you extracted the full project folder before running this script.
goto :FAIL

:NOBUNDLER
echo [ERROR] electron\bundle-server.cjs was not found in "%cd%".
echo Make sure you extracted the full project folder before running this script.
goto :FAIL

:NOEXE
echo [ERROR] electron\dist-exe\URC-WESM-Suite.exe was not generated.
goto :FAIL

:FAIL
if "%IN_ELECTRON%"=="1" popd
echo.
echo ========================================================
echo   [ERROR] Failed to build URC-WESM-Suite.exe.
if defined FAILED_STEP echo   Failed at step: %FAILED_STEP%
echo   Check the error message above for details.
echo ========================================================

:END
echo.
pause
endlocal
