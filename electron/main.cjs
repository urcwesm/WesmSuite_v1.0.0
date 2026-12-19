const { app, BrowserWindow, ipcMain, shell, dialog } = require('electron');
const fs = require('node:fs');
const path = require('node:path');

process.env.WESM_EMBEDDED = '1';
process.env.NODE_ENV = 'production';
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';

let mainWindow = null;
let serverInstance = null;

// Single-instance lock so double-clicking the exe again focuses the open window
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
  process.exit(0);
}

app.on('second-instance', () => {
  if (mainWindow) {
    if (mainWindow.isMinimized()) mainWindow.restore();
    mainWindow.focus();
  }
});

function resolveServerEntry() {
  const candidates = [
    path.join(__dirname, 'app-server', 'index.cjs'),
    path.join(__dirname, '..', 'dist-server', 'index.cjs'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(c)) return c;
  }
  return candidates[0];
}

function resolveDistDir() {
  const candidates = [
    path.join(__dirname, 'app-dist'),
    path.join(__dirname, '..', 'dist'),
  ];
  for (const c of candidates) {
    if (fs.existsSync(path.join(c, 'index.html'))) return c;
  }
  return candidates[0];
}

function getDefaultOutputFolder() {
  try {
    return path.join(app.getPath('documents'), 'URC-WESM Reports');
  } catch {
    return path.join(process.cwd(), 'URC-WESM Reports');
  }
}

function sanitizeSegment(seg) {
  return String(seg || '')
    .replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_')
    .replace(/\.+$/g, '')
    .trim();
}

function sanitizeFileName(name) {
  const base = path.basename(String(name || 'report.bin'));
  const clean = base.replace(/[<>:"/\\|?*\x00-\x1f]+/g, '_').trim();
  return clean || 'report.bin';
}

const INSTANT_SPLASH_HTML =
  'data:text/html;charset=utf-8,' +
  encodeURIComponent(
    `<!doctype html><html><head><meta charset="utf-8"><style>
      html,body{margin:0;height:100%;background:#090d16;color:#f8fafc;font-family:Segoe UI,system-ui,sans-serif;display:flex;align-items:center;justify-content:center;-webkit-app-region:drag;overflow:hidden;user-select:none}
      .box{text-align:center}
      .t{font-size:20px;font-weight:800;letter-spacing:-0.02em}
      .s{margin-top:6px;font-size:12px;color:#94a3b8}
    </style></head><body><div class="box"><div class="t">URC-WESM Suite v1.0.0</div><div class="s">Opening workspace...</div></div></body></html>`
  );

async function createDesktopWindow() {
  // Show the frameless fixed window IMMEDIATELY for instant perceived startup
  mainWindow = new BrowserWindow({
    width: 1140,
    height: 780,
    minWidth: 1140,
    maxWidth: 1140,
    minHeight: 780,
    maxHeight: 780,
    resizable: false,
    maximizable: false,
    fullscreenable: false,
    minimizable: true,
    closable: true,
    frame: false,
    center: true,
    show: true,
    autoHideMenuBar: true,
    backgroundColor: '#090d16',
    title: 'URC-WESM Suite v1.0.0',
    icon: path.join(__dirname, 'icon.png'),
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      devTools: false,
    },
  });

  mainWindow.removeMenu();
  mainWindow.loadURL(INSTANT_SPLASH_HTML).catch(() => {});

  mainWindow.on('closed', () => {
    mainWindow = null;
  });

  // Boot embedded Express server in parallel with window paint
  const serverEntry = resolveServerEntry();
  const distDir = resolveDistDir();
  const serverMod = require(serverEntry);
  const started = await serverMod.startServer({
    host: '127.0.0.1',
    port: 0,
    distDir,
    isDesktop: true,
  });
  serverInstance = started.server;

  if (!mainWindow || mainWindow.isDestroyed()) return;

  // Open external links (Outlook Web, GitHub Releases, mailto:) in default system browser
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (/^(https?:|mailto:)/i.test(url) && !url.startsWith(started.url)) {
      shell.openExternal(url).catch(() => {});
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });

  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (/^(https?:|mailto:)/i.test(url) && !url.startsWith(started.url)) {
      event.preventDefault();
      shell.openExternal(url).catch(() => {});
    }
  });

  await mainWindow.loadURL(started.url);
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.focus();
  }
}

ipcMain.on('desktop:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
  }
});

ipcMain.on('desktop:close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.close();
  } else {
    app.quit();
  }
});

ipcMain.handle('desktop:get-default-output-folder', () => {
  return getDefaultOutputFolder();
});

ipcMain.handle('desktop:select-output-folder', async () => {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
  const res = await dialog.showOpenDialog(win, {
    title: 'Select Output Folder for Generated Reports',
    defaultPath: getDefaultOutputFolder(),
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
    return { cancelled: true };
  }
  return { path: res.filePaths[0] };
});

ipcMain.handle('desktop:open-folder', async (_event, folderPath) => {
  try {
    const target = typeof folderPath === 'string' && folderPath.trim()
      ? path.resolve(folderPath.trim())
      : getDefaultOutputFolder();
    fs.mkdirSync(target, { recursive: true });
    const errText = await shell.openPath(target);
    if (errText) return { ok: false, error: errText };
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('desktop:save-files-to-folder', async (_event, payload) => {
  try {
    const rawBase = typeof payload?.baseDir === 'string' ? payload.baseDir.trim() : '';
    const baseDir = path.resolve(rawBase || getDefaultOutputFolder());
    const segments = Array.isArray(payload?.subfolderSegments) ? payload.subfolderSegments : [];
    const files = Array.isArray(payload?.files) ? payload.files : [];

    let targetDir = baseDir;
    for (const seg of segments) {
      const clean = sanitizeSegment(seg);
      if (!clean || clean === '.' || clean === '..') continue;
      const nextDir = path.resolve(targetDir, clean);
      if (nextDir.startsWith(baseDir + path.sep) || nextDir === baseDir) {
        targetDir = nextDir;
      }
    }

    fs.mkdirSync(targetDir, { recursive: true });

    let written = 0;
    for (const f of files) {
      if (!f || typeof f.base64 !== 'string') continue;
      const safeName = sanitizeFileName(f.fileName);
      const outPath = path.resolve(targetDir, safeName);
      if (!outPath.startsWith(targetDir + path.sep)) continue;
      const buf = Buffer.from(f.base64, 'base64');
      fs.writeFileSync(outPath, buf);
      written++;
    }

    return { ok: true, savedDir: targetDir, fileCount: written };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

function shutdownServer() {
  if (serverInstance) {
    try {
      serverInstance.close();
    } catch {}
    serverInstance = null;
  }
}

app.whenReady().then(async () => {
  try {
    await createDesktopWindow();
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    dialog.showErrorBox('URC-WESM Suite Startup Error', message);
    shutdownServer();
    app.quit();
  }
});

app.on('window-all-closed', () => {
  shutdownServer();
  app.quit();
});

app.on('before-quit', () => {
  shutdownServer();
});
