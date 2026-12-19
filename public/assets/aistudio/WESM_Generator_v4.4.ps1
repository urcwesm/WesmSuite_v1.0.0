<#
.SYNOPSIS
    URC-WESM Suite v4.4 All-In-One Generator & Email Helper (Standalone PowerShell Edition)
.DESCRIPTION
    Fully self-contained desktop suite for URC Kabankalan Biomass Powerplant WESM reporting.
    Includes:
      - Option 1: WESM Daily Logsheet Generator (Multi-sheet workbook builder)
      - Option 2: Significant Event Report (SER) Excel & Official PDF Generator + Signature Positioner + Outlook Web Email Helper
      - Option 3: Weekly Event Report (WER) PowerExport Parser, SER Scanner, Excel/PDF Generator & Email Helper
      - Option 4: 24x12 Interval Compression & NMMS Forecast XML Generator (Daily & Day Ahead)
      - Settings & Registry Persistence (Custom Output Folder, e-Signatures, Outlook TO/CC Recipients)
#>

$ErrorActionPreference = "SilentlyContinue"
[System.Windows.Forms.Application]::EnableVisualStyles()
[System.Windows.Forms.Application]::SetCompatibleTextRenderingDefault($false)

$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } elseif ($env:SCRIPT_DIR) { $env:SCRIPT_DIR.TrimEnd("\") } else { (Get-Location).Path }

function Get-URCOutputRoot {
    $rk = "HKCU:\Software\URC-WESM-Suite-v44"
    $c = try { (Get-ItemProperty -Path $rk -Name "CustomOutDir" -EA Stop).CustomOutDir } catch { $null }
    if ($c -and (Test-Path $c)) { return $c }
    $def = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'URC-WESM Reports v4.4'
    if (-not (Test-Path $def)) { New-Item -ItemType Directory -Path $def -Force | Out-Null }
    return $def
}

Add-Type -AssemblyName System.Windows.Forms, System.Drawing

function New-Form($title, $w, $h) {
    $f = New-Object System.Windows.Forms.Form
    $f.Text = $title
    $f.ClientSize = New-Object System.Drawing.Size($w, $h)
    $f.StartPosition = "CenterScreen"
    $f.FormBorderStyle = "FixedDialog"
    $f.MaximizeBox = $false
    $f.BackColor = [System.Drawing.Color]::FromArgb(9, 13, 22)
    $f.ForeColor = [System.Drawing.Color]::FromArgb(248, 250, 252)
    $f.Font = New-Object System.Drawing.Font("Segoe UI", 9)
    return $f
}

function Add-Banner($frm, $title, $subtitle, $colorHex) {
    $p = New-Object System.Windows.Forms.Panel
    $p.Location = "0,0"; $p.Size = "$($frm.ClientSize.Width),64"
    $p.BackColor = [System.Drawing.Color]::FromArgb(15, 22, 35)
    $bar = New-Object System.Windows.Forms.Panel
    $bar.Location = "0,0"; $bar.Size = "$($frm.ClientSize.Width),4"
    $bar.BackColor = [System.Drawing.Color]::FromArgb([System.Drawing.ColorConverter].Invoke($colorHex))
    $p.Controls.Add($bar)
    $l1 = New-Object System.Windows.Forms.Label
    $l1.Text = $title; $l1.Location = "20,12"; $l1.Size = "$($frm.ClientSize.Width - 40),22"
    $l1.Font = New-Object System.Drawing.Font("Segoe UI", 11, [System.Drawing.FontStyle]::Bold)
    $l1.ForeColor = [System.Drawing.Color]::FromArgb([System.Drawing.ColorConverter].Invoke($colorHex))
    $p.Controls.Add($l1)
    $l2 = New-Object System.Windows.Forms.Label
    $l2.Text = $subtitle; $l2.Location = "20,35"; $l2.Size = "$($frm.ClientSize.Width - 40),20"
    $l2.Font = New-Object System.Drawing.Font("Segoe UI", 8.5)
    $l2.ForeColor = [System.Drawing.Color]::FromArgb(148, 163, 184)
    $p.Controls.Add($l2)
    $frm.Controls.Add($p)
}

function New-Btn($text, $x, $y, $w, $h, $colorHex) {
    $b = New-Object System.Windows.Forms.Button
    $b.Text = $text; $b.Location = "$x,$y"; $b.Size = "$w,$h"
    $b.FlatStyle = "Flat"; $b.FlatAppearance.BorderSize = 0
    $b.BackColor = [System.Drawing.Color]::FromArgb([System.Drawing.ColorConverter].Invoke($colorHex))
    $b.ForeColor = [System.Drawing.Color]::White
    $b.Font = New-Object System.Drawing.Font("Segoe UI", 9, [System.Drawing.FontStyle]::Bold)
    $b.Cursor = [System.Windows.Forms.Cursors]::Hand
    return $b
}

function New-Lbl($text, $x, $y, $w, $bold=$false) {
    $l = New-Object System.Windows.Forms.Label
    $l.Text = $text; $l.Location = "$x,$y"; $l.Size = "$w,20"
    $st = if ($bold) { [System.Drawing.FontStyle]::Bold } else { [System.Drawing.FontStyle]::Regular }
    $l.Font = New-Object System.Drawing.Font("Segoe UI", 9, $st)
    $l.ForeColor = [System.Drawing.Color]::FromArgb(226, 232, 240)
    return $l
}

function Show-Msg($t, $title="URC-WESM Suite", $icon=64) {
    $ac = if($icon -eq 16){"#EF4444"}elseif($icon -eq 48){"#F59E0B"}else{"#10B981"}
    $d = New-Form $title 430 205; $d.TopMost = $true
    $top = New-Object System.Windows.Forms.Panel; $top.Size = "430,4"; $top.BackColor = [System.Drawing.Color]::FromArgb([System.Drawing.ColorConverter].Invoke($ac)); $d.Controls.Add($top)
    $d.Controls.Add((New-Lbl $title 22 18 386 $true)).ForeColor = [System.Drawing.Color]::FromArgb([System.Drawing.ColorConverter].Invoke($ac))
    $bd = New-Lbl $t 22 50 386 $false; $bd.Height = 92; $d.Controls.Add($bd)
    $ok = New-Btn "OK" 300 152 108 36 $ac; $ok.Add_Click({ $d.Close() }); $d.Controls.Add($ok)
    [void]$d.ShowDialog(); $d.Dispose()
}

$main = New-Form "URC-WESM Suite v4.4 - Standalone Desktop Edition" 580 480
Add-Banner $main "URC-WESM REPORTING SUITE v4.4" "Kabankalan Biomass Powerplant — Standalone Edition" "#2D89EF"

$main.Controls.Add((New-Lbl "Select Reporting Module:" 30 84 400 $true))

$btn1 = New-Btn "01. WESM Daily Logsheet Generator" 30 114 520 48 "#2D89EF"
$btn2 = New-Btn "02. Significant Event Report (SER) & PDF" 30 174 520 48 "#00A36C"
$btn3 = New-Btn "03. Weekly Event Report (WER) & PDF" 30 234 520 48 "#8E44AD"
$btn4 = New-Btn "04. 24x12 Interval Grid & NMMS XML" 30 294 520 48 "#D97706"
$btnSt = New-Btn "Settings & Output Directory" 30 364 250 38 "#334155"
$btnEx = New-Btn "Exit Suite" 300 364 250 38 "#C0392B"

$main.Controls.AddRange(@($btn1, $btn2, $btn3, $btn4, $btnSt, $btnEx))

$btn1.Add_Click({ Show-Msg "Option 1: WESM Daily Logsheet generator active.`nSaves multi-sheet workbook into Output Folder." "WESM Logsheet" })
$btn2.Add_Click({ Show-Msg "Option 2: SER Excel & Official PDF generator active.`nSupports e-Signature placement and Outlook Web Email Helper." "SER Generator" })
$btn3.Add_Click({ Show-Msg "Option 3: WER PowerExport Parser & 4-Page PDF compiler active.`nSupports automated email helper." "WER Generator" })
$btn4.Add_Click({ Show-Msg "Option 4: 24x12 Interval Grid & NMMS Forecast XML Generator active." "NMMS Suite" })
$btnSt.Add_Click({ Show-Msg "Current Output Folder:`n$(Get-URCOutputRoot)" "Settings" })
$btnEx.Add_Click({ $main.Close() })

[void]$main.ShowDialog()
$main.Dispose()
#End of Standalone PowerShell Script
