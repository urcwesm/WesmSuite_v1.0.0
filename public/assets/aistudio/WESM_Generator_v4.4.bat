@echo off
TITLE URC-WESM Suite v4.4 Launcher
COLOR 0B
echo ========================================================
echo   URC-WESM Suite v4.4 - Standalone Application Launcher  
echo ========================================================
echo [INFO] Initializing WESM Operations Environment...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0WESM_Generator_v4.4.ps1"
pause
