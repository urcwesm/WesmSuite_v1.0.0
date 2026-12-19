import express from 'express';
import type { Request, Response } from 'express';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import nodeFs from 'node:fs';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import JSZip from 'jszip';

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
    'try {',
    '  $excel = New-Object -ComObject Excel.Application',
    '  $excel.Visible = $false',
    '  $excel.DisplayAlerts = $false',
    '  $excel.ScreenUpdating = $false',
    '  $excel.EnableEvents = $false',
    `  $wb = $excel.Workbooks.Open('${escXlsx}', 0, $true)`,
    `  $wb.ExportAsFixedFormat(0, '${escPdf}')`,
    '} finally {',
    '  if ($wb -ne $null) { try { $wb.Close($false) } catch {} ; [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($wb) }',
    '  if ($excel -ne $null) { try { $excel.Quit() } catch {} ; [void][System.Runtime.InteropServices.Marshal]::ReleaseComObject($excel) }',
    '  [GC]::Collect()',
    '  [GC]::WaitForPendingFinalizers()',
    '}',
  ].join('; ');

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
    const repo = String(req.query.repo || 'wesm-suite').trim();
    if (!/^[A-Za-z0-9_.-]+$/.test(owner) || !/^[A-Za-z0-9_.-]+$/.test(repo)) {
      res.status(400).json({ error: 'Invalid GitHub owner or repository name.' });
      return;
    }

    const fresh = String(req.query.fresh || '') === '1';
    const authHeader = String(req.headers.authorization || '').trim();
    const cacheKey = `${owner}/${repo}`;
    const cached = releaseCache.get(cacheKey);
    if (!fresh && !authHeader && cached && Date.now() - cached.ts < 30_000) {
      res.json(cached.data);
      return;
    }

    try {
      // Primary: GitHub web redirect + releases.atom feed (bypasses api.github.com 60 req/hr IP rate limit)
      if (!authHeader) {
        const latestRedirect = await fetch(
          `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases/latest`,
          {
            redirect: 'manual',
            headers: { 'User-Agent': 'URC-WESM-Suite-Updater' },
          }
        );
        const location = latestRedirect.headers.get('location') || '';
        const tagMatch = location.match(/\/releases\/tag\/([^/?#]+)/);

        const atomRes = await fetch(
          `https://github.com/${encodeURIComponent(owner)}/${encodeURIComponent(repo)}/releases.atom`,
          { headers: { 'User-Agent': 'URC-WESM-Suite-Updater' }, cache: 'no-store' }
        );

        if (atomRes.ok) {
          const atomXml = await atomRes.text();
          const entries = Array.from(atomXml.matchAll(/<entry>([\s\S]*?)<\/entry>/g)).map((m) => m[1]);
          const targetTag = tagMatch ? decodeURIComponent(tagMatch[1]) : '';
          const matchedEntry =
            entries.find((e) => targetTag && e.includes(`/releases/tag/${encodeURIComponent(targetTag)}`)) ||
            entries.find((e) => targetTag && e.includes(`/releases/tag/${targetTag}`)) ||
            entries[0];

          if (matchedEntry || targetTag) {
            const linkHref =
              matchedEntry?.match(/<link[^>]+href="([^"]+)"/)?.[1] ||
              `https://github.com/${owner}/${repo}/releases/tag/${encodeURIComponent(targetTag)}`;
            const resolvedTag =
              targetTag ||
              decodeURIComponent(linkHref.match(/\/releases\/tag\/([^/?#]+)/)?.[1] || '');
            const titleRaw = matchedEntry?.match(/<title[^>]*>([\s\S]*?)<\/title>/)?.[1] || resolvedTag;
            const updatedRaw =
              matchedEntry?.match(/<updated>([\s\S]*?)<\/updated>/)?.[1] || new Date().toISOString();
            const contentRaw = matchedEntry?.match(/<content[^>]*>([\s\S]*?)<\/content>/)?.[1] || '';

            if (resolvedTag) {
              const payload = {
                tag_name: resolvedTag,
                name: decodeXmlEntities(titleRaw).trim() || resolvedTag,
                body: htmlToPlainNotes(contentRaw),
                published_at: updatedRaw.trim(),
                html_url: linkHref,
                prerelease: false,
                assets: [],
              };
              releaseCache.set(cacheKey, { ts: Date.now(), data: payload });
              res.json(payload);
              return;
            }
          } else {
            releaseCache.delete(cacheKey);
            res.status(404).json({
              error: `No published GitHub Release found yet in ${owner}/${repo}. Publish a release (e.g. v1.0.0) on GitHub first.`,
            });
            return;
          }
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
        if (!authHeader) releaseCache.set(cacheKey, { ts: Date.now(), data });
        res.json(data);
        return;
      }

      if (apiRes.status === 404) {
        res.status(404).json({
          error: 'Repository or published GitHub Release not found (404). Check owner/repo or publish a release first.',
        });
        return;
      }
      if (apiRes.status === 403 || apiRes.status === 429) {
        res.status(apiRes.status).json({
          error: 'GitHub rate limit reached. Please try again in a few minutes.',
        });
        return;
      }
      res.status(apiRes.status).json({ error: `GitHub API error (${apiRes.status})` });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach GitHub Releases right now.',
      });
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
