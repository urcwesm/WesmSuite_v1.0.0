const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');

const CAL_FILE_NAME = 'nmms_calibration_v44_test.json';
const REG_KEY_PATH = 'HKCU:\\Software\\URC-WESM-Suite-v44-test';
const MAX_MW = 19.7;

const WIN_INPUT_CS = `
using System;
using System.Runtime.InteropServices;
using System.Text;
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
    public static void ForceForeground(IntPtr h){
        if(IsIconic(h)){ ShowWindow(h,9); System.Threading.Thread.Sleep(250); }
        IntPtr fg=GetForegroundWindow();
        uint d,ft=GetWindowThreadProcessId(fg,out d),ct=GetCurrentThreadId();
        if(ft!=ct) AttachThreadInput(ct,ft,true);
        SetWindowPos(h,(IntPtr)(-1),0,0,0,0,3);
        SetForegroundWindow(h);
        BringWindowToTop(h);
        SetWindowPos(h,(IntPtr)(-2),0,0,0,0,3);
        if(ft!=ct) AttachThreadInput(ct,ft,false);
    }
    public static void Unpin(IntPtr h){ SetWindowPos(h,(IntPtr)(-2),0,0,0,0,3); }
    public static void LockedClick(IntPtr h,int x,int y){
        ForceForeground(h);
        POINT p; GetCursorPos(out p);
        RECT r=new RECT{Left=x,Top=y,Right=x+1,Bottom=y+1};
        ClipCursor(ref r);
        try{
            SetCursorPos(x,y); System.Threading.Thread.Sleep(50);
            mouse_event(2,0,0,0,UIntPtr.Zero); System.Threading.Thread.Sleep(40);
            mouse_event(4,0,0,0,UIntPtr.Zero); System.Threading.Thread.Sleep(40);
        } finally { ClipCursor(IntPtr.Zero); }
        SetCursorPos(p.X,p.Y);
    }
}
`;

function getCandidateDirs(app) {
  const dirs = [];
  if (app && typeof app.getPath === 'function') {
    try {
      dirs.push(app.getPath('userData'));
    } catch {
      // ignore
    }
  }
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    dirs.push(process.env.PORTABLE_EXECUTABLE_DIR);
  }
  if (app && typeof app.getPath === 'function') {
    try {
      dirs.push(path.dirname(app.getPath('exe')));
    } catch {
      // ignore
    }
  }
  return Array.from(new Set(dirs.filter(Boolean)));
}

function getPrimaryCalPath(app) {
  const baseDir =
    app && typeof app.getPath === 'function' ? app.getPath('userData') : os.tmpdir();
  return path.join(baseDir, CAL_FILE_NAME);
}

function readSavedCalibration(app) {
  const dirs = getCandidateDirs(app);
  for (const dir of dirs) {
    const filePath = path.join(dir, CAL_FILE_NAME);
    if (!fs.existsSync(filePath)) continue;
    try {
      const parsed = JSON.parse(fs.readFileSync(filePath, 'utf8'));
      if (
        parsed &&
        typeof parsed.IconOffX === 'number' &&
        typeof parsed.IconOffY === 'number'
      ) {
        return {
          IconOffX: Math.round(parsed.IconOffX),
          IconOffY: Math.round(parsed.IconOffY),
          BrowseOffX: Number.isFinite(Number(parsed.BrowseOffX))
            ? Math.round(Number(parsed.BrowseOffX))
            : 0,
          BrowseOffY: Number.isFinite(Number(parsed.BrowseOffY))
            ? Math.round(Number(parsed.BrowseOffY))
            : 0,
          CenterOffX: Number.isFinite(Number(parsed.CenterOffX))
            ? Math.round(Number(parsed.CenterOffX))
            : -78,
          CenterOffY: Number.isFinite(Number(parsed.CenterOffY))
            ? Math.round(Number(parsed.CenterOffY))
            : 23,
          HasCenter: parsed.CenterOffX !== undefined && parsed.CenterOffX !== null,
          filePath,
        };
      }
    } catch {
      // continue scanning candidates
    }
  }
  return null;
}

function saveCalibration(app, calObj) {
  const clean = {
    IconOffX: Math.round(Number(calObj.IconOffX) || 0),
    IconOffY: Math.round(Number(calObj.IconOffY) || 0),
    BrowseOffX: Math.round(Number(calObj.BrowseOffX) || 0),
    BrowseOffY: Math.round(Number(calObj.BrowseOffY) || 0),
    CenterOffX: Number.isFinite(Number(calObj.CenterOffX))
      ? Math.round(Number(calObj.CenterOffX))
      : -78,
    CenterOffY: Number.isFinite(Number(calObj.CenterOffY))
      ? Math.round(Number(calObj.CenterOffY))
      : 23,
  };
  const primaryPath = getPrimaryCalPath(app);
  fs.mkdirSync(path.dirname(primaryPath), { recursive: true });
  fs.writeFileSync(primaryPath, JSON.stringify(clean, null, 2), 'utf8');

  // Mirror alongside the executable when writable so legacy scripts can share offsets
  for (const dir of getCandidateDirs(app)) {
    const target = path.join(dir, CAL_FILE_NAME);
    if (path.resolve(target) === path.resolve(primaryPath)) continue;
    try {
      fs.writeFileSync(target, JSON.stringify(clean, null, 2), 'utf8');
    } catch {
      // non-writable install dir is fine
    }
  }

  return { ...clean, HasCenter: true, filePath: primaryPath };
}

function findLocalOption4Template(app) {
  const searchDirs = [];
  if (process.env.PORTABLE_EXECUTABLE_DIR) {
    searchDirs.push(process.env.PORTABLE_EXECUTABLE_DIR);
  }
  if (app && typeof app.getPath === 'function') {
    try {
      searchDirs.push(path.dirname(app.getPath('exe')));
    } catch {
      // ignore
    }
  }
  for (const dir of Array.from(new Set(searchDirs.filter(Boolean)))) {
    if (!fs.existsSync(dir)) continue;
    try {
      const entries = fs.readdirSync(dir, { withFileTypes: true });
      const match = entries.find(
        (e) =>
          e.isFile() &&
          /\.xlsm$/i.test(e.name) &&
          !/^preview_/i.test(e.name) &&
          !/^wesm_template\.xlsm$/i.test(e.name)
      );
      if (match) {
        return path.join(dir, match.name);
      }
    } catch {
      // ignore unreadable dirs
    }
  }
  return null;
}

function runPowerShellScript(scriptText, envExtras = {}, timeoutMs = 120000) {
  return new Promise((resolve, reject) => {
    const tmpFile = path.join(
      os.tmpdir(),
      `urc-opt4-${Date.now()}-${Math.random().toString(36).slice(2)}.ps1`
    );
    fs.writeFileSync(tmpFile, `\uFEFF${scriptText}`, 'utf8');

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-STA', '-File', tmpFile],
      {
        windowsHide: true,
        env: { ...process.env, ...envExtras },
      }
    );

    let stdout = '';
    let stderr = '';
    let settled = false;

    const timer = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill();
      } catch {
        // ignore
      }
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // ignore
      }
      reject(new Error('Operation timed out while waiting for Windows/Excel.'));
    }, timeoutMs);

    child.stdout.on('data', (chunk) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', (err) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // ignore
      }
      reject(err);
    });
    child.on('close', () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        fs.unlinkSync(tmpFile);
      } catch {
        // ignore
      }
      const lines = stdout
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean);
      const lastJson = [...lines].reverse().find((l) => l.startsWith('{') && l.endsWith('}'));
      if (lastJson) {
        try {
          resolve(JSON.parse(lastJson));
          return;
        } catch {
          // fall through
        }
      }
      resolve({
        ok: false,
        error: stderr.trim() || stdout.trim() || 'PowerShell script returned no JSON response.',
      });
    });
  });
}

function normalizeSlots(gridOrSlots) {
  const flat = [];
  if (Array.isArray(gridOrSlots)) {
    if (gridOrSlots.length === 24 && Array.isArray(gridOrSlots[0])) {
      for (let r = 0; r < 24; r++) {
        for (let m = 0; m < 12; m++) {
          flat.push(Number(gridOrSlots[r]?.[m]));
        }
      }
    } else {
      for (let i = 0; i < gridOrSlots.length; i++) {
        flat.push(Number(gridOrSlots[i]));
      }
    }
  }
  if (flat.length !== 288) {
    throw new Error(`Expected 288 5-minute intervals, received ${flat.length}.`);
  }
  return flat.map((v, idx) => {
    if (!Number.isFinite(v) || v < 0 || v > MAX_MW) {
      throw new Error(`Interval ${idx + 1} value (${v}) is outside 0 to ${MAX_MW} MW.`);
    }
    return Math.round(v * 10000) / 10000;
  });
}

async function getOption4Status(app) {
  const isWindows = process.platform === 'win32';
  const calibration = readSavedCalibration(app);
  const localTpl = isWindows ? findLocalOption4Template(app) : null;

  if (!isWindows) {
    return {
      ok: true,
      isWindows: false,
      calibration,
      templateAvailable: false,
      templateSource: 'none',
      firefoxOpen: false,
    };
  }

  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -TypeDefinition @'
${WIN_INPUT_CS}
'@
$ffPids = @(Get-Process -Name 'firefox' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
$ffOpen = $false
if ($ffPids.Count -gt 0) {
    $script:foundMpi = $false
    $cb = [WinInput+EnumWindowsProc]{
        param([IntPtr]$h,[IntPtr]$l)
        if (-not [WinInput]::IsWindowVisible($h)) { return $true }
        [uint32]$p = 0; [WinInput]::GetWindowThreadProcessId($h,[ref]$p) | Out-Null
        if ($ffPids -contains [int]$p) {
            $sb = New-Object System.Text.StringBuilder 256
            [WinInput]::GetWindowText($h,$sb,256) | Out-Null
            if ($sb.ToString() -match 'Working\\s*-\\s*MPI\\s*-') { $script:foundMpi = $true; return $false }
        }
        return $true
    }
    [WinInput]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
    $ffOpen = [bool]$script:foundMpi
}
$hasReg = $false
try {
    $raw = (Get-ItemProperty "${REG_KEY_PATH}" -Name "Option4TemplateRaw" -ErrorAction SilentlyContinue).Option4TemplateRaw
    $hasReg = (-not [string]::IsNullOrWhiteSpace($raw))
} catch {}
@{ ok=$true; firefoxOpen=$ffOpen; hasRegistryTemplate=$hasReg } | ConvertTo-Json -Compress
`;

  try {
    const res = await runPowerShellScript(psScript, {}, 15000);
    const hasReg = Boolean(res?.hasRegistryTemplate);
    return {
      ok: true,
      isWindows: true,
      calibration,
      templateAvailable: Boolean(localTpl || hasReg),
      templateSource: localTpl ? 'file' : hasReg ? 'registry' : 'none',
      firefoxOpen: Boolean(res?.firefoxOpen),
    };
  } catch (err) {
    return {
      ok: false,
      isWindows: true,
      calibration,
      templateAvailable: Boolean(localTpl),
      templateSource: localTpl ? 'file' : 'none',
      firefoxOpen: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

async function checkOption4Ready(app) {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      code: 'WINDOWS_ONLY',
      title: 'Windows Desktop App Required',
      message: 'Firefox MPI attachment only runs inside the Windows Desktop (.exe) app.',
    };
  }

  const calibration = readSavedCalibration(app);
  if (!calibration) {
    return {
      ok: false,
      code: 'CALIBRATION_REQUIRED',
      title: 'Calibration Required',
      message:
        'Calibration is required before uploading. Please click Calibrate once to save your Firefox button spots.',
    };
  }

  const status = await getOption4Status(app);
  if (!status.firefoxOpen) {
    return {
      ok: false,
      code: 'FIREFOX_NOT_OPEN',
      title: 'Working - MPI - Window Not Found',
      message:
        'No open Firefox window with Working - MPI - in the title was found. Please open it in Firefox first.',
    };
  }

  if (!status.templateAvailable) {
    return {
      ok: false,
      code: 'TEMPLATE_MISSING',
      title: 'Option 4 Template Not Found',
      message:
        'Option4TemplateRaw was not found in Windows Registry (HKCU:\\Software\\URC-WESM-Suite-v44-test). Run your previous PS1 suite once on this PC so the template is registered, or place the Option 4 .xlsm beside the app.',
    };
  }

  return { ok: true, calibration };
}

async function runOption4Calibration(app) {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      code: 'WINDOWS_ONLY',
      title: 'Windows Desktop App Required',
      message: '1-Click Firefox calibration only runs inside the Windows Desktop (.exe) app.',
    };
  }

  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Windows.Forms, System.Drawing
[System.Windows.Forms.Application]::EnableVisualStyles()
Add-Type -TypeDefinition @'
${WIN_INPUT_CS}
'@

function Get-FirefoxPopupHandle {
    $ffPids = @(Get-Process -Name 'firefox' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
    if (-not $ffPids) { return [IntPtr]::Zero }
    $script:foundHwnd = [IntPtr]::Zero
    $cb = [WinInput+EnumWindowsProc]{
        param([IntPtr]$h,[IntPtr]$l)
        if (-not [WinInput]::IsWindowVisible($h)) { return $true }
        [uint32]$p = 0; [WinInput]::GetWindowThreadProcessId($h,[ref]$p) | Out-Null
        if ($ffPids -contains [int]$p) {
            $sb = New-Object System.Text.StringBuilder 256
            [WinInput]::GetWindowText($h,$sb,256) | Out-Null
            if ($sb.ToString() -match 'Working\\s*-\\s*MPI\\s*-') { $script:foundHwnd = $h; return $false }
        }
        return $true
    }
    [WinInput]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
    return $script:foundHwnd
}

function Wait-ActualMouseClick {
    while (([WinInput]::GetAsyncKeyState(0x01) -band 0x8000) -ne 0) { Start-Sleep -Milliseconds 25 }
    while (([WinInput]::GetAsyncKeyState(0x01) -band 0x8000) -eq 0) { Start-Sleep -Milliseconds 25 }
    $pt = New-Object WinInput+POINT
    [WinInput]::GetCursorPos([ref]$pt) | Out-Null
    while (([WinInput]::GetAsyncKeyState(0x01) -band 0x8000) -ne 0) { Start-Sleep -Milliseconds 25 }
    return $pt
}

$hwnd = Get-FirefoxPopupHandle
if ($hwnd -eq [IntPtr]::Zero) {
    @{ ok=$false; code='FIREFOX_NOT_OPEN'; title='Working - MPI - Window Not Found'; message='No open Firefox window with Working - MPI - in the title was found. Please open it in Firefox first.' } | ConvertTo-Json -Compress
    exit 0
}

[WinInput]::ForceForeground($hwnd)
Start-Sleep -Milliseconds 250

$dr = [System.Windows.Forms.MessageBox]::Show(
    "Click OK, then silently CLICK once on:\`r\`n'Upload Bid' icon in Working - MPI - (Firefox)\`r\`n\`r\`n(The Browse button is locked automatically!)",
    "Silent 1-Click Calibration",
    [System.Windows.Forms.MessageBoxButtons]::OKCancel,
    [System.Windows.Forms.MessageBoxIcon]::Information,
    [System.Windows.Forms.MessageBoxDefaultButton]::Button1,
    [System.Windows.Forms.MessageBoxOptions]::DefaultDesktopOnly
)
if ($dr -ne [System.Windows.Forms.DialogResult]::OK) {
    @{ ok=$false; cancelled=$true; message='Calibration canceled.' } | ConvertTo-Json -Compress
    exit 0
}

[WinInput]::ForceForeground($hwnd)
Start-Sleep -Milliseconds 120
$pt1 = Wait-ActualMouseClick
$rect = New-Object WinInput+RECT
[WinInput]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
@{
    ok = $true
    IconOffX = ($pt1.X - $rect.Left)
    IconOffY = ($pt1.Y - $rect.Top)
    BrowseOffX = 0
    BrowseOffY = 0
    CenterOffX = -78
    CenterOffY = 23
} | ConvertTo-Json -Compress
`;

  const res = await runPowerShellScript(psScript, {}, 120000);
  if (!res?.ok) {
    return res;
  }
  const saved = saveCalibration(app, res);
  return {
    ok: true,
    calibration: saved,
    message: 'Silent 1-click calibration saved! Ready to upload.',
  };
}

async function exportOption4Xml(app, payload) {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      code: 'WINDOWS_ONLY',
      title: 'Windows Desktop App Required',
      message:
        'Export XML runs the embedded Excel macro (Option4TemplateRaw) and requires the Windows Desktop (.exe) app.',
    };
  }

  let targetDate;
  let slots;
  try {
    targetDate = String(payload?.targetDate || '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(targetDate)) {
      throw new Error('Invalid forecast date. Expected YYYY-MM-DD.');
    }
    slots = normalizeSlots(payload?.grid || payload?.slots);
  } catch (err) {
    return {
      ok: false,
      code: 'INVALID_INPUT',
      title: 'Invalid Forecast Data',
      message: err instanceof Error ? err.message : String(err),
    };
  }

  const stageDir = fs.mkdtempSync(path.join(os.tmpdir(), 'urc-opt4-xml-'));
  const inputJsonPath = path.join(stageDir, '_input.json');
  const localTpl = findLocalOption4Template(app);
  let stagedTplPath = '';

  if (localTpl) {
    stagedTplPath = path.join(stageDir, path.basename(localTpl));
    fs.copyFileSync(localTpl, stagedTplPath);
  }

  fs.writeFileSync(
    inputJsonPath,
    JSON.stringify({ targetDate, slots, localTemplate: stagedTplPath }),
    'utf8'
  );

  const psScript = `
$ErrorActionPreference = 'Stop'
$stageDir = $env:URC_OPT4_STAGEDIR
$inputPath = $env:URC_OPT4_INPUT
$payload = Get-Content -Path $inputPath -Raw | ConvertFrom-Json
$targetDate = [datetime]::ParseExact([string]$payload.targetDate, 'yyyy-MM-dd', [Globalization.CultureInfo]::InvariantCulture)
$slots = @($payload.slots)

$tplPath = [string]$payload.localTemplate
if ([string]::IsNullOrWhiteSpace($tplPath) -or -not (Test-Path $tplPath)) {
    $raw = (Get-ItemProperty "${REG_KEY_PATH}" -Name "Option4TemplateRaw" -ErrorAction SilentlyContinue).Option4TemplateRaw
    if ([string]::IsNullOrWhiteSpace($raw)) {
        @{ ok=$false; code='TEMPLATE_MISSING'; title='Option 4 Template Not Found'; message='Option4TemplateRaw not found in Windows Registry (HKCU:\\Software\\URC-WESM-Suite-v44-test). Open your previous PS1 suite once on this PC or place the Option 4 .xlsm beside the app.' } | ConvertTo-Json -Compress
        exit 0
    }
    $tplPath = Join-Path $stageDir ("opt4_" + [guid]::NewGuid().ToString("N") + ".xlsm")
    [IO.File]::WriteAllBytes($tplPath, [Convert]::FromBase64String($raw))
}

$xl = $null
$wb = $null
$job = $null
$doneFlag = Join-Path $stageDir "_macro_done.flag"
try {
    function Invoke-ComRetry {
        param([scriptblock]$Action, [int]$Attempts = 12, [int]$DelayMs = 350)
        for ($i = 1; $i -le $Attempts; $i++) {
            try {
                return & $Action
            } catch {
                $hr = 0
                try { $hr = $_.Exception.HResult } catch {}
                if ($_.Exception.InnerException) {
                    try { $hr = $_.Exception.InnerException.HResult } catch {}
                }
                $isBusy = ($hr -eq -2147418111) -or ($hr -eq -2147417846) -or ($_.Exception.Message -match 'Call was rejected by callee|server.*busy|retry later')
                if ($isBusy -and $i -lt $Attempts) {
                    Start-Sleep -Milliseconds $DelayMs
                    continue
                }
                throw
            }
        }
    }

    $xl = New-Object -ComObject Excel.Application
    $xl.Visible = $false
    $xl.DisplayAlerts = $false
    $xl.Interactive = $false
    $xl.DisplayStatusBar = $false

    $job = Start-Job -ArgumentList $doneFlag {
        param($flagPath)
        Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
        Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class W { [DllImport("user32.dll")] public static extern IntPtr FindWindow(string c, string t); [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr d, int id); [DllImport("user32.dll")] public static extern IntPtr PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l); }'
        $messages = New-Object System.Collections.Generic.List[string]
        for ($i = 0; $i -lt 400; $i++) {
            if (Test-Path $flagPath) { break }
            $h = [W]::FindWindow("#32770", "Microsoft Excel")
            if ($h -ne [IntPtr]::Zero) {
                try {
                    $el = [System.Windows.Automation.AutomationElement]::FromHandle($h)
                    $txts = $el.FindAll([System.Windows.Automation.TreeScope]::Children, [System.Windows.Automation.Condition]::TrueCondition) |
                        ForEach-Object { $_.Current.Name } |
                        Where-Object { $_ -and $_ -ne "OK" -and $_ -ne "Cancel" }
                    if ($txts) { [void]$messages.Add(($txts -join " ")) }
                } catch {}
                $okBtn = [W]::GetDlgItem($h, 1)
                if ($okBtn -ne [IntPtr]::Zero) {
                    [W]::PostMessage($h, 0x0111, [IntPtr]1, $okBtn) | Out-Null
                } else {
                    [W]::PostMessage($h, 0x0111, [IntPtr]2, [IntPtr]::Zero) | Out-Null
                }
                Start-Sleep -Milliseconds 300
                continue
            }
            Start-Sleep -Milliseconds 150
        }
        if ($messages.Count -gt 0) { $messages -join " | " }
    }

    Invoke-ComRetry { $xl.DefaultFilePath = $stageDir } | Out-Null
    [System.IO.Directory]::SetCurrentDirectory($stageDir)
    $wb = Invoke-ComRetry { $xl.Workbooks.Open($tplPath) }
    Invoke-ComRetry { $wb.Sheets.Item("Sheet1").Range("C4").Value2 = [double]$targetDate.Date.ToOADate() } | Out-Null

    $nom = Invoke-ComRetry { $wb.Sheets.Item("Nom Forecast") }
    for ($r = 0; $r -lt 24; $r++) {
        for ($m = 0; $m -lt 12; $m++) {
            $val = [double]$slots[($r * 12) + $m]
            Invoke-ComRetry { $nom.Cells.Item(12 + $r, 2 + $m).Value2 = $val } | Out-Null
        }
    }

    $macro = $null
    try {
        foreach ($b in $nom.Buttons()) {
            if ($b.Caption -match "XML" -or $b.OnAction) {
                $macro = $b.OnAction
                if ($b.Caption -match "XML") { break }
            }
        }
    } catch {}
    if (-not $macro) {
        foreach ($shp in $nom.Shapes) {
            try {
                if ($shp.OnAction) {
                    $macro = $shp.OnAction
                    if ($shp.AlternativeText -match "XML" -or $shp.Name -match "XML") { break }
                }
            } catch {}
        }
    }
    if (-not $macro) {
        try {
            foreach ($ole in $nom.OLEObjects()) {
                if ($ole.Object.Caption -match "XML") {
                    $macro = "$($nom.CodeName).$($ole.Name)_Click"
                    break
                }
            }
        } catch {}
    }
    if (-not $macro) {
        throw "Could not find the Export XML button macro on Nom Forecast."
    }

    Invoke-ComRetry { $xl.Run($macro) } | Out-Null
    try { [IO.File]::WriteAllText($doneFlag, "done") } catch {}
    $cap = Receive-Job $job -Wait -AutoRemoveJob -ErrorAction SilentlyContinue
    $msg = ($cap | Select-Object -First 1)
    if ($wb) { $wb.Close($false); $wb = $null }

    $rawXml = Get-ChildItem -Path $stageDir -Filter "*.xml" -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $rawXml) {
        throw "XML export finished, but no .xml file was created."
    }

    @{
        ok = $true
        fileName = $rawXml.Name
        filePath = $rawXml.FullName
        message = [string]$msg
    } | ConvertTo-Json -Compress
} catch {
    @{
        ok = $false
        code = 'EXPORT_FAILED'
        title = 'XML Export Failed'
        message = $_.Exception.Message
    } | ConvertTo-Json -Compress
} finally {
    try { [IO.File]::WriteAllText($doneFlag, "done") } catch {}
    if ($job) {
        try { Stop-Job $job -ErrorAction SilentlyContinue; Remove-Job $job -Force -ErrorAction SilentlyContinue } catch {}
    }
    if ($wb) {
        try { $wb.Close($false) } catch {}
    }
    if ($xl) {
        try { $xl.Quit() } catch {}
        try { [System.Runtime.InteropServices.Marshal]::ReleaseComObject($xl) | Out-Null } catch {}
    }
}
`;

  try {
    const res = await runPowerShellScript(
      psScript,
      {
        URC_OPT4_STAGEDIR: stageDir,
        URC_OPT4_INPUT: inputJsonPath,
      },
      120000
    );
    if (!res?.ok) {
      return res;
    }
    const xmlPath = res.filePath;
    if (!xmlPath || !fs.existsSync(xmlPath)) {
      return {
        ok: false,
        code: 'EXPORT_FAILED',
        title: 'XML Export Failed',
        message: 'XML export finished, but the generated file could not be read.',
      };
    }
    const xmlBuf = fs.readFileSync(xmlPath);
    return {
      ok: true,
      fileName: res.fileName || path.basename(xmlPath),
      base64: xmlBuf.toString('base64'),
      xmlText: xmlBuf.toString('utf8'),
      message: res.message || '',
    };
  } finally {
    try {
      fs.rmSync(stageDir, { recursive: true, force: true });
    } catch {
      // ignore temp cleanup failure
    }
  }
}

async function attachOption4Xml(app, payload) {
  if (process.platform !== 'win32') {
    return {
      ok: false,
      code: 'WINDOWS_ONLY',
      title: 'Windows Desktop App Required',
      message: 'Firefox MPI attachment only runs inside the Windows Desktop (.exe) app.',
    };
  }

  const xmlPath = typeof payload?.xmlPath === 'string' ? payload.xmlPath.trim() : '';
  if (!xmlPath || !fs.existsSync(xmlPath)) {
    return {
      ok: false,
      code: 'FILE_MISSING',
      title: 'XML File Missing',
      message: 'Could not find the exported XML file on disk to attach in Firefox.',
    };
  }

  const calibration = readSavedCalibration(app);
  if (!calibration) {
    return {
      ok: false,
      code: 'CALIBRATION_REQUIRED',
      title: 'Calibration Required',
      message:
        'Calibration is required before uploading. Please click Calibrate once to save your Firefox button spots.',
    };
  }

  const psScript = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes -ErrorAction SilentlyContinue
Add-Type -TypeDefinition @'
${WIN_INPUT_CS}
'@

function Get-FirefoxPopupHandle {
    $ffPids = @(Get-Process -Name 'firefox' -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Id)
    if (-not $ffPids) { return [IntPtr]::Zero }
    $script:foundHwnd = [IntPtr]::Zero
    $cb = [WinInput+EnumWindowsProc]{
        param([IntPtr]$h,[IntPtr]$l)
        if (-not [WinInput]::IsWindowVisible($h)) { return $true }
        [uint32]$p = 0; [WinInput]::GetWindowThreadProcessId($h,[ref]$p) | Out-Null
        if ($ffPids -contains [int]$p) {
            $sb = New-Object System.Text.StringBuilder 256
            [WinInput]::GetWindowText($h,$sb,256) | Out-Null
            if ($sb.ToString() -match 'Working\\s*-\\s*MPI\\s*-') { $script:foundHwnd = $h; return $false }
        }
        return $true
    }
    [WinInput]::EnumWindows($cb, [IntPtr]::Zero) | Out-Null
    return $script:foundHwnd
}

function Get-LiveBtnCenter([IntPtr]$hwnd, [string]$pattern, $winRect) {
    try {
        $root = [Windows.Automation.AutomationElement]::FromHandle($hwnd)
        $all = $root.FindAll([Windows.Automation.TreeScope]::Descendants, [Windows.Automation.Condition]::TrueCondition)
        foreach ($el in $all) {
            $nm = [string]$el.Current.Name
            $ct = [string]$el.Current.ControlType.ProgrammaticName
            if ($nm -match $pattern -and $ct -match 'Button|Group|Text|Hyperlink|Custom|Edit') {
                $r = $el.Current.BoundingRectangle
                if (-not [double]::IsInfinity($r.Left) -and $r.Width -gt 4 -and $r.Height -gt 4) {
                    $cx = [int]($r.Left + $r.Width / 2)
                    $cy = [int]($r.Top + $r.Height / 2)
                    if ($cx -ge $winRect.Left -and $cx -le $winRect.Right -and $cy -ge $winRect.Top -and $cy -le $winRect.Bottom) {
                        return @{ X = $cx; Y = $cy }
                    }
                }
            }
        }
    } catch {}
    return $null
}

function Submit-FileDialogSilent([string]$FilePath) {
    $script:dlgHwnd = [IntPtr]::Zero
    [WinInput]::EnumWindows([WinInput+EnumWindowsProc]{
        param($h,$l)
        if (-not [WinInput]::IsWindowVisible($h)) { return $true }
        $c = New-Object System.Text.StringBuilder 64
        [WinInput]::GetClassName($h,$c,64) | Out-Null
        if ($c.ToString() -eq '#32770') { $script:dlgHwnd = $h; return $false }
        return $true
    }, [IntPtr]::Zero) | Out-Null
    if ($script:dlgHwnd -eq [IntPtr]::Zero) { return $false }

    $script:comboHwnd = [IntPtr]::Zero
    [WinInput]::EnumChildWindows($script:dlgHwnd, [WinInput+EnumWindowsProc]{
        param($ch,$l)
        $c = New-Object System.Text.StringBuilder 64
        [WinInput]::GetClassName($ch,$c,64) | Out-Null
        if ($c.ToString() -eq 'ComboBoxEx32') { $script:comboHwnd = $ch; return $false }
        return $true
    }, [IntPtr]::Zero) | Out-Null
    if ($script:comboHwnd -eq [IntPtr]::Zero) { return $false }

    $script:editHwnd = [IntPtr]::Zero
    [WinInput]::EnumChildWindows($script:comboHwnd, [WinInput+EnumWindowsProc]{
        param($ch,$l)
        $c = New-Object System.Text.StringBuilder 64
        [WinInput]::GetClassName($ch,$c,64) | Out-Null
        if ($c.ToString() -eq 'Edit') { $script:editHwnd = $ch; return $false }
        return $true
    }, [IntPtr]::Zero) | Out-Null
    if ($script:editHwnd -eq [IntPtr]::Zero) { return $false }

    Start-Sleep -Milliseconds 220
    [WinInput]::SendMessage($script:editHwnd, 0x000C, [IntPtr]::Zero, $FilePath) | Out-Null
    [WinInput]::PostMessage($script:dlgHwnd, 0x0111, [IntPtr]((0x0300 -shl 16) -bor 1148), $script:comboHwnd) | Out-Null
    Start-Sleep -Milliseconds 150
    $openBtn = [WinInput]::GetDlgItem($script:dlgHwnd, 1)
    if ($openBtn -ne [IntPtr]::Zero) {
        [WinInput]::PostMessage($openBtn, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero) | Out-Null
    }
    Start-Sleep -Milliseconds 250
    return (-not [WinInput]::IsWindowVisible($script:dlgHwnd))
}

$xmlPath = $env:URC_OPT4_XMLPATH
$iconOffX = [int]$env:URC_OPT4_ICON_X
$iconOffY = [int]$env:URC_OPT4_ICON_Y
$browseOffX = [int]$env:URC_OPT4_BROWSE_X
$browseOffY = [int]$env:URC_OPT4_BROWSE_Y
$centerOffX = [int]$env:URC_OPT4_CENTER_X
$centerOffY = [int]$env:URC_OPT4_CENTER_Y
$hasCenter = ($env:URC_OPT4_HAS_CENTER -eq '1')

$hwnd = Get-FirefoxPopupHandle
if ($hwnd -eq [IntPtr]::Zero) {
    @{ ok=$false; code='FIREFOX_NOT_OPEN'; title='Working - MPI - Window Not Found'; message='No open Firefox window with Working - MPI - in the title was found. Please open it in Firefox first.' } | ConvertTo-Json -Compress
    exit 0
}

try {
    [WinInput]::ForceForeground($hwnd)
    Start-Sleep -Milliseconds 600
    $rect = New-Object WinInput+RECT
    [WinInput]::GetWindowRect($hwnd, [ref]$rect) | Out-Null

    $liveU = Get-LiveBtnCenter $hwnd '^Upload\\s*Bid$' $rect
    $ux = if ($liveU) { $liveU.X } else { $rect.Left + $iconOffX }
    $uy = if ($liveU) { $liveU.Y } else { $rect.Top + $iconOffY }
    [WinInput]::LockedClick($hwnd, $ux, $uy)
    Start-Sleep -Milliseconds 1700

    $ok = $false
    for ($a = 1; $a -le 3; $a++) {
        [WinInput]::GetWindowRect($hwnd, [ref]$rect) | Out-Null
        $liveB = Get-LiveBtnCenter $hwnd 'Browse|Choose\\s*File' $rect
        $curMidX = [int](($rect.Left + $rect.Right) / 2)
        $curMidY = [int](($rect.Top + $rect.Bottom) / 2)
        $bx = if ($liveB) { $liveB.X } elseif ($hasCenter) { $curMidX + $centerOffX } else { $rect.Left + $browseOffX }
        $by = if ($liveB) { $liveB.Y } elseif ($hasCenter) { $curMidY + $centerOffY } else { $rect.Top + $browseOffY }
        [WinInput]::LockedClick($hwnd, $bx, $by)
        for ($i = 0; $i -lt 18; $i++) {
            Start-Sleep -Milliseconds 100
            if (Submit-FileDialogSilent -FilePath $xmlPath) {
                $ok = $true
                break
            }
        }
        if ($ok) { break }
    }

    if ($ok) {
        $leaf = Split-Path $xmlPath -Leaf
        @{ ok=$true; attached=$true; message="Attached $leaf in Firefox! Stopped safely before Upload." } | ConvertTo-Json -Compress
    } else {
        @{ ok=$false; code='DIALOG_FAILED'; title='File Dialog Did Not Finish'; message='File dialog did not finish - click Calibrate to update spots.' } | ConvertTo-Json -Compress
    }
} finally {
    [WinInput]::Unpin($hwnd)
}
`;

  return runPowerShellScript(
    psScript,
    {
      URC_OPT4_XMLPATH: xmlPath,
      URC_OPT4_ICON_X: String(calibration.IconOffX),
      URC_OPT4_ICON_Y: String(calibration.IconOffY),
      URC_OPT4_BROWSE_X: String(calibration.BrowseOffX),
      URC_OPT4_BROWSE_Y: String(calibration.BrowseOffY),
      URC_OPT4_CENTER_X: String(calibration.CenterOffX),
      URC_OPT4_CENTER_Y: String(calibration.CenterOffY),
      URC_OPT4_HAS_CENTER: calibration.HasCenter ? '1' : '0',
    },
    60000
  );
}

module.exports = {
  getOption4Status,
  checkOption4Ready,
  runOption4Calibration,
  exportOption4Xml,
  attachOption4Xml,
};
