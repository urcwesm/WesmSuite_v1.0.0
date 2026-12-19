$ScriptDir = if ($PSScriptRoot) { $PSScriptRoot } elseif ($env:SCRIPT_DIR) { $env:SCRIPT_DIR.TrimEnd("\") } else { (Get-Location).Path }
function Get-URCOutputRoot {
    $rk = "HKCU:\Software\URC-WESM-Suite-v44-test"
    $c = try { (Get-ItemProperty -Path $rk -Name "CustomOutDir" -EA Stop).CustomOutDir } catch { $null }
    if ($c -and (Test-Path $c)) { return $c }
    $def = Join-Path ([Environment]::GetFolderPath('MyDocuments')) 'URC-WESM Reports v4.4_test'
    if (-not (Test-Path $def)) { New-Item -ItemType Directory -Path $def -Force | Out-Null }
    return $def
}
$createdNew = $false
$script:AppMutex = New-Object System.Threading.Mutex($true, "Global\URC_WESM_Suite_SingleInstance_v44_test", [ref]$createdNew)
if (-not $createdNew) {
    Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);' -Name Win32Dup -Namespace URC -EA SilentlyContinue
    Get-Process -Name "WESM_All_In_One_Generator_v4.4" -EA SilentlyContinue | Where-Object { $_.Id -ne $PID -and $_.MainWindowHandle -ne 0 } | ForEach-Object { [void][URC.Win32Dup]::ShowWindow($_.MainWindowHandle, 9); [void][URC.Win32Dup]::SetForegroundWindow($_.MainWindowHandle) }
    exit
}
Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
Add-Type -MemberDefinition '[DllImport("shell32.dll")] public static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string id);' -Name Win32AppId -Namespace URC -EA SilentlyContinue; [void][URC.Win32AppId]::SetCurrentProcessExplicitAppUserModelID("URC.WESM.Suite.v44.Test"); $aid="HKCU:\Software\Classes\AppUserModelId\URC.WESM.Suite.v44.Test"; if(-not(Test-Path $aid)){New-Item $aid -Force|Out-Null}; Set-ItemProperty $aid "DisplayName" "URC-WESM Suite"; $ip=Join-Path $ScriptDir "gen.ico"; if(Test-Path $ip){Set-ItemProperty $aid "IconUri" $ip}
function Ensure-XlBlocker { if (-not ([Management.Automation.PSTypeName]'XlBlocker').Type) { Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class XlBlocker { public static uint Pid; static IntPtr hk; delegate void WinEventDelegate(IntPtr h,uint e,IntPtr hwnd,int idO,int idC,uint t,uint ms); static WinEventDelegate cb = OnShow; [DllImport("user32.dll")] static extern IntPtr SetWinEventHook(uint a,uint b,IntPtr m,WinEventDelegate f,uint p,uint t,uint fl); [DllImport("user32.dll")] static extern bool UnhookWinEvent(IntPtr h); [DllImport("user32.dll")] static extern uint GetWindowThreadProcessId(IntPtr h,out uint p); [DllImport("user32.dll")] static extern bool ShowWindow(IntPtr h,int c); static void OnShow(IntPtr h,uint e,IntPtr hwnd,int idO,int idC,uint t,uint ms){ if(idO==0 && hwnd!=IntPtr.Zero && Pid!=0){ uint wp; GetWindowThreadProcessId(hwnd,out wp); if(wp==Pid) ShowWindow(hwnd,0); } } public static void Start(uint pid){ Pid=pid; hk=SetWinEventHook(0x8002,0x8002,IntPtr.Zero,cb,pid,0,0); } public static void Stop(){ Pid=0; if(hk!=IntPtr.Zero){ UnhookWinEvent(hk); hk=IntPtr.Zero; } } }' -EA SilentlyContinue } }
# Lazy-loaded UIA
Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h); [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c); [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);' -Name Win32Edge -Namespace URC -EA SilentlyContinue
function Set-SafeClip([string]$t){ if(![string]::IsNullOrEmpty($t)){ try{[Windows.Forms.Clipboard]::SetDataObject($t,$true,6,50)}catch{} } }
function Write-AppLog([string]$m){ $l="[$(Get-Date -Format 'HH:mm:ss')] $m"; if(!$script:SessionLogs){$script:SessionLogs=New-Object Collections.ArrayList}; [void]$script:SessionLogs.Add($l); if($script:lstLog -and !$script:lstLog.IsDisposed){[void]$script:lstLog.Items.Add($l); $script:lstLog.TopIndex=$script:lstLog.Items.Count-1} }
Add-Type -MemberDefinition '[DllImport("user32.dll")] public static extern IntPtr SendMessage(IntPtr h, int m, IntPtr w, IntPtr l);' -Name Win32Ico -Namespace URC -EA SilentlyContinue; Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class WinPin {
  [StructLayout(LayoutKind.Sequential)] public struct PK { public Guid f; public uint p; }
  [StructLayout(LayoutKind.Explicit)] public struct PV { [FieldOffset(0)] public ushort vt; [FieldOffset(8)] public IntPtr ptr; }
  [ComImport, Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"), InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
  interface IPS { int GetCount(out uint c); int GetAt(uint i, out PK k); int GetValue(ref PK k, out PV v); int SetValue(ref PK k, ref PV v); int Commit(); }
  [DllImport("shell32.dll")] static extern int SHGetPropertyStoreForWindow(IntPtr h, ref Guid g, out IPS s);
  public static void Stamp(IntPtr h, string exe) {
    Guid g = new Guid("886D8EEB-8CF2-4446-8D02-CDBA1DBDCF99"); IPS s;
    if (SHGetPropertyStoreForWindow(h, ref g, out s) != 0) return;
    Guid f = new Guid("9F4C2855-9F79-4B39-A8D0-E1D42DE1D5F3");
    SetS(s, f, 5, "URC.WESM.Suite.v44.Test"); SetS(s, f, 2, exe); SetS(s, f, 3, exe + ",0"); SetS(s, f, 4, "URC-WESM Suite"); s.Commit();
  }
  static void SetS(IPS s, Guid f, uint p, string val) { PK k = new PK{f=f,p=p}; PV v = new PV{vt=31,ptr=Marshal.StringToCoTaskMemUni(val)}; s.SetValue(ref k, ref v); Marshal.FreeCoTaskMem(v.ptr); }
}' -EA SilentlyContinue
function Set-WinTaskIcon($frm){ try{ $p=Join-Path $ScriptDir "gen.ico"; if(Test-Path $p){ $ic=New-Object Drawing.Icon($p,48,48); $frm.Icon=$ic; [void][URC.Win32Ico]::SendMessage($frm.Handle,0x80,[IntPtr]1,$ic.Handle); [void][URC.Win32Ico]::SendMessage($frm.Handle,0x80,[IntPtr]0,$ic.Handle) }; $ex=Join-Path $ScriptDir "WESM_All_In_One_Generator_v4.4_test.exe"; if(Test-Path $ex){ [WinPin]::Stamp($frm.Handle,$ex) } }catch{} }
function Attach-SessionLog($f){ Set-WinTaskIcon $f; $global:URCActiveDash=$f; $f.Text="URC-WESM Suite - All-In-One Generator v4.4 [TEST]"; $cw=$f.ClientSize.Width; $ch=$f.ClientSize.Height; $f.ClientSize=New-Object Drawing.Size($cw,($ch+78)); $lb=New-Object Windows.Forms.Label; $lb.Text="SESSION ACTIVITY LOG (CLEARS ON RESTART)"; $lb.Location="16,$($ch+4)"; $lb.Size="$($cw-32),16"; $lb.ForeColor="#38BDF8"; $lb.Font="Segoe UI,7.5,style=Bold"; $f.Controls.Add($lb); $script:lstLog=New-Object Windows.Forms.ListBox; $script:lstLog.Location="16,$($ch+22)"; $script:lstLog.Size="$($cw-32),48"; $script:lstLog.BackColor="#0B1120"; $script:lstLog.ForeColor="#A7F3D0"; $script:lstLog.BorderStyle="FixedSingle"; $script:lstLog.Font="Consolas,8"; $f.Controls.Add($script:lstLog); if($script:SessionLogs){foreach($x in $script:SessionLogs){[void]$script:lstLog.Items.Add($x)}}; Apply-ThemeToTree $f (Get-CurTheme); $tOk = try { (Get-TplParts).Count } catch { 0 }; $o4r=(Get-ItemProperty "HKCU:\Software\URC-WESM-Suite-v44-test" -Name "Option4TemplateRaw" -EA SilentlyContinue).Option4TemplateRaw; if(-not $o4r){ $xf=Join-Path $ScriptDir "Option4Template.xlsm"; if(Test-Path $xf){ $o4r=[Convert]::ToBase64String([IO.File]::ReadAllBytes($xf)); Set-ItemProperty "HKCU:\Software\URC-WESM-Suite-v44-test" -Name "Option4TemplateRaw" -Value $o4r -Type String } }; if($o4r){ $tOk++ }; Write-AppLog "Dashboard active (v4.4) - Zero-Disk Registry Templates ($tOk/4 OK)" }
function Select-OutlookBrowser($owner) {
    $bf = New-Form "SELECT BROWSER FOR OUTLOOK WEB" 400 265; $bf.TopMost = $true; $bf.Add_Shown({ $this.Activate(); $this.BringToFront() })
    Add-Banner $bf "CHOOSE WEB BROWSER" "Launch https://cloud.microsoft" "#0284C7"; $script:PickBr = $null
    $b1 = New-Btn "Mozilla Firefox" 24 88 168 42 "#EA580C"; $b1.Add_Click({ $script:PickBr = "firefox"; $bf.Close() }); $bf.Controls.Add($b1)
    $b2 = New-Btn "Microsoft Edge" 208 88 168 42 "#0078D4"; $b2.Add_Click({ $script:PickBr = "msedge"; $bf.Close() }); $bf.Controls.Add($b2)
    $b3 = New-Btn "Google Chrome" 24 140 168 42 "#0F766E"; $b3.Add_Click({ $script:PickBr = "chrome"; $bf.Close() }); $bf.Controls.Add($b3)
    $b4 = New-Btn "System Default" 208 140 168 42 "#334155"; $b4.Add_Click({ $script:PickBr = "default"; $bf.Close() }); $bf.Controls.Add($b4)
    if ($owner) { [void]$bf.ShowDialog($owner) } else { [void]$bf.ShowDialog() }; $bf.Dispose(); return $script:PickBr
}
function Get-ResolvedBrowser($br) {
    if ($br -ne "default") { return $br }
    try { $p = (Get-ItemProperty "HKCU:\Software\Microsoft\Windows\Shell\Associations\UrlAssociations\https\UserChoice" -EA Stop).ProgId
        if ($p -match "Chrome") { return "chrome" }; if ($p -match "Firefox") { return "firefox" }; if ($p -match "Brave") { return "brave" } } catch {}
    return "msedge"
}
function Get-OutlookTabs($procName) { Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes -EA SilentlyContinue;
    $hits = @()
    foreach ($p in (Get-Process $procName -EA SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })) {
        try { $cand = [Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
            foreach ($el in $cand.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)) {
                if ($el.Current.Name -like "*Outlook*" -and $el.Current.ControlType.ProgrammaticName -match "TabItem") { $hits += @{ Win=$cand; El=$el; Hwnd=$p.MainWindowHandle } }
            } } catch {} }
    return $hits
}
function Wait-UIAElement($procName, $matchName, $typeRegex, $timeoutSec, $onlyHwnd=[IntPtr]::Zero) {
    $deadline = (Get-Date).AddSeconds($timeoutSec)
    while ((Get-Date) -lt $deadline) {
        foreach ($p in (Get-Process $procName -EA SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and ($onlyHwnd -eq [IntPtr]::Zero -or $_.MainWindowHandle -eq $onlyHwnd) })) {
            try { $cand = [Windows.Automation.AutomationElement]::FromHandle($p.MainWindowHandle)
                foreach ($el in $cand.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)) {
                    if ($el.Current.Name -like $matchName -and $el.Current.ControlType.ProgrammaticName -match $typeRegex) { return @{ Win=$cand; El=$el; Hwnd=$p.MainWindowHandle } }
                } } catch {} }
        Start-Sleep -Milliseconds 250
    }; return $null
}
function Start-OutlookWebAutoFill($ef, $to, $cc, $subj, $body, $btnAttach) {
    $picked = Select-OutlookBrowser $ef; if (!$picked) { return }
    $warnMsg = "HANDS-FREE AUTO-FILL WARNING`n`nDo NOT move your mouse or press any keys on your keyboard while Outlook Web is loading and auto-filling.`n`nClick 'Yes, Proceed' to start."
    if (-not (Show-Ask $warnMsg "Do Not Use Mouse or Keyboard")) { return } $br = Get-ResolvedBrowser $picked; $ef.TopMost = $false; $ws = New-Object -ComObject WScript.Shell
    $u = "https://outlook." + "cloud.microsoft/mail/"
    Add-Type -AssemblyName UIAutomationClient,UIAutomationTypes -EA SilentlyContinue
    $targetHwnd = [IntPtr]::Zero
    Write-AppLog "Opening dedicated Outlook Web window in $br..."
    $preH = @(Get-Process $br -EA SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 } | ForEach-Object { $_.MainWindowHandle })
    $nwArg = if ($br -eq "firefox") { "-new-window" } else { "--new-window" }
    Start-Process "$br.exe" -ArgumentList @($nwArg, $u)
    for ($w=0; $w -lt 24 -and $targetHwnd -eq [IntPtr]::Zero; $w++) {
        Start-Sleep -Milliseconds 250
        $nh = @(Get-Process $br -EA SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 -and $_.MainWindowHandle -notin $preH } | Select-Object -First 1)
        if ($nh.Count -gt 0) { $targetHwnd = $nh[0].MainWindowHandle }
    }
    if ($targetHwnd -ne [IntPtr]::Zero) { [void][URC.Win32Edge]::SetForegroundWindow($targetHwnd) }
    $homeHit = Wait-UIAElement $br "Home" "TabItem|Button" 15 $targetHwnd; if (!$homeHit) { Write-AppLog "Stopped: Outlook Mail ribbon did not load in $br."; $ef.TopMost = $true; return }
    $targetHwnd = $homeHit.Hwnd
    if ([URC.Win32Edge]::IsIconic($targetHwnd)) { [void][URC.Win32Edge]::ShowWindow($targetHwnd, 9) }; [void][URC.Win32Edge]::SetForegroundWindow($targetHwnd); Start-Sleep -Milliseconds 400
    try { $homeHit.El.GetCurrentPattern([Windows.Automation.SelectionItemPattern]::Pattern).Select() } catch { try { $homeHit.El.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() } catch {} }; Start-Sleep -Milliseconds 700
    $hit = Wait-UIAElement $br "*New mail*" "Button|SplitButton" 6 $targetHwnd; if (!$hit) { Write-AppLog "Stopped: 'New mail' button not visible after clicking Home."; $ef.TopMost = $true; return }
    [void][URC.Win32Edge]::SetForegroundWindow($targetHwnd); try { $hit.El.GetCurrentPattern([Windows.Automation.InvokePattern]::Pattern).Invoke() } catch { $ws.SendKeys("n") }; Start-Sleep -Seconds 1
    $snd = Wait-UIAElement $br "Send" "Button|SplitButton" 8 $targetHwnd; if (!$snd) { Write-AppLog "Stopped: Compose pane (Send button) did not appear."; $ef.TopMost = $true; return }
    [void][URC.Win32Edge]::SetForegroundWindow($targetHwnd); Start-Sleep -Milliseconds 350
    if ($to) { [System.Windows.Forms.Clipboard]::SetText($to); Start-Sleep -Milliseconds 120; $ws.SendKeys("^v"); Start-Sleep -Milliseconds 350; $ws.SendKeys("{ENTER}"); Start-Sleep -Milliseconds 250 }; $ws.SendKeys("{TAB}"); Start-Sleep -Milliseconds 200
    if ($cc) { [System.Windows.Forms.Clipboard]::SetText($cc); Start-Sleep -Milliseconds 120; $ws.SendKeys("^v"); Start-Sleep -Milliseconds 350; $ws.SendKeys("{ENTER}"); Start-Sleep -Milliseconds 250 }; $ws.SendKeys("{TAB}"); Start-Sleep -Milliseconds 200
    if ($subj) { [System.Windows.Forms.Clipboard]::SetText($subj); Start-Sleep -Milliseconds 120; $ws.SendKeys("^v"); Start-Sleep -Milliseconds 200 }; $ws.SendKeys("{TAB}"); Start-Sleep -Milliseconds 200
    if ($body) { [System.Windows.Forms.Clipboard]::SetText($body); Start-Sleep -Milliseconds 120; $ws.SendKeys("^v"); Start-Sleep -Milliseconds 200 }
    [System.Windows.Forms.Application]::DoEvents(); Write-AppLog "Completed verified Outlook auto-fill."; $ef.TopMost = $true; $ef.Activate(); if ($btnAttach) { $btnAttach.PerformClick() }
}
$ScriptDir = if ($PSScriptRoot) {
    $PSScriptRoot
} elseif ($env:SCRIPT_DIR) {
    $env:SCRIPT_DIR.TrimEnd('\')
} elseif ([System.AppDomain]::CurrentDomain.BaseDirectory) {
    [System.AppDomain]::CurrentDomain.BaseDirectory.TrimEnd('\')
} else {
    (Get-Location).Path
}
$script:TodayOffset = 0

$script:AppIcon = $null
try {
    $ea = [System.Reflection.Assembly]::GetEntryAssembly()
    if ($ea) {
        $rn = $ea.GetManifestResourceNames() | Where-Object { $_ -like "*.ico" } | Select-Object -First 1
        if ($rn) { $script:AppIcon = New-Object System.Drawing.Icon($ea.GetManifestResourceStream($rn)) }
    }
    if (-not $script:AppIcon) {
        $ico = Get-Item (Join-Path $ScriptDir "gen.ico") -EA SilentlyContinue; if (-not $ico) { $ico = Get-ChildItem -Path $ScriptDir -Filter "*.ico" -EA SilentlyContinue | Select-Object -First 1 }
        if ($ico) { $script:AppIcon = New-Object System.Drawing.Icon($ico.FullName) }
    }
} catch {}

function Clear-OldTempStaging {
    $cutoff = (Get-Date).AddHours(-24)
    Get-ChildItem -Path $env:TEMP -Directory -ErrorAction SilentlyContinue |
        Where-Object { ($_.Name -like "SER_Attach_*" -or $_.Name -like "WER_Attach_*") -and $_.CreationTime -lt $cutoff } |
        Remove-Item -Recurse -Force -ErrorAction SilentlyContinue
}

function Load-AppCfg {
    $d = @{ Sig2Path=""; Sig2RelX=0.0; Sig2RelY=14.0; Sig2PtW=110.0; Sig2PtH=40.0; Sig3Path=""; Sig3RelX=10.0; Sig3RelY=15.0; Sig3PtW=110.0; Sig3PtH=40.0; PowerExportDir=$ScriptDir; SigRootDir=""; SERTo="Hernane.Bocol@urc.com.ph; iedgenco@erc.ph; outagereports@erc.ph"; SERCC="Roselia.Matillano@urc.com.ph; jayvee.sotomango@urc.com.ph; Ryan.Lazo@urc.com.ph; sugar.galve@durbi.com.ph"; WERTo="`"ERC IED GenCo`" <iedgenco@erc.ph>; `"Jean Rose E. Villagracia`" <jrevillagracia@erc.ph>"; WERCC="<Hernane.Bocol@urc.com.ph>; `"Roselia T. Matillano`" <Roselia.Matillano@urc.com.ph>; `"Glenn Nicolas Guinanao`" <Glenn.Guinanao@urc.com.ph>" }
    $rk = "HKCU:\Software\URC-WESM-Suite-v44-test"
    if (Test-Path $rk) {
        $p = Get-ItemProperty $rk -ErrorAction SilentlyContinue
        foreach ($k in @($d.Keys)) { if ($null -ne $p.$k -and "$($p.$k)" -ne "") { $d[$k] = $p.$k } }
    }
    return $d
}
function Save-AppCfg($cfg) {
    $rk = "HKCU:\Software\URC-WESM-Suite-v44-test"
    if (-not (Test-Path $rk)) { New-Item -Path $rk -Force | Out-Null }
    foreach ($k in $cfg.Keys) { Set-ItemProperty -Path $rk -Name $k -Value $cfg[$k] -ErrorAction SilentlyContinue }
}
$script:AppCfg = Load-AppCfg

function Show-Msg($t, $title="URC-WESM Suite", $icon=64) {
    $ac = if($icon -eq 16){"#EF4444"}elseif($icon -eq 48){"#F59E0B"}else{"#10B981"}
    $d = New-Form $title 430 205; $d.TopMost = $true; $d.KeyPreview = $true; $d.Add_KeyDown({ if ($_.KeyCode -in @("Escape","Return")) { $d.Close() } })
    $top = New-Object System.Windows.Forms.Panel; $top.Size = "430,4"; $top.BackColor = $ac; $d.Controls.Add($top)
    $hd = New-Lbl $title 22 18 386 $true; $hd.Height = 26; $hd.Font = "Segoe UI, 11, style=Bold"; $hd.ForeColor = $ac; $d.Controls.Add($hd)
    $bd = New-Lbl $t 22 50 386 $false; $bd.Height = 92; $bd.ForeColor = "#E2E8F0"; $d.Controls.Add($bd)
    $ok = New-Btn "OK" 300 152 108 36 $ac; $ok.Add_Click({ $d.Close() }); $d.Controls.Add($ok)
    $ow = [System.Windows.Forms.Form]::ActiveForm; if ($ow -and -not $ow.IsDisposed) { [void]$d.ShowDialog($ow) } else { [void]$d.ShowDialog() }; $d.Dispose()
}
function Resolve-OutPath($p, [switch]$IsDir) {
    if (-not (Test-Path $p)) { return $p }

    $itemName = [System.IO.Path]::GetFileName($p)
    $parentDir = [System.IO.Path]::GetFileName([System.IO.Path]::GetDirectoryName($p))
    $infoText = ""
    try {
        $fi = Get-Item -LiteralPath $p -Force
        $ts = $fi.LastWriteTime.ToString("MMM dd, yyyy  hh:mm tt")
        if ($IsDir) {
            $cnt = @(Get-ChildItem -LiteralPath $p -File -ErrorAction SilentlyContinue).Count
            $infoText = "Folder: $parentDir   |   Contains $cnt file(s)   |   Modified: $ts"
        } else {
            $kb = [Math]::Round($fi.Length / 1KB, 1)
            $infoText = "Folder: $parentDir   |   Size: $kb KB   |   Modified: $ts"
        }
    } catch { $infoText = "Location: $parentDir" }

    $dir = [System.IO.Path]::GetDirectoryName($p)
    $base = [System.IO.Path]::GetFileNameWithoutExtension($p)
    $ext = if ($IsDir) { "" } else { [System.IO.Path]::GetExtension($p) }
    $n = 1; do { $cand = Join-Path $dir "$base ($n)$ext"; $n++ } while (Test-Path $cand)
    $nextName = [System.IO.Path]::GetFileName($cand)

    $dlg = New-Object System.Windows.Forms.Form
    $dlg.Text = "Duplicate Item Detected"
    $dlg.AutoScaleMode = [System.Windows.Forms.AutoScaleMode]::None
    $dlg.ClientSize = New-Object System.Drawing.Size(580, 315)
    $dlg.StartPosition = "CenterScreen"
    $dlg.FormBorderStyle = "FixedDialog"
    $dlg.MaximizeBox = $false
    $dlg.MinimizeBox = $false
    $dlg.BackColor = [System.Drawing.Color]::FromArgb(15, 22, 35)
    $dlg.TopMost = $true

    $bar = New-Object System.Windows.Forms.Panel
    $bar.Location = "0,0"; $bar.Size = "580,5"; $bar.BackColor = [System.Drawing.Color]::FromArgb(245, 158, 11)
    $dlg.Controls.Add($bar)

    $lblTag = New-Object System.Windows.Forms.Label
    $lblTag.Text = "$([char]0x25CF)  DUPLICATE DETECTED  $([char]0x2022)  CHOOSE ACTION"
    $lblTag.Location = "24,18"; $lblTag.Size = "532,20"
    $lblTag.Font = New-Object System.Drawing.Font("Segoe UI", 8.5, [System.Drawing.FontStyle]::Bold)
    $lblTag.ForeColor = [System.Drawing.Color]::FromArgb(251, 191, 36)
    $dlg.Controls.Add($lblTag)

    $lblHead = New-Object System.Windows.Forms.Label
    $lblHead.Text = "This $(if($IsDir){'folder'}else{'file'}) already exists in the output directory:"
    $lblHead.Location = "24,42"; $lblHead.Size = "532,24"
    $lblHead.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Regular)
    $lblHead.ForeColor = [System.Drawing.Color]::FromArgb(203, 213, 225)
    $dlg.Controls.Add($lblHead)

    $card = New-Object System.Windows.Forms.Panel
    $card.Location = "24,72"; $card.Size = "532,102"
    $card.BackColor = [System.Drawing.Color]::FromArgb(30, 41, 59)
    $dlg.Controls.Add($card)

    $lblFile = New-Object System.Windows.Forms.Label
    $lblFile.Text = $itemName
    $lblFile.Location = "14,12"; $lblFile.Size = "504,48"
    $lblFile.Font = New-Object System.Drawing.Font("Segoe UI", 10, [System.Drawing.FontStyle]::Bold)
    $lblFile.ForeColor = [System.Drawing.Color]::White
    $card.Controls.Add($lblFile)

    $lblMeta = New-Object System.Windows.Forms.Label
    $lblMeta.Text = $infoText
    $lblMeta.Location = "14,66"; $lblMeta.Size = "504,26"
    $lblMeta.Font = New-Object System.Drawing.Font("Segoe UI", 8.5)
    $lblMeta.ForeColor = [System.Drawing.Color]::FromArgb(148, 163, 184)
    $card.Controls.Add($lblMeta)

    $lblHint = New-Object System.Windows.Forms.Label
    $lblHint.Text = "Auto-Rename will save as:  $nextName"
    $lblHint.Location = "24,184"; $lblHint.Size = "532,42"
    $lblHint.Font = New-Object System.Drawing.Font("Segoe UI", 8.5, [System.Drawing.FontStyle]::Italic)
    $lblHint.ForeColor = [System.Drawing.Color]::FromArgb(52, 211, 153)
    $dlg.Controls.Add($lblHint)

    $script:dupChoice = "Cancel"

    $bRen = New-Object System.Windows.Forms.Button
    $bRen.Text = "Auto-Rename ($($n - 1))"
    $bRen.Location = "24,242"; $bRen.Size = "190,42"
    $bRen.FlatStyle = "Flat"; $bRen.FlatAppearance.BorderSize = 0
    $bRen.BackColor = [System.Drawing.Color]::FromArgb(5, 150, 105); $bRen.ForeColor = "White"
    $bRen.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
    $bRen.Add_Click({ $script:dupChoice = "Rename"; $dlg.Close() })

    $bOvr = New-Object System.Windows.Forms.Button
    $bOvr.Text = "Overwrite Existing"
    $bOvr.Location = "226,242"; $bOvr.Size = "190,42"
    $bOvr.FlatStyle = "Flat"; $bOvr.FlatAppearance.BorderSize = 0
    $bOvr.BackColor = [System.Drawing.Color]::FromArgb(217, 119, 6); $bOvr.ForeColor = "White"
    $bOvr.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
    $bOvr.Add_Click({ $script:dupChoice = "Overwrite"; $dlg.Close() })

    $bCan = New-Object System.Windows.Forms.Button
    $bCan.Text = "Cancel"
    $bCan.Location = "428,242"; $bCan.Size = "128,42"
    $bCan.FlatStyle = "Flat"; $bCan.FlatAppearance.BorderSize = 0
    $bCan.BackColor = [System.Drawing.Color]::FromArgb(51, 65, 85); $bCan.ForeColor = "White"
    $bCan.Font = New-Object System.Drawing.Font("Segoe UI", 9.5, [System.Drawing.FontStyle]::Bold)
    $bCan.Add_Click({ $script:dupChoice = "Cancel"; $dlg.Close() })

    $dlg.Controls.AddRange(@($bRen, $bOvr, $bCan))
    $dlg.AcceptButton = $bRen
    $dlg.CancelButton = $bCan
    [System.Media.SystemSounds]::Exclamation.Play()
    $ow = [System.Windows.Forms.Form]::ActiveForm; if ($ow -and -not $ow.IsDisposed) { [void]$dlg.ShowDialog($ow) } else { [void]$dlg.ShowDialog() }; $dlg.Dispose()

    if ($script:dupChoice -eq "Overwrite") { return $p }
    if ($script:dupChoice -eq "Rename") { return $cand }
    return ""
}
function Show-Ask($t, $title="Confirm Action") {
    $script:askRes = $false; $d = New-Form $title 430 255; $d.TopMost = $true; $d.KeyPreview = $true; $d.Add_KeyDown({ if ($_.KeyCode -eq "Escape") { $d.Close() } })
    $top = New-Object System.Windows.Forms.Panel; $top.Size = "430,4"; $top.BackColor = "#F59E0B"; $d.Controls.Add($top)
    $hd = New-Lbl $title 22 18 386 $true; $hd.Height = 26; $hd.Font = "Segoe UI, 11, style=Bold"; $hd.ForeColor = "#F59E0B"; $d.Controls.Add($hd)
    $bd = New-Lbl $t 22 50 386 $false; $bd.Height = 140; $bd.ForeColor = "#E2E8F0"; $d.Controls.Add($bd)
    $bY = New-Btn "Yes, Proceed" 174 202 122 36 "#10B981"; $bY.Add_Click({ $script:askRes = $true; $d.Close() }); $d.Controls.Add($bY)
    $bN = New-Btn "Cancel" 304 202 104 36 "#334155"; $bN.Add_Click({ $d.Close() }); $d.Controls.Add($bN)
    $ow = [System.Windows.Forms.Form]::ActiveForm; if ($ow -and -not $ow.IsDisposed) { [void]$d.ShowDialog($ow) } else { [void]$d.ShowDialog() }; $d.Dispose(); return $script:askRes
}
function Get-TplParts {
    if ($script:TplCache -and $script:TplCache.Count -eq 3) { return $script:TplCache }
    $rk = 'HKCU:\Software\URC-WESM-Suite-v44-test'; $raw = (Get-ItemProperty $rk -Name 'TemplatesRaw' -EA SilentlyContinue).TemplatesRaw
    if (-not $raw) { $par = Split-Path $ScriptDir -Parent; foreach ($f in @((Join-Path $ScriptDir 'Templates.dat'), (Join-Path $par 'v 4.1\Templates.dat'), (Join-Path $par 'v 4.2\Templates.dat'))) { if (Test-Path $f) { $raw = [IO.File]::ReadAllText($f); break } }; if ($raw) { New-Item $rk -Force | Out-Null; Set-ItemProperty $rk -Name 'TemplatesRaw' -Value $raw } }
    if (-not $raw) { throw 'TemplatesRaw not found.' }; $script:TplCache = $raw.Split('|'); return $script:TplCache
}
function Get-WESMTemplate { return (Get-TplParts)[0] }
function Get-SERTemplate  { return (Get-TplParts)[1] }
function Get-WERTemplate  { return (Get-TplParts)[2] }
function Style-DarkCtrls($parent) {
    foreach ($c in $parent.Controls) {
        $t = $c.GetType().Name
        if ($t -in @("TextBox","ComboBox","ListBox","NumericUpDown")) { $c.BackColor = "#111827"; $c.ForeColor = "#F8FAFC"; if ($t -in @("TextBox","ListBox")) { $c.BorderStyle = "FixedSingle" }; if ($t -eq "ComboBox") { $c.FlatStyle = "Flat" } }
        elseif ($t -eq "DateTimePicker") {
            $c.CalendarMonthBackground = "#111827"; $c.CalendarForeColor = "#F8FAFC"; $c.CalendarTitleBackColor = "#334155"; $c.CalendarTitleForeColor = "#38BDF8"
        }
        elseif ($t -in @("GroupBox","CheckBox","RadioButton")) { $c.ForeColor = "#E2E8F0" }
        if ($c.HasChildren) { Style-DarkCtrls $c }
    }
}
function New-Form($t, $w, $h) {
    $mwHook = { param($fObj, $e)
        $pt = [System.Windows.Forms.Cursor]::Position
        function Walk-DP($p) { foreach ($c in $p.Controls) {
            if ($c -is [System.Windows.Forms.DateTimePicker] -and $c.Visible -and $c.RectangleToScreen($c.ClientRectangle).Contains($pt)) {
                try { $c.Value = $c.Value.AddDays($(if ($e.Delta -gt 0) { 1 } else { -1 })) } catch {}; return $true
            }
            if ($c.HasChildren -and (Walk-DP $c)) { return $true }
        }; return $false }
        [void](Walk-DP $fObj)
    }
    $f = New-Object System.Windows.Forms.Form; $f.Text = $t; $f.ClientSize = "$w,$h"; $f.StartPosition = "CenterScreen"; $f.FormBorderStyle = "FixedSingle"; $f.MaximizeBox = $false; $f.BackColor = "#080D1A"; $f.ForeColor = "#F8FAFC"; $f.Font = "Segoe UI, 9.5"; $f.KeyPreview = $true; $f.Add_MouseWheel($mwHook)
    $f.Add_KeyDown({ if ($_.KeyCode -eq "Escape" -and $this.Text -notlike "URC-WESM  |*") { $this.Close() } elseif ($_.KeyCode -in @("S","T") -and $this.Text -like "URC-WESM  |*") { Show-SettingsMenu } })
    $f.Add_Shown({ Style-DarkCtrls $this; Apply-ThemeToTree $this (Get-CurTheme) })
    if ($script:AppIcon) { $f.Icon = $script:AppIcon }
    return $f
}
function Add-Banner($f, $t, $sub, $hex) { $p = New-Object System.Windows.Forms.Panel; $p.Size = "$($f.ClientSize.Width),70"; $p.BackColor = "#111827"; $f.Controls.Add($p); $bar = New-Object System.Windows.Forms.Panel; $bar.Size = "5,70"; $bar.BackColor = $hex; $p.Controls.Add($bar); $bd = New-Object System.Windows.Forms.Panel; $bd.Location = "0,69"; $bd.Size = "$($f.ClientSize.Width),1"; $bd.BackColor = "#334155"; $p.Controls.Add($bd); $l1 = New-Object System.Windows.Forms.Label; $l1.Text = $t; $l1.Font = "Segoe UI, 12, style=Bold"; $l1.ForeColor = "#F8FAFC"; $l1.Location = "20,12"; $l1.Size = "$($f.ClientSize.Width-34),25"; $p.Controls.Add($l1); $l2 = New-Object System.Windows.Forms.Label; $l2.Text = $sub; $l2.Font = "Segoe UI, 8.5"; $l2.ForeColor = "#94A3B8"; $l2.Location = "20,39"; $l2.Size = "$($f.ClientSize.Width-34),20"; $p.Controls.Add($l2) }
function Resolve-IconColor($fg) {
    if ($fg -is [System.Drawing.Color] -and -not $fg.IsEmpty) { return $fg }
    if ($fg -is [string] -and $fg.StartsWith("#")) {
        try { return [System.Drawing.ColorTranslator]::FromHtml($fg) } catch {}
    }
    return [System.Drawing.Color]::White
}

function Get-LargeModuleIcon([string]$txt, $fg) {
    $c = Resolve-IconColor $fg
    $bmp = New-Object System.Drawing.Bitmap(46, 46)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = "AntiAlias"
    $badgeBrush = New-Object System.Drawing.SolidBrush([System.Drawing.Color]::FromArgb(48, 255, 255, 255))
    $g.FillEllipse($badgeBrush, 1, 1, 43, 43)
    $badgeBrush.Dispose()
    $p = New-Object System.Drawing.Pen($c, 2.6)
    $p.StartCap = "Round"; $p.EndCap = "Round"; $p.LineJoin = "Round"
    $b = New-Object System.Drawing.SolidBrush($c)
    if ($txt -match "LOGBOOK|DAILY") {
        $g.DrawRectangle($p, 10, 10, 26, 26)
        $g.DrawLine($p, 10, 19, 36, 19)
        $g.DrawLine($p, 10, 28, 36, 28)
        $g.DrawLine($p, 19, 19, 19, 36)
        $g.DrawLine($p, 28, 19, 28, 36)
    } elseif ($txt -match "SIGNIFICANT|SER") {
        $pts = [System.Drawing.Point[]]@((New-Object System.Drawing.Point(23, 8)), (New-Object System.Drawing.Point(38, 36)), (New-Object System.Drawing.Point(8, 36)))
        $g.DrawPolygon($p, $pts)
        $g.DrawLine($p, 23, 17, 23, 27)
        $g.FillEllipse($b, 21, 30, 4, 4)
    } elseif ($txt -match "WEEKLY|ANALYTICS|WER") {
        $g.DrawLine($p, 10, 36, 36, 36)
        $g.DrawLine($p, 10, 10, 10, 36)
        $g.FillRectangle($b, 14, 25, 5, 11)
        $g.FillRectangle($b, 21, 18, 5, 18)
        $g.FillRectangle($b, 28, 12, 5, 24)
    } else {
        $g.DrawEllipse($p, 10, 10, 26, 26)
    }
    $p.Dispose(); $b.Dispose(); $g.Dispose()
    return $bmp
}

function Get-BtnIcon([string]$txt, $fg) {
    $c = Resolve-IconColor $fg
    $bmp = New-Object System.Drawing.Bitmap(16, 16)
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.SmoothingMode = "AntiAlias"
    $p = New-Object System.Drawing.Pen($c, 1.7)
    $p.StartCap = "Round"; $p.EndCap = "Round"; $p.LineJoin = "Round"
    $b = New-Object System.Drawing.SolidBrush($c)
    if ($txt -match "Settings|Theme") {
        $g.DrawEllipse($p, 4, 4, 8, 8)
        $g.DrawLine($p, 8, 1, 8, 3); $g.DrawLine($p, 8, 13, 8, 15)
        $g.DrawLine($p, 1, 8, 3, 8); $g.DrawLine($p, 13, 8, 15, 8)
    } elseif ($txt -match "Folder|Browse|Change|Output|Attach|Select") {
        $g.DrawRectangle($p, 2, 4, 12, 9)
        $g.DrawLine($p, 2, 4, 5, 2); $g.DrawLine($p, 5, 2, 8, 4)
    } elseif ($txt -match "Generate|Export|Run|Create") {
        $pts = [System.Drawing.Point[]]@((New-Object System.Drawing.Point(4, 2)), (New-Object System.Drawing.Point(13, 8)), (New-Object System.Drawing.Point(4, 14)))
        $g.FillPolygon($b, $pts)
    } elseif ($txt -match "Confirm|Apply|Save|OK") {
        $g.DrawLine($p, 3, 8, 6, 12); $g.DrawLine($p, 6, 12, 13, 4)
    } elseif ($txt -match "Cancel|Close|Exit") {
        $g.DrawLine($p, 4, 4, 12, 12); $g.DrawLine($p, 12, 4, 4, 12)
    } elseif ($txt -match "Position|Preview|Center") {
        $g.DrawEllipse($p, 3, 3, 10, 10)
        $g.DrawLine($p, 8, 1, 8, 15); $g.DrawLine($p, 1, 8, 15, 8)
    } elseif ($txt -match "Email|Outlook|Send") {
        $g.DrawRectangle($p, 2, 3, 12, 10)
        $g.DrawLine($p, 2, 4, 8, 9); $g.DrawLine($p, 14, 4, 8, 9)
    } elseif ($txt -match "Reset") {
        $g.DrawArc($p, 3, 3, 10, 10, 40, 280)
    } else {
        $g.FillEllipse($b, 5, 5, 6, 6)
    }
    $p.Dispose(); $b.Dispose(); $g.Dispose()
    return $bmp
}
function New-Btn($t, $x, $y, $w, $h, $hex) {
    $b = New-Object System.Windows.Forms.Button; $clean = ($t -replace '[^\x20-\x7E]','').Trim()
    $b.Text = "  " + $clean; $b.Location = "$x,$y"; $b.Size = "$w,$h"; $b.Cursor = "Hand"; $b.Font = "Segoe UI, 9.5, style=Bold"
    $isNeutral = ($hex -in @("#6C757D","#34495E","#334155","#1E293B"))
    $b.BackColor = if ($isNeutral) { "#1E293B" } else { $hex }; $b.ForeColor = "#FFFFFF"
    $b.FlatStyle = "Flat"; $b.FlatAppearance.BorderSize = 0; $b.Tag = $false
    $b.Image = if ($h -ge 75) { Get-LargeModuleIcon $clean } else { Get-BtnIcon $clean }; $b.ImageAlign = "MiddleLeft"; $b.TextImageRelation = "ImageBeforeText"
    $b.Add_MouseEnter({ $this.Tag = $true; $this.Invalidate() }); $b.Add_MouseLeave({ $this.Tag = $false; $this.Invalidate() })
    $b.Add_Paint({ param($s,$e)
        $g = $e.Graphics; $g.SmoothingMode = "AntiAlias"; $w = $s.Width; $h = $s.Height; $r = 10
        $pBg = if ($s.Parent) { $s.Parent.BackColor } else { [System.Drawing.Color]::FromArgb(9,13,22) }
        $g.Clear($pBg); $gp = New-Object System.Drawing.Drawing2D.GraphicsPath
        $gp.AddArc(0,0,$r,$r,180,90); $gp.AddArc($w-$r-1,0,$r,$r,270,90); $gp.AddArc($w-$r-1,$h-$r-1,$r,$r,0,90); $gp.AddArc(0,$h-$r-1,$r,$r,90,90); $gp.CloseFigure()
        $c1 = [System.Windows.Forms.ControlPaint]::Light($s.BackColor, 0.18); $c2 = [System.Windows.Forms.ControlPaint]::Dark($s.BackColor, 0.18)
        $br = New-Object System.Drawing.Drawing2D.LinearGradientBrush([System.Drawing.Rectangle]::new(0,0,$w,$h), $c1, $c2, 90.0)
        $g.FillPath($br, $gp); $bCol = if ($s.Tag) { [System.Drawing.Color]::FromArgb(56,189,248) } else { [System.Drawing.Color]::FromArgb(95,255,255,255) }
        $pen = New-Object System.Drawing.Pen($bCol, $(if($s.Tag){2}else{1})); $g.DrawPath($pen, $gp)
        $tCol = if ($s.BackColor.GetBrightness() -gt 0.65) { [System.Drawing.Color]::FromArgb(15,23,42) } else { $s.ForeColor }
        if ($s.Image -and $h -ge 75) {
            $ix = [int](($w - 44)/2); $iy = [int](($h - 68)/2)
            $g.DrawImage($s.Image, $ix, $iy, 44, 44)
            $lblTxt = if ($w -lt 150) { "LAUNCH" } else { $s.Text.Trim() }
            [System.Windows.Forms.TextRenderer]::DrawText($g, $lblTxt, $s.Font, [System.Drawing.Rectangle]::new(6, $iy + 48, $w - 12, 22), $tCol, [System.Windows.Forms.TextFormatFlags]::HorizontalCenter -bor [System.Windows.Forms.TextFormatFlags]::Top)
        } else {
            $showIco = ($s.Image -and $w -ge 115)
            if ($showIco) { $iy = [int](($h - 16)/2); $g.DrawImage($s.Image, 9, $iy, 16, 16) }
            $tx = if ($showIco) { 29 } else { 4 }; $flags = [System.Windows.Forms.TextFormatFlags]::VerticalCenter -bor $(if($showIco){[System.Windows.Forms.TextFormatFlags]::Left}else{[System.Windows.Forms.TextFormatFlags]::HorizontalCenter})
            [System.Windows.Forms.TextRenderer]::DrawText($g, $s.Text.Trim(), $s.Font, [System.Drawing.Rectangle]::new($tx, 0, $w - $tx - 4, $h), $tCol, $flags)
        }
        $br.Dispose(); $pen.Dispose(); $gp.Dispose()
    })
    return $b
}
function New-Lbl($t, $x, $y, $w, $b=$true) { $l = New-Object System.Windows.Forms.Label; $l.Text = $t; $l.Location = "$x,$y"; $l.Size = "$w,21"; $l.ForeColor = if($b){"#F1F5F9"}else{"#94A3B8"}; if($b){$l.Font="Segoe UI, 9.5, style=Bold"}; return $l }
function Show-WaitForm($msg) {
    $th = Get-CurTheme; $st = [hashtable]::Synchronized(@{ Form = $null; Ready = $false; RS = $null; PS = $null })
    $rs = [runspacefactory]::CreateRunspace(); $rs.ApartmentState = "STA"; $rs.ThreadOptions = "ReuseThread"; $rs.Open()
    $ps = [powershell]::Create(); $ps.Runspace = $rs; $st.RS = $rs; $st.PS = $ps
    [void]$ps.AddScript({
        param($ctx)
        Add-Type -AssemblyName System.Windows.Forms,System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
Add-Type -MemberDefinition '[DllImport("shell32.dll")] public static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string id);' -Name Win32AppId -Namespace URC -EA SilentlyContinue; [void][URC.Win32AppId]::SetCurrentProcessExplicitAppUserModelID("URC.WESM.Suite.v44.Test"); $aid="HKCU:\Software\Classes\AppUserModelId\URC.WESM.Suite.v44.Test"; if(-not(Test-Path $aid)){New-Item $aid -Force|Out-Null}; Set-ItemProperty $aid "DisplayName" "URC-WESM Suite"; $ip=Join-Path $ScriptDir "gen.ico"; if(Test-Path $ip){Set-ItemProperty $aid "IconUri" $ip}
        [System.Windows.Forms.Application]::EnableVisualStyles()
Add-Type -MemberDefinition '[DllImport("shell32.dll")] public static extern int SetCurrentProcessExplicitAppUserModelID([MarshalAs(UnmanagedType.LPWStr)] string id);' -Name Win32AppId -Namespace URC -EA SilentlyContinue; [void][URC.Win32AppId]::SetCurrentProcessExplicitAppUserModelID("URC.WESM.Suite.v44.Test"); $aid="HKCU:\Software\Classes\AppUserModelId\URC.WESM.Suite.v44.Test"; if(-not(Test-Path $aid)){New-Item $aid -Force|Out-Null}; Set-ItemProperty $aid "DisplayName" "URC-WESM Suite"; $ip=Join-Path $ScriptDir "gen.ico"; if(Test-Path $ip){Set-ItemProperty $aid "IconUri" $ip}
        $wf = New-Object System.Windows.Forms.Form; $wf.Size = "420,136"; $wf.StartPosition = "CenterScreen"; $wf.FormBorderStyle = "None"; $wf.BackColor = $ctx.Bd; $wf.TopMost = $true; $wf.ShowInTaskbar = $false
        $wf.GetType().GetProperty("DoubleBuffered",[Reflection.BindingFlags]"Instance,NonPublic").SetValue($wf,$true,$null); $box = New-Object System.Windows.Forms.Panel; $box.Location = "1,1"; $box.Size = "418,134"; $box.BackColor = $ctx.Bg; $wf.Controls.Add($box)
        $tag = New-Object System.Windows.Forms.Label; $tag.Text = "$([char]0x25CF)  PROCESSING  $([char]0x2022)  URC-WESM ENGINE"; $tag.Location = "23,14"; $tag.Size = "372,18"; $tag.Font = New-Object System.Drawing.Font("Segoe UI", 8, [System.Drawing.FontStyle]::Bold); $tag.ForeColor = $ctx.Bd; $box.Controls.Add($tag)
        $lbl = New-Object System.Windows.Forms.Label; $lbl.Text = $ctx.Msg; $lbl.Location = "23,38"; $lbl.Size = "372,26"; $lbl.Font = New-Object System.Drawing.Font("Segoe UI", 10.5, [System.Drawing.FontStyle]::Bold); $lbl.ForeColor = $ctx.Tx; $box.Controls.Add($lbl)
        $pb = New-Object System.Windows.Forms.ProgressBar; $pb.Location = "23,72"; $pb.Size = "372,14"; $pb.Style = "Marquee"; $pb.MarqueeAnimationSpeed = 25; $box.Controls.Add($pb)
        $sub = New-Object System.Windows.Forms.Label; $sub.Text = "Please wait while files are generated..."; $sub.Location = "23,96"; $sub.Size = "372,18"; $sub.Font = New-Object System.Drawing.Font("Segoe UI", 8); $sub.ForeColor = $ctx.Sb; $box.Controls.Add($sub)
        $wf.Add_Shown({ $ctx.St.Form = $wf; $ctx.St.Ready = $true }); [System.Windows.Forms.Application]::Run($wf)
    }).AddArgument(@{ Msg=$msg; Bd=$th.Glow; Bg=$th.Panel; Tx=$th.Text; Sb=$th.Sub; St=$st })
    [void]$ps.BeginInvoke()
    for ($i=0; $i -lt 50 -and -not $st.Ready; $i++) { Start-Sleep -Milliseconds 20 }
    return $st
}
function Select-PowerExportGUI($startFolder) {
    $pf = New-Form "Select PowerExport File" 500 380
    Add-Banner $pf "SELECT POWEREXPORT FILE" "Double-click a file below or browse another folder" "#2D89EF"
    $script:currDir = $startFolder; $script:pickedPath = ""; $script:fileItems = New-Object System.Collections.ArrayList
    $lblFolder = New-Lbl "Folder: $script:currDir" 18 72 455 $false; $pf.Controls.Add($lblFolder)
    $lst = New-Object System.Windows.Forms.ListBox; $lst.Location = "18,98"; $lst.Size = "450,175"; $lst.Font = "Segoe UI, 10"; $pf.Controls.Add($lst)
    $loadFiles = {
        $lst.Items.Clear(); $script:fileItems.Clear(); $lblFolder.Text = "Folder: $script:currDir"
        $files = Get-ChildItem -Path $script:currDir -Force -File -ErrorAction SilentlyContinue | Where-Object { $_.Extension -match '\.(xlsx|xlsm|xls|xlsb|csv)$' } | Sort-Object LastWriteTime -Descending
        foreach ($fl in $files) { [void]$lst.Items.Add($fl.Name); [void]$script:fileItems.Add($fl.FullName) }
        if ($lst.Items.Count -gt 0) {
            $selIdx = 0; for ($k = 0; $k -lt $lst.Items.Count; $k++) { if ($lst.Items.Item($k) -like "*PowerExport*") { $selIdx = $k; break } }
            $lst.SelectedIndex = $selIdx
        }
    }
    & $loadFiles
    $bBrowse = New-Btn "Change Folder..." 18 286 140 36 "#34495E"; $bSelect = New-Btn "Select File" 170 286 185 36 "#00A36C"; $bCancel = New-Btn "Cancel" 368 286 100 36 "#6C757D"
    $bBrowse.Add_Click({
        $fbd = New-Object System.Windows.Forms.FolderBrowserDialog; $fbd.Description = "Select folder containing PowerExport file"; $fbd.SelectedPath = $script:currDir
        if ($fbd.ShowDialog($pf) -eq [System.Windows.Forms.DialogResult]::OK) { $script:currDir = $fbd.SelectedPath; $script:AppCfg.PowerExportDir = $fbd.SelectedPath; Save-AppCfg $script:AppCfg; & $loadFiles }; $fbd.Dispose()
    })
    $confirmPick = { if ($lst.SelectedIndex -ge 0) { $script:pickedPath = $script:fileItems.Item($lst.SelectedIndex); $pf.Close() } else { Show-Msg "Please select a file from the list first." "No File Selected" 48 } }
    $bSelect.Add_Click($confirmPick); $lst.Add_DoubleClick($confirmPick); $bCancel.Add_Click({ $pf.Close() })
    $pf.Controls.Add($bBrowse); $pf.Controls.Add($bSelect); $pf.Controls.Add($bCancel)
    $pf.Add_FormClosing({ try { $zK = if ($mode -eq 2) { "SERZoomPct" } else { "WERZoomPct" }; New-Item -Path "HKCU:\Software\URC-WESM-Suite-v44-test" -Force | Out-Null; Set-ItemProperty -Path "HKCU:\Software\URC-WESM-Suite-v44-test" -Name $zK -Value ([int]$trkZ.Value) } catch {} }); [void]$pf.ShowDialog(); $pf.Dispose(); return $script:pickedPath
}
function Get-TransparentSig($srcPath) {
    $fs = [System.IO.File]::OpenRead($srcPath); $orig = [System.Drawing.Image]::FromStream($fs); $fs.Close()
    $bmp = New-Object System.Drawing.Bitmap($orig.Width, $orig.Height)
    $g = [System.Drawing.Graphics]::FromImage($bmp); $g.DrawImage($orig, 0, 0, $orig.Width, $orig.Height); $g.Dispose(); $orig.Dispose()
    for ($x = 0; $x -lt $bmp.Width; $x++) {
        for ($y = 0; $y -lt $bmp.Height; $y++) {
            $c = $bmp.GetPixel($x, $y)
            if ($c.R -gt 225 -and $c.G -gt 225 -and $c.B -gt 225) { $bmp.SetPixel($x, $y, [System.Drawing.Color]::FromArgb(0, 255, 255, 255)) }
        }
    }
    return $bmp
}
function Get-ExcelSigPreview($mode) { Ensure-XlBlocker;
    $tmp = [string](Join-Path $env:TEMP "prev_$([guid]::NewGuid().ToString('N')).xlsx")
    $b64 = if ($mode -eq 2) { (Get-SERTemplate) } else { (Get-WERTemplate) }
    [System.IO.File]::WriteAllBytes($tmp, [System.Convert]::FromBase64String($b64))
    $preXl = @(Get-Process -Name "EXCEL" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id); $xl = New-Object -ComObject Excel.Application; $xlPid = (Get-Process -Name "EXCEL" -ErrorAction SilentlyContinue | Where-Object { $_.Id -notin $preXl } | Select-Object -First 1).Id; $xl.Visible = $false; $xl.DisplayAlerts = $false; $xl.AutomationSecurity = 3; try { $xl.Interactive = $false; $xl.DisplayStatusBar = $false; $xl.PrintCommunication = $false } catch {}
    try {
        $wb = $xl.Workbooks.Open($tmp, 0, $true)
        if ($mode -eq 2) {
            $sh = $wb.Sheets.Item("Event"); $af = $sh.UsedRange.Find("SEASONAL DERATING")
            $br = if($af){if($af.MergeCells){$af.MergeArea.Row+$af.MergeArea.Rows.Count-1}else{$af.Row}}else{$sh.UsedRange.Row+$sh.UsedRange.Rows.Count-1}
            $sr = $br + 1; $tc = 1; $rg = $sh.Range($sh.Cells.Item($sr,$tc),$sh.Cells.Item($sr+4,$tc+3))
            $rg.UnMerge(); $rg.ClearContents(); $rg.Font.Name="Calibri"; $rg.Font.Size=12; $rg.Font.Bold=$false; $rg.HorizontalAlignment=-4131
            $sh.Cells.Item($sr,$tc).Value2="Prepared by:"; $sh.Cells.Item($sr+2,$tc).Value2="Hernane M. Bocol, Jr."; $sh.Cells.Item($sr+2,$tc).Font.Bold=$true
            $sh.Cells.Item($sr+3,$tc).Value2="Powerplant Manager, URC-WESM"; $sh.Cells.Item($sr+4,$tc).Value2="KBFPP"
            for ($r=$sr; $r -le ($sr+4); $r++) { $sh.Rows.Item($r).RowHeight = 17 }
            $sh.Columns.Item(1).Insert(); $sh.Columns.Item(1).ColumnWidth = 8; $snapRg = $sh.Range($sh.Cells.Item(1, 1), $sh.Cells.Item($sr+12, 17)); $anc = $sh.Cells.Item($sr, 2)
                                } else {
            $sh = $wb.Sheets.Item("Weekly Actual Generation"); $dhP = $sh.Cells.Find("*Date*")
            $r0 = if ($dhP) { [int]$dhP.Row + 7 } else { 21 }
            $xl.ActiveWindow.View = 2
            $c1 = 1
            $c2 = if ($sh.VPageBreaks.Count -ge 1) { [int]$sh.VPageBreaks.Item(1).Location.Column - 1 } else { 14 }
            while ($c2 -gt 1 -and [string]::IsNullOrWhiteSpace([string]$sh.Cells.Item($r0, $c2).Text) -and [int]$sh.Cells.Item($r0, $c2).Borders.LineStyle -eq -4142) { $c2-- }
            if ($c2 -lt 8) { $c2 = 12 }
            $rStart = if ($sh.HPageBreaks.Count -ge 3) { [int]$sh.HPageBreaks.Item(3).Location.Row } elseif ($sh.HPageBreaks.Count -ge 1) { [int]$sh.HPageBreaks.Item($sh.HPageBreaks.Count).Location.Row } else { [Math]::Max(1, $r0 - 20) }
            $rEnd = if ($sh.HPageBreaks.Count -ge 4) { [int]$sh.HPageBreaks.Item(4).Location.Row - 1 } else { $r0 + 14 }
            if ($r0 -lt $rStart -or $r0 -gt $rEnd) { $rStart = [Math]::Max(1, $r0 - 20); $rEnd = $r0 + 14 }
            $snapRg = $sh.Range($sh.Cells.Item($rStart, $c1), $sh.Cells.Item($rEnd, $c2)); $anc = $sh.Cells.Item($r0, $c1)
        }
        $offX = $anc.Left - $snapRg.Left; $offY = $anc.Top - $snapRg.Top
        Set-SafeClip(" "); [System.Windows.Forms.Clipboard]::Clear(); [System.GC]::Collect(); $snapRg.CopyPicture(1, 2)
        $img = $null; for ($try=0; $try -lt 25 -and -not $img; $try++) { Start-Sleep -Milliseconds 100; $img = [System.Windows.Forms.Clipboard]::GetImage() }
        $ptW = $snapRg.Width; $ptH = $snapRg.Height; $wb.Close($false)
        return @{ Img=$img; OffX=$offX; OffY=$offY; PtW=$ptW; PtH=$ptH }
    } finally { [XlBlocker]::Stop(); try { $xl.Quit() } catch {}; if ($xl) { [System.Runtime.Interopservices.Marshal]::ReleaseComObject($xl) | Out-Null }; [System.GC]::Collect(); [System.GC]::WaitForPendingFinalizers(); if ($xlPid) { Stop-Process -Id $xlPid -Force -ErrorAction SilentlyContinue }; Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}
function Show-SigPositioner($imgPath, $curPos, $mode=2) { Write-AppLog "Executed Show-SigPositioner";
    if (-not $imgPath -or -not (Test-Path $imgPath)) { Show-Msg "Attach a signature image first." "No Image" 48; return $curPos }
    $wf = Show-WaitForm "Rendering live Excel sheet preview..."; try { $snap = Get-ExcelSigPreview $mode } finally { if ($wf) { try { $wf.Form.Invoke([Action]{ $wf.Form.Close(); $wf.Form.Dispose() }); try { $wf.PS.Dispose(); $wf.RS.Close(); $wf.RS.Dispose() } catch {} } catch {} }; if ($wf2) { try { $wf2.Form.Invoke([Action]{ $wf2.Form.Close(); $wf2.Form.Dispose() }); try { $wf2.PS.Dispose(); $wf2.RS.Close(); $wf2.RS.Dispose() } catch {} } catch {} } }
    $bgW = if ($snap.Img) { $snap.Img.Width } else { 820 }; $bgH = if ($snap.Img) { $snap.Img.Height } else { 900 }
    $scaleX = if ($snap.PtW -gt 0) { $bgW / $snap.PtW } else { 4.0 / 3.0 }; $scaleY = if ($snap.PtH -gt 0) { $bgH / $snap.PtH } else { 4.0 / 3.0 }

    $pf = New-Form "Interactive Sheet & Signature Positioner" 980 655
    Add-Banner $pf "INTERACTIVE SHEET & SIGNATURE POSITIONER" "Drag background to pan  $([char]0x2022)  Drag signature to place  $([char]0x2022)  Use Zoom & Resize sliders" "#2D89EF"

    $view = New-Object System.Windows.Forms.Panel; $view.Location = "20,76"; $view.Size = "940,460"; $view.AutoScroll = $true; $view.BorderStyle = "FixedSingle"; $view.BackColor = "#334155"; $pf.Controls.Add($view)
    $sheet = New-Object System.Windows.Forms.PictureBox; $sheet.Location = "0,0"; $sheet.BorderStyle = "FixedSingle"; $sheet.SizeMode = "StretchImage"; $sheet.Cursor = "SizeAll"; $view.Controls.Add($sheet)
    if ($snap.Img) { $sheet.Image = $snap.Img }

    $pb = New-Object System.Windows.Forms.PictureBox; $pb.SizeMode = "StretchImage"; $pb.BackColor = "Transparent"; $pb.BorderStyle = "FixedSingle"; $pb.Cursor = "Hand"
    $pb.Image = Get-TransparentSig $imgPath
    $ratio = $pb.Image.Height / [Math]::Max(1.0, $pb.Image.Width)

    $script:baseX = [double](($snap.OffX + $curPos.RelX) * $scaleX)
    $script:baseY = [double](($snap.OffY + $curPos.RelY) * $scaleY)
    $script:baseW = [double]($curPos.PtW * $scaleX)
    $script:baseH = [double]($curPos.PtH * $scaleY)
    $zKey = if ($mode -eq 2) { "SERZoomPct" } else { "WERZoomPct" }; $defZ = if ($mode -eq 2) { 30 } else { [Math]::Max(65, [Math]::Min(110, [int](91000 / [Math]::Max(500, $bgW)))) }; $regZ = try { (Get-ItemProperty -Path "HKCU:\Software\URC-WESM-Suite-v44-test" -Name $zKey -EA Stop).$zKey } catch { $null }; $zSaved = if ($regZ) { [Math]::Max(20, [Math]::Min(150, [int]$regZ)) } else { $defZ }; $script:zoom = $zSaved / 100.0

    $sheet.Size  = "$([int]($bgW * $script:zoom)),$([int]($bgH * $script:zoom))"
    $pb.Location = "$([int]($script:baseX * $script:zoom)),$([int]($script:baseY * $script:zoom))"
    $pb.Size     = "$([int]($script:baseW * $script:zoom)),$([int]($script:baseH * $script:zoom))"
    $sheet.Controls.Add($pb); $pb.BringToFront()
    $view.AutoScrollPosition = New-Object System.Drawing.Point([Math]::Max(0, [int]($pb.Left - 180)), [Math]::Max(0, [int]($pb.Top - 180)))

    $script:pan = $false; $script:px = 0; $script:py = 0
    $sheet.Add_MouseDown({ param($s,$e); if ($e.Button -eq "Left") { $script:pan = $true; $script:px = [System.Windows.Forms.Cursor]::Position.X; $script:py = [System.Windows.Forms.Cursor]::Position.Y } })
    $sheet.Add_MouseMove({ param($s,$e); if ($script:pan) { $cx = [System.Windows.Forms.Cursor]::Position.X; $cy = [System.Windows.Forms.Cursor]::Position.Y; $nx = -$view.AutoScrollPosition.X - ($cx - $script:px); $ny = -$view.AutoScrollPosition.Y - ($cy - $script:py); $view.AutoScrollPosition = New-Object System.Drawing.Point([Math]::Max(0,$nx), [Math]::Max(0,$ny)); $script:px = $cx; $script:py = $cy } })
    $sheet.Add_MouseUp({ $script:pan = $false })

    $script:drag = $false; $script:dx = 0; $script:dy = 0
    $pb.Add_MouseDown({ param($s,$e); if ($e.Button -eq "Left") { $script:drag = $true; $script:dx = $e.X; $script:dy = $e.Y } })
    $pb.Add_MouseMove({ param($s,$e); if ($script:drag) {
        $maxW = [int]($bgW * $script:zoom); $maxH = [int]($bgH * $script:zoom)
        $nx = [Math]::Max(-$pb.Width + 15, [Math]::Min($maxW - 15, $pb.Left + $e.X - $script:dx))
        $ny = [Math]::Max(-$pb.Height + 15, [Math]::Min($maxH - 15, $pb.Top + $e.Y - $script:dy))
        $pb.Location = "$nx,$ny"
        $script:baseX = $nx / $script:zoom
        $script:baseY = $ny / $script:zoom
    } })
    $pb.Add_MouseUp({ $script:drag = $false })

    # Sig Size Slider calibrated so normal signature size sits at 40% of the track
    $sigMin = 20
    $sigMax = [Math]::Max(200, [int](($script:baseW - $sigMin) / 0.40 + $sigMin))
    $pf.Controls.Add((New-Lbl "Sig Size:" 20 558 62))
    $trk = New-Object System.Windows.Forms.TrackBar; $trk.Location = "82,552"; $trk.Size = "155,35"; $trk.Minimum = $sigMin; $trk.Maximum = $sigMax; $trk.TickFrequency = [Math]::Max(10, [int](($sigMax - $sigMin) / 10)); $trk.Value = [Math]::Max($sigMin,[Math]::Min($sigMax,[int]$script:baseW)); $pf.Controls.Add($trk)
    $trk.Add_Scroll({
        $script:baseW = [double]$trk.Value
        $script:baseH = $script:baseW * $ratio
        $pb.Width  = [Math]::Max(8, [int]($script:baseW * $script:zoom))
        $pb.Height = [Math]::Max(6, [int]($script:baseH * $script:zoom))
    })

    # Zoom Slider: 20% to 150%, starting at 30% so full PDF page fits in view
    $lblZoom = New-Lbl "Zoom: 30%" 245 558 82; $pf.Controls.Add($lblZoom)
    $trkZ = New-Object System.Windows.Forms.TrackBar; $trkZ.Location = "328,552"; $trkZ.Size = "165,35"; $trkZ.Minimum = 20; $trkZ.Maximum = 150; $trkZ.TickFrequency = 10; $trkZ.Value = $zSaved; $pf.Controls.Add($trkZ)
    $trkZ.Add_Scroll({
        $oldZ = $script:zoom
        $script:zoom = $trkZ.Value / 100.0
        $lblZoom.Text = "Zoom: $($trkZ.Value)%"
        $curScrollX = -$view.AutoScrollPosition.X
        $curScrollY = -$view.AutoScrollPosition.Y
        $sheet.Size = "$([int]($bgW * $script:zoom)),$([int]($bgH * $script:zoom))"
        $pb.Location = "$([int]($script:baseX * $script:zoom)),$([int]($script:baseY * $script:zoom))"
        $pb.Size     = "$([Math]::Max(8, [int]($script:baseW * $script:zoom))),$([Math]::Max(6, [int]($script:baseH * $script:zoom)))"
        $view.AutoScrollPosition = New-Object System.Drawing.Point([Math]::Max(0, [int]($curScrollX * ($script:zoom / $oldZ))), [Math]::Max(0, [int]($curScrollY * ($script:zoom / $oldZ))))
    })

    $bJump = New-Btn "Center of Signature" 502 553 175 38 "#34495E"; $bJump.Add_Click({ $view.AutoScrollPosition = New-Object System.Drawing.Point([Math]::Max(0,($pb.Left-180)), [Math]::Max(0,($pb.Top-180))) }); $pf.Controls.Add($bJump)

    $script:resPos = $curPos
    $bOk = New-Btn "Confirm Position" 685 553 175 38 "#00A36C"; $pf.Controls.Add($bOk)
    $bCn = New-Btn "Cancel" 868 553 92 38 "#6C757D"; $bCn.Add_Click({ $pf.Close() }); $pf.Controls.Add($bCn)

    $bOk.Add_Click({
        $script:resPos = @{
            RelX = ($script:baseX / $scaleX) - $snap.OffX
            RelY = ($script:baseY / $scaleY) - $snap.OffY
            PtW  = ($script:baseW / $scaleX)
            PtH  = ($script:baseH / $scaleY)
        }
        $pf.Close()
    })

    $pf.Add_FormClosing({ try { $zK = if ($mode -eq 2) { "SERZoomPct" } else { "WERZoomPct" }; New-Item -Path "HKCU:\Software\URC-WESM-Suite-v44-test" -Force | Out-Null; Set-ItemProperty -Path "HKCU:\Software\URC-WESM-Suite-v44-test" -Name $zK -Value ([int]$trkZ.Value) } catch {} }); [void]$pf.ShowDialog(); $pb.Image.Dispose(); if ($snap.Img) { $snap.Img.Dispose() }; $pf.Dispose(); return $script:resPos
}
function Run-Option1 { Write-AppLog "Executed Run-Option1";
    $f = New-Form "WESM Logsheet Generator" 440 300
    Add-Banner $f "WESM LOGSHEET GENERATOR" "Select date range and file name" "#2D89EF"
    $f.Controls.Add((New-Lbl "Start Date:" 22 78 180))
    $dp1 = New-Object System.Windows.Forms.DateTimePicker; $dp1.Location = "22,100"; $dp1.Size = "180,25"; $dp1.Format = "Custom"; $dp1.CustomFormat = "MMMM dd, yyyy"; $f.Controls.Add($dp1)
    $f.Controls.Add((New-Lbl "End Date:" 220 78 180))
    $dp2 = New-Object System.Windows.Forms.DateTimePicker; $dp2.Location = "220,100"; $dp2.Size = "180,25"; $dp2.Format = "Custom"; $dp2.CustomFormat = "MMMM dd, yyyy"; $f.Controls.Add($dp2)
    $f.Controls.Add((New-Lbl "Custom File Name (Optional):" 22 140 380))
    $tb = New-Object System.Windows.Forms.TextBox; $tb.Location = "22,162"; $tb.Size = "378,25"; $f.Controls.Add($tb)

    $script:opt1Data = $null
    $bGo = New-Btn ([char]0xD83D+[char]0xDCC4+"  Generate Logsheet") 22 208 245 40 "#00A36C"; $f.Controls.Add($bGo)
    $bBk = New-Btn ([char]0x2190+" Back") 280 208 120 40 "#6C757D"; $bBk.Add_Click({ $f.Close() }); $f.Controls.Add($bBk)

    $bGo.Add_Click({
        $d1 = $dp1.Value.Date; $d2 = $dp2.Value.Date
        if ($d2 -lt $d1) { Show-Msg "End Date cannot be earlier than Start Date." "Error" 48; return }
        $outDir = Join-Path ((Get-URCOutputRoot)) "Generated WESM Logsheet"; if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }
        $m1 = $d1.ToString("MMMM d").ToUpper(); $m2 = $d2.ToString("MMMM d").ToUpper(); $yr = $d2.Year; $def = "$m1 TO $m2($yr)"
        $name = if ($tb.Text.Trim() -ne "") { $tb.Text.Trim() } else { $def }
        $name = $name -replace '\.(xlsx|xlsm)$',''
        $outFile = [string](Join-Path $outDir "$name.xlsx")


        $script:opt1Data = @{ D1=$d1; D2=$d2; Name=$name; OutFile=$outFile; OutDir=$outDir }; $f.Close()
    })

    [void]$f.ShowDialog(); $f.Dispose(); if (-not $script:opt1Data) { return }
    $rp1 = Resolve-OutPath $script:opt1Data.OutFile; if (-not $rp1) { return }; $script:opt1Data.OutFile = $rp1; $script:opt1Data.Name = [System.IO.Path]::GetFileNameWithoutExtension($rp1); if (Test-Path $rp1) { Remove-Item $rp1 -Force }
    $wf1 = Show-WaitForm "Generating WESM Daily Logsheet..."
    $tmp = [string](Join-Path $env:TEMP "wesm_$([guid]::NewGuid().ToString('N')).xlsm")
    [System.IO.File]::WriteAllBytes($tmp, [System.Convert]::FromBase64String((Get-WESMTemplate)))
    $preXl = @(Get-Process -Name "EXCEL" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id); $xl = New-Object -ComObject Excel.Application; $xlPid = (Get-Process -Name "EXCEL" -ErrorAction SilentlyContinue | Where-Object { $_.Id -notin $preXl } | Select-Object -First 1).Id; if ($xlPid) { Ensure-XlBlocker; [XlBlocker]::Start([uint32]$xlPid) }; $xl.Visible = $false; $xl.DisplayAlerts = $false; $xl.ScreenUpdating = $false; $xl.AutomationSecurity = 3; try { $xl.Interactive = $false; $xl.DisplayStatusBar = $false; $xl.PrintCommunication = $false } catch {}
    try {
        $wb = $xl.Workbooks.Open($tmp); $tpl = $wb.Sheets.Item("Template")
        for ($c = $script:opt1Data.D1; $c -le $script:opt1Data.D2; $c = $c.AddDays(1)) {
            $tpl.Copy([System.Type]::Missing, $wb.Sheets.Item($wb.Sheets.Count))
            $ns = $wb.Sheets.Item($wb.Sheets.Count); $fd = [string]$c.ToString("MMMM dd, yyyy")
            $ns.Name = $fd; $ns.Range("A6").Value2 = "Date: $fd"
        }
        $tpl.Delete(); $wb.Sheets.Item(1).Activate()
        try { $wb.SaveAs($script:opt1Data.OutFile, 51); $savedName = "$($script:opt1Data.Name).xlsx" }
        catch { $xlsmFallback = $script:opt1Data.OutFile -replace '\.xlsx$', '.xlsm'; if (Test-Path $xlsmFallback) { Remove-Item $xlsmFallback -Force }; $wb.SaveCopyAs($xlsmFallback); $savedName = "$($script:opt1Data.Name).xlsm" }
        $wb.Close($false); if ($wf1) { try { $wf1.Form.Invoke([Action]{ $wf1.Form.Close(); $wf1.Form.Dispose() }); $wf1.PS.Dispose(); $wf1.RS.Close(); $wf1.RS.Dispose() } catch {}; $wf1 = $null }; Show-Msg "Done! '$savedName' saved in:`n$($script:opt1Data.OutDir)"
    } catch { if ($wf1) { try { $wf1.Form.Invoke([Action]{ $wf1.Form.Close(); $wf1.Form.Dispose() }); $wf1.PS.Dispose(); $wf1.RS.Close(); $wf1.RS.Dispose() } catch {}; $wf1 = $null }; Show-Msg "Error saving logsheet:`n$($_.Exception.Message)" "Error" 16 }
    finally { try { $xl.ScreenUpdating = $true; $xl.Quit() } catch {}; if ($xl) { [System.Runtime.Interopservices.Marshal]::ReleaseComObject($xl) | Out-Null }; [System.GC]::Collect(); [System.GC]::WaitForPendingFinalizers(); if ($xlPid) { Stop-Process -Id $xlPid -Force -ErrorAction SilentlyContinue }; Remove-Item $tmp -Force -ErrorAction SilentlyContinue }
}
function Show-AttachmentTray($title, $accent, $stgDir) {
    $af = New-Form $title 470 402; $af.TopMost = $true; $af.Add_Shown({ $this.Activate(); $this.BringToFront() })
    Add-Banner $af "STAGED ATTACHMENTS (DRAG TO OUTLOOK)" "Hold & drag the files below directly into your Outlook Web email" $accent
    $rem = New-Lbl "  REMINDER: Drag & drop all files into Outlook Web before closing!" 18 72 429 $true
    $rem.Height = 26; $rem.BackColor = "#451A03"; $rem.ForeColor = "#FBBF24"; $rem.TextAlign = "MiddleLeft"; $af.Controls.Add($rem)
    $files = @(Get-ChildItem -Path $stgDir -File)
    $lv = New-Object System.Windows.Forms.ListView; $lv.Location = "18,106"; $lv.Size = "429,185"; $lv.View = "Details"; $lv.FullRowSelect = $true; $lv.MultiSelect = $true; $lv.BackColor = "#111827"; $lv.ForeColor = "#F8FAFC"; $lv.BorderStyle = "FixedSingle"
    [void]$lv.Columns.Add("File Name", 325); [void]$lv.Columns.Add("Size", 80)
    foreach ($fl in $files) {
        $it = New-Object System.Windows.Forms.ListViewItem($fl.Name); $it.Tag = $fl.FullName; $it.Selected = $true
        [void]$it.SubItems.Add(("{0:N0} KB" -f [Math]::Ceiling($fl.Length / 1KB))); [void]$lv.Items.Add($it)
    }
    $lv.Add_ItemDrag({ $paths = @($lv.SelectedItems | ForEach-Object { $_.Tag }); if ($paths.Count -gt 0) { $do = New-Object System.Windows.Forms.DataObject([System.Windows.Forms.DataFormats]::FileDrop, [string[]]$paths); [void]$lv.DoDragDrop($do, [System.Windows.Forms.DragDropEffects]::Copy) } }); $af.Controls.Add($lv)
    $bAll = New-Btn "Drag All ($($files.Count) Files) -> Hold & Drag to Outlook" 18 302 315 36 $accent
    $bAll.Add_MouseDown({ param($s,$e) $paths = @($lv.Items | ForEach-Object { [string]$_.Tag } | Where-Object { $_ -and (Test-Path $_) }); if ($paths.Count -gt 0) { $do = New-Object System.Windows.Forms.DataObject([System.Windows.Forms.DataFormats]::FileDrop, [string[]]$paths); [void]$s.DoDragDrop($do, [System.Windows.Forms.DragDropEffects]::Copy) } }.GetNewClosure()); $af.Controls.Add($bAll)
    $bExp = New-Btn "Explorer" 341 302 106 36 "#334155"; $bExp.Add_Click({ $af.TopMost = $false; Start-Process "explorer.exe" "`"$stgDir`"" }); $af.Controls.Add($bExp)
    $bCl = New-Btn "Close Attachment Tray" 18 346 429 28 "#334155"; $bCl.Add_Click({ $af.Close() }); $af.Controls.Add($bCl)
    [void]$af.ShowDialog(); $af.Dispose()
}
function Show-AutoFillCountdown {
    param([int]$Seconds = 5)
    $hud = New-Object System.Windows.Forms.Form
    $hud.FormBorderStyle = 'None'
    $hud.StartPosition   = 'Manual'
    $hud.Size            = New-Object System.Drawing.Size(560, 110)
    $hud.BackColor       = [System.Drawing.Color]::FromArgb(20, 24, 33)
    $hud.TopMost         = $true
    $hud.ShowInTaskbar   = $false

    $screen = [System.Windows.Forms.Screen]::PrimaryScreen.WorkingArea
    $hud.Location = New-Object System.Drawing.Point([int](($screen.Width - $hud.Width) / 2), 18)

    $hud.Add_Paint({
        param($s, $e)
        $pen = New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(245, 158, 11), 4)
        $e.Graphics.DrawRectangle($pen, 2, 2, $s.Width - 4, $s.Height - 4)
        $pen.Dispose()
    })

    $lblTitle = New-Object System.Windows.Forms.Label
    $lblTitle.Text      = "CLICK INSIDE THE 'TO' BOX IN OUTLOOK NOW!"
    $lblTitle.Font      = New-Object System.Drawing.Font("Segoe UI", 12, [System.Drawing.FontStyle]::Bold)
    $lblTitle.ForeColor = [System.Drawing.Color]::FromArgb(251, 191, 36)
    $lblTitle.Size      = New-Object System.Drawing.Size(540, 34)
    $lblTitle.Location  = New-Object System.Drawing.Point(10, 12)
    $lblTitle.TextAlign = 'MiddleCenter'

    $lblCount = New-Object System.Windows.Forms.Label
    $lblCount.Font      = New-Object System.Drawing.Font("Segoe UI", 18, [System.Drawing.FontStyle]::Bold)
    $lblCount.ForeColor = [System.Drawing.Color]::White
    $lblCount.Size      = New-Object System.Drawing.Size(540, 44)
    $lblCount.Location  = New-Object System.Drawing.Point(10, 48)
    $lblCount.TextAlign = 'MiddleCenter'

    $hud.Controls.AddRange(@($lblTitle, $lblCount))
    $hud.Show()

    for ($i = $Seconds; $i -ge 1; $i--) {
        $lblCount.Text = "Auto-filling in $i..."
        [System.Media.SystemSounds]::Beep.Play()
        $end = (Get-Date).AddSeconds(1)
        while ((Get-Date) -lt $end) {
            [System.Windows.Forms.Application]::DoEvents()
            Start-Sleep -Milliseconds 30
        }
    }

    $hud.Close()
    $hud.Dispose()
}


function Send-SEROutlookWeb($d, $outDirs) {
    $defTo = 'Hernane.Bocol@urc.com.ph; iedgenco@erc.ph; outagereports@erc.ph'
    $defCc = 'Roselia.Matillano@urc.com.ph; jayvee.sotomango@urc.com.ph; Ryan.Lazo@urc.com.ph; sugar.galve@durbi.com.ph'
    $to = if ($script:AppCfg.SERTo) { $script:AppCfg.SERTo } else { $defTo }
    $cc = if ($script:AppCfg.SERCC) { $script:AppCfg.SERCC } else { $defCc }
    $dtCode = $d.SDT.ToString("MMddyyyy"); $dtLong = $d.SDT.ToString("MMMM dd, yyyy")
    $uTxt = ($d.Units | ForEach-Object { $_.ULbl }) -join " & "
    $subj = "Significant Event Report_URC_${dtCode}_per Resolution no. 21"
    $body = "Dear ERC Licensing and Market Monitoring Division,`r`n`r`nGood day!`r`n`r`nPlease see significant event report of Universal Robina Corporation for $dtLong for $uTxt in compliance to ERC Resolution No. 21, Series of 2016.`r`n`r`nFor your information and reference.`r`n`r`n`r`nThank you very much and for your acknowledgement, please.`r`n`r`n`r`n`r`n`r`n`r`nBest regards,`r`n`r`n`r`nHernane M. Bocol, Jr.`r`n`r`nURC"
    $fNames = @(); foreach ($dir in $outDirs) { $fNames += (Get-ChildItem -Path $dir -File | Select-Object -ExpandProperty Name) }
    $ef = New-Form "SER OUTLOOK WEB EMAIL HELPER" 520 505; $ef.TopMost = $true
    Add-Banner $ef "SER EMAIL HELPER (LOCK-FREE)" "Edit TO/CC anytime (saved to Registry) & drag staged files" "#00A36C"
    $bAf = New-Btn "Hands-Free Browser Auto-Fill" 18 72 252 34 "#059669"; $bAf.Add_Click({ Start-OutlookWebAutoFill $ef $tbTo.Text $tbCc.Text $subj $body $ob }); $ef.Controls.Add($bAf); $ob = New-Btn "Attachments ($($fNames.Count) Files)" 278 72 219 34 "#0284C7"
    $ob.Add_Click({ $stg = Join-Path $env:TEMP ("SER_Attach_" + (Get-Date -Format "yyyyMMdd_HHmmss")); New-Item -ItemType Directory -Path $stg -Force | Out-Null; foreach ($dir in $outDirs) { Copy-Item -Path (Join-Path $dir "*") -Destination $stg -Force }; Show-AttachmentTray "SER ATTACHMENTS ($($fNames.Count) FILES)" "#00A36C" $stg }.GetNewClosure()); $ef.Controls.Add($ob)
    $ef.Controls.Add((New-Lbl "TO:" 18 120 65)); $tbTo = New-Object System.Windows.Forms.TextBox; $tbTo.Location = "85,116"; $tbTo.Size = "330,24"; $tbTo.Text = $to; $ef.Controls.Add($tbTo)
    $bCpTo = New-Btn "Copy" 422 115 75 26 "#334155"; $bCpTo.Add_Click({ Set-SafeClip($tbTo.Text) }); $ef.Controls.Add($bCpTo)
    $ef.Controls.Add((New-Lbl "CC:" 18 156 65)); $tbCc = New-Object System.Windows.Forms.TextBox; $tbCc.Location = "85,152"; $tbCc.Size = "330,24"; $tbCc.Text = $cc; $ef.Controls.Add($tbCc)
    $bCpCc = New-Btn "Copy" 422 151 75 26 "#334155"; $bCpCc.Add_Click({ Set-SafeClip($tbCc.Text) }); $ef.Controls.Add($bCpCc)
    $bSv = New-Btn "Save TO/CC" 85 184 160 26 "#0F766E"; $bSv.Add_Click({ $script:AppCfg.SERTo = $tbTo.Text.Trim(); $script:AppCfg.SERCC = $tbCc.Text.Trim(); Save-AppCfg $script:AppCfg; Show-Msg "SER recipients saved to Registry." "Saved" }); $ef.Controls.Add($bSv)
    $bRs = New-Btn "Reset Default" 255 184 160 26 "#334155"; $bRs.Add_Click({ $tbTo.Text = $defTo; $tbCc.Text = $defCc; $script:AppCfg.SERTo = $defTo; $script:AppCfg.SERCC = $defCc; Save-AppCfg $script:AppCfg }); $ef.Controls.Add($bRs)
    $ef.Controls.Add((New-Lbl "SUBJECT:" 18 224 65)); $tbSub = New-Object System.Windows.Forms.TextBox; $tbSub.Location = "85,220"; $tbSub.Size = "330,24"; $tbSub.Text = $subj; $tbSub.ReadOnly = $true; $ef.Controls.Add($tbSub)
    $bCpSub = New-Btn "Copy" 422 219 75 26 "#334155"; $bCpSub.Add_Click({ Set-SafeClip($tbSub.Text) }); $ef.Controls.Add($bCpSub)
    $bt = New-Object System.Windows.Forms.TextBox; $bt.Location = "18,256"; $bt.Size = "397,130"; $bt.Multiline = $true; $bt.ScrollBars = "Vertical"; $bt.Text = $body; $bt.ReadOnly = $true; $ef.Controls.Add($bt)
    $bb = New-Btn "Copy Body" 422 256 75 40 "#00A36C"; $bb.Add_Click({ Set-SafeClip($body) }); $ef.Controls.Add($bb)
    $ca = New-Btn "Copy All" 422 304 75 40 "#334155"; $ca.Add_Click({ Set-SafeClip("TO: $($tbTo.Text)`r`nCC: $($tbCc.Text)`r`nSUBJECT: $subj`r`n`r`n$body") }); $ef.Controls.Add($ca)
    $db = New-Btn ([char]0x2715+" Close") 18 402 479 38 "#334155"; $db.Add_Click({ $ef.Close() }); $ef.Controls.Add($db)
    [void]$ef.ShowDialog(); $ef.Dispose()
}
function Run-Option2 { Write-AppLog "Executed Run-Option2";
    $f = New-Form "SIGNIFICANT EVENT REPORT GENERATOR" 600 555
    Add-Banner $f "SIGNIFICANT EVENT REPORT GENERATOR" "Enter event details below" "#00A36C"
    $f.Controls.Add((New-Lbl "Unit Type:" 22 75 200))
    $cU = New-Object System.Windows.Forms.ComboBox; $cU.Location = "22,97"; $cU.Size = "265,25"; $cU.DropDownStyle = "DropDownList"
    [void]$cU.Items.Add("UNIT 1 (30 MW)"); [void]$cU.Items.Add("UNIT 2 (16 MW)"); [void]$cU.Items.Add("UNIT 1 & UNIT 2 (30 MW & 16 MW)"); $cU.SelectedIndex = 0; $f.Controls.Add($cU)
    $f.Controls.Add((New-Lbl "Cause Code:" 302 75 276))
    $cC = New-Object System.Windows.Forms.ComboBox; $cC.Location = "302,97"; $cC.Size = "276,25"
    foreach ($code in @("0","9131","9040","3612","850","9320","2","6415","4250","4499","4261","3620")) { [void]$cC.Items.Add($code) }
    $cC.SelectedIndex = 0; $f.Controls.Add($cC)
    $f.Controls.Add((New-Lbl "Type of Event:" 22 132 440))
    $cE = New-Object System.Windows.Forms.ComboBox; $cE.Location = "22,154"; $cE.Size = "556,25"; $cE.DropDownStyle = "DropDownList"
    foreach ($evName in @("Planned Outage (GOMP)","Maintenance Outage","Forced Outage (Class 0)","Forced Outage (Class 1)","Forced Outage (Class 2)","Forced Outage (Class 3)","Outside Management Control (OMC) Outage","Extended Outage GOMP","Maintenance Derating","Forced Derating (Class 1)","Forced Derating (Class 2)","Forced Derating (Class 3)")) { [void]$cE.Items.Add($evName) }
    $cE.SelectedIndex = 0; $f.Controls.Add($cE)

    $f.Controls.Add((New-Lbl "Start Date & Time (HH : MM):" 22 190 215))
    $d1 = New-Object System.Windows.Forms.DateTimePicker; $d1.Location = "22,212"; $d1.Size = "145,25"; $d1.Format = "Custom"; $d1.CustomFormat = "MM/dd/yyyy"; $f.Controls.Add($d1)
    $h1 = New-Object System.Windows.Forms.NumericUpDown; $h1.Location = "173,212"; $h1.Size = "42,25"; $h1.Minimum = 0; $h1.Maximum = 23; $h1.Value = (Get-Date).Hour; $h1.TextAlign = "Center"; $f.Controls.Add($h1)
    $f.Controls.Add((New-Lbl ":" 217 214 10))
    $m1 = New-Object System.Windows.Forms.NumericUpDown; $m1.Location = "228,212"; $m1.Size = "42,25"; $m1.Minimum = 0; $m1.Maximum = 59; $m1.Value = (Get-Date).Minute; $m1.TextAlign = "Center"; $f.Controls.Add($m1)

    $f.Controls.Add((New-Lbl "End Date & Time (HH : MM):" 302 190 276))
    $d2 = New-Object System.Windows.Forms.DateTimePicker; $d2.Location = "302,212"; $d2.Size = "145,25"; $d2.Format = "Custom"; $d2.CustomFormat = "MM/dd/yyyy"; $f.Controls.Add($d2)
    $h2 = New-Object System.Windows.Forms.NumericUpDown; $h2.Location = "453,212"; $h2.Size = "42,25"; $h2.Minimum = 0; $h2.Maximum = 23; $h2.Value = (Get-Date).Hour; $h2.TextAlign = "Center"; $f.Controls.Add($h2)
    $f.Controls.Add((New-Lbl ":" 497 214 10))
    $m2 = New-Object System.Windows.Forms.NumericUpDown; $m2.Location = "508,212"; $m2.Size = "42,25"; $m2.Minimum = 0; $m2.Maximum = 59; $m2.Value = (Get-Date).Minute; $m2.TextAlign = "Center"; $f.Controls.Add($m2)

    $lDur = New-Lbl "Duration: 0.00 hrs (0h 0m)" 22 242 556 $true; $lDur.ForeColor = "#38BDF8"; $f.Controls.Add($lDur)
    $calcDur = {
        $s = $d1.Value.Date.AddHours([int]$h1.Value).AddMinutes([int]$m1.Value)
        $e = $d2.Value.Date.AddHours([int]$h2.Value).AddMinutes([int]$m2.Value)
        $ts = $e - $s
        if ($ts.TotalMinutes -lt 0) {
            $lDur.Text = "Warning: End Date & Time is earlier than Start ($([Math]::Round($ts.TotalHours,2)) hrs)"
            $lDur.ForeColor = "#EF4444"
        } else {
            $hrs = [Math]::Floor($ts.TotalHours); $mins = $ts.Minutes
            $lDur.Text = "Duration: $([Math]::Round($ts.TotalHours,2).ToString('0.00')) hrs (${hrs}h ${mins}m)"
            $lDur.ForeColor = "#38BDF8"
        }
    }
    & $calcDur
    foreach ($ctl in @($d1,$h1,$m1,$d2,$h2,$m2)) { $ctl.Add_ValueChanged($calcDur) }
    $f.Controls.Add((New-Lbl "Event Summary:" 22 266 440))
    $tbS = New-Object System.Windows.Forms.TextBox; $tbS.Location = "22,288"; $tbS.Size = "556,114"; $tbS.Multiline = $true; $tbS.ScrollBars = "Vertical"; $f.Controls.Add($tbS)

    $script:sigImgPath = if ($script:AppCfg.Sig2Path -and (Test-Path $script:AppCfg.Sig2Path)) { $script:AppCfg.Sig2Path } else { "" }
    $script:sigPos2 = @{ RelX=[double]$script:AppCfg.Sig2RelX; RelY=[double]$script:AppCfg.Sig2RelY; PtW=[double]$script:AppCfg.Sig2PtW; PtH=[double]$script:AppCfg.Sig2PtH }
    $bSig = New-Btn "Attach Signature..." 22 410 165 32 "#34495E"; $f.Controls.Add($bSig); $bPrev2 = New-Btn "Preview" 193 410 95 32 "#2D89EF"; $f.Controls.Add($bPrev2); $bRem2 = New-Btn "Remove" 294 410 95 32 "#C0392B"; $f.Controls.Add($bRem2); $bRem2.Add_Click({ $script:sigImgPath = ""; $lSig.Text = "No image"; $script:AppCfg.Sig2Path = ""; Save-AppCfg $script:AppCfg }); $initLbl2 = if ($script:sigImgPath) { [System.IO.Path]::GetFileName($script:sigImgPath) } else { "No image" }; $lSig = New-Lbl $initLbl2 396 416 185 $true; $lSig.AutoEllipsis = $true; $lSig.ForeColor = "#38BDF8"; $f.Controls.Add($lSig)
    $bPrev2.Add_Click({
        $script:sigPos2 = Show-SigPositioner $script:sigImgPath $script:sigPos2 2
        $script:AppCfg.Sig2RelX = $script:sigPos2.RelX; $script:AppCfg.Sig2RelY = $script:sigPos2.RelY
        $script:AppCfg.Sig2PtW = $script:sigPos2.PtW; $script:AppCfg.Sig2PtH = $script:sigPos2.PtH
        Save-AppCfg $script:AppCfg
    })
    $bSig.Add_Click({
        $ofd = New-Object System.Windows.Forms.OpenFileDialog; $ofd.Filter = "Images (*.png;*.jpg;*.jpeg)|*.png;*.jpg;*.jpeg"
        $ofd.InitialDirectory = if ($script:sigImgPath) { Split-Path -Parent $script:sigImgPath } else { $ScriptDir }
        if ($ofd.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) {
            $script:sigImgPath = $ofd.FileName; $lSig.Text = [System.IO.Path]::GetFileName($ofd.FileName)
            $script:AppCfg.Sig2Path = $ofd.FileName; Save-AppCfg $script:AppCfg
        }
        $ofd.Dispose()
    })

    $script:opt2Data = $null
    $bGo = New-Btn ([char]0xD83D+[char]0xDCC4+"  Generate Reports & PDF") 22 456 300 40 "#00A36C"; $f.Controls.Add($bGo)
    $bBk = New-Btn ([char]0x2190+" Back") 335 456 130 40 "#6C757D"; $bBk.Add_Click({ $f.Close() }); $f.Controls.Add($bBk)
    $bGo.Add_Click({
        $cc = $cC.Text.Trim(); if ($cc -notmatch '^\d+$') { Show-Msg "Cause Code must be numbers only." "Error" 48; return }
        if ([string]::IsNullOrWhiteSpace($tbS.Text)) { Show-Msg "Enter Event Summary." "Error" 48; return }
        $sDT = New-Object System.DateTime($d1.Value.Year,$d1.Value.Month,$d1.Value.Day,[int]$h1.Value,[int]$m1.Value,0)
        $eDT = New-Object System.DateTime($d2.Value.Year,$d2.Value.Month,$d2.Value.Day,[int]$h2.Value,[int]$m2.Value,0)
        if ($eDT -lt $sDT) { Show-Msg "End Date & Time cannot be earlier than Start Date & Time." "Invalid Duration" 48; return }
        $evT = $cE.SelectedItem.ToString(); $sum = ($tbS.Text -split "`r?`n") -join "`r`n"
        $units = switch ($cU.SelectedIndex) {
            0 { @(@{ UNum="1"; Cap="30"; Fac="UNIT 1"; Tot="30MW"; ULbl="Unit 1" }) }
            1 { @(@{ UNum="2"; Cap="16"; Fac="UNIT 2"; Tot="16MW"; ULbl="Unit 2" }) }
            2 { @(@{ UNum="1"; Cap="30"; Fac="UNIT 1"; Tot="30MW"; ULbl="Unit 1" }, @{ UNum="2"; Cap="16"; Fac="UNIT 2"; Tot="16MW"; ULbl="Unit 2" }) }
        }
        $askHdr = if ($units.Count -eq 2) { "UNIT 1 (30MW) & UNIT 2 (16MW) [2 sets]" } else { "$($units[0].Fac) ($($units[0].Tot))" }
        if (-not (Show-Ask "Generate reports for $askHdr?`nStart: $($sDT.ToString('MM/dd/yyyy HH:mm'))`nEnd: $($eDT.ToString('MM/dd/yyyy HH:mm'))")) { return }
        $script:opt2Data = @{ Units=$units; EvT=$evT; CC=$cc; SDT=$sDT; EDT=$eDT; Sum=$sum; Sig=$script:sigImgPath; Pos=$script:sigPos2 }; $f.Close()
    })
    [void]$f.ShowDialog(); $f.Dispose(); if (-not $script:opt2Data) { return }
    $d = $script:opt2Data; $wf2 = Show-WaitForm "Generating Significant Event Reports (Excel & PDF)..."; $tmp = [string](Join-Path $env:TEMP "ser_$([guid]::NewGuid().ToString('N')).xlsx"); $tmpF = [string](Join-Path $env:TEMP "serf_$([guid]::NewGuid().ToString('N')).xlsx")
    [System.IO.File]::WriteAllBytes($tmp, [System.Convert]::FromBase64String((Get-SERTemplate)))
    $preXl = @(Get-Process -Name "EXCEL" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id); $xl = New-Object -ComObject Excel.Application; $xlPid = (Get-Process -Name "EXCEL" -ErrorAction SilentlyContinue | Where-Object { $_.Id -notin $preXl } | Select-Object -First 1).Id; if ($xlPid) { Ensure-XlBlocker; [XlBlocker]::Start([uint32]$xlPid) }; $xl.Visible = $false; $xl.DisplayAlerts = $false; $xl.ScreenUpdating = $false; $xl.AutomationSecurity = 3; try { $xl.Interactive = $false; $xl.DisplayStatusBar = $false; $xl.PrintCommunication = $false } catch {}; $xl.AutomationSecurity = 3
    function SetC($sh, $c, $v, $w=$false) { if($c.MergeCells){$c=$c.MergeArea.Cells.Item(1,1)}; try{$c.Validation.Delete()}catch{}; $c.Value2=$v; if($w){$c.WrapText=$true} }
    function SetDT($sh, $c, $dt, $fb) { if($c.MergeCells){$c=$c.MergeArea.Cells.Item(1,1)}; try{$c.Validation.Delete()}catch{}; try{$c.Value2=$dt.ToOADate()}catch{$c.Value2=$fb} }
    function FillL($sh, $lbl, $v, $w=$false) {
        $fn = $sh.UsedRange.Find($lbl)
        if ($fn) { $lc = if($fn.MergeCells){$fn.MergeArea.Column+$fn.MergeArea.Columns.Count-1}else{$fn.Column}; $lr = if($fn.MergeCells){$fn.MergeArea.Row+$fn.MergeArea.Rows.Count-1}else{$fn.Row}; $rc = $sh.Cells.Item($fn.Row, $lc+1); if($rc.MergeCells){$rc=$rc.MergeArea.Cells.Item(1,1)}; if ($lc -lt 6) { SetC $sh $rc $v $w } else { SetC $sh ($sh.Cells.Item($lr+1,$fn.Column)) $v $w } }
    }
    try {
        $fDS = $d.SDT.ToString("MMddyyyy"); $baseOut = Join-Path ((Get-URCOutputRoot)) "Generated Significant Report"; if (Test-Path $baseOut) { attrib -R "$baseOut\*.*" /S /D 2>$null; icacls "$baseOut" /grant "${env:USERNAME}:(OI)(CI)F" /T /Q 2>$null | Out-Null }; $allPdfs = @(); $outDirs = @()
        foreach ($u in $d.Units) {
            $wb = $xl.Workbooks.Open($tmp, 0, $true); $es = $wb.Sheets.Item("Event")
            FillL $es "Unit No.:" $u.UNum; FillL $es "GROSS MAXIMUM CAPACITY" $u.Cap; FillL $es "TYPE OF EVENT" $d.EvT; FillL $es "CAUSE CODE" $d.CC
            FillL $es "START DATE OF EVENT" $d.SDT.ToString("MM/dd/yyyy"); FillL $es "START TIME OF EVENT" $d.SDT.ToString("HH:mm")
            FillL $es "END DATE OF EVENT" $d.EDT.ToString("MM/dd/yyyy"); FillL $es "END TIME OF EVENT" $d.EDT.ToString("HH:mm"); FillL $es "EVENT SUMMARY" $d.Sum $true
            foreach ($sn in @("Sheet1","Sheet2")) { $s = $wb.Sheets.Item($sn); SetC $s $s.Range("C2") $u.Fac; SetC $s $s.Range("D2") $u.Tot; SetDT $s $s.Range("E2") $d.SDT $d.SDT.ToString("MM/dd/yyyy HH:mm"); SetDT $s $s.Range("G2") $d.EDT $d.EDT.ToString("MM/dd/yyyy HH:mm"); SetC $s $s.Range("F2") $d.Sum $true }
            $wb.Sheets.Item("Sheet2").Range("H2").Formula = '=IF(ISBLANK(G2),"",((G2)-(E2))*24)'
            $xl.CalculateFull(); if (Test-Path $tmpF) { Remove-Item $tmpF -Force }; $wb.SaveCopyAs($tmpF); $wb.Close($false)
            $outDir = Join-Path $baseOut "${fDS}_$($u.ULbl)"; $outDir = Resolve-OutPath $outDir -IsDir; if (-not $outDir) { return }; if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }; $outDirs += $outDir
            $map = @{ "Event"="Annex C-2 Significant Event Report_${fDS}_$($u.ULbl).xlsx"; "Sheet1"="Significant Event Report_${fDS}_$($u.ULbl).xlsx"; "Sheet2"="Significant Event Report_Resumption _${fDS}_$($u.ULbl).xlsx" }
            $pdfPath = [string](Join-Path $outDir "Annex C-2 Significant Event Report_${fDS}_$($u.ULbl).pdf"); $allPdfs += $pdfPath
            foreach ($k in $map.Keys) {
                $of = [string](Join-Path $outDir $map[$k]); if (Test-Path $of) { Remove-Item $of -Force }; Copy-Item $tmpF $of -Force; $sw = $xl.Workbooks.Open($of)
                for ($i=$sw.Sheets.Count; $i -ge 1; $i--) { if ($sw.Sheets.Item($i).Name -ne $k) { $sw.Sheets.Item($i).Delete() } }; $sw.Save()
                if ($k -eq "Event") {
                    $sh = $sw.Sheets.Item(1); $af = $sh.UsedRange.Find("SEASONAL DERATING"); $br = if($af){if($af.MergeCells){$af.MergeArea.Row+$af.MergeArea.Rows.Count-1}else{$af.Row}}else{$sh.UsedRange.Row+$sh.UsedRange.Rows.Count-1}
                    $sr = $br + 1; $tc = 1; $rg = $sh.Range($sh.Cells.Item($sr,$tc),$sh.Cells.Item($sr+4,$tc+3)); $rg.UnMerge(); $rg.ClearContents(); $rg.Font.Name="Calibri"; $rg.Font.Size=12; $rg.Font.Bold=$false; $rg.HorizontalAlignment=-4131
                    $sh.Cells.Item($sr,$tc).Value2="Prepared by:"; $sh.Cells.Item($sr+2,$tc).Value2="Hernane M. Bocol, Jr."; $sh.Cells.Item($sr+2,$tc).Font.Bold=$true; $sh.Cells.Item($sr+3,$tc).Value2="Powerplant Manager, URC-WESM"; $sh.Cells.Item($sr+4,$tc).Value2="KBFPP"
                    for ($r=$sr; $r -le ($sr+4); $r++) { $sh.Rows.Item($r).RowHeight = 17 }
                    if ($d.Sig -and (Test-Path $d.Sig)) {
                        $sh.Columns.Item(1).Insert(); $sh.Columns.Item(1).ColumnWidth = 8; $sh.PageSetup.LeftMargin = [Math]::Max(0, $sh.PageSetup.LeftMargin - $sh.Columns.Item(1).Width); $anc2 = $sh.Cells.Item($sr, 2); $ox = [Math]::Max(0, $anc2.Left + $d.Pos.RelX); $oy = [Math]::Max(0, $anc2.Top + $d.Pos.RelY)
                        $tmpPng = [string](Join-Path $env:TEMP "sig_$([guid]::NewGuid().ToString('N')).png"); $tbmp = Get-TransparentSig $d.Sig; $tbmp.Save($tmpPng, [System.Drawing.Imaging.ImageFormat]::Png); $tbmp.Dispose()
                        $pic = $sh.Shapes.AddPicture($tmpPng, 0, -1, 0, 0, $d.Pos.PtW, $d.Pos.PtH); $pic.IncrementLeft($ox); $pic.IncrementTop($oy); $pic.Placement = 1; $pic.ZOrder(0) | Out-Null; Remove-Item $tmpPng -Force -ErrorAction SilentlyContinue
                    }
                    $sh.PageSetup.Zoom=$false; $sh.PageSetup.FitToPagesWide=1; $sh.PageSetup.FitToPagesTall=1
                    if (Test-Path $pdfPath) { Remove-Item $pdfPath -Force }; $sh.ExportAsFixedFormat(0, $pdfPath)
                }; $sw.Close($false)
            }
        }; if ($wf) { try { $wf.Form.Invoke([Action]{ $wf.Form.Close(); $wf.Form.Dispose() }); try { $wf.PS.Dispose(); $wf.RS.Close(); $wf.RS.Dispose() } catch {} } catch {}; $wf = $null }; if ($wf2) { try { $wf2.Form.Invoke([Action]{ $wf2.Form.Close(); $wf2.Form.Dispose() }); try { $wf2.PS.Dispose(); $wf2.RS.Close(); $wf2.RS.Dispose() } catch {} } catch {}; $wf2 = $null }; if (Show-Ask "Done! All reports & PDFs saved inside:`n$($outDirs -join "`n")`n`nPreview the PDF(s) now?") { foreach ($p in $allPdfs) { Start-Process $p } }
    } catch { if ($wf) { try { $wf.Form.Invoke([Action]{ $wf.Form.Close(); $wf.Form.Dispose() }); try { $wf.PS.Dispose(); $wf.RS.Close(); $wf.RS.Dispose() } catch {} } catch {}; $wf = $null }; if ($wf2) { try { $wf2.Form.Invoke([Action]{ $wf2.Form.Close(); $wf2.Form.Dispose() }); try { $wf2.PS.Dispose(); $wf2.RS.Close(); $wf2.RS.Dispose() } catch {} } catch {}; $wf2 = $null }; Show-Msg $_.Exception.Message "Error" 16 }
    finally { [XlBlocker]::Stop(); try { $xl.Quit() } catch {}; [System.GC]::Collect(); [System.GC]::WaitForPendingFinalizers(); if ($xlPid) { Stop-Process -Id $xlPid -Force -ErrorAction SilentlyContinue }; Remove-Item $tmp,$tmpF -Force -ErrorAction SilentlyContinue }
    if (Test-Path $baseOut) { attrib -R "$baseOut\*.*" /S /D 2>$null }; if ($outDirs.Count -gt 0 -and (Show-Ask "Proceed to Outlook Web to email the generated SER report(s)?")) { Send-SEROutlookWeb $d $outDirs }
}
function Send-WEROutlookWeb($d, $outDir) {
    $defTo = '"ERC IED GenCo" <iedgenco@erc.ph>; "Jean Rose E. Villagracia" <jrevillagracia@erc.ph>'
    $defCc = '<Hernane.Bocol@urc.com.ph>; "Roselia T. Matillano" <Roselia.Matillano@urc.com.ph>; "Glenn Nicolas Guinanao" <Glenn.Guinanao@urc.com.ph>'
    $to = if ($script:AppCfg.WERTo) { $script:AppCfg.WERTo } else { $defTo }
    $cc = if ($script:AppCfg.WERCC) { $script:AppCfg.WERCC } else { $defCc }
    $wkPad = ([int]$d.WK).ToString("00")
    $subj = "WEEKLY EVENT REPORT from week $wkPad"
    $body = "Good Day!`r`n`r`n`tSending you Weekly Event Report from WEEK $wkPad`r`n`tPlease see attached file.`r`n`r`nThanks."
    $yr = $d.BD.Year; $files = @(Get-ChildItem -Path $outDir -Filter "WER $yr URC * Week$($d.WK).*" -File)
    $ef = New-Form "WER OUTLOOK WEB EMAIL HELPER" 520 505; $ef.TopMost = $true
    Add-Banner $ef "WER EMAIL HELPER (LOCK-FREE)" "Edit TO/CC anytime (saved to Registry) & drag staged files" "#7C3AED"
    $bAf = New-Btn "Hands-Free Browser Auto-Fill" 18 72 252 34 "#059669"; $bAf.Add_Click({ Start-OutlookWebAutoFill $ef $tbTo.Text $tbCc.Text $subj $body $ob }); $ef.Controls.Add($bAf); $ob = New-Btn "Attachments ($($files.Count) Files)" 278 72 219 34 "#0284C7"
    $ob.Add_Click({ $stg = Join-Path $env:TEMP ("WER_Attach_" + (Get-Date -Format "yyyyMMdd_HHmmss")); New-Item -ItemType Directory -Path $stg -Force | Out-Null; foreach ($fl in $files) { Copy-Item -Path $fl.FullName -Destination $stg -Force }; Show-AttachmentTray "WER ATTACHMENTS ($($files.Count) FILES)" "#7C3AED" $stg }.GetNewClosure()); $ef.Controls.Add($ob)
    $ef.Controls.Add((New-Lbl "TO:" 18 120 65)); $tbTo = New-Object System.Windows.Forms.TextBox; $tbTo.Location = "85,116"; $tbTo.Size = "330,24"; $tbTo.Text = $to; $ef.Controls.Add($tbTo)
    $bCpTo = New-Btn "Copy" 422 115 75 26 "#334155"; $bCpTo.Add_Click({ Set-SafeClip($tbTo.Text) }); $ef.Controls.Add($bCpTo)
    $ef.Controls.Add((New-Lbl "CC:" 18 156 65)); $tbCc = New-Object System.Windows.Forms.TextBox; $tbCc.Location = "85,152"; $tbCc.Size = "330,24"; $tbCc.Text = $cc; $ef.Controls.Add($tbCc)
    $bCpCc = New-Btn "Copy" 422 151 75 26 "#334155"; $bCpCc.Add_Click({ Set-SafeClip($tbCc.Text) }); $ef.Controls.Add($bCpCc)
    $bSv = New-Btn "Save TO/CC" 85 184 160 26 "#0F766E"; $bSv.Add_Click({ $script:AppCfg.WERTo = $tbTo.Text.Trim(); $script:AppCfg.WERCC = $tbCc.Text.Trim(); Save-AppCfg $script:AppCfg; Show-Msg "WER recipients saved to Registry." "Saved" }); $ef.Controls.Add($bSv)
    $bRs = New-Btn "Reset Default" 255 184 160 26 "#334155"; $bRs.Add_Click({ $tbTo.Text = $defTo; $tbCc.Text = $defCc; $script:AppCfg.WERTo = $defTo; $script:AppCfg.WERCC = $defCc; Save-AppCfg $script:AppCfg }); $ef.Controls.Add($bRs)
    $ef.Controls.Add((New-Lbl "SUBJECT:" 18 224 65)); $tbSub = New-Object System.Windows.Forms.TextBox; $tbSub.Location = "85,220"; $tbSub.Size = "330,24"; $tbSub.Text = $subj; $tbSub.ReadOnly = $true; $ef.Controls.Add($tbSub)
    $bCpSub = New-Btn "Copy" 422 219 75 26 "#334155"; $bCpSub.Add_Click({ Set-SafeClip($tbSub.Text) }); $ef.Controls.Add($bCpSub)
    $bt = New-Object System.Windows.Forms.TextBox; $bt.Location = "18,256"; $bt.Size = "397,130"; $bt.Multiline = $true; $bt.ScrollBars = "Vertical"; $bt.Text = $body; $bt.ReadOnly = $true; $ef.Controls.Add($bt)
    $bb = New-Btn "Copy Body" 422 256 75 40 "#7C3AED"; $bb.Add_Click({ Set-SafeClip($body) }); $ef.Controls.Add($bb)
    $ca = New-Btn "Copy All" 422 304 75 40 "#334155"; $ca.Add_Click({ Set-SafeClip("TO: $($tbTo.Text)`r`nCC: $($tbCc.Text)`r`nSUBJECT: $subj`r`n`r`n$body") }); $ef.Controls.Add($ca)
    $db = New-Btn ([char]0x2715+" Close") 18 402 479 38 "#334155"; $db.Add_Click({ $ef.Close() }); $ef.Controls.Add($db)
    [void]$ef.ShowDialog(); $ef.Dispose()
}
function Run-Option3 { Write-AppLog "Executed Run-Option3";
    $findSigFiles = {
        param($baseDt, $rootPath)
        $found = New-Object System.Collections.ArrayList
        if (-not $rootPath -or -not (Test-Path $rootPath)) { return $found }
        for ($i=0; $i -lt 7; $i++) {
            $dt = $baseDt.AddDays($i); $mf = $dt.ToString("MMMM"); $ms = $dt.ToString("MMM"); $ds = $dt.ToString("MMddyyyy")
            $dirs = @()
            Get-ChildItem $rootPath -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -ieq $mf -or $_.Name -ieq $ms -or $_.Name -like "*$mf*" } | ForEach-Object {
                Get-ChildItem $_.FullName -Directory -Recurse -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "$ds*" } | ForEach-Object { $dirs += $_.FullName }
            }
            Get-ChildItem $rootPath -Directory -ErrorAction SilentlyContinue | Where-Object { $_.Name -like "$ds*" } | ForEach-Object { $dirs += $_.FullName }
            foreach ($d in ($dirs | Select-Object -Unique)) {
                Get-ChildItem $d -Filter "Annex C-2 Significant Event Report_*.xls*" -File -Recurse -ErrorAction SilentlyContinue | Where-Object {
                    $_.BaseName -like "Annex C-2 Significant Event Report_${ds}_Unit 1*" -or $_.BaseName -like "Annex C-2 Significant Event Report_${ds}_Unit 2*"
                } | ForEach-Object { [void]$found.Add($_.FullName) }
            }
        }
        return ($found | Select-Object -Unique)
    }
    $f = New-Form "Weekly Event Report Generator" 600 595
    Add-Banner $f "WEEKLY EVENT REPORT GENERATOR" "Recommended Start Date: Tuesday (7-day coverage)" "#8E44AD"
    $f.Controls.Add((New-Lbl "Start Date (Tuesday):" 22 75 200))
    $dp = New-Object System.Windows.Forms.DateTimePicker; $dp.Location = "22,97"; $dp.Size = "210,25"; $dp.Format = "Custom"; $dp.CustomFormat = "MM/dd/yyyy"; $f.Controls.Add($dp)
    $f.Controls.Add((New-Lbl "Week No:" 246 75 95))
    $tbW = New-Object System.Windows.Forms.TextBox; $tbW.Location = "246,97"; $tbW.Size = "95,25"; $f.Controls.Add($tbW)
    $bScan = New-Btn "Scan Significant Folders" 355 92 223 32 "#34495E"; $f.Controls.Add($bScan); $ttScan = New-Object System.Windows.Forms.ToolTip; $ttScan.InitialDelay = 150; $ttScan.AutoPopDelay = 10000; $ttScan.SetToolTip($bScan, "Choose the month folder(March,April, etc...) in significant folder`nso it will scan the whole month depending on your start date up-to 7- days.")
    $f.Controls.Add((New-Lbl "--- GROSS ACTUAL DAILY GENERATION ---" 22 135 350))
    $bExt = New-Btn "Extract Data from PowerExport" 22 160 390 32 "#2D89EF"; $f.Controls.Add($bExt); $ttExt = New-Object System.Windows.Forms.ToolTip; $ttExt.InitialDelay = 150; $ttExt.AutoPopDelay = 10000; $ttExt.SetToolTip($bExt, "Scans the switchboard's log sheet(Rename as `"PowerExport`")-must be complete date`nso it will fill the data sheet of WER.")
    $bClr = New-Btn "Clear Values" 426 160 152 32 "#7F8C8D"; $f.Controls.Add($bClr)
    $f.Controls.Add((New-Lbl "Day & Date" 25 205 175))
    $f.Controls.Add((New-Lbl "Unit 1 (30MW) MWh" 235 205 165))
    $f.Controls.Add((New-Lbl "Unit 2 (16MW) MWh" 413 205 165))
    $dLbls = New-Object System.Collections.ArrayList; $u1B = New-Object System.Collections.ArrayList; $u2B = New-Object System.Collections.ArrayList
    for ($i=0; $i -lt 7; $i++) {
        $y = 230 + ($i * 32)
        $l = New-Lbl "" 22 ($y+3) 205 $false; $f.Controls.Add($l); [void]$dLbls.Add($l)
        $t1 = New-Object System.Windows.Forms.TextBox; $t1.Location = "235,$y"; $t1.Size = "165,23"; $t1.Text = "0"; $f.Controls.Add($t1); [void]$u1B.Add($t1)
        $t2 = New-Object System.Windows.Forms.TextBox; $t2.Location = "413,$y"; $t2.Size = "165,23"; $t2.Text = "0"; $f.Controls.Add($t2); [void]$u2B.Add($t2)
    }
    $upd = {
        $d0 = $dp.Value.Date
        $dEnd = $d0.AddDays(6); $tbW.Text = "$([Math]::Floor(($dEnd.DayOfYear - 1) / 7) + 1)"
        for ($i=0; $i -lt 7; $i++) { $d = $d0.AddDays($i); $dLbls.Item($i).Text = "Day $($i+1) ($($d.ToString('MM/dd/yyyy - ddd')))" }
    }
    & $upd; $dp.Add_ValueChanged($upd)
    $bClr.Add_Click({ for ($i=0; $i -lt 7; $i++) { $u1B.Item($i).Text="0"; $u2B.Item($i).Text="0" } })

    $script:sigImgPath3 = if ($script:AppCfg.Sig3Path -and (Test-Path $script:AppCfg.Sig3Path)) { $script:AppCfg.Sig3Path } else { "" }
    $script:sigPos3 = @{ RelX=[double]$script:AppCfg.Sig3RelX; RelY=[double]$script:AppCfg.Sig3RelY; PtW=[double]$script:AppCfg.Sig3PtW; PtH=[double]$script:AppCfg.Sig3PtH }
    $bSig3 = New-Btn "Attach Signature..." 22 460 165 32 "#34495E"; $f.Controls.Add($bSig3); $bPrev3 = New-Btn "Preview" 193 460 95 32 "#2D89EF"; $f.Controls.Add($bPrev3); $bRem3 = New-Btn "Remove" 294 460 95 32 "#C0392B"; $f.Controls.Add($bRem3); $bRem3.Add_Click({ $script:sigImgPath3 = ""; $lSig3.Text = "No image"; $script:AppCfg.Sig3Path = ""; Save-AppCfg $script:AppCfg }); $initLbl3 = if ($script:sigImgPath3) { [System.IO.Path]::GetFileName($script:sigImgPath3) } else { "No image" }; $lSig3 = New-Lbl $initLbl3 396 466 185 $true; $lSig3.AutoEllipsis = $true; $lSig3.ForeColor = "#38BDF8"; $f.Controls.Add($lSig3)
    $bPrev3.Add_Click({
        $script:sigPos3 = Show-SigPositioner $script:sigImgPath3 $script:sigPos3 3
        $script:AppCfg.Sig3RelX = $script:sigPos3.RelX; $script:AppCfg.Sig3RelY = $script:sigPos3.RelY
        $script:AppCfg.Sig3PtW = $script:sigPos3.PtW; $script:AppCfg.Sig3PtH = $script:sigPos3.PtH
        Save-AppCfg $script:AppCfg
    })
    $bSig3.Add_Click({
        $ofd = New-Object System.Windows.Forms.OpenFileDialog; $ofd.Filter = "Images (*.png;*.jpg;*.jpeg)|*.png;*.jpg;*.jpeg"
        $ofd.InitialDirectory = if ($script:sigImgPath3) { Split-Path -Parent $script:sigImgPath3 } else { $ScriptDir }
        if ($ofd.ShowDialog($f) -eq [System.Windows.Forms.DialogResult]::OK) {
            $script:sigImgPath3 = $ofd.FileName; $lSig3.Text = [System.IO.Path]::GetFileName($ofd.FileName)
            $script:AppCfg.Sig3Path = $ofd.FileName; Save-AppCfg $script:AppCfg
        }
        $ofd.Dispose()
    })

    $script:opt3Data = $null
    $bGo = New-Btn "Generate Weekly Reports (Excel & PDF)" 22 506 400 40 "#8E44AD"; $f.Controls.Add($bGo)
    $bBk = New-Btn "Back" 436 506 142 40 "#6C757D"; $bBk.Add_Click({ $f.Close() }); $f.Controls.Add($bBk)

    $bScan.Add_Click({
        $bd = $dp.Value.Date; $reqMonth = $bd.ToString("MMMM")
        if ($bd.DayOfWeek -ne "Tuesday" -and -not (Show-Ask "$($bd.ToString('MM/dd/yyyy')) is a $($bd.DayOfWeek). Tuesday is recommended. Continue scan?")) { return }
        $dlg = New-Object System.Windows.Forms.FolderBrowserDialog; $dlg.Description = "Select the $reqMonth folder for $($bd.ToString('MM/dd/yyyy'))"
        if ($script:AppCfg.SigRootDir -and (Test-Path $script:AppCfg.SigRootDir)) { $dlg.SelectedPath = $script:AppCfg.SigRootDir }
        if ($dlg.ShowDialog($f) -ne [System.Windows.Forms.DialogResult]::OK) { $dlg.Dispose(); return }; $root = $dlg.SelectedPath; $dlg.Dispose()
        $selName = Split-Path $root -Leaf
        if ($selName -ine $reqMonth -and -not (Show-Ask "Date $($bd.ToString('MM/dd/yyyy')) is in $reqMonth, but you selected '$selName'. Continue scan?")) { return }
        $script:AppCfg.SigRootDir = $root; Save-AppCfg $script:AppCfg
        $matched = @(& $findSigFiles $bd $root)
        Show-Msg "Found $($matched.Count) matching Significant Event Report(s) for this week in:`n$root"
    })
    $bExt.Add_Click({
        $peInit = if ($script:AppCfg.PowerExportDir -and (Test-Path $script:AppCfg.PowerExportDir)) { $script:AppCfg.PowerExportDir } else { $ScriptDir }
        $pth = Select-PowerExportGUI $peInit; if ([string]::IsNullOrWhiteSpace($pth)) { return }
        $dStart = $dp.Value.Date; $dEnd = $dStart.AddDays(6); $dayMap = @{}; $redDays = New-Object System.Collections.ArrayList
        $preXl = @(Get-Process -Name "EXCEL" -EA SilentlyContinue | Select-Object -ExpandProperty Id); $xl = New-Object -ComObject Excel.Application; $xlPid = (Get-Process -Name "EXCEL" -EA SilentlyContinue | Where-Object { $_.Id -notin $preXl } | Select-Object -First 1).Id; if ($xlPid) { Ensure-XlBlocker; [XlBlocker]::Start([uint32]$xlPid) }; $xl.Visible = $false; $xl.DisplayAlerts = $false; $xl.ScreenUpdating = $false; $xl.AutomationSecurity = 3
        try {
            $wb = $xl.Workbooks.Open($pth, 0, $true); $validSheets = 0
            foreach ($ws in $wb.Worksheets) {
                $arr = $ws.Range("A1:I35").Value2; if (-not $arr) { continue }
                $hasCols = ("$($arr[6,6])" -match '16' -and "$($arr[6,8])" -match '30') -or ("$($arr[7,6])" -match 'Generated' -and "$($arr[7,8])" -match 'Generated')
                if (-not ($hasCols -and ("$($arr[34,1])".Trim() -match '(?i)^TOT'))) { continue }
                $validSheets++; $dtVal = $null; $sn = $ws.Name.Trim(); $dtTmp = [DateTime]::MinValue
                if ([DateTime]::TryParse($sn, [ref]$dtTmp)) { $dtVal = $dtTmp.Date }
                elseif ([DateTime]::TryParse("$sn, $($dStart.Year)", [ref]$dtTmp)) { $dtVal = $dtTmp.Date }
                if (-not $dtVal -or $dtVal -lt $dStart -or $dtVal -gt $dEnd) { continue }
                $v1 = 0.0; $v2 = 0.0; [void][double]::TryParse(("$($arr[34,8])" -replace ',',''), [ref]$v1); [void][double]::TryParse(("$($arr[34,6])" -replace ',',''), [ref]$v2)
                $dayMap[$dtVal.ToString("yyyy-MM-dd")] = @{ V1=[Math]::Round($v1, 2); V2=[Math]::Round($v2, 2) }
                $isRed = $false; for ($r=10; $r -le 33; $r++) { if ($null -eq $arr[$r,5] -or $null -eq $arr[$r,7] -or $null -eq $arr[$r,9]) { $isRed = $true; break } }
                if (-not $isRed) { foreach ($pt in @(@(34,6),@(34,8),@(33,5),@(33,7),@(33,9),@(25,5),@(25,9))) { $c = $ws.Cells.Item($pt[0],$pt[1]); $fc = [int]$c.Font.Color; if ((($fc -band 0xFF) -gt 150 -and (($fc -shr 8) -band 0xFF) -lt 80) -or $c.Font.ColorIndex -eq 3) { $isRed = $true; break } } }
                if ($isRed -and ($redDays -notcontains $dtVal.ToString("MM/dd/yyyy"))) { [void]$redDays.Add($dtVal.ToString("MM/dd/yyyy")) }
            }
            $wb.Close($false); if ($validSheets -eq 0) { Show-Msg "Invalid template: could not verify 16MW/30MW columns (F/H) and TOTAL row (A34)." "Invalid Template" 48; return }
            $missing = New-Object System.Collections.ArrayList
            for ($i=0; $i -lt 7; $i++) {
                $cur = $dStart.AddDays($i); $k = $cur.ToString("yyyy-MM-dd")
                if ($dayMap.ContainsKey($k)) { $u1B.Item($i).Text = "$($dayMap[$k].V1)"; $u2B.Item($i).Text = "$($dayMap[$k].V2)" }
                else { $u1B.Item($i).Text = "0"; $u2B.Item($i).Text = "0"; [void]$missing.Add($cur.ToString("MM/dd/yyyy")) }
            }
            if ($redDays.Count -gt 0 -or $missing.Count -gt 0) {
                $wMsg = "Incomplete data detected for the selected week:`n"
                if ($redDays.Count -gt 0) { $wMsg += "`nIncomplete / red-text dates:`n - $($redDays -join ', ')" }
                if ($missing.Count -gt 0) { $wMsg += "`nMissing dates in file:`n - $($missing -join ', ')" }
                Show-Msg $wMsg "Incomplete Weekly Data Warning" 48
            } else { Show-Msg "Extracted complete Day 1 to Day 7 values from:`n$([System.IO.Path]::GetFileName($pth))" }
        } catch { Show-Msg $_.Exception.Message "Error" 16 }
        finally { [XlBlocker]::Stop(); try { $xl.Quit() } catch {}; if ($xl) { [System.Runtime.Interopservices.Marshal]::ReleaseComObject($xl) | Out-Null }; [System.GC]::Collect(); [System.GC]::WaitForPendingFinalizers(); if ($xlPid) { Stop-Process -Id $xlPid -Force -ErrorAction SilentlyContinue } }
    })
    $bGo.Add_Click({
        $bd = $dp.Value.Date; $wk = $tbW.Text.Trim()
        if ($wk -notmatch '^\d+$') { Show-Msg "Enter numeric Week Number." "Error" 48; return }
        if ($bd.DayOfWeek -ne "Tuesday" -and -not (Show-Ask "$($bd.ToString('MM/dd/yyyy')) is a $($bd.DayOfWeek). Tuesday is recommended. Continue?")) { return }
        $g1 = New-Object System.Collections.ArrayList; $g2 = New-Object System.Collections.ArrayList
        for ($i=0; $i -lt 7; $i++) {
            $v1 = 0.0; $v2 = 0.0
            if (-not [double]::TryParse($u1B.Item($i).Text.Trim(),[ref]$v1) -or -not [double]::TryParse($u2B.Item($i).Text.Trim(),[ref]$v2)) { Show-Msg "Invalid number on Day $($i+1)." "Error" 48; return }
            [void]$g1.Add($v1); [void]$g2.Add($v2)
        }
        $script:opt3Data = @{ BD=$bd; WK=$wk; G1=$g1; G2=$g2; Sig=$script:sigImgPath3; Pos=$script:sigPos3 }; $f.Close()
    })
    [void]$f.ShowDialog(); $f.Dispose(); if (-not $script:opt3Data) { return }
    $d = $script:opt3Data; $baseOut = Join-Path ((Get-URCOutputRoot)) "Generated Weekly Event Report"; if (Test-Path $baseOut) { attrib -R "$baseOut\*.*" /S /D 2>$null; icacls "$baseOut" /grant "${env:USERNAME}:(OI)(CI)F" /T /Q 2>$null | Out-Null }; $OutDir = Join-Path $baseOut "$($d.BD.ToString('MMddyyyy'))_Week$($d.WK)"; $OutDir = Resolve-OutPath $OutDir -IsDir; if (-not $OutDir) { return }; if (-not (Test-Path $OutDir)) { New-Item -ItemType Directory -Path $OutDir -Force | Out-Null }
    $wf = Show-WaitForm "Compiling Weekly Event Reports (Excel & PDF)..."
    
    $d = $script:opt3Data; $tmp = [string](Join-Path $env:TEMP "wer_$([guid]::NewGuid().ToString('N')).xlsx")
    [System.IO.File]::WriteAllBytes($tmp, [System.Convert]::FromBase64String((Get-WERTemplate)))
    $preXl = @(Get-Process -Name "EXCEL" -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id); $xl = New-Object -ComObject Excel.Application; $xlPid = (Get-Process -Name "EXCEL" -ErrorAction SilentlyContinue | Where-Object { $_.Id -notin $preXl } | Select-Object -First 1).Id; if ($xlPid) { Ensure-XlBlocker; [XlBlocker]::Start([uint32]$xlPid) }; $xl.Visible = $false; $xl.DisplayAlerts = $false; $xl.ScreenUpdating = $false; $xl.AutomationSecurity = 3; try { $xl.Interactive = $false; $xl.DisplayStatusBar = $false; $xl.PrintCommunication = $false } catch {}
    function GetF($wb, $lbl) {
        foreach ($sh in $wb.Sheets) { $fn = $sh.Cells.Find($lbl); if ($fn) { $r=$sh.Cells.Item($fn.Row,$fn.Column+1).Text.Trim(); if($r){return $r}; $b=$sh.Cells.Item($fn.Row+1,$fn.Column).Text.Trim(); if($b){return $b} } }; return ""
    }
    try {
        $e1 = @(); $e2 = @()
        $sigPaths = @(& $findSigFiles $d.BD $script:AppCfg.SigRootDir)
        foreach ($sp in $sigPaths) {
            $sw = $xl.Workbooks.Open($sp, 0, $true); $ur = GetF $sw "Unit No."; $tr = GetF $sw "TYPE OF EVENT"
            $mc = if($tr -match "Outside Management|OMC"){"Outside Management Control"}elseif($tr -match "Planned|GOMP"){"Planned Outage"}else{"Forced Outage"}
            $ev = [PSCustomObject]@{ DO=(GetF $sw "START DATE OF EVENT"); TO=(GetF $sw "START TIME OF EVENT"); DI=(GetF $sw "END DATE OF EVENT"); TI=(GetF $sw "END TIME OF EVENT"); Cl=$mc; Ca=(GetF $sw "CAUSE CODE"); Rm=(GetF $sw "EVENT SUMMARY") }
            $sw.Close($false); if ($ur -match "2|16") { $e2 += $ev } else { $e1 += $ev }
        }
        $yr = $d.BD.ToString("yyyy")
        foreach ($u in @(@{T="Unit01";L="1(30MW)";E=$e1;G=$d.G1}, @{T="Unit02";L="2(16MW)";E=$e2;G=$d.G2})) {
            $wb = $xl.Workbooks.Open($tmp); $wo = $wb.Sheets.Item("Outage State"); $wg = $wb.Sheets.Item("Weekly Actual Generation")
            $wo.Range("D7").Value2 = $u.L; $wo.Range("D7").HorizontalAlignment = -4108; $wo.Range("D7").VerticalAlignment = -4108
            $hd = $wo.Cells.Find("*Date out*"); $r = if($hd){$hd.Row+1}else{14}
            foreach ($e in $u.E) {
                $wo.Cells.Item($r,2).Value2="$($e.DO)"; $wo.Cells.Item($r,3).Value2="$($e.TO)"; $wo.Cells.Item($r,4).Value2="$($e.DI)"; $wo.Cells.Item($r,5).Value2="$($e.TI)"
                $wo.Cells.Item($r,7).Value2="$($e.Cl)"; $wo.Cells.Item($r,8).Value2="$($e.Ca)"; $wo.Cells.Item($r,9).Value2="$($e.Rm)"
                $rg = $wo.Range($wo.Cells.Item($r,1),$wo.Cells.Item($r,9)); $rg.WrapText=$true; $rg.HorizontalAlignment=-4108; $rg.VerticalAlignment=-4108
                $wo.Rows.Item($r).EntireRow.AutoFit() | Out-Null; $r++
            }
            $dh = $wg.Cells.Find("*Date*"); $gr = if($dh){$dh.Row+1}else{14}; $dc = if($dh){$dh.Column}else{2}
            for ($i=0; $i -lt 7; $i++) {
                $cr = $gr + $i; $wg.Cells.Item($cr,$dc).Value2 = $d.BD.AddDays($i).ToString("MM/dd/yyyy"); $wg.Cells.Item($cr,$dc+1).Value2 = "$($u.G.Item($i))"
                $rg = $wg.Range($wg.Cells.Item($cr,$dc),$wg.Cells.Item($cr,$dc+1)); $rg.WrapText=$true; $rg.HorizontalAlignment=-4108; $rg.VerticalAlignment=-4108
            }
            $bf = "WER $yr URC $($u.T) Week$($d.WK)"; $ox = [string](Join-Path $OutDir "$bf.xlsx")
            $op = $ox -replace '\.xlsx$', '.pdf'
            if (Test-Path $ox) { Remove-Item $ox -Force }; if (Test-Path $op) { Remove-Item $op -Force }
            $wb.SaveCopyAs($ox)
            if ($d.Sig -and (Test-Path $d.Sig)) {
                $r03 = if ($dh) { $dh.Row + 7 } else { 21 }; $anc3 = $wg.Cells.Item($r03, 1)
                $sx = [Math]::Max(0, $anc3.Left + $d.Pos.RelX); $sy = [Math]::Max(0, $anc3.Top + $d.Pos.RelY)
                $tmpPng = [string](Join-Path $env:TEMP "sig_$([guid]::NewGuid().ToString('N')).png"); $tbmp = Get-TransparentSig $d.Sig; $tbmp.Save($tmpPng, [System.Drawing.Imaging.ImageFormat]::Png); $tbmp.Dispose()
                $pic = $wg.Shapes.AddPicture($tmpPng, 0, -1, 0, 0, $d.Pos.PtW, $d.Pos.PtH); $pic.IncrementLeft($sx); $pic.IncrementTop($sy); $pic.Placement = 1; $pic.ZOrder(0) | Out-Null; Remove-Item $tmpPng -Force -ErrorAction SilentlyContinue
            }
            $wb.Sheets.Select(); try { $xl.PrintCommunication = $true } catch {}; $wb.ActiveSheet.ExportAsFixedFormat(0, $op, 0, $false, $false); try { $xl.PrintCommunication = $false } catch {}; $wb.Close($false)
        }
        if ($xlPid) { [XlBlocker]::Stop() }; if ($wf) { try { $wf.Form.Invoke([Action]{ $wf.Form.Close(); $wf.Form.Dispose() }); try { $wf.PS.Dispose(); $wf.RS.Close(); $wf.RS.Dispose() } catch {} } catch {}; $wf = $null }; if ($wf2) { try { $wf2.Form.Invoke([Action]{ $wf2.Form.Close(); $wf2.Form.Dispose() }); try { $wf2.PS.Dispose(); $wf2.RS.Close(); $wf2.RS.Dispose() } catch {} } catch {}; $wf2 = $null }
        if (Show-Ask "Saved Weekly Event Reports (.xlsx & .pdf) in:`n$OutDir`n`nPreview the PDFs now?") { Get-ChildItem $OutDir -Filter "WER $yr URC * Week$($d.WK).pdf" | ForEach-Object { Start-Process $_.FullName } }

    } catch { Show-Msg $_.Exception.Message "Error" 16 }
    finally { if ($wf) { try { $wf.Form.Invoke([Action]{ $wf.Form.Close(); $wf.Form.Dispose() }); try { $wf.PS.Dispose(); $wf.RS.Close(); $wf.RS.Dispose() } catch {} } catch {} }; if ($wf2) { try { $wf2.Form.Invoke([Action]{ $wf2.Form.Close(); $wf2.Form.Dispose() }); try { $wf2.PS.Dispose(); $wf2.RS.Close(); $wf2.RS.Dispose() } catch {} } catch {} }; try { $xl.Quit(); [System.Runtime.Interopservices.Marshal]::ReleaseComObject($xl) | Out-Null } catch {}; [System.GC]::Collect(); [System.GC]::WaitForPendingFinalizers(); if ($xlPid) { Stop-Process -Id $xlPid -Force -ErrorAction SilentlyContinue }; Remove-Item $tmp -Force -ErrorAction SilentlyContinue; if (Test-Path $OutDir) { Get-ChildItem -Path $OutDir -Recurse -Force -ErrorAction SilentlyContinue | ForEach-Object { $_.Attributes = "Normal" } } }
    if (Test-Path $OutDir) { if (Show-Ask "Proceed to Outlook Web to email the generated WER report(s)?") { Send-WEROutlookWeb $d $OutDir } }
}
$script:ThemeBank = [ordered]@{
    "Cyber Studio (Dark)"       = @{ Bg="#090D16"; Card="#0F1623"; Panel="#111827"; Input="#162032"; Border="#1E293B"; Text="#F8FAFC"; Sub="#94A3B8"; Acc1="#2D89EF"; Acc2="#00A36C"; Acc3="#8E44AD"; Glow="#38BDF8"; IsLight=$false }
    "Executive Light (Clean)"   = @{ Bg="#F1F5F9"; Card="#FFFFFF"; Panel="#F8FAFC"; Input="#E2E8F0"; Border="#CBD5E1"; Text="#0F172A"; Sub="#475569"; Acc1="#1D4ED8"; Acc2="#047857"; Acc3="#6D28D9"; Glow="#2563EB"; IsLight=$true }
    "URC Corporate Navy & Gold" = @{ Bg="#071324"; Card="#0D1F38"; Panel="#102542"; Input="#163259"; Border="#23487A"; Text="#F8FAFC"; Sub="#93C5FD"; Acc1="#0284C7"; Acc2="#059669"; Acc3="#D97706"; Glow="#F59E0B"; IsLight=$false }
    "Emerald Forest (Dark)"     = @{ Bg="#061410"; Card="#0B211B"; Panel="#0D261F"; Input="#13362C"; Border="#1E4D40"; Text="#ECFDF5"; Sub="#6EE7B7"; Acc1="#059669"; Acc2="#0D9488"; Acc3="#D97706"; Glow="#34D399"; IsLight=$false }
    "Midnight Crimson (Dark)"   = @{ Bg="#12080C"; Card="#1D0E14"; Panel="#241119"; Input="#331823"; Border="#4C2233"; Text="#FFF1F2"; Sub="#FDA4AF"; Acc1="#E11D48"; Acc2="#0D9488"; Acc3="#9333EA"; Glow="#FB7185"; IsLight=$false }
    "Arctic Nord (Slate)"       = @{ Bg="#1E222A"; Card="#252A34"; Panel="#2E3440"; Input="#3B4252"; Border="#4C566A"; Text="#ECEFF4"; Sub="#D8DEE9"; Acc1="#5E81AC"; Acc2="#A3BE8C"; Acc3="#B48EAD"; Glow="#88C0D0"; IsLight=$false }
    "Solarized Amber (Dark)"    = @{ Bg="#002B36"; Card="#073642"; Panel="#094352"; Input="#0D5263"; Border="#18687D"; Text="#FDF6E3"; Sub="#93A1A1"; Acc1="#268BD2"; Acc2="#2AA198"; Acc3="#B58900"; Glow="#CB4B16"; IsLight=$false }
    "Royal Obsidian & Cyan"     = @{ Bg="#0B0F19"; Card="#13192B"; Panel="#182038"; Input="#202B4A"; Border="#2E3D69"; Text="#F8FAFC"; Sub="#94A3B8"; Acc1="#06B6D4"; Acc2="#10B981"; Acc3="#6366F1"; Glow="#22D3EE"; IsLight=$false }
}
function Get-CurTheme { $n = (Get-ItemProperty "HKCU:\Software\URC-WESM-Suite-v44-test" -Name ThemeName -EA SilentlyContinue).ThemeName; if ($n -and $script:ThemeBank.Contains($n)) { return $script:ThemeBank[$n] }; return $script:ThemeBank["Cyber Studio (Dark)"] }
function Apply-ThemeToTree($ctrl, $th) {
    if (-not $ctrl -or -not $th) { return }
    $map = @{
        "8,13,26"=$th.Bg; "9,13,22"=$th.Bg; "15,22,35"=$th.Card; "17,24,39"=$th.Panel
        "22,32,50"=$th.Input; "11,17,32"=$th.Input; "30,41,59"=$th.Border; "51,65,85"=$th.Border
        "45,137,239"=$th.Acc1; "2,132,199"=$th.Acc1; "0,163,108"=$th.Acc2; "5,150,105"=$th.Acc2
        "142,68,173"=$th.Acc3; "124,58,237"=$th.Acc3; "56,189,248"=$th.Glow
    }
    try { $c = $ctrl.BackColor; $k = "$($c.R),$($c.G),$($c.B)"; if ($map.ContainsKey($k)) { $ctrl.BackColor = [System.Drawing.ColorTranslator]::FromHtml($map[$k]) } } catch {}
    try { $f = $ctrl.ForeColor; $fk = "$($f.R),$($f.G),$($f.B)"
        if ($fk -in @("248,250,252","241,245,249","226,232,240")) { $ctrl.ForeColor = [System.Drawing.ColorTranslator]::FromHtml($th.Text) }
        elseif ($fk -in @("148,163,184","100,116,139")) { $ctrl.ForeColor = [System.Drawing.ColorTranslator]::FromHtml($th.Sub) }
    } catch {}
    foreach ($ch in $ctrl.Controls) { Apply-ThemeToTree $ch $th }
}
function Show-AboutHistory { Write-AppLog "Opened About"; if($global:URCFrmAbout -and !$global:URCFrmAbout.IsDisposed){$global:URCFrmAbout.Activate();return}
    $af = New-Form "URC-WESM  |  Credits & Release History (v4.4)" 560 470
    Add-Banner $af "URC-WESM ALL-IN-ONE GENERATOR SUITE" "Version 4.4  $([char]0x2022)  Updated December 13, 2026" "#38BDF8"
    $sp = New-Object System.Windows.Forms.Panel; $sp.Location = "20,84"; $sp.Size = "520,318"; $sp.AutoScroll = $true; $sp.BackColor = $af.BackColor; $af.Controls.Add($sp)
    $hd1 = New-Object System.Windows.Forms.Label; $hd1.Location = "6,6"; $hd1.AutoSize = $true; $hd1.Text = "RELEASE HISTORY & PATCH NOTES"; $hd1.ForeColor = "#38BDF8"; $hd1.Font = New-Object System.Drawing.Font("Segoe UI", 12, [System.Drawing.FontStyle]::Bold); $sp.Controls.Add($hd1)
    $tb = New-Object System.Windows.Forms.Label; $tb.Location = "6,36"; $tb.AutoSize = $true; $tb.MaximumSize = "490,0"; $tb.ForeColor = $af.ForeColor; $tb.Font = New-Object System.Drawing.Font("Consolas", 9)
    $tb.Text = "=== VERSION 4.4 (DECEMBER 15, 2026 - MULTI-VALUE EXCEL PASTE FIX) ===
  * Fixed multi-value Excel copy-and-paste in Option 4 so each pasted cell preserves its exact rounded MW value and syncs the MW input box.

=== VERSION 4.4 (DECEMBER 13, 2026 - OPTION 4 EXCEL COPY & PASTE) ===
  * Added direct Excel copy-and-paste support (Ctrl+V & right-click Paste Excel Values) into Option 4's 24x12 grid with automatic MW validation and block compression.

=== VERSION 4.4 (DECEMBER 9, 2026 - OPTION 4 FOLDER TABS & LAG-FREE GRID) ===`r`n  * Added unified folder-tab interface in Option 4: Daily Nomination on the left (opens by default, green grid, auto-saves schedule blocks, date & MW in Registry) and Day Ahead Nomination on the right (defaults to tomorrow, blue 19.7 MW grid, fresh session).`r`n  * Added lag-free click-and-drag grid cell editing, :05-:00 interval headers, locked cell borders, and a high-contrast step-by-step editing guide banner on both Option 4 tabs.`r`n`r`n=== VERSION 4.4 (DECEMBER 8, 2026 - OPTION 3 TAB FILTER & OPTION 4 NMMS SUITE) ===`r`n  * Added red-text and missing-date incomplete data warning popup in Option 3.`r`n  * Updated Option 3 automatic Week No. to calculate from End Date (Start Date + 6 days).`r`n  * Filtered Option 3 PowerExport extraction strictly to Start Date + 6 days by worksheet tab name with clean 2-decimal rounding.`r`n  * Added real-time 2-second folder sync for Recent Generated Reports & Today counter.`r`n  * Reduced progress overlay flicker during Option 3 WER PDF publishing.`r`n  * Enforced opening a dedicated fresh browser window for Options 2 and 3 Outlook Web auto-fill.`r`n  * Renamed Email Helper auto-fill buttons to Hands-Free Browser Auto-Fill & cleaned legacy code.`r`n  * Integrated Option 4 Nom Forecast XML Generator, Firefox NMMS Uploader, calibration guide, 8-theme UI sync & Layout 3/6 fixes.`r`n`r`n=== VERSION 4.3 (DECEMBER 2, 2026 - INSTALLER & WORKFLOW UPGRADE) ===`r`n  * Official Windows Installer (Setup_URC_WESM_Suite_v4.4.exe) with Registry & output preservation.`r`n  * Customizable Output Folder (Set Output Folder / Open; defaults to Documents\URC-WESM Reports\).`r`n  * Smart Outage Duration Calculator & Invalid Duration popup guard (Option 2 - SER).`r`n  * Auto-Detect Week No. on load & date change (Option 3 - WER).`r`n  * Newest-first PowerExport file sorting (LastWriteTime -Descending).`r`n  * Self-healing Registry TemplatesRaw + Option 1 Duplicate Item Detected popup.`r`n  * Animated multi-threaded progress bars across Options 1-3 + XlBlocker popup suppression.`r`n  * Modern EnableVisualStyles calendar pickers & click-drag-to-scroll About history.`r`n  * Fixed Theme & Layout Studio apply crash & aligned all 10 dashboard layouts.`r`n  * Added 'Do Not Use Mouse or Keyboard' warning guard before Outlook Web auto-fill.`r`n  * Added multi-tab Outlook Web window isolation & restored live e-Signature sheet previews.`r`n  * Set Cyber Studio (Dark) as default theme, fixed theme persistence & synced Layout 10 output paths.`r`n  * Fixed dashboard spacing & text clipping across Layouts 4, 5, and 6.`r`n`r`n=== VERSION 4.2 (NOVEMBER 28, 2026 - HANDS-FREE EDGE OUTLOOK AUTO-FILL) ===`r`n  * Locked exact launch URL via split-string join.`r`n  * Fixed direct launch to https://cloud.microsoft with strict browser lock & UIA verification.`r`n  * Enforced TopMost + owner z-order on Browser Picker & Attachment Tray popups.`r`n  * Added Browser Picker (Edge/Chrome/Default) -> outlook.cloud.microsoft + Home/New mail + auto Attachment Tray.`r`n  * Added v4.2 version indicator to main dashboard window title.`r`n  * Automatic Microsoft Edge Outlook Web tab detection & activation.`r`n  * Hands-free New Mail trigger + To/CC/Subject/Body auto-population.`r`n`r`n=== VERSION 4.1 (NOVEMBER 24, 2026 - FAST BOOT & LIVE SESSION LOG) ===`r`n  * Persistent Preview Zoom memory + exact WER Page 4 PDF border.`r`n  * Native STA C# host + external Templates.dat (~1s instant launch).`r`n  * Added session-only bottom Activity Log (auto-clears on restart).`r`n  * Non-blocking About & Theme Studio windows + Drag-All tray fix.`r`n  * Fixed STA thread mode for Clipboard SetText & Option 3 Excel COM.`r`n  * Fixed null-reference error when closing modeless About/Theme windows.`r`n`r`n=== VERSION 4.0 (NOVEMBER 20, 2026 - BUILT-IN THEME & LAYOUT STUDIO) ===`r`n  * Integrated Theme & Layout Studio ([T] shortcut or Theme button).`r`n  * Added 8 Color Themes + 10 Dashboard Layouts with live wireframe preview.`r`n  * Instant Registry sync across main workspace, sub-windows & WaitForm overlay.`r`n`r`n=== VERSION 3.9.1 (NOVEMBER 15, 2026 - OPTION 3 POLISH) ===`r`n  * Deferred Show-WaitForm until after Resolve-OutPath succeeds & closed in finally.`r`n  * Flexible SER Folder Scanner across root or month folders.`r`n`r`n=== VERSION 3.9 (NOVEMBER 12, 2026 - STABILITY & PROCESS HARDENING) ===`r`n  * Fixed recursive .exe spawning loop via startup-cached `$script:AppIcon & Mutex.`r`n  * Added PID-tracked EXCEL.EXE cleanup, 24h %TEMP% purge, and fixed Show-Ask layout.`r`n`r`n=== VERSION 3.8 (NOVEMBER 8, 2026 - OUTLOOK WEB & STAGING TRAY) ===`r`n  * Lock-free %TEMP% attachment tray, 5s Auto-Fill HUD & Registry TO/CC persistence.`r`n`r`n=== VERSIONS 3.0 - 3.7 (NOVEMBER 1, 2026 - WER ENGINE & E-SIGNATURE PREVIEW) ===`r`n  * Option 3 WER compiler (SER scanner + PowerExport parser) & live e-Signature preview.`r`n`r`n=== VERSIONS 2.0 - 2.9 (OCTOBER 20, 2026 - SIGNIFICANT EVENT REPORT SUITE) ===`r`n  * Option 2 SER Generator (Annex C-2, SER, Resumption & PDF) for Unit 1 & Unit 2.`r`n`r`n=== VERSION 1.0 (OCTOBER 10, 2026 - INITIAL RELEASE) ===`r`n  * Updated Option 4 window targeting to strictly match Firefox windows titled 'Working - MPI -'.`r`n  * Standalone portable WESM Daily Multi-Sheet Logsheet Generator."
    $sp.Controls.Add($tb); $y2 = $tb.Bottom + 36
    $hd2 = New-Object System.Windows.Forms.Label; $hd2.Location = "6,$y2"; $hd2.AutoSize = $true; $hd2.Text = "CREDITS & ACKNOWLEDGEMENTS"; $hd2.ForeColor = "#38BDF8"; $hd2.Font = New-Object System.Drawing.Font("Segoe UI", 12, [System.Drawing.FontStyle]::Bold); $sp.Controls.Add($hd2)
    $tb2 = New-Object System.Windows.Forms.Label; $tb2.Location = "6,$($y2 + 30)"; $tb2.AutoSize = $true; $tb2.MaximumSize = "490,0"; $tb2.ForeColor = $af.ForeColor; $tb2.Font = New-Object System.Drawing.Font("Consolas", 9)
    $tb2.Text = "  * Facility: Universal Robina Corporation (URC) - WESM Operations`r`n  * Project Lead & Domain Design: WESM and Compliance Specialist Team / Trading Team`r`n  * Plant Operations & Data Support: Control Room & Shift Operations Team`r`n  * QA & Field Validation: URC-WESM Regulatory & Plant Reporting Users`r`n  * Compliance Framework: ERC Resolution No. 21, Series of 2016 (SER & WER)`r`n  * Core Engine: PowerShell WinForms STA, C# Native Host, Excel COM, UIA & Inno Setup 6`r`n  * License & Usage: Internal Use Only - Universal Robina Corporation (URC)`r`n`r`n"
    $sp.Controls.Add($tb2); $abSt = @{ Drag=$false; DragY=0; DragV=0 }
    $abDown = { param($s,$e); if ($e.Button -eq "Left") { $abSt.Drag = $true; $abSt.DragY = [Windows.Forms.Cursor]::Position.Y; $abSt.DragV = -$sp.AutoScrollPosition.Y } }.GetNewClosure()
    foreach ($el in @($sp, $hd1, $tb, $hd2, $tb2)) { $el.Cursor = "SizeNS"; $el.Add_MouseDown($abDown) }
    $tmAb = New-Object System.Windows.Forms.Timer; $tmAb.Interval = 30
    $tmAb.Add_Tick({ if (-not $sp -or $sp.IsDisposed -or -not $sp.VerticalScroll.Visible) { return }; $maxV = [Math]::Max(0, $sp.VerticalScroll.Maximum - $sp.VerticalScroll.LargeChange + 1); if ($abSt.Drag) { if ([Windows.Forms.Control]::MouseButtons -ne "Left") { $abSt.Drag = $false } else { $dy = [Windows.Forms.Cursor]::Position.Y - $abSt.DragY; $nv = [Math]::Max(0, [Math]::Min($maxV, $abSt.DragV - $dy)); $sp.AutoScrollPosition = New-Object System.Drawing.Point(0, $nv); return } }; $curV = -$sp.AutoScrollPosition.Y; $nxtV = if ($curV -ge $maxV) { 0 } else { $curV + 1 }; $sp.AutoScrollPosition = New-Object System.Drawing.Point(0, $nxtV) }.GetNewClosure())
    $bCl = New-Btn ([char]0x2715+" Close") 420 414 120 36 "#2D89EF"; $bCl.Add_Click({if($global:URCFrmAbout -and !$global:URCFrmAbout.IsDisposed){$global:URCFrmAbout.Close()}}); $af.Controls.Add($bCl); $global:URCFrmAbout=$af
    $af.Add_FormClosed({ if ($tmAb) { $tmAb.Stop(); $tmAb.Dispose() }; $global:URCFrmAbout=$null; Write-AppLog "Closed About" }.GetNewClosure())
    $tmAb.Start(); $af.Show($global:URCActiveDash)
}
function Show-SettingsMenu { Write-AppLog "Executed Show-SettingsMenu";
    $stf = New-Form "URC-WESM  |  Settings (v4.4)" 440 385
    Add-Banner $stf "APPLICATION SETTINGS" "Appearance, output folder, info, and factory reset" "#2D89EF"
    $bThm = New-Btn "Theme && Layout Studio" 24 90 392 46 "#2D89EF"; $bThm.ForeColor = "#FFFFFF"; $bThm.Add_Click({ $stf.Close(); $global:URCActiveDash.BeginInvoke([Action]{Show-ThemeStudio})|Out-Null }); $stf.Controls.Add($bThm)
    $bFld = New-Btn ([char]0xD83D+[char]0xDCC2+"  Set Output Folder") 24 146 300 46 "#1E293B"; $bFld.ForeColor = "#FFFFFF"
    $bFld.Add_Click({ $fb = New-Object System.Windows.Forms.FolderBrowserDialog; $fb.Description = "Select Output Folder for Generated Reports"; $fb.SelectedPath = (Get-URCOutputRoot); if ($fb.ShowDialog() -eq "OK") { New-Item -Path "HKCU:\Software\URC-WESM-Suite-v44-test" -Force | Out-Null; Set-ItemProperty -Path "HKCU:\Software\URC-WESM-Suite-v44-test" -Name "CustomOutDir" -Value $fb.SelectedPath; Show-Msg "Output folder updated to:`n$($fb.SelectedPath)" } }); $stf.Controls.Add($bFld)
    $bOpn = New-Btn "Open" 332 146 84 46 "#334155"; $bOpn.ForeColor = "#FFFFFF"; $bOpn.Add_Click({ Start-Process "explorer.exe" (Get-URCOutputRoot) }); $stf.Controls.Add($bOpn)
    $bAbt = New-Btn ([char]0x2139+"  About") 24 202 392 46 "#1E293B"; $bAbt.ForeColor = "#FFFFFF"; $bAbt.Add_Click({ $stf.Close(); $global:URCActiveDash.BeginInvoke([Action]{Show-AboutHistory})|Out-Null }); $stf.Controls.Add($bAbt)
    $bRst = New-Btn ([char]0x21BA+"  Reset to Factory Defaults") 24 258 392 46 "#991B1B"; $bRst.ForeColor = "#FFFFFF"; $bRst.Add_Click({ if (Show-Ask "Clear all Registry settings and reset to factory defaults?") { $curOut=(Get-URCOutputRoot); $defOut=Join-Path ([Environment]::GetFolderPath("MyDocuments")) "URC-WESM Reports v4.4_test"; foreach($d in @($curOut,$defOut,$ScriptDir)){ foreach($fn in @("nmms_calibration_v44.json","nmms_calibration_v44.json")){ $fp=Join-Path $d $fn; if(Test-Path $fp){ Remove-Item $fp -Force -EA SilentlyContinue } } }; $rk="HKCU:\Software\URC-WESM-Suite-v44-test"; if(Test-Path $rk){ (Get-Item $rk).Property | Where-Object { $_ -notin @("TemplatesRaw","Option4TemplateRaw") } | ForEach-Object { Remove-ItemProperty -Path $rk -Name $_ -EA SilentlyContinue } }; foreach($cf in @((Join-Path (Get-URCOutputRoot) "nmms_calibration_v44.json"),(Join-Path $ScriptDir "nmms_calibration_v44.json"))){ if(Test-Path $cf){ Remove-Item $cf -Force -EA SilentlyContinue } }; if (Show-Ask "Also delete all Generated* output folders to clear Recent Generated Reports?") { Get-ChildItem (Get-URCOutputRoot) -Directory -Filter "Generated*" -EA SilentlyContinue | Remove-Item -Recurse -Force -EA SilentlyContinue }; $exe = Join-Path $ScriptDir "WESM_All_In_One_Generator_v4.4_test.exe"; Start-Process cmd.exe -ArgumentList "/c timeout /t 1 /nobreak >nul & start `"`" `"$exe`"" -WindowStyle Hidden; $stf.Close(); if ($script:mf) { $script:mf.Close() } } }); $stf.Controls.Add($bRst)
    $bCls = New-Btn ([char]0x2715+" Close") 296 320 120 38 "#1E293B"; $bCls.Add_Click({ $stf.Close() }); $stf.Controls.Add($bCls)
    [void]$stf.ShowDialog(); $stf.Dispose()
}
function Show-ThemeStudio { Write-AppLog "Opened Theme Studio"; if($global:URCFrmTheme -and !$global:URCFrmTheme.IsDisposed){$global:URCFrmTheme.Activate();return}
    $Themes = $script:ThemeBank
    $Layouts = @("01. Bento Studio 3-Column Grid (900x540)", "02. Command Center Split + Recent Feed (900x540)", "03. Hero Spotlight + Dual Deck (900x560)", "04. Compact Floating Dock (760x340)", "05. Executive KPI Ribbon + 2x2 Matrix (920x560)", "06. Tabbed Focus Workspace (880x500)", "07. Horizontal Workflow Timeline (960x460)", "08. Widescreen Ultrawide Control Deck (1040x460)", "09. Minimalist Zen Stack Launcher (680x440)", "10. Classic Left-Sidebar Workspace (920x560)")
    $sf = New-Form "URC-WESM  |  Built-In Theme & Layout Studio (v4.4)" 600 500
    Add-Banner $sf "BUILT-IN THEME & LAYOUT STUDIO" "8 Color Themes  |  10 Dashboard Layouts  |  Instant Registry Sync" "#38BDF8"
    $sf.Controls.Add((New-Lbl "1. Select Color Theme:" 24 84 250))
    $cbT = New-Object System.Windows.Forms.ComboBox; $cbT.Location = "24,106"; $cbT.Size = "552,28"; $cbT.DropDownStyle = "DropDownList"
    foreach ($k in $Themes.Keys) { [void]$cbT.Items.Add($k) }
    $curN = (Get-ItemProperty "HKCU:\Software\URC-WESM-Suite-v44-test" -Name ThemeName -EA SilentlyContinue).ThemeName
    $cbT.SelectedIndex = if ($curN -and $Themes.Contains($curN)) { @($Themes.Keys).IndexOf($curN) } else { 0 }; $cbT.Text = [string]$cbT.Items[$cbT.SelectedIndex]; $sf.Controls.Add($cbT)
    $sf.Controls.Add((New-Lbl "2. Select Dashboard Layout (10 Designs):" 24 144 320))
    $cbL = New-Object System.Windows.Forms.ComboBox; $cbL.Location = "24,166"; $cbL.Size = "552,28"; $cbL.DropDownStyle = "DropDownList"
    foreach ($ly in $Layouts) { [void]$cbL.Items.Add($ly) }
    $curL = (Get-ItemProperty "HKCU:\Software\URC-WESM-Suite-v44-test" -Name LayoutIdx -EA SilentlyContinue).LayoutIdx
    $cbL.SelectedIndex = if ($null -ne $curL -and [int]$curL -ge 0 -and [int]$curL -le 9) { [int]$curL } else { 9 }; $sf.Controls.Add($cbL)
    $pBox = New-Object System.Windows.Forms.Panel; $pBox.Location = "24,206"; $pBox.Size = "552,140"; $pBox.BackColor = "#111827"; $sf.Controls.Add($pBox)
    $sws = New-Object System.Collections.ArrayList; for ($i=0; $i -lt 5; $i++) { $sw = New-Object System.Windows.Forms.Panel; $sw.Location = "16,$(14 + $i*23)"; $sw.Size = "120,18"; $pBox.Controls.Add($sw); [void]$sws.Add($sw) }
    $wire = New-Object System.Windows.Forms.PictureBox; $wire.Location = "152,14"; $wire.Size = "384,112"; $pBox.Controls.Add($wire)
    $drawW = {
        $tKey = [string]$cbT.SelectedItem; if (-not $tKey -or -not $Themes.Contains($tKey)) { return }
        $th = $Themes[$tKey]; $idx = [int]$cbL.SelectedIndex
        $sws[0].BackColor=$th.Bg; $sws[1].BackColor=$th.Card; $sws[2].BackColor=$th.Acc1; $sws[3].BackColor=$th.Acc2; $sws[4].BackColor=$th.Acc3
        $bmp = New-Object System.Drawing.Bitmap(384,112); $g = [System.Drawing.Graphics]::FromImage($bmp); $g.Clear([System.Drawing.ColorTranslator]::FromHtml($th.Bg))
        $bC = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($th.Card)); $b1 = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($th.Acc1)); $b2 = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($th.Acc2)); $b3 = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($th.Acc3))
        switch ($idx) {
            0 { $g.FillRectangle($bC,8,6,368,18); $g.FillRectangle($b1,8,30,116,74); $g.FillRectangle($b2,134,30,116,74); $g.FillRectangle($b3,260,30,116,74) }
            1 { $g.FillRectangle($bC,8,6,86,100); $g.FillRectangle($b1,102,14,164,26); $g.FillRectangle($b2,102,44,164,26); $g.FillRectangle($b3,102,74,164,26); $g.FillRectangle($bC,274,14,102,86) }
            2 { $g.FillRectangle($b2,8,6,368,46); $g.FillRectangle($b1,8,58,180,48); $g.FillRectangle($b3,196,58,180,48) }
            3 { $g.FillRectangle($bC,28,16,328,80); $g.FillRectangle($b1,42,36,92,46); $g.FillRectangle($b2,146,36,92,46); $g.FillRectangle($b3,250,36,92,46) }
            4 { $g.FillRectangle($bC,8,6,86,20); $g.FillRectangle($bC,102,6,86,20); $g.FillRectangle($bC,196,6,86,20); $g.FillRectangle($bC,290,6,86,20); $g.FillRectangle($b1,8,32,180,34); $g.FillRectangle($b2,196,32,180,34); $g.FillRectangle($b3,8,72,180,34); $g.FillRectangle($bC,196,72,180,34) }
            5 { $g.FillRectangle($b1,8,6,116,20); $g.FillRectangle($b2,134,6,116,20); $g.FillRectangle($b3,260,6,116,20); $g.FillRectangle($bC,8,32,368,74) }
            6 { $g.FillRectangle($b1,8,24,106,64); $g.FillRectangle($b2,139,24,106,64); $g.FillRectangle($b3,270,24,106,64) }
            7 { $g.FillRectangle($bC,8,6,88,100); $g.FillRectangle($b1,104,6,84,100); $g.FillRectangle($b2,196,6,84,100); $g.FillRectangle($b3,288,6,88,100) }
            8 { $g.FillRectangle($b1,64,10,256,26); $g.FillRectangle($b2,64,43,256,26); $g.FillRectangle($b3,64,76,256,26) }
            9 { $g.FillRectangle($bC,8,6,92,100); $g.FillRectangle($b1,108,14,164,26); $g.FillRectangle($b2,108,44,164,26); $g.FillRectangle($b3,108,74,164,26); $g.FillRectangle($bC,280,14,96,86) }
        }
        $bC.Dispose(); $b1.Dispose(); $b2.Dispose(); $b3.Dispose(); $g.Dispose(); if ($wire.Image) { $wire.Image.Dispose() }; $wire.Image = $bmp
    }
    $drawC = $drawW.GetNewClosure(); $cbT.Add_SelectedIndexChanged($drawC); $cbL.Add_SelectedIndexChanged($drawC); & $drawC
    $sf.Controls.Add((New-Lbl "Instant apply $([char]0x2014) all 8 themes & 10 layouts persist in Registry." 24 360 552 $false))
    $bAp = New-Btn "Apply Theme && Layout" 24 398 340 46 "#2D89EF"; $sf.Controls.Add($bAp)
    $bCn = New-Btn ([char]0x2715+" Close") 378 398 198 46 "#1E293B"; $bCn.Add_Click({ if($global:URCFrmTheme -and !$global:URCFrmTheme.IsDisposed){$global:URCFrmTheme.Close()} }); $sf.Controls.Add($bCn)
        $bAp.Add_Click({
        $rk = "HKCU:\Software\URC-WESM-Suite-v44-test"; if (-not (Test-Path $rk)) { New-Item $rk -Force | Out-Null }
        $selT = [string]$cbT.SelectedItem; $selL = [int]$cbL.SelectedIndex
        if (-not $selT) { $selT = "Cyber Studio (Dark)" }; Set-ItemProperty $rk -Name ThemeName -Value $selT -Type String
        Set-ItemProperty $rk -Name LayoutIdx -Value $selL
        $global:URCReloadUI = $true
        $sf.Close()
        if ($global:URCActiveDash -and !$global:URCActiveDash.IsDisposed) { $global:URCActiveDash.BeginInvoke([Action]{ if ($global:URCActiveDash -and !$global:URCActiveDash.IsDisposed) { $global:URCActiveDash.Close() } }) | Out-Null }
    }.GetNewClosure())
    $global:URCFrmTheme=$sf; $sf.Add_FormClosed({$global:URCFrmTheme=$null;Write-AppLog "Closed Theme Studio"}); $sf.Show($global:URCActiveDash)
}
function Run-Option4 {
    Write-AppLog "Executed Run-Option4"
    $baseDir = if ($ScriptDir) { $ScriptDir } elseif ($PSScriptRoot) { $PSScriptRoot } else { (Get-Location).Path }
    $optScript = Join-Path $baseDir "Option4_NMMS_v44_test.ps1"
    if (-not (Test-Path $optScript)) { Show-Msg "Missing Option4_NMMS_v44_test.ps1 in $baseDir" "Option 4 Not Found" 48; return }
    $env:URC_OPT4_OUTDIR = Get-URCOutputRoot
    & $optScript
    Write-AppLog "Closed Option 4"
}
function Get-MainDashboard {
    $svLy = (Get-ItemProperty "HKCU:\Software\URC-WESM-Suite-v44-test" -Name LayoutIdx -EA SilentlyContinue).LayoutIdx
    $ly = if ($null -ne $svLy) { [int]$svLy } else { 9 }; if ($ly -eq 9) { return $null }
    $script:mf = New-Form "URC-WESM  |  All-In-One Report Suite (v4.4)" 900 540; $mf = $script:mf
    $runMod = { param($fn) $mf.Hide(); & $fn; if($script:stLbl){$script:stLbl.Text="TODAY: "+(Get-TodayCount)}; if($script:recLb){& $script:loadRec}; $mf.Show(); $mf.Activate() }
    $cList = @(
        @{N="01";G="DAILY LOGBOOK";T="WESM Logsheet";S="Multi-sheet Excel logbook builder.";C="#2D89EF";F={Run-Option1}},
        @{N="02";G="EVENT REPORTING";T="Significant Event";S="Annex C-2, Resumption, PDF & e-Sig.";C="#00A36C";F={Run-Option2}},
        @{N="03";G="WEEKLY ANALYTICS";T="Weekly Event";S="SER scanner, PowerExport & PDF.";C="#8E44AD";F={Run-Option3}},
        @{N="04";G="NOMINATION";T="Nomination Uploader";S="Nomination Updater and Uploader.";C="#D97706";F={Run-Option4}}
    )
    if ($ly -eq 0) {
        $top = New-Object System.Windows.Forms.Panel; $top.Size = "900,76"; $top.BackColor = "#0F1623"; $mf.Controls.Add($top)
        $top.Controls.Add((New-Lbl "URC-WESM BENTO STUDIO  $([char]0x2022)  v4.4" 24 24 380 $true))
        $bTh = New-Btn ([char]0x2699 + " Settings") 490 20 140 34 "#2D89EF"; $bTh.Add_Click({ Show-SettingsMenu }); $top.Controls.Add($bTh)
        $bFl = New-Btn "Folder" 638 20 76 34 "#162032"; $bFl.Add_Click({ Start-Process "explorer.exe" (Get-URCOutputRoot) }); $top.Controls.Add($bFl)
        $bAb = New-Btn ([char]0x2139+"  About") 722 20 76 34 "#162032"; $bAb.Add_Click({ Show-AboutHistory }); $top.Controls.Add($bAb)
        $bEx = New-Btn ([char]0x23FB+" Exit") 806 20 70 34 "#991B1B"; $bEx.Add_Click({ $mf.Close() }); $top.Controls.Add($bEx)
        for ($i=0; $i -lt 4; $i++) { $it = $cList[$i]; $x = 20 + ($i * 217); $p = New-Object System.Windows.Forms.Panel; $p.Location = "$x,96"; $p.Size = "205,418"; $p.BackColor = "#111827"; $mf.Controls.Add($p); $bar = New-Object System.Windows.Forms.Panel; $bar.Size = "205,5"; $bar.BackColor = $it.C; $p.Controls.Add($bar); $p.Controls.Add((New-Lbl "$($it.N)  $($it.G)" 14 20 177 $true)); $p.Controls.Add((New-Lbl $it.T 14 52 177 $true)); $ds = New-Lbl $it.S 14 86 177 $false; $ds.Height = 110; $p.Controls.Add($ds); $fnC = $it.F; $bt = New-Btn "Open $($it.N)" 14 230 177 168 $it.C; $bt.ForeColor = "#FFFFFF"; $bt.Add_Click({ & $runMod $fnC }.GetNewClosure()); $p.Controls.Add($bt) }
    } elseif ($ly -eq 1) {
        $sb = New-Object System.Windows.Forms.Panel; $sb.Size = "220,540"; $sb.BackColor = "#0F1623"; $mf.Controls.Add($sb); $sb.Controls.Add((New-Lbl "COMMAND CENTER" 18 20 184 $true))
        $script:stLbl = New-Lbl ("TODAY: "+(Get-TodayCount)) 18 56 184 32; $script:stLbl.BackColor = "#162032"; $script:stLbl.TextAlign = "MiddleCenter"; $sb.Controls.Add($script:stLbl)
        $bTh = New-Btn ([char]0x2699 + " Settings") 18 310 184 38 "#2D89EF"; $bTh.Add_Click({ Show-SettingsMenu }); $sb.Controls.Add($bTh); $bFl = New-Btn "Output Folder" 18 358 184 38 "#162032"; $bFl.Add_Click({ Start-Process "explorer.exe" (Get-URCOutputRoot) }); $sb.Controls.Add($bFl)
        $bAb = New-Btn "About History" 18 406 184 38 "#162032"; $bAb.Add_Click({ Show-AboutHistory }); $sb.Controls.Add($bAb); $bEx = New-Btn ([char]0x23FB+" Exit") 18 480 184 38 "#991B1B"; $bEx.Add_Click({ $mf.Close() }); $sb.Controls.Add($bEx)
        $script:recLb = New-Object System.Windows.Forms.ListBox; $script:recLb.Location = "626,56"; $script:recLb.Size = "254,462"; $mf.Controls.Add($script:recLb); $mf.Controls.Add((New-Lbl "RECENT GENERATED FILES" 626 24 254 $true))
        $script:loadRec = { $its = @(Get-ChildItem (Get-URCOutputRoot) -Directory -Filter "Generated*" -EA SilentlyContinue | ForEach-Object { Get-ChildItem $_.FullName -Recurse -File -EA SilentlyContinue } | Sort-Object LastWriteTime -Descending | Select-Object -First 18 | ForEach-Object { "$($_.LastWriteTime.ToString('MM/dd HH:mm')) $($_.Name)" }); if (($its -join "|") -ne (@($script:recLb.Items) -join "|")) { $script:recLb.Items.Clear(); foreach($x in $its){ [void]$script:recLb.Items.Add($x) } } }; & $script:loadRec; $tm1 = New-Object Windows.Forms.Timer; $tm1.Interval = 2000; $tm1.Add_Tick({ if ($mf.Visible) { $script:stLbl.Text = "TODAY: " + (Get-TodayCount); & $script:loadRec } }); $mf.Add_FormClosed({ $tm1.Stop(); $tm1.Dispose() }); $tm1.Start()
        for ($i=0; $i -lt 4; $i++) { $it = $cList[$i]; $y = 56 + ($i * 118); $p = New-Object System.Windows.Forms.Panel; $p.Location = "238,$y"; $p.Size = "370,106"; $p.BackColor = "#111827"; $mf.Controls.Add($p); $bar = New-Object System.Windows.Forms.Panel; $bar.Size = "5,106"; $bar.BackColor = $it.C; $p.Controls.Add($bar); $p.Controls.Add((New-Lbl $it.T 16 14 240 $true)); $ds = New-Lbl $it.S 16 44 240 $false; $ds.Height = 48; $p.Controls.Add($ds); $fnC = $it.F; $bt = New-Btn "Open" 268 31 84 44 $it.C; $bt.ForeColor = "#FFFFFF"; $bt.Add_Click({ & $runMod $fnC }.GetNewClosure()); $p.Controls.Add($bt) }
    } elseif ($ly -eq 2) {
        $mf.ClientSize = "900,560"; $h = New-Object System.Windows.Forms.Panel; $h.Location = "24,20"; $h.Size = "852,200"; $h.BackColor = "#111827"; $mf.Controls.Add($h)
        $hb = New-Object System.Windows.Forms.Panel; $hb.Size = "8,200"; $hb.BackColor = "#00A36C"; $h.Controls.Add($hb)
        $h.Controls.Add((New-Lbl "FEATURED  $([char]0x2022)  SIGNIFICANT EVENT REPORT (SER)" 28 24 560 $true)); $hd = New-Lbl "Build Annex C-2, Resumption & PDF reports with live e-Signature & Outlook Web helper." 28 60 560 $false; $hd.Height = 60; $h.Controls.Add($hd)
        $b2 = New-Btn "LAUNCH SER SUITE  $([char]0x25B6)" 610 72 216 54 "#00A36C"; $b2.ForeColor = "#FFFFFF"; $b2.Add_Click({ & $runMod {Run-Option2} }.GetNewClosure()); $h.Controls.Add($b2)
        $subs = @($cList[0], $cList[2], $cList[3])
        for ($i=0; $i -lt 3; $i++) { $it = $subs[$i]; $x = 24 + ($i * 290); $fnC = $it.F; $p = New-Object System.Windows.Forms.Panel; $p.Location = "$x,238"; $p.Size = "272,240"; $p.BackColor = "#111827"; $mf.Controls.Add($p); $p.Controls.Add((New-Lbl "$($it.N)  $([char]0x2022)  $($it.T)" 18 20 236 $true)); $p.Controls.Add((New-Lbl $it.S 18 54 236 $false)); $bt = New-Btn "Launch $($it.N)" 18 172 236 46 $it.C; $bt.ForeColor = "#FFFFFF"; $bt.Add_Click({ & $runMod $fnC }.GetNewClosure()); $p.Controls.Add($bt) }
        $bTh = New-Btn ([char]0x2699 + " Settings") 24 498 150 38 "#2D89EF"; $bTh.Add_Click({ Show-SettingsMenu }); $mf.Controls.Add($bTh); $bFl = New-Btn "Folder" 184 498 110 38 "#162032"; $bFl.Add_Click({ Start-Process "explorer.exe" (Get-URCOutputRoot) }); $mf.Controls.Add($bFl); $bAb = New-Btn ([char]0x2139+"  About") 304 498 110 38 "#162032"; $bAb.Add_Click({ Show-AboutHistory }); $mf.Controls.Add($bAb); $bEx = New-Btn ([char]0x23FB+" Exit") 776 498 100 38 "#991B1B"; $bEx.Add_Click({ $mf.Close() }); $mf.Controls.Add($bEx)
    } elseif ($ly -eq 3) {
        $mf.ClientSize = "840,340"; $mf.Controls.Add((New-Lbl "URC-WESM COMPACT DOCK  $([char]0x2022)  v4.4" 24 20 385 $true))
        $bTh = New-Btn ([char]0x2699 + " Settings") 476 16 130 34 "#2D89EF"; $bTh.ForeColor = "#FFFFFF"; $bTh.Add_Click({ Show-SettingsMenu }); $mf.Controls.Add($bTh); $bAb = New-Btn ([char]0x2139+"  About") 614 16 86 32 "#162032"; $bAb.Add_Click({ Show-AboutHistory }); $mf.Controls.Add($bAb); $bEx = New-Btn ([char]0x23FB+" Exit") 708 16 88 32 "#991B1B"; $bEx.Add_Click({ $mf.Close() }); $mf.Controls.Add($bEx)
        for ($i=0; $i -lt 4; $i++) { $it = $cList[$i]; $x = 24 + ($i * 200); $fnC = $it.F; $bt = New-Btn "[$($i+1)]`r`n$($it.T)" $x 74 188 190 $it.C; $bt.ForeColor = "#FFFFFF"; $bt.Font = "Segoe UI,10,style=Bold"; $bt.Add_Click({ & $runMod $fnC }.GetNewClosure()); $mf.Controls.Add($bt) }
        $bFl = New-Btn "Open Output Folder" 24 282 792 36 "#162032"; $bFl.Add_Click({ Start-Process "explorer.exe" (Get-URCOutputRoot) }); $mf.Controls.Add($bFl)
    } elseif ($ly -eq 4) {
        $mf.ClientSize = "920,560"; $sCnt = @(Get-ChildItem "$(Get-URCOutputRoot)\Generated Significant Report" -Directory -EA SilentlyContinue).Count; $wCnt = @(Get-ChildItem "$(Get-URCOutputRoot)\Generated Weekly Event Report" -Directory -EA SilentlyContinue).Count; $xCnt = @(Get-ChildItem "$(Get-URCOutputRoot)\Generated XML" -File -EA SilentlyContinue).Count
        $kpis = @(@{L="TODAY";V=(Get-TodayCount);C="#38BDF8"},@{L="SER SETS";V=$sCnt;C="#00A36C"},@{L="WER SETS";V=$wCnt;C="#8E44AD"},@{L="XML FILES";V=$xCnt;C="#D97706"})
        for ($i=0; $i -lt 4; $i++) { $kp = $kpis[$i]; $x = 24 + ($i * 222); $p = New-Object System.Windows.Forms.Panel; $p.Location = "$x,20"; $p.Size = "206,84"; $p.BackColor = "#0F1623"; $mf.Controls.Add($p); $p.Controls.Add((New-Lbl $kp.L 16 12 174 $false)); $kv = New-Lbl "$($kp.V)" 16 34 174 $true; $kv.Height = 36; $kv.Font = "Segoe UI,18,style=Bold"; $kv.ForeColor = $kp.C; $p.Controls.Add($kv) }
        for ($i=0; $i -lt 4; $i++) { $it = $cList[$i]; $x = 24 + (($i % 2) * 444); $y = 116 + ([math]::Floor($i / 2) * 184); $p = New-Object System.Windows.Forms.Panel; $p.Location = "$x,$y"; $p.Size = "428,168"; $p.BackColor = "#111827"; $mf.Controls.Add($p); $p.Controls.Add((New-Lbl "$($it.N)  $([char]0x2022)  $($it.T)" 20 18 388 $true)); $p.Controls.Add((New-Lbl $it.S 20 48 388 $false)); $fnC = $it.F; $bt = New-Btn "Launch $($it.T)" 20 104 388 44 $it.C; $bt.ForeColor = "#FFFFFF"; $bt.Add_Click({ & $runMod $fnC }.GetNewClosure()); $p.Controls.Add($bt) }
        $bTh = New-Btn ([char]0x2699 + " Settings") 24 498 160 40 "#2D89EF"; $bTh.Add_Click({ Show-SettingsMenu }); $mf.Controls.Add($bTh); $bFl = New-Btn "Output Folder" 196 498 140 40 "#162032"; $bFl.Add_Click({ Start-Process "explorer.exe" (Get-URCOutputRoot) }); $mf.Controls.Add($bFl); $bAb = New-Btn "Release History" 348 498 140 40 "#162032"; $bAb.Add_Click({ Show-AboutHistory }); $mf.Controls.Add($bAb); $bEx = New-Btn "Exit Suite" 776 498 120 40 "#991B1B"; $bEx.Add_Click({ $mf.Close() }); $mf.Controls.Add($bEx)
    } elseif ($ly -eq 5) {
        $mf.ClientSize = "1000,500"; $global:URCTabIdx = 0; $card = New-Object System.Windows.Forms.Panel; $card.Location = "24,96"; $card.Size = "952,320"; $card.BackColor = "#111827"; $mf.Controls.Add($card)
        $tLbl = New-Lbl "" 32 28 880 $true; $tLbl.Height = 38; $tLbl.Font = "Segoe UI,18,style=Bold"; $card.Controls.Add($tLbl); $sLbl = New-Lbl "" 32 82 760 $false; $sLbl.Height = 120; $card.Controls.Add($sLbl)
        $goBtn = New-Btn "LAUNCH SELECTED MODULE" 32 230 320 54 "#2D89EF"; $goBtn.ForeColor = "#FFFFFF"; $card.Controls.Add($goBtn)
        $selTab = { param($it) $tLbl.Text = "$($it.N)  $([char]0x2022)  $($it.T)"; $sLbl.Text = $it.S; $goBtn.BackColor = $it.C; $global:URCSelAction = $it.F }.GetNewClosure(); & $selTab $cList[0]
        $goBtn.Add_Click({ if ($global:URCSelAction) { & $runMod $global:URCSelAction } }.GetNewClosure())
        for ($i=0; $i -lt 4; $i++) { $it = $cList[$i]; $x = 24 + ($i * 240); $itC = $it; $tb = New-Btn "$($it.N) $($it.T)" $x 24 232 52 $it.C; $tb.ForeColor = "#FFFFFF"; $tb.Add_Click({ & $selTab $itC }.GetNewClosure()); $mf.Controls.Add($tb) }
        $bTh = New-Btn ([char]0x2699 + " Settings") 24 436 160 40 "#2D89EF"; $bTh.Add_Click({ Show-SettingsMenu }); $mf.Controls.Add($bTh); $bFl = New-Btn "Folder" 196 436 110 40 "#162032"; $bFl.Add_Click({ Start-Process "explorer.exe" (Get-URCOutputRoot) }); $mf.Controls.Add($bFl); $bAb = New-Btn ([char]0x2139+"  About") 316 436 110 40 "#162032"; $bAb.Add_Click({ Show-AboutHistory }); $mf.Controls.Add($bAb); $bEx = New-Btn ([char]0x23FB+" Exit") 876 436 100 40 "#991B1B"; $bEx.Add_Click({ $mf.Close() }); $mf.Controls.Add($bEx)
    } elseif ($ly -eq 6) {
        $mf.ClientSize = "1020,460"; $mf.Controls.Add((New-Lbl "END-TO-END WESM PIPELINE  $([char]0x2022)  STEP 1  ->  STEP 2  ->  STEP 3  ->  STEP 4" 24 22 860 $true))
        for ($i=0; $i -lt 4; $i++) { $it = $cList[$i]; $x = 24 + ($i * 246); $p = New-Object System.Windows.Forms.Panel; $p.Location = "$x,70"; $p.Size = "232,300"; $p.BackColor = "#111827"; $mf.Controls.Add($p); $p.Controls.Add((New-Lbl "STEP $($i+1)  $([char]0x2022)  $($it.G)" 16 18 200 $true)); $p.Controls.Add((New-Lbl $it.T 16 50 200 $true)); $d = New-Lbl $it.S 16 84 200 $false; $d.Height = 120; $p.Controls.Add($d); $fnC = $it.F; $bt = New-Btn "Run Step $($i+1)" 16 230 200 46 $it.C; $bt.ForeColor = "#FFFFFF"; $bt.Add_Click({ & $runMod $fnC }.GetNewClosure()); $p.Controls.Add($bt) }
        $bTh = New-Btn ([char]0x2699 + " Settings") 24 394 160 40 "#2D89EF"; $bTh.Add_Click({ Show-SettingsMenu }); $mf.Controls.Add($bTh); $bFl = New-Btn "Folder" 196 394 110 40 "#162032"; $bFl.Add_Click({ Start-Process "explorer.exe" (Get-URCOutputRoot) }); $mf.Controls.Add($bFl); $bAb = New-Btn ([char]0x2139+"  About") 316 394 110 40 "#162032"; $bAb.Add_Click({ Show-AboutHistory }); $mf.Controls.Add($bAb); $bEx = New-Btn ([char]0x23FB+" Exit") 896 394 100 40 "#991B1B"; $bEx.Add_Click({ $mf.Close() }); $mf.Controls.Add($bEx)
    } elseif ($ly -eq 7) {
        $mf.ClientSize = "1120,460"; $lp = New-Object System.Windows.Forms.Panel; $lp.Location = "20,20"; $lp.Size = "220,420"; $lp.BackColor = "#0F1623"; $mf.Controls.Add($lp); $lp.Controls.Add((New-Lbl "URC-WESM ULTRAWIDE" 18 20 184 $true)); $lp.Controls.Add((New-Lbl ("TODAY: "+(Get-TodayCount)) 18 64 184 34))
        $bTh = New-Btn ([char]0x2699 + " Settings") 18 208 184 44 "#2D89EF"; $bTh.Add_Click({ Show-SettingsMenu }); $lp.Controls.Add($bTh); $bFl = New-Btn "Output Folder" 18 260 184 42 "#162032"; $bFl.Add_Click({ Start-Process "explorer.exe" (Get-URCOutputRoot) }); $lp.Controls.Add($bFl); $bAb = New-Btn "Credits & History" 18 312 184 42 "#162032"; $bAb.Add_Click({ Show-AboutHistory }); $lp.Controls.Add($bAb); $bEx = New-Btn ([char]0x23FB+" Exit") 18 364 184 42 "#991B1B"; $bEx.Add_Click({ $mf.Close() }); $lp.Controls.Add($bEx)
        for ($i=0; $i -lt 4; $i++) { $it = $cList[$i]; $x = 254 + ($i * 214); $p = New-Object System.Windows.Forms.Panel; $p.Location = "$x,20"; $p.Size = "202,420"; $p.BackColor = "#111827"; $mf.Controls.Add($p); $p.Controls.Add((New-Lbl $it.N 16 20 100 $true)); $p.Controls.Add((New-Lbl $it.T 16 56 170 $true)); $d = New-Lbl $it.S 16 96 170 $false; $d.Height = 200; $p.Controls.Add($d); $fnC = $it.F; $bt = New-Btn "LAUNCH" 16 354 170 46 $it.C; $bt.ForeColor = "#FFFFFF"; $bt.Add_Click({ & $runMod $fnC }.GetNewClosure()); $p.Controls.Add($bt) }
    } elseif ($ly -eq 8) {
        $mf.ClientSize = "680,520"; $mf.Controls.Add((New-Lbl "URC-WESM ZEN LAUNCHER  $([char]0x2022)  v4.4" 32 22 420 $true))
        for ($i=0; $i -lt 4; $i++) { $it = $cList[$i]; $y = 66 + ($i * 94); $p = New-Object System.Windows.Forms.Panel; $p.Location = "32,$y"; $p.Size = "616,82"; $p.BackColor = "#111827"; $mf.Controls.Add($p); $p.Controls.Add((New-Lbl "$($it.N)   $($it.T)" 20 16 380 $true)); $p.Controls.Add((New-Lbl $it.S 20 44 380 $false)); $fnC = $it.F; $bt = New-Btn "Launch" 476 20 120 42 $it.C; $bt.ForeColor = "#FFFFFF"; $bt.Add_Click({ & $runMod $fnC }.GetNewClosure()); $p.Controls.Add($bt) }
        $bTh = New-Btn ([char]0x2699 + " Settings") 32 454 140 40 "#2D89EF"; $bTh.ForeColor = "#FFFFFF"; $bTh.Add_Click({ Show-SettingsMenu }); $mf.Controls.Add($bTh); $bFl = New-Btn "Folder" 182 454 105 40 "#162032"; $bFl.Add_Click({ Start-Process "explorer.exe" (Get-URCOutputRoot) }); $mf.Controls.Add($bFl); $bAb = New-Btn "History" 297 454 105 40 "#162032"; $bAb.Add_Click({ Show-AboutHistory }); $mf.Controls.Add($bAb); $bEx = New-Btn ([char]0x23FB+" Exit") 548 454 100 40 "#991B1B"; $bEx.Add_Click({ $mf.Close() }); $mf.Controls.Add($bEx)
    }
    $mf.Add_KeyPress({ if ($_.KeyChar -in @("s","S","t","T")) { $_.Handled = $true; Show-SettingsMenu } })
    $mf.Add_KeyDown({ if ($_.KeyCode -in @("D1","NumPad1")) { & $runMod {Run-Option1} } elseif ($_.KeyCode -in @("D2","NumPad2")) { & $runMod {Run-Option2} } elseif ($_.KeyCode -in @("D3","NumPad3")) { & $runMod {Run-Option3} } elseif ($_.KeyCode -in @("D4","NumPad4")) { & $runMod {Run-Option4} } })
    return $mf
}
function Get-TodayCount { $td = (Get-Date).Date; $cnt = 0; Get-ChildItem -Path (Get-URCOutputRoot) -Directory -Filter "Generated*" -ErrorAction SilentlyContinue | ForEach-Object { $cnt += @(Get-ChildItem -Path $_.FullName -Recurse -File -ErrorAction SilentlyContinue | Where-Object { $_.LastWriteTime.Date -eq $td }).Count }; return [Math]::Max(0, $cnt - $script:TodayOffset) }
try {
    do {
    $global:URCReloadUI = $false
    $cmf=Get-MainDashboard; if($cmf){Attach-SessionLog $cmf;[void]$cmf.ShowDialog();$cmf.Dispose();if($global:URCReloadUI){continue}else{break}}
    $mf = New-Form "URC-WESM Command Center  |  All-In-One Report Suite" 920 560; $mf.BackColor = "#080D1A"
    $sb = New-Object System.Windows.Forms.Panel; $sb.Size = "240,560"; $sb.BackColor = "#111827"; $mf.Controls.Add($sb)
    $ln = New-Object System.Windows.Forms.Panel; $ln.Location = "240,0"; $ln.Size = "1,560"; $ln.BackColor = "#334155"; $mf.Controls.Add($ln)
    $st = New-Object System.Windows.Forms.Panel; $st.Size = "240,4"; $st.BackColor = "#38BDF8"; $sb.Controls.Add($st)
    $t1 = New-Lbl "URC-WESM" 22 22 196 $true; $t1.Height = 34; $t1.Font = New-Object System.Drawing.Font("Segoe UI",16,[System.Drawing.FontStyle]::Bold); $t1.ForeColor = "#F8FAFC"; $sb.Controls.Add($t1)
    $t2 = New-Lbl "COMMAND CENTER" 22 56 196 $true; $t2.Height = 18; $t2.Font = New-Object System.Drawing.Font("Segoe UI",8,[System.Drawing.FontStyle]::Bold); $t2.ForeColor = "#38BDF8"; $sb.Controls.Add($t2)
    $bd = New-Lbl "  $([char]0x25CF)  ENGINE ONLINE" 22 88 196 $true; $bd.Height = 28; $bd.BackColor = "#1E293B"; $bd.ForeColor = "#059669"; $sb.Controls.Add($bd)
    $stat = New-Lbl "  GENERATED TODAY:  ..." 22 124 140 $true; $stat.Height = 28; $stat.BackColor = "#1E293B"; $stat.ForeColor = "#38BDF8"; $stat.Font = "Segoe UI, 8, style=Bold"; $sb.Controls.Add($stat)
    $bRst = New-Btn "Reset" 166 124 52 28 "#1E293B"; $bRst.Font = "Segoe UI, 7.5, style=Bold"; $bRst.Add_Click({ $script:TodayOffset += (Get-TodayCount); $stat.Text = "  GENERATED TODAY:  0" }); $sb.Controls.Add($bRst)
    $inf = New-Lbl "Keyboard Shortcuts:`n[1] Daily Logsheet`n[2] Significant Event`n[3] Weekly Event`n[4] Nomination Uploader`n[Esc] Close Sub-Window`n`nWorking Folder:`n$(Get-URCOutputRoot)" 22 166 196 $false; $inf.Height = 235; $inf.ForeColor = "#94A3B8"; $sb.Controls.Add($inf)
    $bThC = New-Btn ("  " + [char]0x2699 + "  Settings [S]") 22 422 196 42 "#2D89EF"; $bThC.ForeColor = "#FFFFFF"; $bThC.TextAlign = "MiddleLeft"; $bThC.Add_Click({ Show-SettingsMenu }); $sb.Controls.Add($bThC)
    
    $bX = New-Btn ("  "+[char]0x23FB+"  Exit Application") 22 486 196 40 "#991B1B"; $bX.ForeColor = "#FFFFFF"; $bX.TextAlign = "MiddleLeft"; $bX.Add_Click({ $mf.Close() }); $sb.Controls.Add($bX)

    $hdr = New-Lbl "Automation Workspace" 264 22 360 $true; $hdr.Height = 32; $hdr.Font = New-Object System.Drawing.Font("Segoe UI",15,[System.Drawing.FontStyle]::Bold); $hdr.ForeColor = "#F8FAFC"; $mf.Controls.Add($hdr)
    $sub = New-Lbl "Launch a report generator or open recent outputs" 264 56 380 $false; $sub.Height = 20; $sub.ForeColor = "#94A3B8"; $mf.Controls.Add($sub)
    $dt = New-Lbl (Get-Date -Format "MMM dd  $([char]0x2022)  hh:mm tt") 738 24 156 $true; $dt.Height = 30; $dt.BackColor = "#1E293B"; $dt.ForeColor = "#38BDF8"; $dt.TextAlign = "MiddleCenter"; $mf.Controls.Add($dt)

    $lstRec = New-Object System.Windows.Forms.ListBox; $lstRec.Location = "652,130"; $lstRec.Size = "242,354"; $lstRec.BackColor = "#111827"; $lstRec.ForeColor = "#F8FAFC"; $lstRec.BorderStyle = "FixedSingle"; $lstRec.Font = "Segoe UI, 8.5"
    $script:recPaths = New-Object System.Collections.ArrayList
    $refreshRec = {
        $lstRec.Items.Clear(); $script:recPaths.Clear()
        $recFiles = Get-ChildItem -Path (Get-URCOutputRoot) -Directory -Filter "Generated*" -ErrorAction SilentlyContinue | ForEach-Object { Get-ChildItem -Path $_.FullName -Recurse -File -ErrorAction SilentlyContinue } | Sort-Object LastWriteTime -Descending | Select-Object -First 15
        foreach ($rf in $recFiles) {
            [void]$lstRec.Items.Add("$($rf.LastWriteTime.ToString('MM/dd HH:mm'))  $($rf.Name)")
            [void]$script:recPaths.Add($rf.FullName)
        }
        if ($lstRec.Items.Count -eq 0) { [void]$lstRec.Items.Add("No generated reports yet.") }
    }
    

    $runMod = { param($fn) $mf.Hide(); & $fn; $stat.Text = ("  GENERATED TODAY:  " + (Get-TodayCount)); $dt.Text = (Get-Date -Format "MMM dd  $([char]0x2022)  hh:mm tt"); & $refreshRec; $mf.Show(); $mf.Activate() }
    $cards = @(
        @{ Tag="01  $([char]0x2022)  DAILY LOGBOOK [1]"; T="WESM Logsheet Generator"; B="$([char]0x25A6)`r`nLogsheet"; S="Multi-sheet daily Excel logbooks."; Y=92; C="#0284C7"; Fn={ Run-Option1 } },
        @{ Tag="02  $([char]0x2022)  EVENT REPORT [2]"; T="Significant Event Report"; B="$([char]0x26A1)`r`nOpen SER"; S="Annex C-2, Resumption, PDF & e-Sig."; Y=196; C="#059669"; Fn={ Run-Option2 } },
        @{ Tag="03  $([char]0x2022)  WEEKLY WER [3]"; T="Weekly Event Report"; B="$([char]0x25EB)`r`nOpen WER"; S="SER scanner & PowerExport compiler."; Y=300; C="#7C3AED"; Fn={ Run-Option3 } },
        @{ Tag="04  $([char]0x2022)  NOMINATION UPLOADER [4]"; T="Nomination Uploader"; B="$([char]0x2191)`r`nUploader"; S="Nomination Updater and Uploader."; Y=404; C="#D97706"; Fn={ Run-Option4 } }
    )
    foreach ($it in $cards) {
        $p = New-Object System.Windows.Forms.Panel; $p.Location = "264,$($it.Y)"; $p.Size = "370,96"; $p.BackColor = "#111827"; $p.Tag = $it.C; $mf.Controls.Add($p)
        $p.Add_Paint({ param($s,$e) $ac=[System.Drawing.ColorTranslator]::FromHtml([string]$s.Tag); $bg=$s.BackColor; $br=New-Object System.Drawing.Drawing2D.LinearGradientBrush($s.ClientRectangle,[System.Drawing.Color]::FromArgb(32,$ac.R,$ac.G,$ac.B),$bg,0.0); $e.Graphics.FillRectangle($br,$s.ClientRectangle); $br.Dispose(); $pn=New-Object System.Drawing.Pen([System.Drawing.Color]::FromArgb(120,$ac.R,$ac.G,$ac.B),1); $e.Graphics.DrawRectangle($pn,0,0,$s.Width-1,$s.Height-1); $pn.Dispose() })
        $bar = New-Object System.Windows.Forms.Panel; $bar.Size = "5,94"; $bar.BackColor = $it.C; $p.Controls.Add($bar)
        $tg = New-Lbl $it.Tag 18 12 216 $true; $tg.AutoEllipsis = $true; $tg.Height = 18; $tg.Font = New-Object System.Drawing.Font("Segoe UI",8,[System.Drawing.FontStyle]::Bold); $tg.ForeColor = $it.C; $tg.BackColor = "Transparent"; $p.Controls.Add($tg)
        $tt = New-Lbl $it.T 18 34 216 $true; $tt.AutoEllipsis = $true; $tt.Height = 24; $tt.Font = New-Object System.Drawing.Font("Segoe UI",11,[System.Drawing.FontStyle]::Bold); $tt.ForeColor = "#F8FAFC"; $tt.BackColor = "Transparent"; $p.Controls.Add($tt)
        $ds = New-Lbl $it.S 18 60 216 $false; $ds.Height = 56; $ds.Height = 20; $ds.ForeColor = "#94A3B8"; $ds.BackColor = "Transparent"; $p.Controls.Add($ds)
        $fnCopy = $it.Fn; $b = New-Btn $it.B 245 10 114 74 $it.C; $b.Font = New-Object System.Drawing.Font("Segoe UI",9.5,[System.Drawing.FontStyle]::Bold); $b.ForeColor = "#FFFFFF"; $b.Add_Click({ & $runMod $fnCopy }.GetNewClosure()); $p.Controls.Add($b)
    }

    $lblRec = New-Lbl "RECENT GENERATED REPORTS" 652 98 242 $true; $lblRec.Height = 24; $lblRec.ForeColor = "#38BDF8"; $mf.Controls.Add($lblRec)
    $mf.Controls.Add($lstRec)
    $bOpenRec = New-Btn "Open Selected File" 652 492 242 30 "#1E293B"
    $openRecFn = { if ($lstRec.SelectedIndex -ge 0 -and $lstRec.SelectedIndex -lt $script:recPaths.Count) { Start-Process $script:recPaths.Item($lstRec.SelectedIndex) } }
    $bOpenRec.Add_Click($openRecFn); $lstRec.Add_DoubleClick($openRecFn); $mf.Controls.Add($bOpenRec)

    $mf.Add_KeyDown({ if ($_.KeyCode -in @("D1","NumPad1")) { & $runMod { Run-Option1 } } elseif ($_.KeyCode -in @("D2","NumPad2")) { & $runMod { Run-Option2 } } elseif ($_.KeyCode -in @("D3","NumPad3")) { & $runMod { Run-Option3 } } elseif ($_.KeyCode -in @("D4","NumPad4")) { & $runMod { Run-Option4 } } })
    $tmL = New-Object Windows.Forms.Timer; $tmL.Interval = 2000; $tmL.Add_Tick({ if ($mf.Visible) { $stat.Text = ("  GENERATED TODAY:  " + (Get-TodayCount)); $dt.Text = (Get-Date -Format "MMM dd  $([char]0x2022)  hh:mm tt"); $fs = @(Get-ChildItem (Get-URCOutputRoot) -Directory -Filter "Generated*" -EA SilentlyContinue | ForEach-Object { Get-ChildItem $_.FullName -Recurse -File -EA SilentlyContinue } | Sort-Object LastWriteTime -Descending | Select-Object -First 15); $ns = @($fs | ForEach-Object { "$($_.LastWriteTime.ToString('MM/dd HH:mm'))  $($_.Name)" }); if ($ns.Count -eq 0) { $ns = @("No generated reports yet.") }; if (($ns -join "|") -ne (@($lstRec.Items) -join "|")) { $lstRec.Items.Clear(); $script:recPaths.Clear(); foreach($n in $ns){ [void]$lstRec.Items.Add($n) }; foreach($x in $fs){ [void]$script:recPaths.Add($x.FullName) } } } }); $mf.Add_FormClosed({ $tmL.Stop(); $tmL.Dispose() }); $mf.Add_KeyPress({ if ($_.KeyChar -in @("s","S","t","T")) { $_.Handled = $true; Show-SettingsMenu } }); Attach-SessionLog $mf; $mf.Add_Shown({$this.Refresh();[Windows.Forms.Application]::DoEvents();$stat.Text=("  GENERATED TODAY:  "+(Get-TodayCount));& $refreshRec;$tmL.Start();Clear-OldTempStaging}); [void]$mf.ShowDialog(); $mf.Dispose()
    } while ($global:URCReloadUI)
} catch { [System.Windows.Forms.MessageBox]::Show("Startup Error:`n$($_.Exception.Message)", "Error", 0, 16) } finally { if ($script:AppMutex) { try { $script:AppMutex.ReleaseMutex() } catch {}; $script:AppMutex.Dispose() } }










