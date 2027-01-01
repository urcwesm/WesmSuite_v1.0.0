import express from 'express';
import type { Request, Response } from 'express';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import nodeFs from 'node:fs';
import fs from 'node:fs/promises';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import JSZip from 'jszip';

const MPI_BRIDGE_PORT = 47821;

try {
  if (process.stdout) process.stdout.on('error', () => {});
  if (process.stderr) process.stderr.on('error', () => {});
} catch {}

const safeLog = (...args: any[]) => {
  try {
    console.log(...args);
  } catch {}
};

const safeError = (...args: any[]) => {
  try {
    console.error(...args);
  } catch {}
};

const execFileAsync = promisify(execFile);

let cachedLoCmd: string | null | undefined;

async function resolveLibreOfficeCommand(): Promise<string | null> {
  if (cachedLoCmd !== undefined) return cachedLoCmd;

  if (process.platform === 'win32') {
    const candidates = [
      'C:\\Program Files\\LibreOffice\\program\\soffice.exe',
      'C:\\Program Files (x86)\\LibreOffice\\program\\soffice.exe',
    ];
    for (const c of candidates) {
      if (nodeFs.existsSync(c)) {
        cachedLoCmd = c;
        return c;
      }
    }
    try {
      const { stdout } = await execFileAsync('where', ['soffice'], {
        timeout: 4000,
        windowsHide: true,
      });
      const firstLine = stdout.split(/\r?\n/).map((s) => s.trim()).find(Boolean);
      if (firstLine && nodeFs.existsSync(firstLine)) {
        cachedLoCmd = firstLine;
        return firstLine;
      }
    } catch {
      // soffice not in PATH
    }
    cachedLoCmd = null;
    return null;
  }

  try {
    await execFileAsync('which', ['libreoffice'], { timeout: 4000 });
    cachedLoCmd = 'libreoffice';
    return 'libreoffice';
  } catch {
    try {
      await execFileAsync('which', ['soffice'], { timeout: 4000 });
      cachedLoCmd = 'soffice';
      return 'soffice';
    } catch {
      cachedLoCmd = null;
      return null;
    }
  }
}

async function convertXlsxViaExcelCom(xlsxPath: string, pdfPath: string): Promise<void> {
  const escXlsx = xlsxPath.replace(/'/g, "''");
  const escPdf = pdfPath.replace(/'/g, "''");
  const psScript = [
    "$ErrorActionPreference = 'Stop'",
    '$excel = $null',
    '$wb = $null',
    '$hiderLoaded = $false',
    'try {',
    '  try {',
    `    Add-Type -TypeDefinition @'\nusing System;\nusing System.Runtime.InteropServices;\nusing System.Threading;\npublic static class ExcelDlgHider {\n  private delegate bool EnumWindowsProc(IntPtr hWnd, IntPtr lParam);\n  [DllImport("user32.dll")] private static extern bool EnumWindows(EnumWindowsProc lpEnumFunc, IntPtr lParam);\n  [DllImport("user32.dll")] private static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint lpdwProcessId);\n  [DllImport("user32.dll")] private static extern bool ShowWindow(IntPtr hWnd, int nCmdShow);\n  [DllImport("user32.dll")] private static extern bool IsWindowVisible(IntPtr hWnd);\n  private static volatile bool _stop = false;\n  private static Thread _thread = null;\n  public static void Start(long hwnd) {\n    uint xlPid = 0;\n    GetWindowThreadProcessId(new IntPtr(hwnd), out xlPid);\n    if (xlPid == 0) return;\n    _stop = false;\n    _thread = new Thread(() => {\n      while (!_stop) {\n        try {\n          EnumWindows((h, lp) => {\n            uint pid = 0;\n            GetWindowThreadProcessId(h, out pid);\n            if (pid == xlPid && IsWindowVisible(h)) { ShowWindow(h, 0); }\n            return true;\n          }, IntPtr.Zero);\n        } catch {}\n        Thread.Sleep(25);\n      }\n    });\n    _thread.IsBackground = true;\n    _thread.Start();\n  }\n  public static void Stop() {\n    _stop = true;\n    try { if (_thread != null) _thread.Join(200); } catch {}\n    _thread = null;\n  }\n}\n'@ -ErrorAction Stop`,
    '    $hiderLoaded = $true',
    '  } catch {}',
    '  $excel = New-Object -ComObject Excel.Application',
    '  $excel.Visible = $false',
    '  $excel.DisplayAlerts = $false',
    '  $excel.ScreenUpdating = $false',
    '  $excel.EnableEvents = $false',
    '  $excel.Interactive = $false',
    '  $excel.DisplayStatusBar = $false',
    '  if ($hiderLoaded) { try { [ExcelDlgHider]::Start([long]$excel.Hwnd) } catch {} }',
    `  $wb = $excel.Workbooks.Open('${escXlsx}', 0, $true)`,
    `  $wb.ExportAsFixedFormat(0, '${escPdf}')`,
    '} finally {',
    '  if ($hiderLoaded) { try { [ExcelDlgHider]::Stop() } catch {} }',
    '  if ($wb -ne $null) { try { $wb.Close($false) } catch {} ; [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($wb) }',
    '  if ($excel -ne $null) { try { $excel.Quit() } catch {} ; [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) }',
    '  [GC]::Collect()',
    '  [GC]::WaitForPendingFinalizers()',
    '}',
  ].join('\n');

  await execFileAsync(
    'powershell.exe',
    ['-NoProfile', '-NonInteractive', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-Command', psScript],
    { timeout: 60000, maxBuffer: 10 * 1024 * 1024, windowsHide: true }
  );
}

const PORT = 3000;
const HOST = '0.0.0.0';
const MAX_XLSX_BYTES = 20 * 1024 * 1024; // 20 MB

// Serialize PDF conversions so concurrent requests never contend on LibreOffice/Excel locks
let loQueue: Promise<unknown> = Promise.resolve();
function enqueueLibreOffice<T>(task: () => Promise<T>): Promise<T> {
  const next = loQueue.then(task, task);
  loQueue = next.catch(() => {});
  return next;
}

function decodeValidXlsx(xlsxBase64: unknown): Buffer {
  if (typeof xlsxBase64 !== 'string' || !xlsxBase64.trim()) {
    throw new Error('Missing xlsxBase64 payload.');
  }
  const cleanB64 = xlsxBase64.includes(',') ? xlsxBase64.split(',').pop() || '' : xlsxBase64;
  const buf = Buffer.from(cleanB64, 'base64');
  if (buf.length < 4 || buf.length > MAX_XLSX_BYTES) {
    throw new Error('Invalid workbook payload size.');
  }
  // Standard OOXML .xlsx is a ZIP archive starting with 'PK' (0x50 0x4B)
  if (buf[0] !== 0x50 || buf[1] !== 0x4b) {
    throw new Error('Payload is not a valid .xlsx archive.');
  }
  return buf;
}

async function convertXlsxBufferToPdf(xlsxBuf: Buffer): Promise<{
  tmpDir: string;
  pdfPath: string;
  pdfBuf: Buffer;
  cleanup: () => Promise<void>;
}> {
  const id = randomUUID();
  const baseTmp = os.tmpdir();
  const tmpDir = path.join(baseTmp, `wesm-lo-${id}`);
  const profDir = path.join(baseTmp, `wesm-lo-prof-${id}`);
  await fs.mkdir(tmpDir, { recursive: true });
  await fs.mkdir(profDir, { recursive: true });

  const xlsxPath = path.join(tmpDir, 'input.xlsx');
  const pdfPath = path.join(tmpDir, 'input.pdf');
  await fs.writeFile(xlsxPath, xlsxBuf);

  const cleanup = async () => {
    await Promise.all([
      fs.rm(tmpDir, { recursive: true, force: true }).catch(() => {}),
      fs.rm(profDir, { recursive: true, force: true }).catch(() => {}),
    ]);
  };

  try {
    const loCmd = await resolveLibreOfficeCommand();
    await enqueueLibreOffice(async () => {
      if (loCmd) {
        await execFileAsync(
          loCmd,
          [
            '--headless',
            '--norestore',
            '--nolockcheck',
            `-env:UserInstallation=file:///${profDir.replace(/\\/g, '/')}`,
            '--convert-to',
            'pdf',
            '--outdir',
            tmpDir,
            xlsxPath,
          ],
          { timeout: 60000, maxBuffer: 10 * 1024 * 1024, windowsHide: true }
        );
        return;
      }

      if (process.platform === 'win32') {
        await convertXlsxViaExcelCom(xlsxPath, pdfPath);
        return;
      }

      throw new Error('Neither LibreOffice nor Microsoft Excel is available to convert Excel to PDF.');
    });
    const pdfBuf = await fs.readFile(pdfPath);
    return { tmpDir, pdfPath, pdfBuf, cleanup };
  } catch (err) {
    await cleanup();
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (process.platform === 'win32' && /ENOENT|Cannot create ActiveX|80040154|Retrieving the COM class factory/i.test(rawMsg)) {
      throw new Error('PDF export requires Microsoft Excel or LibreOffice installed on this Windows PC.');
    }
    throw err;
  }
}

function extractFirstLogoScaleFromPdf(pdfBuf: Buffer, expectedCxPt: number): number | null {
  if (!Number.isFinite(expectedCxPt) || expectedCxPt <= 0) return null;
  const latin = pdfBuf.toString('latin1');
  const streamRegex = /stream\r?\n([\s\S]*?)\r?\nendstream/g;
  for (const m of latin.matchAll(streamRegex)) {
    try {
      const inflated = zlib.inflateSync(Buffer.from(m[1], 'latin1')).toString('latin1');
      if (!inflated.includes('/Im')) continue;
      // Match CTM matrix line before `/Im4 Do` or first `/Im\d+ Do`
      const cmMatch = inflated.match(
        /q\s+([0-9.+-]+)\s+0\s+0\s+([0-9.+-]+)\s+([0-9.+-]+)\s+([0-9.+-]+)\s+cm[\s\r\n]+\/Im\d+\s+Do/
      );
      if (cmMatch) {
        const renderedWidth = parseFloat(cmMatch[1]);
        if (Number.isFinite(renderedWidth) && renderedWidth > 10) {
          const ratio = renderedWidth / expectedCxPt;
          if (ratio > 0.4 && ratio <= 1.25) {
            return ratio;
          }
        }
      }
    } catch {
      // Ignore non-deflate streams (e.g. raw image data)
    }
  }
  return null;
}

function extractBboxWord(
  bboxXml: string,
  targetWord: string
): { xMin: number; yMin: number; xMax: number; yMax: number } | null {
  const escaped = targetWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(
    `<word xMin="([0-9.+-]+)" yMin="([0-9.+-]+)" xMax="([0-9.+-]+)" yMax="([0-9.+-]+)">${escaped}</word>`
  );
  const m = bboxXml.match(re);
  if (!m) return null;
  return {
    xMin: parseFloat(m[1]),
    yMin: parseFloat(m[2]),
    xMax: parseFloat(m[3]),
    yMax: parseFloat(m[4]),
  };
}

export interface StartServerOptions {
  host?: string;
  port?: number;
  distDir?: string;
  isDesktop?: boolean;
}

async function createApp(options: StartServerOptions = {}) {
  const isDesktop = Boolean(options.isDesktop || process.versions?.electron || process.env.WESM_EMBEDDED === '1');
  const app = express();
  app.use(express.json({ limit: '25mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    res.json({ ok: true, desktop: isDesktop });
  });

  type MpiBrowserKind = 'firefox' | 'chrome' | 'edge';
  type MpiBrowserSlot = {
    lastHeartbeatAt: number;
    mpiTabOpen: boolean;
    tabTitle: string;
    tabUrl: string;
    extensionVersion: string;
    lastKeepAlive: {
      at: string;
      ok: boolean;
      method: string;
      serverHit: boolean;
      loginRequired: boolean;
    } | null;
  };
  const createEmptyBrowserSlot = (): MpiBrowserSlot => ({
    lastHeartbeatAt: 0,
    mpiTabOpen: false,
    tabTitle: '',
    tabUrl: '',
    extensionVersion: '',
    lastKeepAlive: null,
  });
  const normalizeBrowserKind = (raw: unknown): MpiBrowserKind | '' => {
    const s = typeof raw === 'string' ? raw.trim().toLowerCase() : '';
    return s === 'chrome' || s === 'edge' || s === 'firefox' ? s : '';
  };
  const browserDisplayName = (b: MpiBrowserKind): string =>
    b === 'chrome' ? 'Chrome' : b === 'edge' ? 'Edge' : 'Firefox';

  // Mouse-proof Browser MPI Bridge (in-memory state, per-browser isolated slots)
  const mpiBridgeState: {
    selectedBrowser: MpiBrowserKind;
    browsers: Record<MpiBrowserKind, MpiBrowserSlot>;
    pendingJob: {
      jobId: string;
      fileName: string;
      xmlText: string;
      targetDate: string;
      createdAt: number;
      dispatchedAt?: number;
    } | null;
    results: Map<
      string,
      {
        jobId: string;
        ok: boolean;
        code: string;
        message: string;
        fileName: string;
        finishedAt: number;
      }
    >;
    pendingScrapeJob: {
      jobId: string;
      mode?: 'full' | 'compliance' | 'keepalive' | 'prepare_nomination_view';
      loadIfNeeded?: boolean;
      refreshCompliance?: boolean;
      switchToCompliance?: boolean;
      allowFrameRetry?: boolean;
      targetDate?: string;
      targetTime?: string;
      activateTabTitle?: string;
      targetBrowserTabId?: number;
      createdAt: number;
      dispatchedAt?: number;
    } | null;
    scrapeResults: Map<string, any>;
    latestScrapeData: any | null;
    keepAliveEnabled: boolean;
  } = {
    selectedBrowser: 'firefox',
    browsers: {
      firefox: createEmptyBrowserSlot(),
      chrome: createEmptyBrowserSlot(),
      edge: createEmptyBrowserSlot(),
    },
    pendingJob: null,
    results: new Map(),
    pendingScrapeJob: null,
    scrapeResults: new Map(),
    latestScrapeData: null,
    keepAliveEnabled: false,
  };

  const applyBridgeCors = (req: Request, res: Response) => {
    const origin = String(req.headers.origin || '');
    if (
      origin &&
      (origin.startsWith('moz-extension://') ||
        origin.startsWith('chrome-extension://') ||
        origin.startsWith('edge-extension://') ||
        /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/i.test(origin))
    ) {
      res.setHeader('Access-Control-Allow-Origin', origin);
      res.setHeader('Vary', 'Origin');
    }
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
  };

  app.options('/api/mpi-bridge/*', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    res.status(204).end();
  });

  const MPI_CONNECTED_TIMEOUT_MS = 8000;

  app.post('/api/mpi-bridge/heartbeat', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    const now = Date.now();
    const browserKind: MpiBrowserKind = normalizeBrowserKind(req.body?.browserKind) || 'firefox';
    const slot = mpiBridgeState.browsers[browserKind];
    slot.lastHeartbeatAt = now;
    slot.mpiTabOpen = Boolean(req.body?.mpiTabOpen);
    slot.tabTitle = typeof req.body?.tabTitle === 'string' ? req.body.tabTitle.slice(0, 300) : '';
    slot.tabUrl = typeof req.body?.tabUrl === 'string' ? req.body.tabUrl.slice(0, 500) : '';
    slot.extensionVersion =
      typeof req.body?.version === 'string' ? req.body.version.slice(0, 32) : '';

    const kaStatus = req.body?.keepAliveStatus;
    if (kaStatus && typeof kaStatus === 'object' && typeof kaStatus.at === 'string') {
      slot.lastKeepAlive = {
        at: kaStatus.at.slice(0, 40),
        ok: Boolean(kaStatus.ok),
        method: typeof kaStatus.method === 'string' ? kaStatus.method.slice(0, 40) : '',
        serverHit: Boolean(kaStatus.serverHit),
        loginRequired: Boolean(kaStatus.loginRequired),
      };
    }

    const isSelectedBrowser = browserKind === mpiBridgeState.selectedBrowser;
    const extBusyUpload = Boolean(req.body?.busyUpload);
    const extActiveJobId =
      typeof req.body?.activeJobId === 'string' ? req.body.activeJobId.trim() : '';

    let jobToSend = null;
    if (isSelectedBrowser && mpiBridgeState.pendingJob) {
      const age = now - mpiBridgeState.pendingJob.createdAt;
      if (age > 45000) {
        mpiBridgeState.pendingJob = null;
      } else if (!extBusyUpload && extActiveJobId !== mpiBridgeState.pendingJob.jobId) {
        const lastDispatch = mpiBridgeState.pendingJob.dispatchedAt || 0;
        // Dispatch immediately on first pick-up, or re-dispatch after 4.5s if extension never started it
        if (!lastDispatch || now - lastDispatch > 4500) {
          mpiBridgeState.pendingJob.dispatchedAt = now;
          jobToSend = {
            jobId: mpiBridgeState.pendingJob.jobId,
            fileName: mpiBridgeState.pendingJob.fileName,
            xmlText: mpiBridgeState.pendingJob.xmlText,
            targetDate: mpiBridgeState.pendingJob.targetDate,
          };
        }
      }
    }

    let scrapeJobToSend = null;
    // Never dispatch background scrape/keepalive jobs while an XML upload is queued or actively running
    if (
      isSelectedBrowser &&
      mpiBridgeState.pendingScrapeJob &&
      !mpiBridgeState.pendingJob &&
      !extBusyUpload
    ) {
      const age = now - mpiBridgeState.pendingScrapeJob.createdAt;
      if (age > 25000) {
        mpiBridgeState.pendingScrapeJob = null;
      } else if (!mpiBridgeState.pendingScrapeJob.dispatchedAt) {
        mpiBridgeState.pendingScrapeJob.dispatchedAt = now;
        scrapeJobToSend = {
          jobId: mpiBridgeState.pendingScrapeJob.jobId,
          mode: mpiBridgeState.pendingScrapeJob.mode,
          loadIfNeeded: mpiBridgeState.pendingScrapeJob.loadIfNeeded,
          refreshCompliance: mpiBridgeState.pendingScrapeJob.refreshCompliance,
          switchToCompliance: Boolean(mpiBridgeState.pendingScrapeJob.switchToCompliance),
          allowFrameRetry: mpiBridgeState.pendingScrapeJob.allowFrameRetry !== false,
          targetDate: mpiBridgeState.pendingScrapeJob.targetDate,
          targetTime: mpiBridgeState.pendingScrapeJob.targetTime,
          activateTabTitle: mpiBridgeState.pendingScrapeJob.activateTabTitle,
          targetBrowserTabId: mpiBridgeState.pendingScrapeJob.targetBrowserTabId,
        };
      }
    }

    res.json({
      ok: true,
      pendingJob: jobToSend,
      pendingScrapeJob: scrapeJobToSend,
      keepAliveEnabled: isSelectedBrowser ? mpiBridgeState.keepAliveEnabled : false,
      keepAliveIntervalMs: 300000,
    });
  });

  app.post('/api/mpi-bridge/selected-browser', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    const next = normalizeBrowserKind(req.body?.browser);
    if (next && next !== mpiBridgeState.selectedBrowser) {
      mpiBridgeState.selectedBrowser = next;
      // Clear any stale undispatched jobs queued for the previous browser
      mpiBridgeState.pendingJob = null;
      mpiBridgeState.pendingScrapeJob = null;
    }
    res.json({ ok: true, selectedBrowser: mpiBridgeState.selectedBrowser });
  });

  app.post('/api/mpi-bridge/keepalive-config', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    mpiBridgeState.keepAliveEnabled = Boolean(req.body?.enabled);
    if (!mpiBridgeState.keepAliveEnabled) {
      mpiBridgeState.browsers.firefox.lastKeepAlive = null;
      mpiBridgeState.browsers.chrome.lastKeepAlive = null;
      mpiBridgeState.browsers.edge.lastKeepAlive = null;
    }
    res.json({ ok: true, keepAliveEnabled: mpiBridgeState.keepAliveEnabled });
  });

  app.get('/api/mpi-bridge/status', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    const requested = normalizeBrowserKind(req.query?.browser) || mpiBridgeState.selectedBrowser;
    const slot = mpiBridgeState.browsers[requested];
    const connected = Date.now() - slot.lastHeartbeatAt < MPI_CONNECTED_TIMEOUT_MS;
    res.json({
      ok: true,
      selectedBrowser: mpiBridgeState.selectedBrowser,
      connected,
      mpiTabOpen: connected && slot.mpiTabOpen,
      tabTitle: connected ? slot.tabTitle : '',
      extensionVersion: connected ? slot.extensionVersion : '',
      connectedBrowser: connected ? requested : '',
      bridgePort: MPI_BRIDGE_PORT,
      keepAliveEnabled: mpiBridgeState.keepAliveEnabled,
      lastKeepAlive: connected ? slot.lastKeepAlive : null,
    });
  });

  app.post('/api/mpi-bridge/enqueue', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    const activeBrowser = mpiBridgeState.selectedBrowser;
    const activeName = browserDisplayName(activeBrowser);
    const slot = mpiBridgeState.browsers[activeBrowser];
    const connected = Date.now() - slot.lastHeartbeatAt < MPI_CONNECTED_TIMEOUT_MS;
    if (!connected) {
      res.status(409).json({
        ok: false,
        code: 'EXTENSION_NOT_CONNECTED',
        title: `${activeName} Extension Not Connected`,
        message: `The URC-WESM ${activeName} MPI Bridge extension is not connected. Open Menu → ${activeName} Setup to connect it.`,
      });
      return;
    }
    if (!slot.mpiTabOpen) {
      res.status(409).json({
        ok: false,
        code: 'MPI_NOT_OPEN',
        title: 'MPI Window Not Found',
        message: `No open ${activeName} window with - MPI - in the title was found. Please open it in ${activeName} first.`,
      });
      return;
    }

    const rawFileName = typeof req.body?.fileName === 'string' ? req.body.fileName.trim() : '';
    const safeFileName = path
      .basename(rawFileName || 'nomination.xml')
      .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
      .slice(0, 180);
    const finalFileName = /\.xml$/i.test(safeFileName) ? safeFileName : `${safeFileName}.xml`;

    const xmlText = typeof req.body?.xmlText === 'string' ? req.body.xmlText : '';
    if (!xmlText.trim() || xmlText.length > 5_000_000) {
      res.status(400).json({
        ok: false,
        code: 'INVALID_XML',
        title: 'Invalid XML Payload',
        message: 'XML content is empty or exceeds the 5 MB safety limit.',
      });
      return;
    }

    const targetDate =
      typeof req.body?.targetDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(req.body.targetDate)
        ? req.body.targetDate
        : '';

    const jobId = randomUUID();
    mpiBridgeState.pendingJob = {
      jobId,
      fileName: finalFileName,
      xmlText,
      targetDate,
      createdAt: Date.now(),
    };

    res.json({ ok: true, jobId, fileName: finalFileName });
  });

  app.post('/api/mpi-bridge/result', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    const jobId = typeof req.body?.jobId === 'string' ? req.body.jobId.trim() : '';
    if (!jobId) {
      res.status(400).json({ ok: false, error: 'Missing jobId.' });
      return;
    }
    const resultObj = {
      jobId,
      ok: Boolean(req.body?.ok),
      code: typeof req.body?.code === 'string' ? req.body.code.slice(0, 64) : '',
      message: typeof req.body?.message === 'string' ? req.body.message.slice(0, 500) : '',
      fileName: typeof req.body?.fileName === 'string' ? req.body.fileName.slice(0, 180) : '',
      finishedAt: Date.now(),
    };
    mpiBridgeState.results.set(jobId, resultObj);
    if (mpiBridgeState.results.size > 20) {
      const oldestKey = mpiBridgeState.results.keys().next().value;
      if (oldestKey) mpiBridgeState.results.delete(oldestKey);
    }
    if (mpiBridgeState.pendingJob?.jobId === jobId) {
      mpiBridgeState.pendingJob = null;
    }
    res.json({ ok: true });
  });

  app.get('/api/mpi-bridge/result/:jobId', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    const jobId = String(req.params.jobId || '').trim();
    const result = mpiBridgeState.results.get(jobId);
    if (!result) {
      res.json({ ok: true, pending: true });
      return;
    }
    res.json({ ok: true, pending: false, result });
  });

  app.post('/api/mpi-bridge/scrape-enqueue', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    const activeBrowser = mpiBridgeState.selectedBrowser;
    const activeName = browserDisplayName(activeBrowser);
    const slot = mpiBridgeState.browsers[activeBrowser];
    const connected = Date.now() - slot.lastHeartbeatAt < MPI_CONNECTED_TIMEOUT_MS;
    if (!connected) {
      res.status(409).json({
        ok: false,
        code: 'EXTENSION_NOT_CONNECTED',
        message: `${activeName} MPI Bridge extension is not connected.`,
      });
      return;
    }
    const activateTabTitle =
      typeof req.body?.activateTabTitle === 'string' ? req.body.activateTabTitle.trim().slice(0, 60) : '';
    const targetBrowserTabId =
      typeof req.body?.targetBrowserTabId === 'number' && Number.isFinite(req.body.targetBrowserTabId)
        ? req.body.targetBrowserTabId
        : undefined;

    const mode =
      req.body?.mode === 'compliance'
        ? 'compliance'
        : req.body?.mode === 'keepalive'
          ? 'keepalive'
          : req.body?.mode === 'prepare_nomination_view'
            ? 'prepare_nomination_view'
            : 'full';
    if (mode === 'keepalive' || mode === 'prepare_nomination_view') {
      const vm = String(slot.extensionVersion || '').match(/^(\d+)\.(\d+)\.(\d+)/);
      const minPatch = mode === 'prepare_nomination_view' ? 33 : 14;
      const extOk =
        Boolean(vm) &&
        (Number(vm![1]) > 1 ||
          (Number(vm![1]) === 1 &&
            (Number(vm![2]) > 9 || (Number(vm![2]) === 9 && Number(vm![3]) >= minPatch))));
      if (!extOk) {
        res.status(409).json({
          ok: false,
          code: 'EXTENSION_OUTDATED',
          message:
            mode === 'prepare_nomination_view'
              ? `Update ${activeName} MPI Bridge extension to v1.9.33+ before capturing MPI Bid/Offer Nominations.`
              : `Update ${activeName} MPI Bridge extension to v1.9.14+ before using Keep-Alive.`,
        });
        return;
      }
    }
    const loadIfNeeded = Boolean(req.body?.loadIfNeeded);
    const refreshCompliance = Boolean(req.body?.refreshCompliance);
    const switchToCompliance = Boolean(req.body?.switchToCompliance);
    const allowFrameRetry = req.body?.allowFrameRetry !== false;
    const rawTargetDate = typeof req.body?.targetDate === 'string' ? req.body.targetDate.trim() : '';
    const targetDate = /^\d{4}-\d{2}-\d{2}$/.test(rawTargetDate) ? rawTargetDate : '';
    const rawTargetTime = typeof req.body?.targetTime === 'string' ? req.body.targetTime.trim() : '';
    const targetTime = /^(?:[01]\d|2[0-3]):[0-5]\d$|^24:00$/.test(rawTargetTime) ? rawTargetTime : '';

    const jobId = randomUUID();
    mpiBridgeState.pendingScrapeJob = {
      jobId,
      mode,
      loadIfNeeded,
      refreshCompliance,
      switchToCompliance,
      allowFrameRetry,
      targetDate: targetDate || undefined,
      targetTime: targetTime || undefined,
      activateTabTitle: activateTabTitle || undefined,
      targetBrowserTabId,
      createdAt: Date.now(),
    };
    res.json({ ok: true, jobId });
  });

  app.post('/api/mpi-bridge/scrape-result', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    const jobId = typeof req.body?.jobId === 'string' ? req.body.jobId.trim() : '';
    if (!jobId) {
      res.status(400).json({ ok: false, error: 'Missing jobId.' });
      return;
    }
    const rawSwitchDebug = req.body?.switchDebug;
    const switchDebug =
      rawSwitchDebug && typeof rawSwitchDebug === 'object'
        ? {
            foundComplianceTab: Boolean(rawSwitchDebug.foundComplianceTab),
            attemptedSwitch: Boolean(rawSwitchDebug.attemptedSwitch),
            compTabTag:
              typeof rawSwitchDebug.compTabTag === 'string' ? rawSwitchDebug.compTabTag.slice(0, 40) : '',
            compTabId:
              typeof rawSwitchDebug.compTabId === 'string' ? rawSwitchDebug.compTabId.slice(0, 120) : '',
            compTabClass:
              typeof rawSwitchDebug.compTabClass === 'string' ? rawSwitchDebug.compTabClass.slice(0, 160) : '',
            frameCount:
              typeof rawSwitchDebug.frameCount === 'number' && Number.isFinite(rawSwitchDebug.frameCount)
                ? rawSwitchDebug.frameCount
                : 0,
            lastAction:
              typeof rawSwitchDebug.lastAction === 'string' ? rawSwitchDebug.lastAction.slice(0, 120) : '',
          }
        : null;
    const rawBounds = req.body?.windowBounds;
    const windowBounds =
      rawBounds &&
      typeof rawBounds === 'object' &&
      Number.isFinite(Number(rawBounds.left)) &&
      Number.isFinite(Number(rawBounds.top)) &&
      Number.isFinite(Number(rawBounds.width)) &&
      Number.isFinite(Number(rawBounds.height))
        ? {
            left: Math.round(Number(rawBounds.left)),
            top: Math.round(Number(rawBounds.top)),
            width: Math.round(Number(rawBounds.width)),
            height: Math.round(Number(rawBounds.height)),
          }
        : null;
    const payload = {
      jobId,
      ok: Boolean(req.body?.ok),
      mode:
        req.body?.mode === 'compliance'
          ? 'compliance'
          : req.body?.mode === 'keepalive'
            ? 'keepalive'
            : req.body?.mode === 'prepare_nomination_view'
              ? 'prepare_nomination_view'
              : 'full',
      message: typeof req.body?.message === 'string' ? req.body.message.slice(0, 800) : '',
      capturedAt: typeof req.body?.capturedAt === 'string' ? req.body.capturedAt : new Date().toISOString(),
      loginRequired: Boolean(req.body?.loginRequired),
      windowBounds,
      compliancePoints: Array.isArray(req.body?.compliancePoints)
        ? req.body.compliancePoints.slice(0, 350)
        : [],
      complianceColumns: req.body?.complianceColumns || null,
      complianceAvailable: Boolean(req.body?.complianceAvailable),
      isComplianceSelected: Boolean(req.body?.isComplianceSelected),
      method: typeof req.body?.method === 'string' ? req.body.method.slice(0, 120) : '',
      switchDebug,
      sourceTabTitle:
        typeof req.body?.sourceTabTitle === 'string' ? req.body.sourceTabTitle.slice(0, 200) : '',
      sourceTabUrl:
        typeof req.body?.sourceTabUrl === 'string' ? req.body.sourceTabUrl.slice(0, 400) : '',
      activePortalTab:
        typeof req.body?.activePortalTab === 'string' ? req.body.activePortalTab.slice(0, 80) : '',
      appliedDate:
        typeof req.body?.appliedDate === 'string' ? req.body.appliedDate.slice(0, 40) : '',
      actualDate:
        typeof req.body?.actualDate === 'string' ? req.body.actualDate.slice(0, 60) : '',
      dateMatched: typeof req.body?.dateMatched === 'boolean' ? req.body.dateMatched : undefined,
      switchedBidOffer: Boolean(req.body?.switchedBidOffer),
      switchedNomination: Boolean(req.body?.switchedNomination),
      nominationFound: Boolean(req.body?.nominationFound),
      nominationSelected: Boolean(req.body?.nominationSelected),
      errorCode: typeof req.body?.errorCode === 'string' ? req.body.errorCode.slice(0, 40) : '',
      appliedMarketEndTime:
        typeof req.body?.appliedMarketEndTime === 'string'
          ? req.body.appliedMarketEndTime.slice(0, 40)
          : '',
      browserTabs: Array.isArray(req.body?.browserTabs) ? req.body.browserTabs.slice(0, 10) : [],
    };
    mpiBridgeState.scrapeResults.set(jobId, payload);
    const resultBrowser: MpiBrowserKind =
      normalizeBrowserKind(req.body?.browserKind) || mpiBridgeState.selectedBrowser;
    if (payload.mode === 'keepalive') {
      mpiBridgeState.browsers[resultBrowser].lastKeepAlive = {
        at: payload.capturedAt,
        ok: payload.ok,
        method: payload.method,
        serverHit: Boolean(req.body?.serverHit),
        loginRequired: payload.loginRequired,
      };
    } else if (
      payload.ok &&
      payload.mode !== 'prepare_nomination_view' &&
      resultBrowser === mpiBridgeState.selectedBrowser
    ) {
      mpiBridgeState.latestScrapeData = payload;
    }
    if (mpiBridgeState.scrapeResults.size > 15) {
      const oldestKey = mpiBridgeState.scrapeResults.keys().next().value;
      if (oldestKey) mpiBridgeState.scrapeResults.delete(oldestKey);
    }
    if (mpiBridgeState.pendingScrapeJob?.jobId === jobId) {
      mpiBridgeState.pendingScrapeJob = null;
    }
    res.json({ ok: true });
  });

  app.get('/api/mpi-bridge/scrape-result/:jobId', (req: Request, res: Response) => {
    applyBridgeCors(req, res);
    const jobId = String(req.params.jobId || '').trim();
    const result = mpiBridgeState.scrapeResults.get(jobId);
    if (!result) {
      res.json({ ok: true, pending: true });
      return;
    }
    res.json({ ok: true, pending: false, result });
  });

  app.get('/api/download-firefox-extension', async (_req: Request, res: Response) => {
    try {
      const candidateDirs = [
        ...(options.distDir ? [path.join(options.distDir, 'firefox-extension')] : []),
        path.resolve(process.cwd(), 'dist/firefox-extension'),
        path.resolve(process.cwd(), 'public/firefox-extension'),
      ];
      let extDir = '';
      for (const c of candidateDirs) {
        if (nodeFs.existsSync(path.join(c, 'manifest.json'))) {
          extDir = c;
          break;
        }
      }
      if (!extDir) {
        res.status(404).json({ error: 'Firefox extension files were not found.' });
        return;
      }

      const files = await fs.readdir(extDir);
      const zip = new JSZip();
      for (const file of files) {
        const filePath = path.join(extDir, file);
        const stat = await fs.stat(filePath);
        if (stat.isFile()) {
          zip.file(file, await fs.readFile(filePath));
        }
      }

      const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="URC-WESM-Firefox-MPI-Bridge.zip"'
      );
      res.send(zipBuf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to package Firefox extension.';
      res.status(500).json({ error: msg });
    }
  });

  app.get('/api/download-chromium-extension', async (_req: Request, res: Response) => {
    try {
      const candidateDirs = [
        ...(options.distDir ? [path.join(options.distDir, 'chromium-extension')] : []),
        path.resolve(process.cwd(), 'dist/chromium-extension'),
        path.resolve(process.cwd(), 'public/chromium-extension'),
      ];
      let extDir = '';
      for (const c of candidateDirs) {
        if (nodeFs.existsSync(path.join(c, 'manifest.json'))) {
          extDir = c;
          break;
        }
      }
      if (!extDir) {
        res.status(404).json({ error: 'Chrome/Edge extension files were not found.' });
        return;
      }

      const files = await fs.readdir(extDir);
      const zip = new JSZip();
      for (const file of files) {
        const filePath = path.join(extDir, file);
        const stat = await fs.stat(filePath);
        if (stat.isFile()) {
          zip.file(file, await fs.readFile(filePath));
        }
      }

      const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader(
        'Content-Disposition',
        'attachment; filename="URC-WESM-Chrome-Edge-MPI-Bridge.zip"'
      );
      res.send(zipBuf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to package Chrome/Edge extension.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/exit-desktop-app', (_req: Request, res: Response) => {
    if (!isDesktop) {
      res.status(403).json({ error: 'Only available in standalone desktop mode.' });
      return;
    }
    res.json({ ok: true });
    setTimeout(() => {
      process.exit(0);
    }, 300);
  });

  const releaseCache = new Map<string, { ts: number; data: unknown }>();
  const rateLimitUntil = new Map<string, number>();
  const inFlightRelease = new Map<
    string,
    Promise<{ status: number; data?: unknown; error?: string }>
  >();

  const RELEASE_CACHE_TTL_MS = 5 * 60_000;
  const FRESH_COOLDOWN_MS = 30_000;
  const RATE_LIMIT_BACKOFF_MS = 10 * 60_000;

  const decodeXmlEntities = (s: string) =>
    s
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&#39;/g, "'")
      .replace(/&amp;/g, '&');

  const htmlToPlainNotes = (html: string) => {
    const clean = decodeXmlEntities(html)
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/p>/gi, '\n\n')
      .replace(/<li[^>]*>/gi, '- ')
      .replace(/<\/li>/gi, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    return clean === 'No content.' ? '' : clean;
  };

  app.get('/api/github-latest-release', async (req: Request, res: Response) => {
    const owner = String(req.query.owner || 'urcwesm').trim();
    const repo = String(req.query.repo || 'WesmSuite_v1.0.0').trim();
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
      res.status(400).json({ error: 'Invalid GitHub owner or repository name.' });
      return;
    }

    const fresh = String(req.query.fresh || '') === '1';
    const authHeader = String(req.headers.authorization || '').trim();
    const cacheKey = `${owner}/${repo}`;
    const cached = releaseCache.get(cacheKey);
    const now = Date.now();

    if (!authHeader && cached) {
      const age = now - cached.ts;
      if ((!fresh && age < RELEASE_CACHE_TTL_MS) || age < FRESH_COOLDOWN_MS) {
        res.json(cached.data);
        return;
      }
    }

    const blockedUntil = rateLimitUntil.get(cacheKey) || 0;
    if (!authHeader && now < blockedUntil) {
      if (cached) {
        res.json(cached.data);
        return;
      }
      res.status(429).json({
        error: 'GitHub rate limit reached. Please try again in a few minutes.',
      });
      return;
    }

    const fetchLatest = async (): Promise<{ status: number; data?: unknown; error?: string }> => {
      try {
        // Primary: GitHub web redirect + releases.atom feed (avoids api.github.com 60 req/hr IP limit)
        if (!authHeader) {
          let targetTag = '';
          let redirectUrl = '';
          try {
            const latestRedirect = await fetch(
              `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`,
              {
                redirect: 'manual',
                headers: { 'User-Agent': 'URC-WESM-Suite-Updater' },
              }
            );
            const location = latestRedirect.headers.get('location') || '';
            const tagMatch = location.match(/\/releases\/tag\/([^/?#]+)/);
            if (tagMatch) {
              targetTag = decodeURIComponent(tagMatch[1]);
              redirectUrl = `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(targetTag)}`;
            }
          } catch {
            // continue to atom feed
          }

          let matchedEntry: string | undefined;
          let atomSawEmpty = false;
          try {
            const atomRes = await fetch(
              `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases.atom`,
              { headers: { 'User-Agent': 'URC-WESM-Suite-Updater' }, cache: 'no-store' }
            );
            if (atomRes.ok) {
              const atomXml = await atomRes.text();
              const entries = Array.from(atomXml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)).map((m) => m[1]);
              matchedEntry =
                entries.find((e) => targetTag && e.includes(`/releases/tag/${encodeURIComponent(targetTag)}`)) ||
                entries.find((e) => targetTag && e.includes(`/releases/tag/${targetTag}`)) ||
                entries[0];
              if (!matchedEntry && !targetTag) {
                atomSawEmpty = true;
              }
            }
          } catch {
            // if targetTag was already found via redirect, we can still proceed below
          }

          if (matchedEntry || targetTag) {
            const linkHref =
              matchedEntry?.match(/<link[^>]+href="([^"]+)"/)?.[1] ||
              redirectUrl ||
              `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(targetTag)}`;
            const resolvedTag =
              targetTag ||
              decodeURIComponent(linkHref.match(/\/releases\/tag\/([^/?#]+)/)?.[1] || '');
            const titleRaw = matchedEntry?.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] || resolvedTag;
            const updatedRaw =
              matchedEntry?.match(/<updated>([\s\S]*?)<\/updated>/)?.[1] || new Date().toISOString();
            const contentRaw = matchedEntry?.match(/<content[^>]*>([\s\S]*?)<\/content>/)?.[1] || '';

            if (resolvedTag) {
              let parsedAssets: Array<{
                id: number;
                name: string;
                size: number;
                download_count: number;
                browser_download_url: string;
                content_type: string;
                digest?: string;
              }> = [];
              try {
                const assetsRes = await fetch(
                  `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/expanded_assets/${encodeURIComponent(resolvedTag)}`,
                  { headers: { 'User-Agent': 'URC-WESM-Suite-Updater' }, cache: 'no-store' }
                );
                if (assetsRes.ok) {
                  const assetsHtml = await assetsRes.text();
                  const seenUrls = new Set<string>();
                  const rows = assetsHtml.split(/<li\b/i);
                  let idx = 1;
                  for (const row of rows) {
                    const hrefMatch = row.match(/href="(\/[^"]+\/releases\/download\/[^"]+)"/i);
                    if (!hrefMatch) continue;
                    const relHref = hrefMatch[1];
                    const fullUrl = `https://github.com${relHref}`;
                    if (seenUrls.has(fullUrl)) continue;
                    seenUrls.add(fullUrl);
                    const fileName = decodeURIComponent((relHref.split('/').pop() || 'asset').split('?')[0]);
                    const digestMatch = row.match(/sha256:([a-f0-9]{64})/i);
                    parsedAssets.push({
                      id: idx++,
                      name: fileName,
                      size: 0,
                      download_count: 0,
                      browser_download_url: fullUrl,
                      content_type: fileName.toLowerCase().endsWith('.exe')
                        ? 'application/vnd.microsoft.portable-executable'
                        : 'application/octet-stream',
                      digest: digestMatch ? digestMatch[1].toLowerCase() : undefined,
                    });
                  }
                }
              } catch {
                // ignore expanded_assets failure; main release metadata still valid
              }

              const payload = {
                tag_name: resolvedTag,
                name: decodeXmlEntities(titleRaw).trim() || resolvedTag,
                body: htmlToPlainNotes(contentRaw),
                published_at: updatedRaw.trim(),
                html_url: linkHref,
                prerelease: false,
                assets: parsedAssets,
              };
              releaseCache.set(cacheKey, { ts: Date.now(), data: payload });
              rateLimitUntil.delete(cacheKey);
              return { status: 200, data: payload };
            }
          } else if (atomSawEmpty) {
            releaseCache.delete(cacheKey);
            return {
              status: 404,
              error: `No published GitHub Release found yet in ${owner}/${repo}. Publish a release (e.g. v1.0.0) on GitHub first.`,
            };
          }
        }

        // Fallback: GitHub REST API (supports private repos with Bearer token)
        const apiHeaders: Record<string, string> = {
          Accept: 'application/vnd.github+json',
          'User-Agent': 'URC-WESM-Suite-Updater',
        };
        if (authHeader) apiHeaders.Authorization = authHeader;

        const apiRes = await fetch(
          `https://api.github.com/repos/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`,
          { headers: apiHeaders }
        );
        if (apiRes.ok) {
          const data = await apiRes.json();
          if (!authHeader) {
            releaseCache.set(cacheKey, { ts: Date.now(), data });
            rateLimitUntil.delete(cacheKey);
          }
          return { status: 200, data };
        }

        if (apiRes.status === 404) {
          return {
            status: 404,
            error: 'Repository or published GitHub Release not found (404). Check owner/repo or publish a release first.',
          };
        }
        if (apiRes.status === 403 || apiRes.status === 429) {
          if (!authHeader) {
            rateLimitUntil.set(cacheKey, Date.now() + RATE_LIMIT_BACKOFF_MS);
            if (cached) {
              return { status: 200, data: cached.data };
            }
          }
          return {
            status: apiRes.status,
            error: 'GitHub rate limit reached. Please try again in a few minutes.',
          };
        }
        return { status: apiRes.status, error: `GitHub API error (${apiRes.status})` };
      } catch (err) {
        if (cached && !authHeader) {
          return { status: 200, data: cached.data };
        }
        return {
          status: 502,
          error: err instanceof Error ? err.message : 'Unable to reach GitHub Releases right now.',
        };
      }
    };

    let task = !authHeader ? inFlightRelease.get(cacheKey) : undefined;
    if (!task) {
      task = fetchLatest().finally(() => {
        if (!authHeader) inFlightRelease.delete(cacheKey);
      });
      if (!authHeader) inFlightRelease.set(cacheKey, task);
    }

    const result = await task;
    if (result.status === 200) {
      res.json(result.data);
    } else {
      res.status(result.status).json({ error: result.error });
    }
  });

  app.get('/api/download-toolkit-zip', async (_req: Request, res: Response) => {
    try {
      const assetsDir = path.resolve(process.cwd(), 'public/assets/aistudio');
      const files = await fs.readdir(assetsDir);
      const zip = new JSZip();

      for (const file of files) {
        const filePath = path.join(assetsDir, file);
        const stat = await fs.stat(filePath);
        if (stat.isFile()) {
          const content = await fs.readFile(filePath);
          zip.file(file, content);
        }
      }

      const zipBuf = await zip.generateAsync({ type: 'nodebuffer', compression: 'DEFLATE' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="URC-WESM_Suite_v4.4_Standalone_Toolkit.zip"');
      res.send(zipBuf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate toolkit ZIP.';
      res.status(500).json({ error: msg });
    }
  });

  app.post('/api/export-excel-pdf', async (req: Request, res: Response) => {
    let cleanup: (() => Promise<void>) | null = null;
    try {
      const xlsxBuf = decodeValidXlsx(req.body?.xlsxBase64);
      const converted = await convertXlsxBufferToPdf(xlsxBuf);
      cleanup = converted.cleanup;

      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Cache-Control', 'no-store');
      res.send(converted.pdfBuf);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Excel PDF export failed.';
      res.status(400).json({ error: msg });
    } finally {
      if (cleanup) await cleanup();
    }
  });

  app.post('/api/render-excel-preview', async (req: Request, res: Response) => {
    let cleanup: (() => Promise<void>) | null = null;
    try {
      const xlsxBuf = decodeValidXlsx(req.body?.xlsxBase64);
      const mode = req.body?.mode === 'wer' ? 'wer' : 'ser';
      const requestedPageRaw = Number(req.body?.page ?? (mode === 'wer' ? 4 : 1));
      const requestedPage = Number.isFinite(requestedPageRaw)
        ? Math.max(1, Math.min(20, Math.round(requestedPageRaw)))
        : 1;

      const converted = await convertXlsxBufferToPdf(xlsxBuf);
      cleanup = converted.cleanup;

      let popplerOk = false;
      try {
        const { stdout: infoOut } = await execFileAsync('pdfinfo', [converted.pdfPath], {
          timeout: 15000,
          windowsHide: true,
        });
        const pagesMatch = infoOut.match(/Pages:\s*(\d+)/);
        const pageCount = pagesMatch ? parseInt(pagesMatch[1], 10) : 1;
        const renderedPage = Math.min(Math.max(1, requestedPage), Math.max(1, pageCount));

        const pngPrefix = path.join(converted.tmpDir, 'preview_page');
        await execFileAsync(
          'pdftoppm',
          [
            '-png',
            '-r',
            '144',
            '-f',
            String(renderedPage),
            '-l',
            String(renderedPage),
            '-singlefile',
            converted.pdfPath,
            pngPrefix,
          ],
          { timeout: 20000, windowsHide: true }
        );
        const pngBuf = await fs.readFile(`${pngPrefix}.png`);

        const { stdout: bboxXml } = await execFileAsync(
          'pdftotext',
          [
            '-bbox',
            '-f',
            String(renderedPage),
            '-l',
            String(renderedPage),
            converted.pdfPath,
            '-',
          ],
          { timeout: 15000, windowsHide: true }
        );

        const pageMatch = bboxXml.match(/<page width="([0-9.]+)" height="([0-9.]+)">/);
        const pageWidthPt = pageMatch ? parseFloat(pageMatch[1]) : 595.304;
        const pageHeightPt = pageMatch ? parseFloat(pageMatch[2]) : 841.89;

        // Calibrate exact scale and Excel drawing anchor origin on the rendered PDF
        let sheetScale = mode === 'ser' ? 1.0 : 0.8999;
        let anchorXPt = mode === 'ser' ? 63.6 : 50.4;
        let anchorYPt = mode === 'ser' ? 708.5 : 337.5;

        if (mode === 'ser') {
          const measuredScale = extractFirstLogoScaleFromPdf(converted.pdfBuf, 56.0);
          if (measuredScale !== null) sheetScale = measuredScale;

          const preparedWord = extractBboxWord(bboxXml, 'Prepared');
          if (preparedWord) {
            anchorXPt = preparedWord.xMin - 1.0 * sheetScale;
            anchorYPt = preparedWord.yMin - 0.3 * sheetScale;
          }
        } else {
          const measuredScale = extractFirstLogoScaleFromPdf(converted.pdfBuf, 97.0);
          if (measuredScale !== null) sheetScale = measuredScale;

          const authenticWord = extractBboxWord(bboxXml, 'authentic');
          if (authenticWord) {
            anchorXPt = authenticWord.xMin - 0.91;
          }
          const hernaneWord = extractBboxWord(bboxXml, 'HERNANE');
          if (hernaneWord) {
            anchorYPt = hernaneWord.yMin - 32.23 * sheetScale;
          }
        }

        popplerOk = true;
        res.json({
          imageDataUrl: `data:image/png;base64,${pngBuf.toString('base64')}`,
          pageWidthPt,
          pageHeightPt,
          anchorXPt,
          anchorYPt,
          sheetScale,
          pageCount,
          renderedPage,
        });
      } catch {
        // Poppler (pdfinfo/pdftoppm/pdftotext) is typically absent on Windows;
        // return the real exported PDF so the client renders it with pdfjs-dist.
      }

      if (!popplerOk) {
        const defaultScale = mode === 'ser' ? 1.0 : 0.8999;
        res.json({
          pdfBase64: converted.pdfBuf.toString('base64'),
          requestedPage,
          mode,
          pageWidthPt: 595.304,
          pageHeightPt: 841.89,
          anchorXPt: mode === 'ser' ? 63.6 : 50.4,
          anchorYPt: mode === 'ser' ? 708.5 : 337.5,
          sheetScale: defaultScale,
          pageCount: 1,
          renderedPage: requestedPage,
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to render Excel preview.';
      res.status(400).json({ error: msg });
    } finally {
      if (cleanup) await cleanup();
    }
  });

  const MIME_MAP: Record<string, string> = {
    '.html': 'text/html; charset=utf-8',
    '.js': 'application/javascript; charset=utf-8',
    '.mjs': 'application/javascript; charset=utf-8',
    '.css': 'text/css; charset=utf-8',
    '.json': 'application/json; charset=utf-8',
    '.png': 'image/png',
    '.jpg': 'image/jpeg',
    '.jpeg': 'image/jpeg',
    '.gif': 'image/gif',
    '.svg': 'image/svg+xml',
    '.ico': 'image/x-icon',
    '.woff': 'font/woff',
    '.woff2': 'font/woff2',
    '.ttf': 'font/ttf',
    '.xml': 'application/xml',
  };

  if (process.env.NODE_ENV === 'production' || isDesktop) {
    const candidates = [
      ...(options.distDir ? [options.distDir] : []),
      path.join(__dirname, '..', 'dist'),
      path.join(__dirname, '..', 'app-dist'),
      path.join(__dirname, 'dist'),
      path.join(path.dirname(process.execPath), 'dist'),
      path.join(process.cwd(), 'dist'),
    ];
    let distDir = path.resolve(options.distDir || path.join(process.cwd(), 'dist'));
    for (const c of candidates) {
      try {
        if (nodeFs.existsSync(path.join(c, 'index.html'))) {
          distDir = path.resolve(c);
          break;
        }
      } catch {}
    }

    const indexPath = path.join(distDir, 'index.html');
    let cachedIndexHtml: Buffer | null = null;
    try {
      if (nodeFs.existsSync(indexPath)) {
        cachedIndexHtml = nodeFs.readFileSync(indexPath);
      }
    } catch {}

    app.use((req: Request, res: Response, next) => {
      if (req.method !== 'GET' && req.method !== 'HEAD') return next();
      if (req.path.startsWith('/api/')) return next();

      const safeReqPath = (req.path === '/' ? 'index.html' : req.path).replace(/^[/\\]+/, '');
      if (safeReqPath === 'index.html' && cachedIndexHtml) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        res.setHeader('Cache-Control', 'no-cache');
        return res.send(cachedIndexHtml);
      }

      const targetFile = path.resolve(distDir, safeReqPath);
      const withinDist = targetFile === distDir || targetFile.startsWith(distDir + path.sep);

      if (withinDist) {
        const ext = path.extname(targetFile).toLowerCase();
        fs.readFile(targetFile)
          .then((buf) => {
            if (safeReqPath.startsWith('assets/')) {
              res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
            }
            res.setHeader('Content-Type', MIME_MAP[ext] || 'application/octet-stream');
            res.send(buf);
          })
          .catch(() => {
            if (!res.headersSent && cachedIndexHtml) {
              res.setHeader('Content-Type', 'text/html; charset=utf-8');
              res.send(cachedIndexHtml);
              return;
            }
            if (!res.headersSent) next();
          });
        return;
      }

      if (cachedIndexHtml) {
        res.setHeader('Content-Type', 'text/html; charset=utf-8');
        return res.send(cachedIndexHtml);
      }

      next();
    });
  } else {
    if (!isDesktop) {
      app.get('/api/dev/option4-help-guides', async (_req: Request, res: Response) => {
        try {
          const outPath = path.resolve(process.cwd(), 'src', 'data', 'option4HelpSaved.json');
          if (!nodeFs.existsSync(outPath)) {
            return res.json({ ok: true, topics: [] });
          }
          const raw = await fs.readFile(outPath, 'utf8');
          const parsed = JSON.parse(raw);
          return res.json({
            ok: true,
            topics: Array.isArray(parsed) ? parsed : [],
          });
        } catch (err) {
          return res.status(500).json({
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to read help guides.',
          });
        }
      });

      app.post('/api/dev/option4-help-guides', async (req: Request, res: Response) => {
        try {
          const incoming = req.body?.topics;
          if (!Array.isArray(incoming)) {
            return res.status(400).json({ ok: false, error: 'Expected topics array.' });
          }
          const isSafeImgUrl = (u: unknown): u is string => {
            if (typeof u !== 'string') return false;
            if (!u) return true;
            return (
              u.startsWith('data:image/') ||
              u.startsWith('/assets/') ||
              u.startsWith('/src/assets/')
            );
          };
          const sanitizeShot = (s: unknown) => {
            if (!s || typeof s !== 'object') return undefined;
            const rec = s as Record<string, unknown>;
            if (!isSafeImgUrl(rec.dataUrl)) return undefined;
            return {
              id: typeof rec.id === 'string' ? rec.id.slice(0, 120) : '',
              caption: typeof rec.caption === 'string' ? rec.caption.slice(0, 400) : '',
              dataUrl: rec.dataUrl as string,
              ...(typeof rec.originalDataUrl === 'string' && isSafeImgUrl(rec.originalDataUrl)
                ? { originalDataUrl: rec.originalDataUrl }
                : {}),
              ...(Array.isArray(rec.annotations) ? { annotations: rec.annotations.slice(0, 200) } : {}),
            };
          };
          const sanitized = incoming.slice(0, 100).map((item: Record<string, unknown>) => {
            const shots = Array.isArray(item?.screenshots)
              ? item.screenshots
                  .map(sanitizeShot)
                  .filter((x): x is NonNullable<typeof x> => Boolean(x))
                  .slice(0, 20)
              : [];
            const steps = Array.isArray(item?.steps)
              ? item.steps
                  .filter((st: unknown) => st && typeof st === 'object')
                  .slice(0, 40)
                  .map((st: Record<string, unknown>) => {
                    const shot = sanitizeShot(st.screenshot);
                    return {
                      id: typeof st.id === 'string' ? st.id.slice(0, 120) : '',
                      title: typeof st.title === 'string' ? st.title.slice(0, 160) : '',
                      text: typeof st.text === 'string' ? st.text.slice(0, 4000) : '',
                      ...(shot ? { screenshot: shot } : {}),
                    };
                  })
              : [];
            return {
              id: typeof item?.id === 'string' ? item.id.slice(0, 120) : '',
              category: item?.category === 'error' ? 'error' : 'guide',
              title: typeof item?.title === 'string' ? item.title.slice(0, 200) : 'Untitled Topic',
              instructions:
                typeof item?.instructions === 'string' ? item.instructions.slice(0, 10000) : '',
              screenshots: shots,
              ...(steps.length > 0 ? { steps } : {}),
              updatedAt:
                typeof item?.updatedAt === 'string'
                  ? item.updatedAt.slice(0, 20)
                  : new Date().toISOString().slice(0, 10),
            };
          });
          const outPath = path.resolve(process.cwd(), 'src', 'data', 'option4HelpSaved.json');
          await fs.mkdir(path.dirname(outPath), { recursive: true });
          await fs.writeFile(outPath, `${JSON.stringify(sanitized, null, 2)}\n`, 'utf8');
          return res.json({ ok: true, count: sanitized.length });
        } catch (err) {
          return res.status(500).json({
            ok: false,
            error: err instanceof Error ? err.message : 'Failed to save help guides.',
          });
        }
      });
    }

    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  }

  return app;
}

export async function startServer(options: StartServerOptions = {}) {
  const host = options.host ?? HOST;
  const port = options.port ?? PORT;
  const app = await createApp(options);

  return await new Promise<{
    server: ReturnType<typeof app.listen>;
    port: number;
    url: string;
  }>((resolve, reject) => {
    const srv = app.listen(port, host, () => {
      const addr = srv.address();
      const boundPort = typeof addr === 'object' && addr ? addr.port : port;
      const displayHost = host === '0.0.0.0' ? 'localhost' : host;
      const url = `http://${displayHost}:${boundPort}`;
      safeLog(`URC-WESM Suite listening on ${url}`);

      // Expose dedicated loopback bridge listener on 127.0.0.1:47821 in desktop mode
      if (isEmbeddedElectron && boundPort !== MPI_BRIDGE_PORT) {
        try {
          const bridgeSrv = http.createServer(app);
          let bridgeRetries = 0;
          const tryListenBridge = () => {
            try {
              bridgeSrv.listen(MPI_BRIDGE_PORT, '127.0.0.1', () => {
                safeLog(`Firefox MPI Bridge listening on http://127.0.0.1:${MPI_BRIDGE_PORT}`);
              });
            } catch {}
          };
          bridgeSrv.on('error', (err: NodeJS.ErrnoException) => {
            if (err && err.code === 'EADDRINUSE' && bridgeRetries < 6) {
              bridgeRetries += 1;
              setTimeout(tryListenBridge, 400);
            }
          });
          tryListenBridge();
          srv.on('close', () => {
            try {
              bridgeSrv.close();
            } catch {}
          });
        } catch {}
      }

      resolve({ server: srv, port: boundPort, url });
    });

    srv.on('error', (err: any) => {
      safeError('Server error:', err);
      reject(err);
    });
  });
}

const isEmbeddedElectron = Boolean(
  (typeof process !== 'undefined' && (process.versions as Record<string, string | undefined>)?.electron) ||
  process.env.WESM_EMBEDDED === '1'
);

if (!isEmbeddedElectron) {
  startServer().catch((err) => {
    safeError('Failed to start server:', err);
    process.exit(1);
  });
}
