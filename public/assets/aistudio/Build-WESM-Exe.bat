@echo off
TITLE URC-WESM Suite v4.4 EXE Builder
COLOR 0A
echo ========================================================
echo   URC-WESM Suite v4.4 - Standalone EXE Builder         
echo ========================================================
echo [INFO] Running EXE compiler script...
powershell -NoProfile -ExecutionPolicy Bypass -File "%~dp0Build-WESM-Exe.ps1"
pause
