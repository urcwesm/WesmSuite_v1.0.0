<#
.SYNOPSIS
    URC-WESM Suite v4.4 EXE Standalone Builder
    Compiles WESM_Generator_v4.4.ps1 into a standalone Windows .exe using PS2EXE.
#>

[CmdletBinding()]
param()

$scriptDir = Split-Path -Parent $MyInvocation.MyCommand.Definition
$sourcePs1 = Join-Path $scriptDir "WESM_Generator_v4.4.ps1"
$outputExe = Join-Path $scriptDir "WESM_Generator_v4.4.exe"

Write-Host "========================================================" -ForegroundColor Cyan
Write-Host "  URC-WESM Suite v4.4 - Standalone EXE Builder          " -ForegroundColor Cyan
Write-Host "========================================================" -ForegroundColor Cyan

if (-not (Test-Path $sourcePs1)) {
    Write-Host "[ERROR] Source script not found at: $sourcePs1" -ForegroundColor Red
    Pause
    exit 1
}

Write-Host "[INFO] Checking for PS2EXE module..." -ForegroundColor Yellow
$ps2exeModule = Get-Module -ListAvailable -Name ps2exe
if (-not $ps2exeModule) {
    Write-Host "[INFO] Installing ps2exe module from PowerShell Gallery..." -ForegroundColor Yellow
    try {
        Set-PSRepository -Name PSGallery -InstallationPolicy Trusted -ErrorAction SilentlyContinue
        Install-Module -Name ps2exe -Scope CurrentUser -Force -ErrorAction Stop
        Write-Host "[SUCCESS] ps2exe installed successfully." -ForegroundColor Green
    } catch {
        Write-Host "[ERROR] Failed to install ps2exe: $_" -ForegroundColor Red
        Write-Host "[HINT] Run PowerShell as Administrator or ensure internet access to PowerShell Gallery." -ForegroundColor Yellow
        Pause
        exit 1
    }
}

Import-Module ps2exe -ErrorAction SilentlyContinue

Write-Host "[INFO] Compiling $sourcePs1 into $outputExe..." -ForegroundColor Yellow
try {
    Invoke-PS2EXE -InputFile $sourcePs1 -OutputFile $outputExe -Title "URC-WESM Suite v4.4" -Version "4.4.0.0" -Company "Universal Robina Corporation" -Copyright "KBFPP WESM Operations" -noConsole -noconfig -noMultiThreading
    
    Write-Host "========================================================" -ForegroundColor Green
    Write-Host "  SUCCESS! Standalone EXE generated at:                 " -ForegroundColor Green
    Write-Host "  $outputExe                                            " -ForegroundColor Yellow
    Write-Host "========================================================" -ForegroundColor Green
} catch {
    Write-Host "[ERROR] Compilation failed: $_" -ForegroundColor Red
}

Write-Host ""
Write-Host "Press any key to exit..." -ForegroundColor Cyan
[void][System.Console]::ReadKey($true)
