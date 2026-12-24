
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
$ScriptDir = if ($MyInvocation.MyCommand.Path) { Split-Path -Parent $MyInvocation.MyCommand.Path } else { (Get-Location).Path }
$CalFile = Join-Path $ScriptDir "nmms_calibration_v44_test.json"; $MaxMW = 19.7; $script:LastExportedXml = $null
if (-not ([Management.Automation.PSTypeName]'WinInput').Type) { Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; using System.Text;
public class WinInput {
    public delegate bool EnumWindowsProc(IntPtr h, IntPtr l);
    [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc e, IntPtr l);
    [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, EnumWindowsProc e, IntPtr l);
    [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);
    [DllImport("kernel32.dll")] public static extern uint GetCurrentThreadId();
    [DllImport("user32.dll")] public static extern bool AttachThreadInput(uint a, uint b, bool f);
    [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
    [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);
    [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int m);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int m);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);
    [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr h, IntPtr a, int x, int y, int cx, int cy, uint f);
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);
    [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
    [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);
    [DllImport("user32.dll")] public static extern bool ClipCursor(ref RECT r);
    [DllImport("user32.dll")] public static extern bool ClipCursor(IntPtr r);
    [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);
    [DllImport("user32.dll")] public static extern short GetAsyncKeyState(int v);
    [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr d, int id);
    [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern IntPtr SendMessage(IntPtr h, uint m, IntPtr w, string l);
    [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);
    [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }
    [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
    public static void ForceForeground(IntPtr h){ if(IsIconic(h)){ShowWindow(h,9);System.Threading.Thread.Sleep(250);} IntPtr fg=GetForegroundWindow(); uint d,ft=GetWindowThreadProcessId(fg,out d),ct=GetCurrentThreadId(); if(ft!=ct)AttachThreadInput(ct,ft,true); SetWindowPos(h,(IntPtr)(-1),0,0,0,0,3); SetForegroundWindow(h); BringWindowToTop(h); SetWindowPos(h,(IntPtr)(-2),0,0,0,0,3); if(ft!=ct)AttachThreadInput(ct,ft,false); }
    public static void Unpin(IntPtr h){ SetWindowPos(h,(IntPtr)(-2),0,0,0,0,3); }
    public static void LockedClick(IntPtr h,int x,int y){ ForceForeground(h); POINT p; GetCursorPos(out p); RECT r=new RECT{Left=x,Top=y,Right=x+1,Bottom=y+1}; ClipCursor(ref r); try{SetCursorPos(x,y);System.Threading.Thread.Sleep(50);mouse_event(2,0,0,0,UIntPtr.Zero);System.Threading.Thread.Sleep(40);mouse_event(4,0,0,0,UIntPtr.Zero);System.Threading.Thread.Sleep(40);}finally{ClipCursor(IntPtr.Zero);} SetCursorPos(p.X,p.Y); }
}' }
function Get-FirefoxPopupHandle {
    $ffPids = @(Get-Process -Name 'firefox' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id); if (-not $ffPids) { return [IntPtr]::Zero }
    $script:foundAll = New-Object System.Collections.Generic.List[hashtable]
    $cb = [WinInput+EnumWindowsProc]{ param([IntPtr]$h,[IntPtr]$l) if(-not [WinInput]::IsWindowVisible($h)){return $true}; [uint32]$p=0; [WinInput]::GetWindowThreadProcessId($h,[ref]$p)|Out-Null; if($ffPids -contains [int]$p){ $sb=New-Object System.Text.StringBuilder 256; [WinInput]::GetWindowText($h,$sb,256)|Out-Null; $t=$sb.ToString(); if(-not [string]::IsNullOrWhiteSpace($t)){$script:foundAll.Add(@{Hwnd=$h;Title=$t})} }; return $true }
    [WinInput]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
    $m = $script:foundAll | Where-Object { $_.Title -match 'Working\s*-\s*MPI\s*-' } | Select-Object -First 1
    if ($m) { return $m.Hwnd }; return [IntPtr]::Zero
}
function Get-UploadSubmitHandle([IntPtr]$fallbackHwnd) {
    $ffPids = @(Get-Process -Name 'firefox' -EA SilentlyContinue | Select-Object -ExpandProperty Id)
    $script:upHwnd = [IntPtr]::Zero
    $cb = [WinInput+EnumWindowsProc]{ param([IntPtr]$h,[IntPtr]$l)
        if (-not [WinInput]::IsWindowVisible($h)) { return $true }
        [uint32]$p = 0; [WinInput]::GetWindowThreadProcessId($h,[ref]$p) | Out-Null
        if ($ffPids -contains [int]$p) {
            $sb = New-Object System.Text.StringBuilder 256; [WinInput]::GetWindowText($h,$sb,256) | Out-Null
            if ($sb.ToString() -match 'Upload\s*(&|and)\s*Submit') { $script:upHwnd = $h; return $false }
        }; return $true
    }
    [WinInput]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
    if ($script:upHwnd -ne [IntPtr]::Zero) { return $script:upHwnd }
    return $fallbackHwnd
}
function Get-LiveBtnCenter([IntPtr]$hwnd, [string]$pattern, $winRect) {
    try {
        Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes -EA SilentlyContinue
        $root = [Windows.Automation.AutomationElement]::FromHandle($hwnd)
        $all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
        foreach ($el in $all) {
            $nm = [string]$el.Current.Name; $ct = [string]$el.Current.ControlType.ProgrammaticName
            if ($nm -match $pattern -and $ct -match 'Button|Group|Text|Hyperlink|Custom|Edit') {
                $r = $el.Current.BoundingRectangle
                if (-not [double]::IsInfinity($r.Left) -and $r.Width -gt 4 -and $r.Height -gt 4) {
                    $cx = [int]($r.Left + $r.Width/2); $cy = [int]($r.Top + $r.Height/2)
                    if ($cx -ge $winRect.Left -and $cx -le $winRect.Right -and $cy -ge $winRect.Top -and $cy -le $winRect.Bottom) {
                        return @{ X=$cx; Y=$cy }
                    }
                }
            }
        }
    } catch {}
    return $null
}
function Submit-FileDialogSilent([string]$FilePath) {
    $script:dlgHwnd = [IntPtr]::Zero; [WinInput]::EnumWindows([WinInput+EnumWindowsProc]{ param($h,$l) if(-not [WinInput]::IsWindowVisible($h)){return $true}; $c=New-Object System.Text.StringBuilder 64; [WinInput]::GetClassName($h,$c,64)|Out-Null; if($c.ToString() -eq '#32770'){$script:dlgHwnd=$h;return $false}; return $true }, [IntPtr]::Zero) | Out-Null
    if ($script:dlgHwnd -eq [IntPtr]::Zero) { return $false }
    $script:comboHwnd = [IntPtr]::Zero; [WinInput]::EnumChildWindows($script:dlgHwnd, [WinInput+EnumWindowsProc]{ param($ch,$l) $c=New-Object System.Text.StringBuilder 64; [WinInput]::GetClassName($ch,$c,64)|Out-Null; if($c.ToString() -eq 'ComboBoxEx32'){$script:comboHwnd=$ch;return $false}; return $true }, [IntPtr]::Zero) | Out-Null
    if ($script:comboHwnd -eq [IntPtr]::Zero) { return $false }
    $script:editHwnd = [IntPtr]::Zero; [WinInput]::EnumChildWindows($script:comboHwnd, [WinInput+EnumWindowsProc]{ param($ch,$l) $c=New-Object System.Text.StringBuilder 64; [WinInput]::GetClassName($ch,$c,64)|Out-Null; if($c.ToString() -eq 'Edit'){$script:editHwnd=$ch;return $false}; return $true }, [IntPtr]::Zero) | Out-Null
    if ($script:editHwnd -eq [IntPtr]::Zero) { return $false }
    Start-Sleep -Milliseconds 220; [WinInput]::SendMessage($script:editHwnd, 0x000C, [IntPtr]::Zero, $FilePath) | Out-Null; [WinInput]::PostMessage($script:dlgHwnd, 0x0111, [IntPtr]((0x0300 -shl 16) -bor 1148), $script:comboHwnd) | Out-Null
    Start-Sleep -Milliseconds 150; $openBtn = [WinInput]::GetDlgItem($script:dlgHwnd, 1); if ($openBtn -ne [IntPtr]::Zero) { [WinInput]::PostMessage($openBtn, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null }
    Start-Sleep -Milliseconds 250; return (-not [WinInput]::IsWindowVisible($script:dlgHwnd))
}
function Wait-ActualMouseClick { while(([WinInput]::GetAsyncKeyState(0x01) -band 0x8000) -ne 0){Start-Sleep -Milliseconds 25}; while(([WinInput]::GetAsyncKeyState(0x01) -band 0x8000) -eq 0){Start-Sleep -Milliseconds 25}; $pt=New-Object WinInput+POINT; [WinInput]::GetCursorPos([ref]$pt)|Out-Null; while(([WinInput]::GetAsyncKeyState(0x01) -band 0x8000) -ne 0){Start-Sleep -Milliseconds 25}; return $pt }
function Get-SavedOffsets { if (Test-Path $CalFile) { try { $d = Get-Content -Path $CalFile -Raw | ConvertFrom-Json; if ($null -ne $d.IconOffX -and $null -ne $d.BrowseOffX) { return @{ IconOffX=[int]$d.IconOffX; IconOffY=[int]$d.IconOffY; BrowseOffX=[int]$d.BrowseOffX; BrowseOffY=[int]$d.BrowseOffY; CenterOffX=[int]$d.CenterOffX; CenterOffY=[int]$d.CenterOffY; HasCenter=($null -ne $d.CenterOffX) } } } catch {} }; return $null }
function Update-CalBadge { $off = Get-SavedOffsets; if ($off) { $lblCal.Text = "Calibration: SAVED (1-Click Anchor +$($off.IconOffX),+$($off.IconOffY) | Live Auto-Browse)"; $lblCal.ForeColor = "LightGreen" } else { $lblCal.Text = "Calibration: NOT SAVED - Click Calibrate once (1 click)"; $lblCal.ForeColor = "Gold" } }
function Set-Status([string]$Txt, [string]$Bg="30,34,44", [string]$Fg="LightSkyBlue") { $lblStatus.BackColor = $Bg; $lblStatus.ForeColor = $Fg; $lblStatus.Text = $Txt; $form.Refresh() }
function Run-Calibration {
    $hwnd = Get-FirefoxPopupHandle; if ($hwnd -eq [IntPtr]::Zero) { [void](Show-Opt4Dlg 'No open Firefox window with Working - MPI - in the title was found. Please open it in Firefox first.' 'Working - MPI - Window Not Found' $false '#EF4444'); return $null }
    [WinInput]::ForceForeground($hwnd); Start-Sleep -Milliseconds 250
    if (-not (Show-Opt4Dlg "Click OK, Start then silently CLICK once on:`r`n'Upload Bid' icon in Working - MPI - (Firefox)`r`n`r`n(The Browse button is locked automatically!)" 'Silent 1-Click Calibration' $true)) { Set-Status 'Calibration canceled.' '30,34,44' 'LightSkyBlue'; return $null }
    Set-Status "Calibration: Click 'Upload Bid' icon in Working - MPI -..." "30,34,44" "Gold"; $pt1 = Wait-ActualMouseClick
    $rect = New-Object WinInput+RECT; [WinInput]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
    $obj = @{ IconOffX = ($pt1.X - $rect.Left); IconOffY = ($pt1.Y - $rect.Top); BrowseOffX = 0; BrowseOffY = 0; CenterOffX = -78; CenterOffY = 23 }
    $obj | ConvertTo-Json | Set-Content -Path $CalFile -Encoding UTF8; Update-CalBadge; Set-Status "Silent 1-click calibration saved! Ready to upload." "18,75,45" "LightGreen"; return $obj
}
function Start-AttachSequence([string]$XmlPath) {
    $hwnd = Get-FirefoxPopupHandle; if ($hwnd -eq [IntPtr]::Zero) { [void](Show-Opt4Dlg 'No open Firefox window with Working - MPI - in the title was found. Please open it in Firefox first.' 'Working - MPI - Window Not Found' $false '#EF4444'); return }
    $off = Get-SavedOffsets; if (-not $off) { [void](Show-Opt4Dlg 'Calibration is required before uploading. Please click Calibrate once to save your Firefox button spots.' 'Calibration Required' $false '#F59E0B'); return }
    try {
        Set-Status "Attaching $(Split-Path $XmlPath -Leaf) to Firefox..." "30,34,44" "Gold"
        [WinInput]::ForceForeground($hwnd); Start-Sleep -Milliseconds 600; $rect = New-Object WinInput+RECT; [WinInput]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
        $liveU = Get-LiveBtnCenter $hwnd '^Upload\s*Bid$' $rect; $ux = if ($liveU) { $liveU.X } else { $rect.Left + $off.IconOffX }; $uy = if ($liveU) { $liveU.Y } else { $rect.Top + $off.IconOffY }; [WinInput]::LockedClick($hwnd, $ux, $uy); Start-Sleep -Milliseconds 1700; $ok = $false
        for ($a = 1; $a -le 3; $a++) { [WinInput]::GetWindowRect($hwnd, [ref]$rect) | Out-Null; $liveB = Get-LiveBtnCenter $hwnd 'Browse|Choose\s*File' $rect; $curMidX = [int](($rect.Left + $rect.Right) / 2); $curMidY = [int](($rect.Top + $rect.Bottom) / 2); $bx = if ($liveB) { $liveB.X } elseif ($off.HasCenter) { $curMidX + $off.CenterOffX } else { $rect.Left + $off.BrowseOffX }; $by = if ($liveB) { $liveB.Y } elseif ($off.HasCenter) { $curMidY + $off.CenterOffY } else { $rect.Top + $off.BrowseOffY }; [WinInput]::LockedClick($hwnd, $bx, $by); for ($i = 0; $i -lt 18; $i++) { Start-Sleep -Milliseconds 100; if (Submit-FileDialogSilent -FilePath $XmlPath) { $ok = $true; break } }; if ($ok) { break } }
        if ($ok) { Set-Status "Attached $(Split-Path $XmlPath -Leaf) in Firefox! Stopped safely before Upload." "18,75,45" "LightGreen" } else { Set-Status "File dialog did not finish - click Calibrate to update spots." "120,35,35" "White" }
    } finally { [WinInput]::Unpin($hwnd) }
}
function Format-Slot([int]$Idx) { if ($Idx -ge 288) { return "24:00" }; return "{0:D2}:{1:D2}" -f [int][math]::Floor($Idx / 12), (($Idx % 12) * 5) }
function Show-XmlDone([string]$Msg) { [void](Show-Opt4Dlg $Msg "XML Export Complete" $false $script:Th.Acc2) }
function Get-BaseTemplate { $t = Get-ChildItem -Path $ScriptDir -Filter "*.xlsm" -EA SilentlyContinue | Where-Object { $_.Name -notlike "Preview_*" } | Select-Object -First 1; if ($t) { return $t }; $raw = (Get-ItemProperty "HKCU:\Software\URC-WESM-Suite-v44-test" -Name "Option4TemplateRaw" -EA SilentlyContinue).Option4TemplateRaw; if (-not $raw) { throw "Option4TemplateRaw not found in Registry." }; $tmp = Join-Path $env:TEMP ("opt4_" + [guid]::NewGuid().ToString("N") + ".xlsm"); [IO.File]::WriteAllBytes($tmp, [Convert]::FromBase64String($raw)); return (Get-Item $tmp) }
function Parse-MWSequence([string]$Raw) {
    $tokens = $Raw -split '[,\s;]+' | Where-Object { $_ -ne '' }; if ($tokens.Count -eq 0) { throw "Enter at least one MW value." }; $vals = @()
    foreach ($t in $tokens) { $n = 0.0; if (-not [double]::TryParse($t, [ref]$n)) { throw "Invalid number: '$t'" }; if ($n -lt 0 -or $n -gt $MaxMW) { throw "Value $n is outside 0 to $MaxMW MW." }; $vals += [math]::Round($n, 4) }
    return ,$vals
}
function Invoke-ExportNomXML([datetime]$TargetDate, $Slots) {
    $tpl = Get-BaseTemplate; $xl = New-Object -ComObject Excel.Application; $xl.Visible = $false; $xl.DisplayAlerts = $false; $job = Start-Job { Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes; Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W { [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern IntPtr PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); }'; for($i=0;$i -lt 120;$i++){ $h=[W]::FindWindow("#32770","Microsoft Excel"); if($h -ne [IntPtr]::Zero){ try { $el=[System.Windows.Automation.AutomationElement]::FromHandle($h); $txts=$el.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition) | ForEach-Object { $_.Current.Name } | Where-Object { $_ -and $_ -ne "OK" }; if($txts){ $txts -join " " } } catch {}; [W]::PostMessage($h,0x0111,[IntPtr]2,[IntPtr]::Zero); break }; Start-Sleep -Milliseconds 150 } }
    try {
        $xl.DefaultFilePath = $ScriptDir; [System.IO.Directory]::SetCurrentDirectory($ScriptDir)
        $wb = $xl.Workbooks.Open($tpl.FullName); $wb.Sheets.Item("Sheet1").Range("C4").Value2 = [double]$TargetDate.Date.ToOADate()
        $nom = $wb.Sheets.Item("Nom Forecast"); for($r=0;$r -lt 24;$r++){ for($m=0;$m -lt 12;$m++){ $nom.Cells.Item(12+$r, 2+$m).Value2 = [double]$Slots[($r*12)+$m] } }
        $macro = $null
        try { foreach ($b in $nom.Buttons()) { if ($b.Caption -match "XML" -or $b.OnAction) { $macro = $b.OnAction; if ($b.Caption -match "XML") { break } } } } catch {}
        if (-not $macro) { foreach ($shp in $nom.Shapes) { try { if ($shp.OnAction) { $macro = $shp.OnAction; if ($shp.AlternativeText -match "XML" -or $shp.Name -match "XML") { break } } } catch {} } }
        if (-not $macro) { try { foreach ($ole in $nom.OLEObjects()) { if ($ole.Object.Caption -match "XML") { $macro = "$($nom.CodeName).$($ole.Name)_Click"; break } } } catch {} }
        if (-not $macro) { throw "Could not find the Export XML button macro on Nom Forecast." }
        $xl.Run($macro); $cap = Receive-Job $job -Wait -AutoRemoveJob -ErrorAction SilentlyContinue; $wb.Close($false); return ($cap | Select-Object -First 1)
    } finally { $xl.Quit(); [System.Runtime.Interopservices.Marshal]::ReleaseComObject($xl) | Out-Null }
}
$script:DefaultSlots = [double[]](0..287 | ForEach-Object { 19.7 }); $script:CurTab = 0
$script:TabState = @(
  @{ Blocks=(New-Object System.Collections.ArrayList); LockedStart=0; Syncing=$false; Date=(Get-Date).Date.AddDays(1).AddDays(1); RawMW="19.7" },
  @{ Blocks=(New-Object System.Collections.ArrayList); LockedStart=0; Syncing=$false; Date=(Get-Date).Date; RawMW="19.7" }
)
function Save-DailyNomState {
  $rk = "HKCU:\Software\URC-WESM-Suite-v44-test"; if (-not (Test-Path $rk)) { New-Item $rk -Force | Out-Null }
  $st = $script:TabState[$script:CurTab]; $arr = @($st.Blocks | ForEach-Object { @{ StartIdx=$_.StartIdx; EndIdx=$_.EndIdx; RawMW=$_.RawMW } })
  Set-ItemProperty -Path $rk -Name "DailyNomState" -Value (@{ Date=$st.Date.ToString("yyyy-MM-dd"); RawMW=$st.RawMW; Blocks=$arr } | ConvertTo-Json -Compress) -Type String
}
function Load-DailyNomState {
  $raw = (Get-ItemProperty "HKCU:\Software\URC-WESM-Suite-v44-test" -Name "DailyNomState" -EA SilentlyContinue).DailyNomState
  if (-not $raw) { return }; try { $d = $raw | ConvertFrom-Json; $st = $script:TabState[1]; $st.Blocks.Clear()
    if ($d.Date) { $st.Date = [datetime]::Parse($d.Date) }; if ($null -ne $d.RawMW) { $st.RawMW = [string]$d.RawMW }
    foreach ($b in @($d.Blocks)) { [void]$st.Blocks.Add([PSCustomObject]@{ StartIdx=[int]$b.StartIdx; EndIdx=[int]$b.EndIdx; RawMW=[string]$b.RawMW }) }
  } catch {}
}
$form = New-Object System.Windows.Forms.Form -Property @{ Text="Option 4 - Nom Forecast XML Generator & NMMS Attacher [v4.4 Test]"; Size="1260,715"; StartPosition="CenterScreen"; BackColor="24,26,32"; ForeColor="White"; Font=New-Object System.Drawing.Font("Segoe UI",9.5); KeyPreview=$true }
$btnTab1 = New-Object System.Windows.Forms.Button -Property @{ Text="Day Ahead Nomination"; Location="16,10"; Size="228,32"; FlatStyle="Flat"; Font=New-Object System.Drawing.Font("Segoe UI",9.5,[System.Drawing.FontStyle]::Bold) }
$btnTab2 = New-Object System.Windows.Forms.Button -Property @{ Text="Daily Nomination"; Location="252,10"; Size="228,32"; FlatStyle="Flat"; Font=New-Object System.Drawing.Font("Segoe UI",9.5,[System.Drawing.FontStyle]::Bold) }
$lblDate = New-Object System.Windows.Forms.Label -Property @{ Text="Forecast Date:"; Location="16,52"; AutoSize=$true }
$dtpDate = New-Object System.Windows.Forms.DateTimePicker -Property @{ Location="115,48"; Width=135; Format="Short" }
$lblStart = New-Object System.Windows.Forms.Label -Property @{ Text="Start: 00:00"; Location="265,52"; AutoSize=$true; ForeColor="LightSkyBlue"; Font=New-Object System.Drawing.Font("Segoe UI",10,[System.Drawing.FontStyle]::Bold) }
$lblEnd = New-Object System.Windows.Forms.Label -Property @{ Text="End Time:"; Location="16,90"; AutoSize=$true; ForeColor="LightGreen" }
$cmbEnd = New-Object System.Windows.Forms.ComboBox -Property @{ Location="88,86"; Width=80; DropDownStyle="DropDownList"; BackColor="White"; ForeColor="Black" }; 1..288 | ForEach-Object { [void]$cmbEnd.Items.Add((Format-Slot $_)) }
$btnM5 = New-Object System.Windows.Forms.Button -Property @{ Text="-5m"; Location="174,82"; Size="56,24"; BackColor="45,50,62"; FlatStyle="Flat" }
$btnP5 = New-Object System.Windows.Forms.Button -Property @{ Text="+5m"; Location="234,82"; Size="56,24"; BackColor="45,50,62"; FlatStyle="Flat" }
$btnStepM = New-Object System.Windows.Forms.Button -Property @{ Text="-5m Undo"; Location="174,110"; Size="56,24"; BackColor="180,65,65"; FlatStyle="Flat" }
$btnStepP = New-Object System.Windows.Forms.Button -Property @{ Text="+5m Add"; Location="234,110"; Size="56,24"; BackColor="0,150,90"; FlatStyle="Flat" }
$trkEnd = New-Object System.Windows.Forms.TrackBar -Property @{ Location="296,82"; Width=125; Minimum=1; Maximum=288; TickFrequency=24 }
$btn24 = New-Object System.Windows.Forms.Button -Property @{ Text="24:00"; Location="425,85"; Size="55,25"; BackColor="45,50,62"; FlatStyle="Flat" }
$lblMW = New-Object System.Windows.Forms.Label -Property @{ Text="MW / 5-Min Seq (0-19.7):"; Location="16,148"; AutoSize=$true }
$txtMW = New-Object System.Windows.Forms.TextBox -Property @{ Location="185,145"; Width=185; Text="19.7"; BackColor="White"; ForeColor="Black" }
$btnAdd = New-Object System.Windows.Forms.Button -Property @{ Text="+ Add Block"; Location="378,143"; Size="102,28"; BackColor="0,122,204"; FlatStyle="Flat" }
$lst = New-Object System.Windows.Forms.ListBox -Property @{ Location="16,180"; Size="464,372"; BackColor="34,37,46"; ForeColor="White"; Font=New-Object System.Drawing.Font("Consolas",9.5) }
$lblCal = New-Object System.Windows.Forms.Label -Property @{ Location="16,558"; Size="464,20"; Font=New-Object System.Drawing.Font("Segoe UI",8.5,[System.Drawing.FontStyle]::Bold) }
$lblGrid = New-Object System.Windows.Forms.Label -Property @{ Text="Live Nom Forecast Grid (B12:M35) - Gray: 19.7 Default | Green: Added | Gold: Active Slider Preview"; Location="496,52"; AutoSize=$true; ForeColor="Gold" }
$lblGridTip = New-Object System.Windows.Forms.Label -Property @{ Text="  $([char]0x2139)  HOW TO EDIT:  1. Click or drag grid cells   |   2. Enter MW value   |   3. Press Enter (or Apply MW) to assign"; Location="496,600"; Size="736,24"; TextAlign="MiddleLeft"; Font=New-Object System.Drawing.Font("Segoe UI",9,[System.Drawing.FontStyle]::Bold) }; $dgv = New-Object System.Windows.Forms.DataGridView -Property @{ Location="496,78"; Size="736,518"; AllowUserToAddRows=$false; AllowUserToResizeColumns=$false; AllowUserToResizeRows=$false; RowHeadersWidthSizeMode="DisableResizing"; ColumnHeadersHeightSizeMode="DisableResizing"; ReadOnly=$true; RowHeadersWidth=62; BackgroundColor="30,34,44"; BorderStyle="None"; EnableHeadersVisualStyles=$false; AutoSizeColumnsMode="Fill" }
$dgv.ColumnHeadersDefaultCellStyle.BackColor = "45,50,62"; $dgv.ColumnHeadersDefaultCellStyle.ForeColor = "White"; $dgv.RowHeadersDefaultCellStyle.BackColor = "45,50,62"; $dgv.RowHeadersDefaultCellStyle.ForeColor = "LightSkyBlue"
$dgv.GetType().GetProperty("DoubleBuffered",[Reflection.BindingFlags]"Instance,NonPublic").SetValue($dgv,$true,$null)
$script:JumpStartIdx = -1; $script:DragAnchorIdx = -1; $script:LastCellState = New-Object string[] 288
$dgv.Add_CellMouseDown({ param($s,$e)
  if ($e.Button -ne 'Left' -or $e.RowIndex -lt 0 -or $e.ColumnIndex -lt 0) { return }
  $idx = ($e.RowIndex * 12) + $e.ColumnIndex; $script:DragAnchorIdx = $idx; $script:JumpStartIdx = $idx
  $btnAdd.Enabled = $true; $lblStart.Text = "Start: $(Format-Slot $idx)"
  $st = $script:TabState[$script:CurTab]; $st.Syncing = $true; $trkEnd.Value = $idx + 1; $cmbEnd.SelectedIndex = $idx; $st.Syncing = $false
})
$dgv.Add_CellMouseEnter({ param($s,$e)
  if ($script:DragAnchorIdx -lt 0 -or [Windows.Forms.Control]::MouseButtons -ne 'Left' -or $e.RowIndex -lt 0 -or $e.ColumnIndex -lt 0) { return }
  $cur = ($e.RowIndex * 12) + $e.ColumnIndex; $lo = [math]::Min($script:DragAnchorIdx, $cur); $hi = [math]::Max($script:DragAnchorIdx, $cur)
  $script:JumpStartIdx = $lo; $lblStart.Text = "Start: $(Format-Slot $lo)"
  $st = $script:TabState[$script:CurTab]; $st.Syncing = $true; $trkEnd.Value = $hi + 1; $cmbEnd.SelectedIndex = $hi; $st.Syncing = $false
})
$dgv.Add_MouseUp({ if ($script:JumpStartIdx -ge 0) { $script:DragAnchorIdx = -1; Refresh-Table; $txtMW.Focus(); $txtMW.SelectAll(); Set-Status "Selected $(Format-Slot $script:JumpStartIdx) -> $(Format-Slot $trkEnd.Value) | Type MW & press Enter." "30,34,44" "Gold" } })
function Invoke-PasteExcelGrid {
  $raw = [Windows.Forms.Clipboard]::GetText(); if ([string]::IsNullOrWhiteSpace($raw)) { return }
  $anchor = if ($script:JumpStartIdx -ge 0) { $script:JumpStartIdx } elseif ($dgv.CurrentCell) { ($dgv.CurrentCell.RowIndex * 12) + $dgv.CurrentCell.ColumnIndex } else { 0 }
  $baseR = [int][math]::Floor($anchor / 12); $baseC = $anchor % 12; $snap = (Compute-PreviewSlots $false).Slots; $applied = 0; $maxIdx = 0
  $lines = @($raw -replace "`r`n","`n" -replace "`r","`n" -split "`n"); if ($lines.Count -gt 0 -and $lines[-1] -eq '') { $lines = @($lines[0..($lines.Count - 2)]) }
  try {
    for ($rOff = 0; $rOff -lt $lines.Count; $rOff++) {
      $r = $baseR + $rOff; if ($r -ge 24) { break }; $cols = @($lines[$rOff] -split "`t")
      for ($cOff = 0; $cOff -lt $cols.Count; $cOff++) {
        $c = $baseC + $cOff; if ($c -ge 12) { break }; $tok = $cols[$cOff].Trim(); if ($tok -eq '') { continue }
        $v = 0.0; if (-not [double]::TryParse($tok, [ref]$v) -or $v -lt 0 -or $v -gt $MaxMW) { throw "Invalid Excel value '$tok' (0-$MaxMW MW)." }
        $idx = ($r * 12) + $c; $snap[$idx] = [math]::Round($v, 4); $applied++; if (($idx + 1) -gt $maxIdx) { $maxIdx = $idx + 1 }
      }
    }
    if ($applied -eq 0) { return }; $st = $script:TabState[$script:CurTab]; $script:JumpStartIdx = -1
    $oldMax = if ($st.Blocks.Count -gt 0) { ($st.Blocks | Measure-Object -Property EndIdx -Maximum).Maximum } else { 0 }
    $newEnd = [math]::Max($oldMax, $maxIdx); $st.Blocks.Clear(); $rs = 0
    while ($rs -lt $newEnd) { $val = [math]::Round($snap[$rs], 4); $re = $rs + 1; while ($re -lt $newEnd -and [math]::Round($snap[$re], 4) -eq $val) { $re++ }; [void]$st.Blocks.Add([PSCustomObject]@{ StartIdx=$rs; EndIdx=$re; RawMW=[string]$val }); $rs = $re }
    if ($st.Blocks.Count -gt 0) { $txtMW.Text = $st.Blocks[-1].RawMW }
    Refresh-ScheduleUI; Set-Status "Pasted $applied cell(s) from Excel at $(Format-Slot $anchor)." "18,75,45" "LightGreen"
  } catch { Set-Status $_.Exception.Message "120,35,35" "White" }
}
$cmsGrid = New-Object Windows.Forms.ContextMenuStrip; [void]$cmsGrid.Items.Add("Paste Excel Values (Ctrl+V)", $null, { Invoke-PasteExcelGrid }); $dgv.ContextMenuStrip = $cmsGrid
1..12 | ForEach-Object { $c = $dgv.Columns.Add("M$_", (":{0:D2}" -f (($_ * 5) % 60))); $dgv.Columns[$c].SortMode = "NotSortable" }
0..23 | ForEach-Object { $r = $dgv.Rows.Add(); $dgv.Rows[$r].HeaderCell.Value = ("{0:D2}:00" -f $_); $dgv.Rows[$r].Height = 21 }
$lblStatus = New-Object System.Windows.Forms.Label -Property @{ Text="Ready - Add blocks or adjust 19.7 MW defaults, then click Upload File or Export XML."; Location="16,632"; Size="1216,28"; BackColor="30,34,44"; ForeColor="LightSkyBlue"; TextAlign="MiddleLeft"; Padding="8,0,0,0" }
function Compute-PreviewSlots([bool]$IncludeActive) {
  $st = $script:TabState[$script:CurTab]; $s = [double[]]$script:DefaultSlots.Clone(); $state = New-Object int[] 288
  foreach ($b in $st.Blocks) { $seq = Parse-MWSequence $b.RawMW; for ($i = $b.StartIdx; $i -lt $b.EndIdx; $i++) { $o = $i - $b.StartIdx; $s[$i] = if ($o -lt $seq.Count) { $seq[$o] } else { $seq[-1] }; $state[$i] = 1 } }
  $actStart = if ($script:JumpStartIdx -ge 0) { $script:JumpStartIdx } else { $st.LockedStart }
  if ($IncludeActive -and $actStart -lt 288) { try { $seq = Parse-MWSequence $txtMW.Text; for ($i = $actStart; $i -lt $trkEnd.Value; $i++) { $o = $i - $actStart; $s[$i] = if ($o -lt $seq.Count) { $seq[$o] } else { $seq[-1] }; $state[$i] = 2 } } catch {} }
  return @{ Slots=$s; State=$state }
}
function Refresh-Table {
  $res = Compute-PreviewSlots $true; $dgv.SuspendLayout()
  for ($h = 0; $h -lt 24; $h++) { for ($m = 0; $m -lt 12; $m++) {
    $idx = ($h * 12) + $m; $sig = "$($script:CurTab)|$($res.Slots[$idx])|$($res.State[$idx])"
    if ($script:LastCellState[$idx] -ne $sig) {
      $script:LastCellState[$idx] = $sig; $cell = $dgv.Rows[$h].Cells[$m]; $cell.Value = $res.Slots[$idx]
      if ($res.State[$idx] -eq 2) { $cell.Style.BackColor = "Gold"; $cell.Style.ForeColor = "Black" }
      elseif ($res.State[$idx] -eq 1) { $cell.Style.BackColor = $(if($script:CurTab -eq 1){"LightGreen"}else{"LightSkyBlue"}); $cell.Style.ForeColor = "Black" }
      else { $cell.Style.BackColor = $(if($script:CurTab -eq 1){"LightGreen"}else{"LightSkyBlue"}); $cell.Style.ForeColor = "Black" }
    }
  } }
  $dgv.ResumeLayout()
}
function Set-EndSlot([int]$Idx) {
  $st = $script:TabState[$script:CurTab]; $minS = if ($script:JumpStartIdx -ge 0) { $script:JumpStartIdx } else { $st.LockedStart }
  if ($minS -ge 288) { Refresh-Table; return }; $c = [math]::Max($minS + 1, [math]::Min(288, $Idx))
  $st.Syncing = $true; $trkEnd.Value = $c; $cmbEnd.SelectedIndex = $c - 1; $st.Syncing = $false; Refresh-Table
}
function Refresh-ScheduleUI {
  $st = $script:TabState[$script:CurTab]; $lst.Items.Clear(); $st.LockedStart = 0
  foreach ($b in $st.Blocks) { [void]$lst.Items.Add("$(Format-Slot $b.StartIdx) -> $(Format-Slot $b.EndIdx) | MW: $($b.RawMW)"); $st.LockedStart = $b.EndIdx }
  $lblStart.Text = if ($st.LockedStart -ge 288) { "Start: 24:00 (Full)" } else { "Start (Locked): $(Format-Slot $st.LockedStart)" }
  $btnAdd.Enabled = ($true)
  Set-EndSlot ($st.LockedStart + 1); if ($script:CurTab -eq 1) { Save-DailyNomState } else { $txtMW.Text = "19.7" }
}
function Switch-Opt4Tab([int]$idx) {
  $isDaily = ($idx -eq 1); $acc = if ($isDaily) { $script:Th.Acc2 } else { $script:Th.Acc1 }
  foreach ($ctl in @($btnM5,$btnP5,$btnStepM,$btnStepP,$btn24,$btnDel)) { $ctl.Visible = $false }
  $trkEnd.Location = "176,82"; $trkEnd.Width = 304; $btnAdd.Text = "Apply MW"
  $btnClr.Location = "16,584"; $btnClr.Width = 116; $script:JumpStartIdx = -1
  if ($script:TabReady) { $prev = $script:TabState[$script:CurTab]; $prev.Date = $dtpDate.Value.Date; $prev.RawMW = $txtMW.Text }; $script:TabReady = $true
  if ($script:CurTab -eq 1) { Save-DailyNomState } else { $txtMW.Text = "19.7" }; $script:CurTab = $idx; $cur = $script:TabState[$idx]
  $dtpDate.Value = $cur.Date; $txtMW.Text = $cur.RawMW; $pnlCard.BackColor = $script:Th.Card
  foreach ($lbl in @($lblDate,$lblStart,$lblEnd,$lblMW,$lblGrid)) { $lbl.BackColor = $script:Th.Card; $lbl.ForeColor = $acc }; $lblCal.BackColor = $script:Th.Card; $lblGridTip.BackColor = if ($script:Th.IsLight) { "#FEF3C7" } else { "#451A03" }; $lblGridTip.ForeColor = if ($script:Th.IsLight) { "#92400E" } else { "#FBBF24" }; $lblGridTip.BorderStyle = "FixedSingle"
  $btnTab1.Bounds = if ($isDaily) { "244,14,226,28" } else { "244,9,226,35" }; $btnTab1.Tag = if ($isDaily) { "" } else { "ACT" }; $btnTab1.AccessibleName = $script:Th.Acc1
  $btnTab2.Bounds = if ($isDaily) { "14,9,226,35" } else { "14,14,226,28" }; $btnTab2.Tag = if ($isDaily) { "ACT" } else { "" }; $btnTab2.AccessibleName = $script:Th.Acc2
  $lblGrid.Text = "$(if($isDaily){'[DAILY NOMINATION]'}else{'[DAY AHEAD NOMINATION]'}) Live Grid (B12:M35) - $(if($isDaily){"Green: Active Schedule (19.7 Default)"}else{"Blue: Active Schedule (19.7 Default)"}) | Gold: Active Selection"
  $lblGrid.ForeColor = $acc; $btnTab1.Invalidate(); $btnTab2.Invalidate(); $pnlCard.Invalidate(); Refresh-ScheduleUI
  Set-Status $(if($isDaily){"Daily Nomination (Auto-saves to Registry | Click or drag grid cells to edit)"}else{"Day Ahead Nomination (Fresh session | Click or drag grid cells to edit)"})
}
function Export-LatestXmlFile {
    Set-Status "Generating XML in background..." "30,34,44" "Gold"
    $m = Invoke-ExportNomXML $dtpDate.Value (Compute-PreviewSlots $false).Slots
    $rawXml = Get-ChildItem $ScriptDir -Filter "*.xml" | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $rawXml) { throw "XML export finished, but no .xml file was found." }
    $cOut = try { (Get-ItemProperty "HKCU:\Software\URC-WESM-Suite-v44-test" -Name "CustomOutDir" -EA Stop).CustomOutDir } catch { $null }; $baseOut = if ($env:URC_OPT4_OUTDIR) { $env:URC_OPT4_OUTDIR } elseif ($cOut) { $cOut } else { Join-Path ([Environment]::GetFolderPath("MyDocuments")) "URC-WESM Reports v4.4" }; $outDir = Join-Path $baseOut "Generated XML"; if (-not (Test-Path $outDir)) { New-Item -ItemType Directory -Path $outDir -Force | Out-Null }
    $destXml = Join-Path $outDir $rawXml.Name; if (Test-Path $destXml) { Remove-Item $destXml -Force }
    Move-Item -Path $rawXml.FullName -Destination $destXml -Force
    $xmlF = Get-Item $destXml; $script:LastExportedXml = $xmlF.FullName; return @{ File=$xmlF; Msg=$m }
}
$trkEnd.Add_Scroll({ if (-not $script:TabState[$script:CurTab].Syncing) { Set-EndSlot $trkEnd.Value } }); $cmbEnd.Add_SelectedIndexChanged({ if (-not $script:TabState[$script:CurTab].Syncing) { Set-EndSlot ($cmbEnd.SelectedIndex + 1) } })
$txtMW.Add_TextChanged({ $script:TabState[$script:CurTab].RawMW = $txtMW.Text; if ($script:CurTab -eq 1) { Save-DailyNomState }; Refresh-Table }); $dtpDate.Add_ValueChanged({ $script:TabState[$script:CurTab].Date = $dtpDate.Value.Date; if ($script:CurTab -eq 1) { Save-DailyNomState } else { $txtMW.Text = "19.7" } }); $btnTab1.Add_Click({ Switch-Opt4Tab 0 }); $btnTab2.Add_Click({ Switch-Opt4Tab 1 }); $txtMW.Add_KeyPress({ if ($_.KeyChar -notmatch '[\d\.,\s\b\x03\x16\x18]') { $_.Handled = $true } })
$form.Add_KeyPress({ if (-not $txtMW.Focused -and $_.KeyChar -match '[\d\.,]') { $txtMW.Focus(); $txtMW.SelectAll(); [System.Windows.Forms.SendKeys]::Send([string]$_.KeyChar); $_.Handled = $true } })
$script:HoldDir = 0; $tmrHold = New-Object System.Windows.Forms.Timer; $tmrHold.Add_Tick({ $tmrHold.Interval = 65; Set-EndSlot ($trkEnd.Value + $script:HoldDir) })
$btnM5.Add_MouseDown({ if ($_.Button -eq 'Left') { $script:HoldDir = -1; Set-EndSlot ($trkEnd.Value - 1); $tmrHold.Interval = 350; $tmrHold.Start() } })
$btnP5.Add_MouseDown({ if ($_.Button -eq 'Left') { $script:HoldDir = 1; Set-EndSlot ($trkEnd.Value + 1); $tmrHold.Interval = 350; $tmrHold.Start() } })
$btnM5.Add_MouseUp({ $tmrHold.Stop() }); $btnP5.Add_MouseUp({ $tmrHold.Stop() }); $btn24.Add_Click({ Set-EndSlot 288 })
$btnAdd.Add_Click({ try {
  $st = $script:TabState[$script:CurTab]; [void](Parse-MWSequence $txtMW.Text)
  if ($script:JumpStartIdx -ge 0) {
    $js = $script:JumpStartIdx; $je = $trkEnd.Value; $script:JumpStartIdx = -1
    $snap = (Compute-PreviewSlots $false).Slots; $seq = Parse-MWSequence $txtMW.Text
    for ($i = $js; $i -lt $je; $i++) { $o = $i - $js; $snap[$i] = if ($o -lt $seq.Count) { $seq[$o] } else { $seq[-1] } }
    $oldMax = if ($st.Blocks.Count -gt 0) { ($st.Blocks | Measure-Object -Property EndIdx -Maximum).Maximum } else { 0 }
    $newEnd = [math]::Max($oldMax, $je); $st.Blocks.Clear()
    $runStart = 0; while ($runStart -lt $newEnd) {
      $val = $snap[$runStart]; $runEnd = $runStart + 1
      while ($runEnd -lt $newEnd -and $snap[$runEnd] -eq $val) { $runEnd++ }
      [void]$st.Blocks.Add([PSCustomObject]@{ StartIdx=$runStart; EndIdx=$runEnd; RawMW=[string]$val }); $runStart = $runEnd
    }
  } else { if ($st.LockedStart -ge 288) { return }; [void]$st.Blocks.Add([PSCustomObject]@{ StartIdx=$st.LockedStart; EndIdx=$trkEnd.Value; RawMW=$txtMW.Text.Trim() }) }
  Refresh-ScheduleUI; $txtMW.Focus(); $txtMW.SelectAll()
} catch { Set-Status $_.Exception.Message "120,35,35" "White" } })
$btnStepP.Add_Click({ try { if ($script:TabState[$script:CurTab].LockedStart -ge 288) { return }; [void](Parse-MWSequence $txtMW.Text); [void]$script:TabState[$script:CurTab].Blocks.Add([PSCustomObject]@{ StartIdx=$script:TabState[$script:CurTab].LockedStart; EndIdx=($script:TabState[$script:CurTab].LockedStart + 1); RawMW=$txtMW.Text.Trim() }); Refresh-ScheduleUI; $txtMW.Focus(); $txtMW.SelectAll() } catch { Set-Status $_.Exception.Message "120,35,35" "White" } })
$btnStepM.Add_Click({ if ($script:TabState[$script:CurTab].Blocks.Count -gt 0) { $script:TabState[$script:CurTab].Blocks.RemoveAt($script:TabState[$script:CurTab].Blocks.Count - 1); Refresh-ScheduleUI; $txtMW.Focus(); $txtMW.SelectAll() } })
$btnDel = New-Object System.Windows.Forms.Button -Property @{ Text="Undo"; Location="16,584"; Size="58,38"; BackColor="45,50,62"; FlatStyle="Flat" }
$btnClr = New-Object System.Windows.Forms.Button -Property @{ Text="Clear"; Location="78,584"; Size="54,38"; BackColor="45,50,62"; FlatStyle="Flat" }
$btnCal = New-Object System.Windows.Forms.Button -Property @{ Text="Calibrate"; Location="136,584"; Size="72,38"; BackColor="52,58,70"; FlatStyle="Flat" }
$btnUpl = New-Object System.Windows.Forms.Button -Property @{ Text="Upload File"; Location="212,584"; Size="92,38"; BackColor="0,122,204"; FlatStyle="Flat"; Font=New-Object System.Drawing.Font("Segoe UI",9,[System.Drawing.FontStyle]::Bold) }
$btnGo = New-Object System.Windows.Forms.Button -Property @{ Text="Export XML"; Location="308,584"; Size="92,38"; BackColor="0,150,90"; FlatStyle="Flat"; Font=New-Object System.Drawing.Font("Segoe UI",9,[System.Drawing.FontStyle]::Bold) }
$btnBack = New-Object System.Windows.Forms.Button -Property @{ Text=([char]0x2190+" Back"); Location="404,584"; Size="76,38"; BackColor="108,117,125"; FlatStyle="Flat"; Font=New-Object System.Drawing.Font("Segoe UI",9,[System.Drawing.FontStyle]::Bold) }
$btnBack.Add_Click({ $form.Close() }); $dgv.Add_KeyDown({ if ($_.Control -and $_.KeyCode -eq "V") { $_.Handled=$true; $_.SuppressKeyPress=$true; Invoke-PasteExcelGrid } }); $form.Add_KeyDown({ if ($_.KeyCode -eq "Escape") { $form.Close() } elseif ($_.Control -and $_.KeyCode -eq "V" -and ($dgv.Focused -or $script:JumpStartIdx -ge 0)) { $_.Handled=$true; $_.SuppressKeyPress=$true; Invoke-PasteExcelGrid } })
$btnDel.Add_Click({ if ($script:TabState[$script:CurTab].Blocks.Count -gt 0) { $script:TabState[$script:CurTab].Blocks.RemoveAt($script:TabState[$script:CurTab].Blocks.Count - 1); Refresh-ScheduleUI } })
$btnClr.Add_Click({ $script:TabState[$script:CurTab].Blocks.Clear(); Refresh-ScheduleUI })
$btnCal.Add_Click({ [void](Run-Calibration) })
$btnUpl.Add_Click({ try { if (-not (Get-SavedOffsets)) { [void](Show-Opt4Dlg "Calibration is required before uploading. Please click Calibrate once to save your Firefox button spots." "Calibration Required" $false "#F59E0B"); return }; if ((Get-FirefoxPopupHandle) -eq [IntPtr]::Zero) { [void](Show-Opt4Dlg 'Mozilla Firefox is not open. Please open Firefox on the NMMS page first.' 'Firefox Not Found' $false '#EF4444'); return }; $res = Export-LatestXmlFile; Start-AttachSequence -XmlPath $res.File.FullName } catch { Set-Status $_.Exception.Message "120,35,35" "White" } })
$btnGo.Add_Click({ try { $res = Export-LatestXmlFile; $txt = if ($res.Msg) { $res.Msg } else { "XML exported successfully!`r`nFolder: Generated XML`r`nFile: $($res.File.Name)" }; Show-XmlDone $txt; Set-Status "Exported to Generated XML\$($res.File.Name)" "18,75,45" "LightGreen" } catch { Set-Status $_.Exception.Message "120,35,35" "White" } })
$form.AcceptButton = $btnAdd; $form.Add_Shown({ $script:TabState[0].Date = (Get-Date).Date.AddDays(1); $txtMW.Focus(); $txtMW.SelectAll() })
$pnlCard = New-Object System.Windows.Forms.Panel -Property @{ Location="12,42"; Size="1224,586" }
$pnlCard.Add_Paint({ param($s,$e); $acc = if ($script:CurTab -eq 1) { $script:Th.Acc2 } else { $script:Th.Acc1 }; $act = if ($script:CurTab -eq 1) { $btnTab2 } else { $btnTab1 }
  $pn = New-Object Drawing.Pen([Drawing.ColorTranslator]::FromHtml($acc), 2); $e.Graphics.DrawRectangle($pn, 1, 1, $s.Width - 3, $s.Height - 3)
  $br = New-Object Drawing.SolidBrush([Drawing.ColorTranslator]::FromHtml($script:Th.Card)); $e.Graphics.FillRectangle($br, $act.Left - 11, 0, $act.Width - 2, 4); $pn.Dispose(); $br.Dispose() })
foreach ($tb in @($btnTab1,$btnTab2)) {
  $tb.FlatAppearance.BorderSize = 0; $tb.Cursor = "Hand"
  $tb.Add_Paint({ param($s,$e); $g=$e.Graphics; $g.SmoothingMode="AntiAlias"; $w=$s.Width; $h=$s.Height; $r=10; $act=($s.Tag -eq "ACT")
    $g.Clear($form.BackColor); $gp=New-Object Drawing.Drawing2D.GraphicsPath
    $gp.AddArc(0,0,$r,$r,180,90); $gp.AddArc($w-$r-1,0,$r,$r,270,90); $gp.AddLine($w-1,$h,0,$h); $gp.CloseFigure()
    $bg=New-Object Drawing.SolidBrush([Drawing.ColorTranslator]::FromHtml($(if($act){$script:Th.Card}else{$script:Th.Panel}))); $g.FillPath($bg,$gp)
    $pn=New-Object Drawing.Pen([Drawing.ColorTranslator]::FromHtml($(if($act){$s.AccessibleName}else{$script:Th.Border})),2)
    $g.DrawArc($pn,0,0,$r,$r,180,90); $g.DrawLine($pn,[int]($r/2),0,$w-[int]($r/2)-1,0); $g.DrawArc($pn,$w-$r-1,0,$r,$r,270,90); $g.DrawLine($pn,$w-1,[int]($r/2),$w-1,$h); $g.DrawLine($pn,0,[int]($r/2),0,$h)
    $tc=[Drawing.ColorTranslator]::FromHtml($(if($act){$s.AccessibleName}else{$script:Th.Sub}))
    [Windows.Forms.TextRenderer]::DrawText($g,$s.Text,$s.Font,[Drawing.Rectangle]::new(0,2,$w,$h-2),$tc,[Windows.Forms.TextFormatFlags]::HorizontalCenter -bor [Windows.Forms.TextFormatFlags]::VerticalCenter)
    $bg.Dispose(); $pn.Dispose(); $gp.Dispose() })
}
$form.Controls.AddRange(@($btnTab1,$btnTab2,$lblDate,$dtpDate,$lblStart,$lblEnd,$cmbEnd,$btnM5,$btnP5,$btnStepM,$btnStepP,$trkEnd,$btn24,$lblMW,$txtMW,$btnAdd,$lst,$lblCal,$lblGrid,$lblGridTip,$dgv,$btnDel,$btnClr,$btnCal,$btnUpl,$btnGo,$btnBack,$lblStatus,$pnlCard))
$pnlCard.SendToBack()
$script:ThemeBank = @{
  "Cyber Studio (Dark)"=@{Bg="#090D16";Card="#0F1623";Panel="#111827";Input="#162032";Border="#1E293B";Text="#F8FAFC";Sub="#94A3B8";Acc1="#2D89EF";Acc2="#00A36C";Acc3="#8E44AD";Glow="#38BDF8";IsLight=$false}
  "Executive Light (Clean)"=@{Bg="#F1F5F9";Card="#FFFFFF";Panel="#F8FAFC";Input="#E2E8F0";Border="#CBD5E1";Text="#0F172A";Sub="#475569";Acc1="#1D4ED8";Acc2="#047857";Acc3="#6D28D9";Glow="#2563EB";IsLight=$true}
  "URC Corporate Navy & Gold"=@{Bg="#071324";Card="#0D1F38";Panel="#102542";Input="#163259";Border="#23487A";Text="#F8FAFC";Sub="#93C5FD";Acc1="#0284C7";Acc2="#059669";Acc3="#D97706";Glow="#F59E0B";IsLight=$false}
  "Emerald Forest (Dark)"=@{Bg="#061410";Card="#0B211B";Panel="#0D261F";Input="#13362C";Border="#1E4D40";Text="#ECFDF5";Sub="#6EE7B7";Acc1="#059669";Acc2="#0D9488";Acc3="#D97706";Glow="#34D399";IsLight=$false}
  "Midnight Crimson (Dark)"=@{Bg="#12080C";Card="#1D0E14";Panel="#241119";Input="#331823";Border="#4C2233";Text="#FFF1F2";Sub="#FDA4AF";Acc1="#E11D48";Acc2="#0D9488";Acc3="#9333EA";Glow="#FB7185";IsLight=$false}
  "Arctic Nord (Slate)"=@{Bg="#1E222A";Card="#252A34";Panel="#2E3440";Input="#3B4252";Border="#4C566A";Text="#ECEFF4";Sub="#D8DEE9";Acc1="#5E81AC";Acc2="#A3BE8C";Acc3="#B48EAD";Glow="#88C0D0";IsLight=$false}
  "Solarized Amber (Dark)"=@{Bg="#002B36";Card="#073642";Panel="#094352";Input="#0D5263";Border="#18687D";Text="#FDF6E3";Sub="#93A1A1";Acc1="#268BD2";Acc2="#2AA198";Acc3="#B58900";Glow="#CB4B16";IsLight=$false}
  "Royal Obsidian & Cyan"=@{Bg="#0B0F19";Card="#13192B";Panel="#182038";Input="#202B4A";Border="#2E3D69";Text="#F8FAFC";Sub="#94A3B8";Acc1="#06B6D4";Acc2="#10B981";Acc3="#6366F1";Glow="#22D3EE";IsLight=$false}
}
$tn = (Get-ItemProperty "HKCU:\Software\URC-WESM-Suite-v44-test" -Name ThemeName -EA SilentlyContinue).ThemeName
$script:Th = if($tn -and $script:ThemeBank.Contains($tn)){$script:ThemeBank[$tn]}else{$script:ThemeBank["Cyber Studio (Dark)"]}
function Style-Opt4Btn($b,$hex){
  $b.BackColor=$hex; $b.ForeColor="#FFFFFF"; $b.FlatStyle="Flat"; $b.FlatAppearance.BorderSize=0; $b.Cursor="Hand"; $b.Tag=$false
  $b.Add_MouseEnter({$this.Tag=$true;$this.Invalidate()}); $b.Add_MouseLeave({$this.Tag=$false;$this.Invalidate()})
  $b.Add_Paint({param($s,$e);$g=$e.Graphics;$g.SmoothingMode="AntiAlias";$w=$s.Width;$h=$s.Height;$r=10;$g.Clear($(if($s.Parent){$s.Parent.BackColor}else{[Drawing.Color]::Black}))
    $gp=New-Object Drawing.Drawing2D.GraphicsPath;$gp.AddArc(0,0,$r,$r,180,90);$gp.AddArc($w-$r-1,0,$r,$r,270,90);$gp.AddArc($w-$r-1,$h-$r-1,$r,$r,0,90);$gp.AddArc(0,$h-$r-1,$r,$r,90,90);$gp.CloseFigure()
    $br=New-Object Drawing.Drawing2D.LinearGradientBrush([Drawing.Rectangle]::new(0,0,$w,$h),[Windows.Forms.ControlPaint]::Light($s.BackColor,0.18),[Windows.Forms.ControlPaint]::Dark($s.BackColor,0.18),90.0)
    $g.FillPath($br,$gp);$pen=New-Object Drawing.Pen($(if($s.Tag){[Drawing.Color]::FromArgb(56,189,248)}else{[Drawing.Color]::FromArgb(95,255,255,255)}),$(if($s.Tag){2}else{1}));$g.DrawPath($pen,$gp)
    $tc=if($s.BackColor.GetBrightness() -gt 0.65){[Drawing.Color]::FromArgb(15,23,42)}else{$s.ForeColor}
    [Windows.Forms.TextRenderer]::DrawText($g,$s.Text.Trim(),$s.Font,[Drawing.Rectangle]::new(2,0,$w-4,$h),$tc,[Windows.Forms.TextFormatFlags]::VerticalCenter -bor [Windows.Forms.TextFormatFlags]::HorizontalCenter)
    $br.Dispose();$pen.Dispose();$gp.Dispose()})
}
function Show-Opt4Dlg([string]$Msg, [string]$Title="Option 4 - Nomination Uploader", [bool]$Ask=$false, [string]$Acc="") {
  $t = $script:Th; $ac = if($Acc){$Acc}elseif($Ask){"#F59E0B"}else{$t.Acc1}; $script:o4Res = $false
  $d = New-Object Windows.Forms.Form -Property @{Text=$Title;ClientSize="430,195";StartPosition="CenterParent";FormBorderStyle="FixedDialog";MaximizeBox=$false;MinimizeBox=$false;TopMost=$true;BackColor=$t.Card;ForeColor=$t.Text;Font=New-Object Drawing.Font("Segoe UI",9.5);KeyPreview=$true}
  if($form.Icon){$d.Icon=$form.Icon}; $d.Add_KeyDown({if($_.KeyCode -eq "Escape"){$d.Close()}})
  $bar = New-Object Windows.Forms.Panel -Property @{Size="430,4";BackColor=$ac}; $d.Controls.Add($bar)
  $hd = New-Object Windows.Forms.Label -Property @{Text=$Title;Location="20,16";Size="390,24";ForeColor=$ac;Font=New-Object Drawing.Font("Segoe UI",10.5,[Drawing.FontStyle]::Bold)}; $d.Controls.Add($hd)
  $bd = New-Object Windows.Forms.Label -Property @{Text=$Msg;Location="20,46";Size="390,88";ForeColor=$t.Text}; $d.Controls.Add($bd)
  $b1 = New-Object Windows.Forms.Button -Property @{Text=$(if($Ask){"OK, Start"}else{"OK"});Location=$(if($Ask){"184,144"}else{"302,144"});Size="108,36"}; Style-Opt4Btn $b1 $(if($Ask){$t.Acc2}else{$ac}); $b1.Add_Click({$script:o4Res=$true;$d.Close()}); $d.Controls.Add($b1)
  if($Ask){$b2 = New-Object Windows.Forms.Button -Property @{Text="Cancel";Location="302,144";Size="108,36"}; Style-Opt4Btn $b2 $t.Border; $b2.Add_Click({$d.Close()}); $d.Controls.Add($b2)}
  [void]$d.ShowDialog($form); $d.Dispose(); return $script:o4Res
}
function Apply-Opt4Theme {
  $t=$script:Th; $form.BackColor=$t.Bg; $form.ForeColor=$t.Text; $ico=Join-Path $ScriptDir "gen.ico"; if(Test-Path $ico){$form.Icon=New-Object Drawing.Icon($ico)}
  foreach($l in @($lblDate,$lblMW)){$l.ForeColor=$t.Text}; $lblStart.ForeColor=$t.Glow; $lblEnd.ForeColor=$t.Acc2; $lblGrid.ForeColor=$t.Glow
  $cmbEnd.BackColor=$t.Input; $cmbEnd.ForeColor=$t.Text; $txtMW.BackColor=$t.Input; $txtMW.ForeColor=$t.Text; $lst.BackColor=$t.Panel; $lst.ForeColor=$t.Text
  $dgv.BackgroundColor=$t.Panel; $dgv.ColumnHeadersDefaultCellStyle.BackColor=$t.Card; $dgv.ColumnHeadersDefaultCellStyle.ForeColor=$t.Text
  $dgv.RowHeadersDefaultCellStyle.BackColor=$t.Card; $dgv.RowHeadersDefaultCellStyle.ForeColor=$t.Glow
  $lblStatus.BackColor=$t.Panel; $lblStatus.ForeColor=$(if($t.IsLight){$t.Acc1}else{$t.Glow})
  foreach($b in @($btnM5,$btnP5,$btn24,$btnDel,$btnClr,$btnCal,$btnBack)){Style-Opt4Btn $b $t.Border}
  foreach($b in @($btnAdd,$btnUpl)){Style-Opt4Btn $b $t.Acc1}; foreach($b in @($btnStepP,$btnGo)){Style-Opt4Btn $b $t.Acc2}; Style-Opt4Btn $btnStepM "#B91C1C"
}
Load-DailyNomState; Apply-Opt4Theme; Update-CalBadge; $script:TabState[0].Date = (Get-Date).Date.AddDays(1); Switch-Opt4Tab 1; [void]$form.ShowDialog()















