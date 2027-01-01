const { app, BrowserWindow, ipcMain, shell, dialog, screen, clipboard, desktopCapturer, nativeImage } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const {
  getOption4Status,
  checkOption4Ready,
  runOption4Calibration,
  exportOption4Xml,
  attachOption4Xml,
} = require('./option4Helper.cjs');

process.env.WESM_EMBEDDED = '1';
process.env.NODE_ENV = 'production';
process.env.ELECTRON_DISABLE_SECURITY_WARNINGS = 'true';
app.commandLine.appendSwitch('autoplay-policy', 'no-user-gesture-required');

let mainWindow = null;
let complianceWindow = null;
let latestComplianceWindowPayload = null;
let serverBaseUrl = null;
let serverInstance = null;
let dragMoveSession = null;
let dragMoveInterval = null;
let dragResizeSession = null;
let dragResizeInterval = null;

if (process.platform === 'win32') {
  app.setAppUserModelId('com.urc.wesm.suite.v1010');
}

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
    return path.join(app.getPath('desktop'), 'GENERATED FILES');
  } catch {
    return path.join(process.cwd(), 'GENERATED FILES');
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
    </style></head><body><div class="box"><div class="t">URC-WESM Suite v1.0.10</div><div class="s">Opening workspace...</div></div></body></html>`
  );

function getWindowStatePayload() {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { isMaximized: false, isFullScreen: false };
  }
  return {
    isMaximized: mainWindow.isMaximized() || mainWindow.isFullScreen(),
    isFullScreen: mainWindow.isFullScreen(),
  };
}

function updateWindowZoom() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    const [w, h] = mainWindow.getContentSize();
    if (!w || !h) return;
    const factor = Math.max(0.72, Math.min(2.5, Math.min(w / 1140, h / 780)));
    mainWindow.webContents.setZoomFactor(factor);
  } catch {
    // ignore if webContents is not ready yet
  }
}

function emitWindowState() {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  try {
    mainWindow.webContents.send('desktop:window-state', getWindowStatePayload());
  } catch {
    // ignore
  }
}

function resolveAppIconPath() {
  const fileName = process.platform === 'win32' ? 'icon.ico' : 'icon.png';
  const candidates = [
    path.join(__dirname, fileName).replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1'),
    process.resourcesPath ? path.join(process.resourcesPath, 'app.asar.unpacked', fileName) : '',
    process.resourcesPath ? path.join(process.resourcesPath, fileName) : '',
    path.join(__dirname, fileName),
  ].filter(Boolean);
  for (const p of candidates) {
    try {
      if (fs.existsSync(p)) return p;
    } catch {}
  }
  return path.join(__dirname, fileName);
}

function resolvePersistentAppIconPath() {
  const srcPath = resolveAppIconPath();
  if (process.platform !== 'win32') return srcPath;
  try {
    const ext = path.extname(srcPath) || '.ico';
    const userDataDir = app.getPath('userData');
    fs.mkdirSync(userDataDir, { recursive: true });
    const cachedIcon = path.join(userDataDir, `urc-wesm-suite-icon${ext}`);
    const srcStat = fs.statSync(srcPath);
    let needCopy = true;
    try {
      const dstStat = fs.statSync(cachedIcon);
      if (dstStat.size === srcStat.size && dstStat.size > 0) needCopy = false;
    } catch {}
    if (needCopy) {
      fs.copyFileSync(srcPath, cachedIcon);
    }
    if (fs.existsSync(cachedIcon)) return cachedIcon;
  } catch {}
  return srcPath;
}

function createAppNativeIcon() {
  try {
    const iconPath = resolvePersistentAppIconPath();
    const pngPath = iconPath.replace(/\.ico$/i, '.png');
    const candidates = [
      path.join(__dirname, 'icon.png').replace(/app\.asar([\\/])/i, 'app.asar.unpacked$1'),
      pngPath,
      iconPath,
    ];
    for (const p of candidates) {
      if (!p || !fs.existsSync(p)) continue;
      const img = nativeImage.createFromPath(p);
      if (img && !img.isEmpty()) return img;
    }
  } catch {}
  return null;
}

async function createDesktopWindow() {
  const appIconPath = resolvePersistentAppIconPath();
  const appNativeIcon = createAppNativeIcon();
  const windowIcon =
    process.platform === 'win32' && /\.ico$/i.test(appIconPath) && !/app\.asar[\\/]/i.test(appIconPath)
      ? appIconPath
      : appNativeIcon || appIconPath;
  // Show the frameless resizable window IMMEDIATELY for instant perceived startup
  mainWindow = new BrowserWindow({
    width: 1140,
    height: 780,
    minWidth: 820,
    minHeight: 560,
    resizable: true,
    maximizable: true,
    fullscreenable: true,
    minimizable: true,
    closable: true,
    frame: false,
    center: true,
    show: true,
    autoHideMenuBar: true,
    backgroundColor: '#090d16',
    title: 'URC-WESM Suite v1.0.10',
    icon: windowIcon,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      devTools: false,
    },
  });

  if (process.platform === 'win32') {
    try {
      if (/\.ico$/i.test(appIconPath) && !/app\.asar[\\/]/i.test(appIconPath)) {
        mainWindow.setIcon(appIconPath);
      } else if (appNativeIcon && !appNativeIcon.isEmpty()) {
        mainWindow.setIcon(appNativeIcon);
      }
    } catch {
      // ignore setIcon failure
    }
  } else if (appNativeIcon && !appNativeIcon.isEmpty()) {
    try {
      mainWindow.setIcon(appNativeIcon);
    } catch {}
  }

  if (process.platform === 'win32' && typeof mainWindow.setAppDetails === 'function') {
    try {
      const relaunchExe = resolveTargetExecutablePath();
      const innerStampedExe = path.resolve(app.getPath('exe'));
      const iconSource =
        appIconPath && /\.ico$/i.test(appIconPath) && !/app\.asar[\\/]/i.test(appIconPath)
          ? appIconPath
          : innerStampedExe;
      mainWindow.setAppDetails({
        appId: 'com.urc.wesm.suite.v1010',
        appIconPath: iconSource,
        appIconIndex: 0,
        relaunchCommand: `"${relaunchExe}"`,
        relaunchDisplayName: 'URC-WESM Suite',
      });
    } catch {
      // ignore on non-standard environments
    }
  }

  mainWindow.removeMenu();
  mainWindow.loadURL(INSTANT_SPLASH_HTML).catch(() => {});

  mainWindow.on('resize', () => {
    updateWindowZoom();
  });
  mainWindow.on('maximize', () => {
    updateWindowZoom();
    emitWindowState();
  });
  mainWindow.on('unmaximize', () => {
    updateWindowZoom();
    emitWindowState();
  });
  mainWindow.on('enter-full-screen', () => {
    updateWindowZoom();
    emitWindowState();
  });
  mainWindow.on('leave-full-screen', () => {
    updateWindowZoom();
    emitWindowState();
  });
  mainWindow.webContents.on('did-finish-load', () => {
    updateWindowZoom();
    emitWindowState();
  });
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if (input.type === 'keyDown' && input.key === 'F11' && mainWindow && !mainWindow.isDestroyed()) {
      event.preventDefault();
      mainWindow.setFullScreen(!mainWindow.isFullScreen());
    }
  });

  mainWindow.on('closed', () => {
    stopDragMove();
    stopDragResize();
    if (complianceWindow && !complianceWindow.isDestroyed()) {
      try {
        complianceWindow.close();
      } catch {}
    }
    complianceWindow = null;
    mainWindow = null;
  });

  // Boot embedded Express server on a fixed local port so localStorage persists across restarts
  const serverEntry = resolveServerEntry();
  const distDir = resolveDistDir();
  const serverMod = require(serverEntry);
  const DESKTOP_APP_PORT = 47820;
  let started = null;
  for (let attempt = 0; attempt < 4; attempt += 1) {
    try {
      started = await serverMod.startServer({
        host: '127.0.0.1',
        port: DESKTOP_APP_PORT,
        distDir,
        isDesktop: true,
      });
      break;
    } catch (err) {
      if (err && err.code === 'EADDRINUSE' && attempt < 3) {
        await new Promise((r) => setTimeout(r, 250));
        continue;
      }
      if (err && err.code === 'EADDRINUSE') {
        started = await serverMod.startServer({
          host: '127.0.0.1',
          port: 0,
          distDir,
          isDesktop: true,
        });
        break;
      }
      throw err;
    }
  }
  serverInstance = started.server;
  serverBaseUrl = started.url;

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
    updateWindowZoom();
    emitWindowState();
    mainWindow.focus();
  }
}

ipcMain.on('desktop:minimize', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.minimize();
  }
});

ipcMain.handle('desktop:toggle-maximize', () => {
  if (!mainWindow || mainWindow.isDestroyed()) {
    return { isMaximized: false, isFullScreen: false };
  }
  if (mainWindow.isFullScreen()) {
    mainWindow.setFullScreen(false);
  } else if (mainWindow.isMaximized()) {
    mainWindow.unmaximize();
  } else {
    mainWindow.maximize();
  }
  updateWindowZoom();
  return getWindowStatePayload();
});

ipcMain.handle('desktop:get-window-state', () => {
  return getWindowStatePayload();
});

function stopDragMove() {
  if (dragMoveInterval) {
    clearInterval(dragMoveInterval);
    dragMoveInterval = null;
  }
  dragMoveSession = null;
}

function stopDragResize() {
  if (dragResizeInterval) {
    clearInterval(dragResizeInterval);
    dragResizeInterval = null;
  }
  dragResizeSession = null;
}

ipcMain.on('desktop:drag-move-start', () => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMaximized() || mainWindow.isFullScreen()) return;
  stopDragMove();
  stopDragResize();
  const startBounds = mainWindow.getBounds();
  dragMoveSession = {
    startCursor: screen.getCursorScreenPoint(),
    startX: startBounds.x,
    startY: startBounds.y,
    lastX: startBounds.x,
    lastY: startBounds.y,
    moved: false,
  };
  dragMoveInterval = setInterval(() => {
    if (!dragMoveSession || !mainWindow || mainWindow.isDestroyed()) {
      stopDragMove();
      return;
    }
    if (mainWindow.isMaximized() || mainWindow.isFullScreen()) {
      stopDragMove();
      return;
    }
    const cur = screen.getCursorScreenPoint();
    const dx = cur.x - dragMoveSession.startCursor.x;
    const dy = cur.y - dragMoveSession.startCursor.y;
    if (!dragMoveSession.moved && Math.abs(dx) < 3 && Math.abs(dy) < 3) {
      return;
    }
    dragMoveSession.moved = true;
    const nextX = Math.round(dragMoveSession.startX + dx);
    const nextY = Math.round(dragMoveSession.startY + dy);
    if (nextX !== dragMoveSession.lastX || nextY !== dragMoveSession.lastY) {
      dragMoveSession.lastX = nextX;
      dragMoveSession.lastY = nextY;
      try {
        mainWindow.setPosition(nextX, nextY, false);
      } catch {
        // ignore transient move error
      }
    }
  }, 10);
});

ipcMain.on('desktop:drag-move-end', () => {
  stopDragMove();
});

ipcMain.on('desktop:drag-resize-start', (_event, payload) => {
  if (!mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMaximized() || mainWindow.isFullScreen()) return;
  stopDragMove();
  stopDragResize();
  const edge =
    payload && (payload.edge === 'right' || payload.edge === 'bottom' || payload.edge === 'corner')
      ? payload.edge
      : 'corner';
  const startBounds = mainWindow.getBounds();
  dragResizeSession = {
    edge,
    startCursor: screen.getCursorScreenPoint(),
    startBounds,
    lastW: startBounds.width,
    lastH: startBounds.height,
  };
  dragResizeInterval = setInterval(() => {
    if (!dragResizeSession || !mainWindow || mainWindow.isDestroyed()) {
      stopDragResize();
      return;
    }
    if (mainWindow.isMaximized() || mainWindow.isFullScreen()) {
      stopDragResize();
      return;
    }
    const cur = screen.getCursorScreenPoint();
    const dx = dragResizeSession.edge === 'bottom' ? 0 : cur.x - dragResizeSession.startCursor.x;
    const dy = dragResizeSession.edge === 'right' ? 0 : cur.y - dragResizeSession.startCursor.y;
    const nextWidth = Math.max(820, Math.round(dragResizeSession.startBounds.width + dx));
    const nextHeight = Math.max(560, Math.round(dragResizeSession.startBounds.height + dy));
    if (nextWidth !== dragResizeSession.lastW || nextHeight !== dragResizeSession.lastH) {
      dragResizeSession.lastW = nextWidth;
      dragResizeSession.lastH = nextHeight;
      try {
        mainWindow.setBounds({
          x: dragResizeSession.startBounds.x,
          y: dragResizeSession.startBounds.y,
          width: nextWidth,
          height: nextHeight,
        });
        updateWindowZoom();
      } catch {
        // ignore transient resize error
      }
    }
  }, 12);
});

ipcMain.on('desktop:drag-resize-move', () => {
  if (!dragResizeSession || !mainWindow || mainWindow.isDestroyed()) return;
  if (mainWindow.isMaximized() || mainWindow.isFullScreen()) return;
  const cur = screen.getCursorScreenPoint();
  const dx = dragResizeSession.edge === 'bottom' ? 0 : cur.x - dragResizeSession.startCursor.x;
  const dy = dragResizeSession.edge === 'right' ? 0 : cur.y - dragResizeSession.startCursor.y;
  const nextWidth = Math.max(820, Math.round(dragResizeSession.startBounds.width + dx));
  const nextHeight = Math.max(560, Math.round(dragResizeSession.startBounds.height + dy));
  if (nextWidth !== dragResizeSession.lastW || nextHeight !== dragResizeSession.lastH) {
    dragResizeSession.lastW = nextWidth;
    dragResizeSession.lastH = nextHeight;
    mainWindow.setBounds({
      x: dragResizeSession.startBounds.x,
      y: dragResizeSession.startBounds.y,
      width: nextWidth,
      height: nextHeight,
    });
    updateWindowZoom();
  }
});

ipcMain.on('desktop:drag-resize-end', () => {
  stopDragResize();
});

ipcMain.on('desktop:close', () => {
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.session.flushStorageData();
    } catch {}
    mainWindow.close();
  } else {
    app.quit();
  }
});

ipcMain.handle('desktop:get-default-output-folder', () => {
  return getDefaultOutputFolder();
});

ipcMain.handle('desktop:select-output-folder', async (_event, payload) => {
  const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
  const rawInit =
    typeof payload === 'string'
      ? payload.trim()
      : typeof payload?.initialPath === 'string'
        ? payload.initialPath.trim()
        : '';
  const defaultPath = rawInit && fs.existsSync(rawInit) ? path.resolve(rawInit) : getDefaultOutputFolder();
  const res = await dialog.showOpenDialog(win, {
    title: 'Select Output Folder for Generated Reports',
    defaultPath,
    properties: ['openDirectory', 'createDirectory'],
  });
  if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
    return { cancelled: true };
  }
  return { path: res.filePaths[0] };
});

function resolveInitialFileDialogPath(rawInit) {
  const trimmed = typeof rawInit === 'string' ? rawInit.trim() : '';
  if (trimmed) {
    try {
      const resolved = path.resolve(trimmed);
      if (fs.existsSync(resolved)) {
        const stat = fs.statSync(resolved);
        return stat.isDirectory() ? resolved : path.dirname(resolved);
      }
      const parent = path.dirname(resolved);
      if (fs.existsSync(parent)) return parent;
    } catch {
      // fall through
    }
  }
  try {
    return app.getPath('documents');
  } catch {
    return getDefaultOutputFolder();
  }
}

function getMimeTypeForFile(fileName) {
  const ext = path.extname(String(fileName || '')).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.jpg' || ext === '.jpeg') return 'image/jpeg';
  if (ext === '.webp') return 'image/webp';
  return 'application/octet-stream';
}

ipcMain.handle('desktop:select-file', async (_event, payload) => {
  try {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const defaultPath = resolveInitialFileDialogPath(payload?.initialPath);
    const title = typeof payload?.title === 'string' && payload.title.trim()
      ? payload.title.trim()
      : 'Select File';
    const filters = Array.isArray(payload?.filters) ? payload.filters : undefined;
    const res = await dialog.showOpenDialog(win, {
      title,
      defaultPath,
      filters,
      properties: ['openFile'],
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { cancelled: true };
    }
    const filePath = path.resolve(res.filePaths[0]);
    const fileName = path.basename(filePath);
    const buf = fs.readFileSync(filePath);
    const base64 = buf.toString('base64');
    const result = { cancelled: false, filePath, fileName, base64 };
    if (payload?.asDataUrl) {
      result.dataUrl = `data:${getMimeTypeForFile(fileName)};base64,${base64}`;
    }
    return result;
  } catch (err) {
    return {
      cancelled: true,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

ipcMain.handle('desktop:read-file', async (_event, payload) => {
  try {
    const rawPath =
      typeof payload === 'string'
        ? payload.trim()
        : typeof payload?.filePath === 'string'
          ? payload.filePath.trim()
          : '';
    if (!rawPath) {
      return { ok: false, error: 'No file path provided.' };
    }
    const filePath = path.resolve(rawPath);
    if (!fs.existsSync(filePath) || !fs.statSync(filePath).isFile()) {
      return { ok: false, error: `File not found: ${filePath}` };
    }
    const buf = fs.readFileSync(filePath);
    return {
      ok: true,
      filePath,
      fileName: path.basename(filePath),
      base64: buf.toString('base64'),
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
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

ipcMain.handle('desktop:check-existing-files', async (_event, payload) => {
  try {
    const rawBase = typeof payload?.baseDir === 'string' ? payload.baseDir.trim() : '';
    const baseDir = path.resolve(rawBase || getDefaultOutputFolder());
    const segments = Array.isArray(payload?.subfolderSegments) ? payload.subfolderSegments : [];
    const fileNames = Array.isArray(payload?.fileNames) ? payload.fileNames : [];

    let targetDir = baseDir;
    let parentDir = baseDir;
    for (let i = 0; i < segments.length; i++) {
      const clean = sanitizeSegment(segments[i]);
      if (!clean || clean === '.' || clean === '..') continue;
      const nextDir = path.resolve(targetDir, clean);
      if (nextDir.startsWith(baseDir + path.sep) || nextDir === baseDir) {
        if (i === segments.length - 1) parentDir = targetDir;
        targetDir = nextDir;
      }
    }

    const listParent = segments.length >= 2 ? parentDir : targetDir;
    let siblingDirs = [];
    if (fs.existsSync(listParent)) {
      try {
        siblingDirs = fs
          .readdirSync(listParent, { withFileTypes: true })
          .filter((d) => d.isDirectory())
          .map((d) => d.name);
      } catch {
        siblingDirs = [];
      }
    }

    if (!fs.existsSync(targetDir)) {
      return { ok: true, targetDir, existingFiles: [], allFiles: [], siblingDirs };
    }

    const dirEntries = fs.readdirSync(targetDir);
    const lowerSet = new Set(dirEntries.map((n) => n.toLowerCase()));
    const existingFiles = fileNames.filter((rawName) => {
      if (typeof rawName !== 'string' || !rawName.trim()) return false;
      const safeName = sanitizeFileName(rawName);
      return lowerSet.has(safeName.toLowerCase());
    });

    return { ok: true, targetDir, existingFiles, allFiles: dirEntries, siblingDirs };
  } catch (err) {
    return {
      ok: false,
      existingFiles: [],
      allFiles: [],
      siblingDirs: [],
      error: err instanceof Error ? err.message : String(err),
    };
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

    const renameDuplicates = Boolean(payload?.renameDuplicates);
    const existingEntriesLower = new Set(
      fs
        .readdirSync(targetDir)
        .map((n) => String(n || '').toLowerCase())
    );

    const resolveUniqueFileName = (rawName) => {
      if (!renameDuplicates || !existingEntriesLower.has(rawName.toLowerCase())) {
        return rawName;
      }
      const dot = rawName.lastIndexOf('.');
      const stem = dot > 0 ? rawName.slice(0, dot) : rawName;
      const ext = dot > 0 ? rawName.slice(dot) : '';
      let counter = 1;
      while (counter < 10000) {
        const candidate = `${stem} (${counter})${ext}`;
        if (!existingEntriesLower.has(candidate.toLowerCase())) {
          return candidate;
        }
        counter++;
      }
      return `${stem}_${Date.now()}${ext}`;
    };

    let written = 0;
    const savedPaths = [];
    const savedFileNames = [];
    for (const f of files) {
      if (!f || typeof f.base64 !== 'string') continue;
      const safeName = sanitizeFileName(f.fileName);
      const finalName = resolveUniqueFileName(safeName);
      const outPath = path.resolve(targetDir, finalName);
      if (!outPath.startsWith(targetDir + path.sep)) continue;
      const buf = Buffer.from(f.base64, 'base64');
      fs.writeFileSync(outPath, buf);
      existingEntriesLower.add(finalName.toLowerCase());
      savedPaths.push(outPath);
      savedFileNames.push(finalName);
      written++;
    }

    return { ok: true, savedDir: targetDir, fileCount: written, savedPaths, savedFileNames };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

async function bringMpiAndClockWindowsVisibleWin32(preferredBrowser) {
  if (process.platform !== 'win32') return;
  const targetProc =
    preferredBrowser === 'chrome'
      ? 'chrome'
      : preferredBrowser === 'edge'
        ? 'msedge'
        : 'firefox';
  const psScript = `
Add-Type -TypeDefinition @"
using System;
using System.Text;
using System.Runtime.InteropServices;
public class UrcWinZ {
  public delegate bool EnumProc(IntPtr hWnd, IntPtr lParam);
  [StructLayout(LayoutKind.Sequential)]
  public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }
  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumProc lpEnumFunc, IntPtr lParam);
  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern bool ShowWindowAsync(IntPtr hWnd, int nCmdShow);
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr hWnd, out RECT lpRect);
  [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int GetWindowText(IntPtr hWnd, StringBuilder lpString, int nMaxCount);
  [DllImport("user32.dll")] public static extern int GetWindowTextLength(IntPtr hWnd);
  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr hWnd, out uint processId);
  [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint dwFlags);
  [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
}
"@
$list = New-Object System.Collections.Generic.List[object]
$cb = [UrcWinZ+EnumProc]{
  param($hwnd, $lp)
  if (-not [UrcWinZ]::IsWindowVisible($hwnd)) { return $true }
  $len = [UrcWinZ]::GetWindowTextLength($hwnd)
  if ($len -le 0) { return $true }
  $sb = New-Object System.Text.StringBuilder ($len + 2)
  [void][UrcWinZ]::GetWindowText($hwnd, $sb, $sb.Capacity)
  $title = $sb.ToString()
  $wpid = [uint32]0
  [void][UrcWinZ]::GetWindowThreadProcessId($hwnd, [ref]$wpid)
  $pname = ''
  try { $pname = (Get-Process -Id $wpid -ErrorAction Stop).ProcessName.ToLowerInvariant() } catch {}
  if ($pname -ne 'firefox' -and $pname -ne 'chrome' -and $pname -ne 'msedge') { return $true }
  $rect = New-Object UrcWinZ+RECT
  [void][UrcWinZ]::GetWindowRect($hwnd, [ref]$rect)
  $w = $rect.Right - $rect.Left
  $h = $rect.Bottom - $rect.Top
  if ($w -lt 100 -or $h -lt 60) { return $true }
  $mon = [UrcWinZ]::MonitorFromWindow($hwnd, 2)
  $list.Add([PSCustomObject]@{
    Hwnd = $hwnd
    Proc = $pname
    Title = $title
    Rect = $rect
    Width = $w
    Height = $h
    Area = $w * $h
    Mon = $mon
  })
  return $true
}
[void][UrcWinZ]::EnumWindows($cb, [IntPtr]::Zero)

$prefProc = '${targetProc}'
$fx = $list | Where-Object { $_.Proc -eq $prefProc -and $_.Title -match '-\\s*MPI\\s*-' } | Select-Object -First 1
if (-not $fx) {
  $fx = $list | Where-Object { $_.Title -match '-\\s*MPI\\s*-' } | Select-Object -First 1
}
if (-not $fx) {
  $fx = $list | Where-Object { $_.Proc -eq $prefProc } | Sort-Object Area -Descending | Select-Object -First 1
}
if (-not $fx) { exit 0 }

$flags = [uint32]0x0013
$TOPMOST = [IntPtr](-1)
$NOTOPMOST = [IntPtr](-2)

if ([UrcWinZ]::IsIconic($fx.Hwnd)) { [void][UrcWinZ]::ShowWindowAsync($fx.Hwnd, 9) }
[void][UrcWinZ]::SetWindowPos($fx.Hwnd, $TOPMOST, 0, 0, 0, 0, $flags)
[void][UrcWinZ]::SetWindowPos($fx.Hwnd, $NOTOPMOST, 0, 0, 0, 0, $flags)

$fxMon = [UrcWinZ]::MonitorFromWindow($fx.Hwnd, 2)
$fxRect = New-Object UrcWinZ+RECT
[void][UrcWinZ]::GetWindowRect($fx.Hwnd, [ref]$fxRect)
$fxArea = [Math]::Max(1, ($fxRect.Right - $fxRect.Left) * ($fxRect.Bottom - $fxRect.Top))

$chromes = $list | Where-Object {
  $_.Hwnd -ne $fx.Hwnd -and ($_.Proc -eq 'chrome' -or $_.Proc -eq 'msedge') -and ([UrcWinZ]::MonitorFromWindow($_.Hwnd, 2) -eq $fxMon)
} | Sort-Object @{ Expression = { if ($_.Title -match 'clock') { 0 } else { 1 } } }, Area

foreach ($ch in $chromes) {
  if ([UrcWinZ]::IsIconic($ch.Hwnd)) { [void][UrcWinZ]::ShowWindowAsync($ch.Hwnd, 9) }
  $cr = New-Object UrcWinZ+RECT
  [void][UrcWinZ]::GetWindowRect($ch.Hwnd, [ref]$cr)
  $ix = [Math]::Max(0, [Math]::Min($fxRect.Right, $cr.Right) - [Math]::Max($fxRect.Left, $cr.Left))
  $iy = [Math]::Max(0, [Math]::Min($fxRect.Bottom, $cr.Bottom) - [Math]::Max($fxRect.Top, $cr.Top))
  $interArea = $ix * $iy
  if ($interArea -lt ($fxArea * 0.72)) {
    [void][UrcWinZ]::SetWindowPos($ch.Hwnd, $TOPMOST, 0, 0, 0, 0, $flags)
    [void][UrcWinZ]::SetWindowPos($ch.Hwnd, $NOTOPMOST, 0, 0, 0, 0, $flags)
  }
}
`;
  await new Promise((resolve) => {
    try {
      const encoded = Buffer.from(psScript, 'utf16le').toString('base64');
      const child = spawn(
        'powershell.exe',
        ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', encoded],
        { windowsHide: true }
      );
      const timer = setTimeout(() => {
        try {
          child.kill();
        } catch {}
        resolve();
      }, 2800);
      child.on('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      child.on('error', () => {
        clearTimeout(timer);
        resolve();
      });
    } catch {
      resolve();
    }
  });
}

ipcMain.handle('desktop:capture-screen', async (_event, payload) => {
  let hidMainWindow = false;
  try {
    const pt =
      payload &&
      payload.point &&
      Number.isFinite(Number(payload.point.x)) &&
      Number.isFinite(Number(payload.point.y))
        ? { x: Math.round(Number(payload.point.x)), y: Math.round(Number(payload.point.y)) }
        : null;
    const targetDisplay = pt
      ? screen.getDisplayNearestPoint(pt)
      : mainWindow && !mainWindow.isDestroyed()
        ? screen.getDisplayMatching(mainWindow.getBounds())
        : screen.getPrimaryDisplay();

    if (payload && payload.ensureMpiAndClockVisible) {
      if (
        mainWindow &&
        !mainWindow.isDestroyed() &&
        mainWindow.isVisible() &&
        !mainWindow.isMinimized()
      ) {
        const mainDisplay = screen.getDisplayMatching(mainWindow.getBounds());
        if (String(mainDisplay.id) === String(targetDisplay.id)) {
          mainWindow.hide();
          hidMainWindow = true;
        }
      }
      await bringMpiAndClockWindowsVisibleWin32(payload?.preferredBrowser);
      await new Promise((r) => setTimeout(r, 180));
    }

    const scale = targetDisplay.scaleFactor || 1;
    const width = Math.max(1280, Math.round(targetDisplay.size.width * scale));
    const height = Math.max(720, Math.round(targetDisplay.size.height * scale));
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width, height },
    });
    if (!sources || sources.length === 0) {
      return { ok: false, error: 'No screen source available to capture.' };
    }
    const matched =
      sources.find((s) => String(s.display_id) === String(targetDisplay.id)) || sources[0];
    const pngBuf = matched.thumbnail.toPNG();
    if (!pngBuf || pngBuf.length === 0) {
      return { ok: false, error: 'Captured screenshot image was empty.' };
    }
    return {
      ok: true,
      base64: pngBuf.toString('base64'),
      width: matched.thumbnail.getSize().width,
      height: matched.thumbnail.getSize().height,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    if (hidMainWindow && mainWindow && !mainWindow.isDestroyed()) {
      try {
        mainWindow.show();
        mainWindow.focus();
      } catch {}
    }
  }
});

ipcMain.handle('desktop:open-compliance-window', async (_event, payload) => {
  try {
    latestComplianceWindowPayload = payload || null;
    if (complianceWindow && !complianceWindow.isDestroyed()) {
      try {
        complianceWindow.webContents.send('desktop:compliance-window-data', latestComplianceWindowPayload);
      } catch {}
      if (complianceWindow.isMinimized()) complianceWindow.restore();
      complianceWindow.show();
      complianceWindow.focus();
      return { ok: true };
    }
    if (!serverBaseUrl) {
      return { ok: false, error: 'Desktop server URL is not ready yet.' };
    }
    const bgHex =
      payload?.themeVars?.card && /^#[0-9a-fA-F]{6}$/.test(payload.themeVars.card)
        ? payload.themeVars.card
        : '#0f172a';
    complianceWindow = new BrowserWindow({
      width: 880,
      height: 580,
      minWidth: 540,
      minHeight: 320,
      resizable: true,
      maximizable: true,
      minimizable: true,
      closable: true,
      frame: false,
      center: true,
      show: true,
      autoHideMenuBar: true,
      backgroundColor: bgHex,
      title: 'Compliance Intervals',
      icon:
        process.platform === 'win32'
          ? resolvePersistentAppIconPath()
          : createAppNativeIcon() || resolveAppIconPath(),
      webPreferences: {
        preload: path.join(__dirname, 'preload.cjs'),
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: false,
        devTools: false,
      },
    });
    complianceWindow.removeMenu();
    complianceWindow.webContents.on('did-finish-load', () => {
      if (complianceWindow && !complianceWindow.isDestroyed() && latestComplianceWindowPayload) {
        try {
          complianceWindow.webContents.send(
            'desktop:compliance-window-data',
            latestComplianceWindowPayload
          );
        } catch {}
      }
    });
    complianceWindow.on('closed', () => {
      complianceWindow = null;
      if (mainWindow && !mainWindow.isDestroyed()) {
        try {
          mainWindow.webContents.send('desktop:compliance-window-closed');
        } catch {}
      }
    });
    const sep = serverBaseUrl.includes('?') ? '&' : '?';
    await complianceWindow.loadURL(`${serverBaseUrl}${sep}popup=compliance-intervals`);
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof Error ? err.message : String(err) };
  }
});

ipcMain.handle('desktop:update-compliance-window', async (_event, payload) => {
  latestComplianceWindowPayload = payload || null;
  if (complianceWindow && !complianceWindow.isDestroyed()) {
    try {
      complianceWindow.webContents.send('desktop:compliance-window-data', latestComplianceWindowPayload);
    } catch {}
  }
  return { ok: true };
});

ipcMain.handle('desktop:close-compliance-window', async () => {
  if (complianceWindow && !complianceWindow.isDestroyed()) {
    try {
      complianceWindow.close();
    } catch {}
  }
  complianceWindow = null;
  return { ok: true };
});

ipcMain.handle('desktop:get-compliance-window-data', async () => {
  return latestComplianceWindowPayload;
});

ipcMain.on('desktop:compliance-window-minimize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) win.minimize();
});

ipcMain.handle('desktop:compliance-window-toggle-maximize', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (!win || win.isDestroyed()) return { isMaximized: false };
  if (win.isMaximized()) {
    win.unmaximize();
  } else {
    win.maximize();
  }
  return { isMaximized: win.isMaximized() };
});

ipcMain.on('desktop:compliance-window-close', (event) => {
  const win = BrowserWindow.fromWebContents(event.sender);
  if (win && !win.isDestroyed()) win.close();
});

ipcMain.handle('desktop:opt4-get-status', async () => {
  try {
    return await getOption4Status(app);
  } catch (err) {
    return {
      ok: false,
      isWindows: process.platform === 'win32',
      calibration: null,
      templateAvailable: false,
      templateSource: 'none',
      firefoxOpen: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

ipcMain.handle('desktop:opt4-check-ready', async () => {
  try {
    return await checkOption4Ready(app);
  } catch (err) {
    return {
      ok: false,
      code: 'CHECK_FAILED',
      title: 'Check Failed',
      message: err instanceof Error ? err.message : String(err),
    };
  }
});

ipcMain.handle('desktop:opt4-calibrate', async () => {
  try {
    return await runOption4Calibration(app);
  } catch (err) {
    return {
      ok: false,
      code: 'CALIBRATE_FAILED',
      title: 'Calibration Failed',
      message: err instanceof Error ? err.message : String(err),
    };
  }
});

ipcMain.handle('desktop:opt4-export-xml', async (_event, payload) => {
  try {
    return await exportOption4Xml(app, payload);
  } catch (err) {
    return {
      ok: false,
      code: 'EXPORT_FAILED',
      title: 'XML Export Failed',
      message: err instanceof Error ? err.message : String(err),
    };
  }
});

ipcMain.handle('desktop:opt4-attach-xml', async (_event, payload) => {
  try {
    return await attachOption4Xml(app, payload);
  } catch (err) {
    return {
      ok: false,
      code: 'ATTACH_FAILED',
      title: 'Attach Failed',
      message: err instanceof Error ? err.message : String(err),
    };
  }
});

function resolveBundledFirefoxExtensionDir() {
  const candidates = [
    path.join(resolveDistDir(), 'firefox-extension'),
    path.join(__dirname, '..', 'dist', 'firefox-extension'),
    path.join(__dirname, '..', 'public', 'firefox-extension'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir;
  }
  return '';
}

function findInstalledFirefoxExe() {
  if (process.platform === 'win32') {
    const candidates = [
      'C:\\Program Files\\Mozilla Firefox\\firefox.exe',
      'C:\\Program Files (x86)\\Mozilla Firefox\\firefox.exe',
    ];
    if (process.env.LOCALAPPDATA) {
      candidates.push(path.join(process.env.LOCALAPPDATA, 'Mozilla Firefox', 'firefox.exe'));
    }
    for (const exe of candidates) {
      if (fs.existsSync(exe)) return exe;
    }
    return '';
  }
  if (process.platform === 'darwin') {
    const macApp = '/Applications/Firefox.app/Contents/MacOS/firefox';
    return fs.existsSync(macApp) ? macApp : '';
  }
  return '';
}

function resolveInternalExtensionDir(subfolderName) {
  let baseDir;
  try {
    baseDir = app.getPath('userData');
  } catch {
    baseDir = path.join(os.tmpdir(), 'URC-WESM-Suite');
  }
  return path.join(baseDir, 'extensions', subfolderName);
}

function extractBundledFirefoxExtension() {
  const sourceDir = resolveBundledFirefoxExtensionDir();
  if (!sourceDir) {
    return { ok: false, error: 'Bundled Firefox extension files were not found in this app build.' };
  }

  const targetDir = resolveInternalExtensionDir('firefox');
  fs.mkdirSync(targetDir, { recursive: true });

  const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
  let fileCount = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const srcFile = path.join(sourceDir, entry.name);
    const dstFile = path.join(targetDir, entry.name);
    fs.copyFileSync(srcFile, dstFile);
    fileCount++;
  }

  const manifestPath = path.join(targetDir, 'manifest.json');
  let version = '';
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (parsed && typeof parsed.version === 'string') version = parsed.version;
  } catch {
    // ignore version parse failure
  }

  try {
    clipboard.writeText(manifestPath);
  } catch {
    // ignore clipboard errors
  }

  return { ok: true, folderPath: targetDir, manifestPath, fileCount, version };
}

function launchFirefoxDebuggingUrl(debugUrl) {
  const firefoxExe = findInstalledFirefoxExe();
  if (!firefoxExe) return false;
  try {
    const child = spawn(firefoxExe, [debugUrl], {
      detached: true,
      stdio: 'ignore',
      windowsHide: false,
    });
    child.unref();
    return true;
  } catch {
    return false;
  }
}

ipcMain.handle('desktop:prepare-firefox-extension', async (_event, payload) => {
  try {
    const extracted = extractBundledFirefoxExtension();
    if (!extracted.ok) return extracted;
    if (payload?.reveal !== false) {
      try {
        shell.showItemInFolder(extracted.manifestPath);
      } catch {
        // ignore Explorer reveal failure
      }
    }
    return extracted;
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

function resolveBundledChromiumExtensionDir() {
  const candidates = [
    path.join(resolveDistDir(), 'chromium-extension'),
    path.join(__dirname, '..', 'dist', 'chromium-extension'),
    path.join(__dirname, '..', 'public', 'chromium-extension'),
  ];
  for (const dir of candidates) {
    if (fs.existsSync(path.join(dir, 'manifest.json'))) return dir;
  }
  return '';
}

function findInstalledChromiumExe(browser) {
  if (process.platform === 'win32') {
    const candidates =
      browser === 'edge'
        ? [
            'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
            'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
          ]
        : [
            'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
            'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
            ...(process.env.LOCALAPPDATA
              ? [path.join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe')]
              : []),
          ];
    for (const exe of candidates) {
      if (fs.existsSync(exe)) return exe;
    }
    return '';
  }
  return '';
}

function extractBundledChromiumExtension() {
  const sourceDir = resolveBundledChromiumExtensionDir();
  if (!sourceDir) {
    return { ok: false, error: 'Bundled Chrome/Edge extension files were not found in this app build.' };
  }

  const targetDir = resolveInternalExtensionDir('chromium');
  fs.mkdirSync(targetDir, { recursive: true });

  const entries = fs.readdirSync(sourceDir, { withFileTypes: true });
  let fileCount = 0;
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    fs.copyFileSync(path.join(sourceDir, entry.name), path.join(targetDir, entry.name));
    fileCount++;
  }

  const manifestPath = path.join(targetDir, 'manifest.json');
  let version = '';
  try {
    const parsed = JSON.parse(fs.readFileSync(manifestPath, 'utf8'));
    if (parsed && typeof parsed.version === 'string') version = parsed.version;
  } catch {}

  try {
    clipboard.writeText(targetDir);
  } catch {}

  return { ok: true, folderPath: targetDir, manifestPath, fileCount, version };
}

ipcMain.handle('desktop:prepare-chromium-extension', async (_event, payload) => {
  try {
    const browser = payload?.browser === 'edge' ? 'edge' : 'chrome';
    const extensionsUrl = browser === 'edge' ? 'edge://extensions' : 'chrome://extensions';
    const extracted = extractBundledChromiumExtension();
    if (!extracted.ok) return extracted;

    let browserLaunched = false;
    if (payload?.openBrowser !== false) {
      const exe = findInstalledChromiumExe(browser);
      if (exe) {
        try {
          const child = spawn(exe, [extensionsUrl], {
            detached: true,
            stdio: 'ignore',
            windowsHide: false,
          });
          child.unref();
          browserLaunched = true;
        } catch {}
      }
    }

    if (payload?.reveal !== false) {
      try {
        shell.openPath(extracted.folderPath);
      } catch {}
    }

    return {
      ...extracted,
      browser,
      browserLaunched,
      extensionsUrl,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

ipcMain.handle('desktop:open-firefox-debugging', async () => {
  const debugUrl = 'about:debugging#/runtime/this-firefox';
  try {
    clipboard.writeText(debugUrl);
  } catch {
    // ignore clipboard errors
  }
  const launched = launchFirefoxDebuggingUrl(debugUrl);
  return { ok: true, launched, debugUrl };
});

ipcMain.handle('desktop:read-clipboard', () => {
  try {
    return {
      ok: true,
      text: clipboard.readText() || '',
      html: clipboard.readHTML() || '',
    };
  } catch (err) {
    return {
      ok: false,
      text: '',
      html: '',
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

function autoLoadFirefoxTemporaryAddon(manifestPath) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ autoLoadStatus: 'UNSUPPORTED' });
      return;
    }

    const psPath = path.join(os.tmpdir(), `urc_wesm_ff_autoload_${Date.now()}.ps1`);
    const psScript = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      'Add-Type -AssemblyName UIAutomationClient',
      'Add-Type -AssemblyName UIAutomationTypes',
      "Add-Type -TypeDefinition @'",
      'using System;',
      'using System.Runtime.InteropServices;',
      'using System.Text;',
      'public class FfAuto {',
      '  public delegate bool EnumWindowsProc(IntPtr h, IntPtr l);',
      '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc e, IntPtr l);',
      '  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, EnumWindowsProc e, IntPtr l);',
      '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);',
      '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
      '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
      '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);',
      '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);',
      '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);',
      '  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);',
      '  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int m);',
      '  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int m);',
      '  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr d, int id);',
      '  [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageW")] public static extern IntPtr SendText(IntPtr h, uint m, IntPtr w, string l);',
      '  [DllImport("user32.dll", EntryPoint="SendMessageW")] public static extern IntPtr SendMsg(IntPtr h, uint m, IntPtr w, IntPtr l);',
      '  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);',
      '  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);',
      '  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);',
      '  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);',
      '  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);',
      '  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }',
      '  public static string Cls(IntPtr h) { var sb = new StringBuilder(128); GetClassName(h, sb, 128); return sb.ToString(); }',
      '  public static string Txt(IntPtr h) { var sb = new StringBuilder(256); GetWindowText(h, sb, 256); return sb.ToString(); }',
      '  public static uint Pid(IntPtr h) { uint p = 0; GetWindowThreadProcessId(h, out p); return p; }',
      '  public static void CloseDebuggingTabIfFocused() {',
      '    IntPtr fg = GetForegroundWindow();',
      '    if (fg == IntPtr.Zero) return;',
      '    if (!Cls(fg).Equals("MozillaWindowClass", StringComparison.OrdinalIgnoreCase)) return;',
      '    if (Txt(fg).IndexOf("Debugging", StringComparison.OrdinalIgnoreCase) < 0) return;',
      '    keybd_event(0x11, 0, 0, UIntPtr.Zero);',
      '    keybd_event(0x57, 0, 0, UIntPtr.Zero);',
      '    System.Threading.Thread.Sleep(40);',
      '    keybd_event(0x57, 0, 2, UIntPtr.Zero);',
      '    keybd_event(0x11, 0, 2, UIntPtr.Zero);',
      '  }',
      '  public static void ClickAt(int x, int y) {',
      '    POINT oldP; GetCursorPos(out oldP);',
      '    SetCursorPos(x, y); System.Threading.Thread.Sleep(45);',
      '    mouse_event(2, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(40);',
      '    mouse_event(4, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(45);',
      '    SetCursorPos(oldP.X, oldP.Y);',
      '  }',
      '  public static IntPtr FindEdit(IntPtr dlg) {',
      '    IntPtr direct = GetDlgItem(dlg, 1148);',
      '    if (direct != IntPtr.Zero && Cls(direct).Equals("Edit", StringComparison.OrdinalIgnoreCase)) return direct;',
      '    IntPtr found = IntPtr.Zero;',
      '    EnumChildWindows(dlg, (c, l) => {',
      '      if (Cls(c).Equals("ComboBoxEx32", StringComparison.OrdinalIgnoreCase)) {',
      '        EnumChildWindows(c, (cc, ll) => {',
      '          if (Cls(cc).Equals("Edit", StringComparison.OrdinalIgnoreCase)) { found = cc; return false; }',
      '          return true;',
      '        }, IntPtr.Zero);',
      '        if (found != IntPtr.Zero) return false;',
      '      }',
      '      return true;',
      '    }, IntPtr.Zero);',
      '    if (found != IntPtr.Zero) return found;',
      '    EnumChildWindows(dlg, (c, l) => {',
      '      if (Cls(c).Equals("Edit", StringComparison.OrdinalIgnoreCase)) { found = c; return false; }',
      '      return true;',
      '    }, IntPtr.Zero);',
      '    return found;',
      '  }',
      '}',
      "'@",
      '$manifestPath = $env:URC_MANIFEST_PATH',
      'if (-not $manifestPath -or -not (Test-Path -LiteralPath $manifestPath)) { Write-Output "NO_MANIFEST"; exit 0 }',
      'function Get-FirefoxTopWindows {',
      '  $ffPids = @{}',
      '  Get-Process -Name firefox -ErrorAction SilentlyContinue | ForEach-Object { $ffPids[[uint32]$_.Id] = $true }',
      '  $list = New-Object System.Collections.Generic.List[IntPtr]',
      '  $fg = [FfAuto]::GetForegroundWindow()',
      '  $cb = [FfAuto+EnumWindowsProc]{',
      '    param($h, $l)',
      '    if ([FfAuto]::IsWindowVisible($h)) {',
      '      $c = [FfAuto]::Cls($h)',
      '      if ($c -eq "MozillaWindowClass" -and $ffPids.ContainsKey([FfAuto]::Pid($h))) {',
      '        if ($h -eq $fg) { $list.Insert(0, $h) } else { $list.Add($h) }',
      '      }',
      '    }',
      '    return $true',
      '  }',
      '  [void][FfAuto]::EnumWindows($cb, [IntPtr]::Zero)',
      '  return ,$list',
      '}',
      'function Get-FirefoxOpenDialog {',
      '  $ffPids = @{}',
      '  Get-Process -Name firefox -ErrorAction SilentlyContinue | ForEach-Object { $ffPids[[uint32]$_.Id] = $true }',
      '  $script:foundDlg = [IntPtr]::Zero',
      '  $cb = [FfAuto+EnumWindowsProc]{',
      '    param($h, $l)',
      '    if ([FfAuto]::IsWindowVisible($h) -and [FfAuto]::Cls($h) -eq "#32770" -and $ffPids.ContainsKey([FfAuto]::Pid($h))) {',
      '      $e = [FfAuto]::FindEdit($h)',
      '      if ($e -ne [IntPtr]::Zero) { $script:foundDlg = $h; return $false }',
      '    }',
      '    return $true',
      '  }',
      '  [void][FfAuto]::EnumWindows($cb, [IntPtr]::Zero)',
      '  return $script:foundDlg',
      '}',
      '$ae = [System.Windows.Automation.AutomationElement]',
      '$btnCond = New-Object System.Windows.Automation.PropertyCondition($ae::ControlTypeProperty, [System.Windows.Automation.ControlType]::Button)',
      '$docCond = New-Object System.Windows.Automation.PropertyCondition($ae::ControlTypeProperty, [System.Windows.Automation.ControlType]::Document)',
      '$clicked = $false',
      '$sawWin = $false',
      '$deadline = (Get-Date).AddSeconds(9)',
      'Start-Sleep -Milliseconds 700',
      'while ((Get-Date) -lt $deadline -and -not $clicked) {',
      '  $wins = Get-FirefoxTopWindows',
      '  if ($wins.Count -gt 0) { $sawWin = $true }',
      '  foreach ($w in $wins) {',
      '    try {',
      '      $root = $ae::FromHandle($w)',
      '      if (-not $root) { continue }',
      '      $searchRoots = New-Object System.Collections.Generic.List[object]',
      '      $docs = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, $docCond)',
      '      foreach ($d in $docs) {',
      '        $dn = ""',
      '        try { $dn = [string]$d.Current.Name } catch {}',
      '        if ($dn -match "Debugging|about:debugging") { $searchRoots.Insert(0, $d) }',
      '      }',
      '      if ($searchRoots.Count -eq 0) { $searchRoots.Add($root) }',
      '      foreach ($sr in $searchRoots) {',
      '        $btns = $sr.FindAll([System.Windows.Automation.TreeScope]::Descendants, $btnCond)',
      '        foreach ($b in $btns) {',
      '          $bn = ""',
      '          try { $bn = [string]$b.Current.Name } catch {}',
      '          if ($bn -match "Load Temporary Add-on") {',
      '            $inv = $null',
      '            if ($b.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$inv) -and $inv) {',
      '              $inv.Invoke()',
      '              $clicked = $true',
      '              break',
      '            }',
      '            $rect = $b.Current.BoundingRectangle',
      '            if ($rect.Width -gt 4 -and $rect.Height -gt 4) {',
      '              if ([FfAuto]::IsIconic($w)) { [void][FfAuto]::ShowWindow($w, 9); Start-Sleep -Milliseconds 200 }',
      '              [void][FfAuto]::SetForegroundWindow($w)',
      '              [void][FfAuto]::BringWindowToTop($w)',
      '              Start-Sleep -Milliseconds 120',
      '              $cx = [int]($rect.Left + ($rect.Width / 2))',
      '              $cy = [int]($rect.Top + ($rect.Height / 2))',
      '              [FfAuto]::ClickAt($cx, $cy)',
      '              $clicked = $true',
      '              break',
      '            }',
      '          }',
      '        }',
      '        if ($clicked) { break }',
      '      }',
      '    } catch {}',
      '    if ($clicked) { break }',
      '  }',
      '  if (-not $clicked) { Start-Sleep -Milliseconds 350 }',
      '}',
      'if (-not $clicked) {',
      '  if ($sawWin) { Write-Output "BTN_NOT_FOUND" } else { Write-Output "NO_FIREFOX_WIN" }',
      '  exit 0',
      '}',
      '$dlg = [IntPtr]::Zero',
      '$dlgDeadline = (Get-Date).AddSeconds(6)',
      'while ((Get-Date) -lt $dlgDeadline) {',
      '  $dlg = Get-FirefoxOpenDialog',
      '  if ($dlg -ne [IntPtr]::Zero) { break }',
      '  Start-Sleep -Milliseconds 200',
      '}',
      'if ($dlg -eq [IntPtr]::Zero) { Write-Output "BTN_CLICKED_NO_DIALOG"; exit 0 }',
      'Start-Sleep -Milliseconds 200',
      '$edit = [FfAuto]::FindEdit($dlg)',
      'if ($edit -eq [IntPtr]::Zero) { Write-Output "DIALOG_OPENED"; exit 0 }',
      '[void][FfAuto]::SetForegroundWindow($dlg)',
      '[void][FfAuto]::SendText($edit, 0x000C, [IntPtr]::Zero, $manifestPath)',
      'Start-Sleep -Milliseconds 150',
      '$openBtn = [FfAuto]::GetDlgItem($dlg, 1)',
      'if ($openBtn -ne [IntPtr]::Zero) {',
      '  [void][FfAuto]::SendMsg($openBtn, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)',
      '} else {',
      '  [void][FfAuto]::PostMessage($edit, 0x0100, [IntPtr]0x0D, [IntPtr]::Zero)',
      '  [void][FfAuto]::PostMessage($edit, 0x0101, [IntPtr]0x0D, [IntPtr]::Zero)',
      '}',
      'Start-Sleep -Milliseconds 600',
      '$stillOpen = Get-FirefoxOpenDialog',
      'if ($stillOpen -eq [IntPtr]::Zero) {',
      '  Start-Sleep -Milliseconds 250',
      '  [FfAuto]::CloseDebuggingTabIfFocused()',
      '  Write-Output "AUTO_LOADED"',
      '} else {',
      '  Write-Output "DIALOG_OPENED"',
      '}',
    ].join('\r\n');

    let finished = false;
    const cleanup = () => {
      try {
        if (fs.existsSync(psPath)) fs.unlinkSync(psPath);
      } catch {
        // ignore cleanup errors
      }
    };
    const done = (status) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve({ autoLoadStatus: status });
    };

    try {
      fs.writeFileSync(psPath, psScript, 'utf8');
    } catch {
      done('SCRIPT_ERROR');
      return;
    }

    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', psPath],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
        env: { ...process.env, URC_MANIFEST_PATH: manifestPath },
      }
    );

    let stdout = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      done('TIMEOUT');
    }, 18000);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk || '');
    });
    child.on('error', () => {
      clearTimeout(timer);
      done('SCRIPT_ERROR');
    });
    child.on('close', () => {
      clearTimeout(timer);
      const token =
        stdout
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .pop() || 'BTN_NOT_FOUND';
      done(token);
    });
  });
}

function sendFirefoxSetupProgress(percent, label) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('desktop:firefox-setup-progress', { percent, label });
    }
  } catch {
    // ignore closed window
  }
}

ipcMain.handle('desktop:quick-setup-firefox-extension', async () => {
  const debugUrl = 'about:debugging#/runtime/this-firefox';
  try {
    sendFirefoxSetupProgress(18, 'Preparing connection...');
    const extracted = extractBundledFirefoxExtension();
    if (!extracted.ok) return extracted;

    sendFirefoxSetupProgress(42, 'Connecting to Firefox...');
    const firefoxLaunched = launchFirefoxDebuggingUrl(debugUrl);
    if (!firefoxLaunched) {
      sendFirefoxSetupProgress(100, 'Firefox not detected');
      return {
        ...extracted,
        firefoxLaunched: false,
        autoLoadStatus: 'NO_FIREFOX_EXE',
        debugUrl,
      };
    }

    sendFirefoxSetupProgress(68, 'Setting up bridge...');
    const { autoLoadStatus } = await autoLoadFirefoxTemporaryAddon(extracted.manifestPath);
    if (autoLoadStatus === 'AUTO_LOADED') {
      sendFirefoxSetupProgress(92, 'Finalizing connection...');
    } else {
      sendFirefoxSetupProgress(100, 'Could not connect automatically');
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      } catch {
        // ignore focus errors
      }
    }

    return {
      ...extracted,
      firefoxLaunched: true,
      autoLoadStatus,
      debugUrl,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

function autoLoadChromiumUnpackedExtension(browser, folderPath) {
  return new Promise((resolve) => {
    if (process.platform !== 'win32') {
      resolve({ autoLoadStatus: 'UNSUPPORTED' });
      return;
    }

    const procName = browser === 'edge' ? 'msedge' : 'chrome';
    const psPath = path.join(os.tmpdir(), `urc_wesm_cr_autoload_${Date.now()}.ps1`);
    const psScript = [
      "$ErrorActionPreference = 'SilentlyContinue'",
      'Add-Type -AssemblyName UIAutomationClient',
      'Add-Type -AssemblyName UIAutomationTypes',
      'Add-Type -AssemblyName System.Windows.Forms',
      "Add-Type -TypeDefinition @'",
      'using System;',
      'using System.Collections.Generic;',
      'using System.Runtime.InteropServices;',
      'using System.Text;',
      'public class CrAuto {',
      '  public delegate bool EnumWindowsProc(IntPtr h, IntPtr l);',
      '  [DllImport("user32.dll")] public static extern bool SetProcessDPIAware();',
      '  [DllImport("user32.dll")] public static extern IntPtr SendMessageTimeout(IntPtr h, uint m, IntPtr w, IntPtr l, uint f, uint t, out IntPtr r);',
      '  [DllImport("oleacc.dll")] public static extern int AccessibleObjectFromWindow(IntPtr hwnd, uint dwId, ref Guid riid, [MarshalAs(UnmanagedType.IUnknown)] out object ppvObject);',
      '  [DllImport("user32.dll")] public static extern bool EnumWindows(EnumWindowsProc e, IntPtr l);',
      '  [DllImport("user32.dll")] public static extern bool EnumChildWindows(IntPtr p, EnumWindowsProc e, IntPtr l);',
      '  [DllImport("user32.dll")] public static extern uint GetWindowThreadProcessId(IntPtr h, out uint p);',
      '  [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();',
      '  [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr h);',
      '  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);',
      '  [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int c);',
      '  [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);',
      '  [DllImport("user32.dll")] public static extern bool BringWindowToTop(IntPtr h);',
      '  [DllImport("user32.dll")] public static extern IntPtr SetFocus(IntPtr h);',
      '  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);',
      '  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetClassName(IntPtr h, StringBuilder s, int m);',
      '  [DllImport("user32.dll", CharSet=CharSet.Unicode)] public static extern int GetWindowText(IntPtr h, StringBuilder s, int m);',
      '  [DllImport("user32.dll")] public static extern IntPtr GetDlgItem(IntPtr d, int id);',
      '  [DllImport("user32.dll", CharSet=CharSet.Unicode, EntryPoint="SendMessageW")] public static extern IntPtr SendText(IntPtr h, uint m, IntPtr w, string l);',
      '  [DllImport("user32.dll", EntryPoint="SendMessageW")] public static extern IntPtr SendMsg(IntPtr h, uint m, IntPtr w, IntPtr l);',
      '  [DllImport("user32.dll")] public static extern bool PostMessage(IntPtr h, uint m, IntPtr w, IntPtr l);',
      '  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);',
      '  [DllImport("user32.dll")] public static extern bool GetCursorPos(out POINT p);',
      '  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, uint d, UIntPtr e);',
      '  [DllImport("user32.dll")] public static extern void keybd_event(byte vk, byte scan, uint flags, UIntPtr extra);',
      '  [StructLayout(LayoutKind.Sequential)] public struct POINT { public int X; public int Y; }',
      '  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int Left; public int Top; public int Right; public int Bottom; }',
      '  public static string Cls(IntPtr h) { var sb = new StringBuilder(128); GetClassName(h, sb, 128); return sb.ToString(); }',
      '  public static string Txt(IntPtr h) { var sb = new StringBuilder(256); GetWindowText(h, sb, 256); return sb.ToString(); }',
      '  public static uint Pid(IntPtr h) { uint p = 0; GetWindowThreadProcessId(h, out p); return p; }',
      '  public static List<IntPtr> GetRenderHosts(IntPtr topWin) {',
      '    var list = new List<IntPtr>();',
      '    EnumChildWindows(topWin, (c, l) => {',
      '      string cls = Cls(c);',
      '      if (cls.Equals("Chrome_RenderWidgetHostHWND", StringComparison.OrdinalIgnoreCase)) {',
      '        list.Add(c);',
      '      }',
      '      return true;',
      '    }, IntPtr.Zero);',
      '    return list;',
      '  }',
      '  public static void WakeChromiumA11y(IntPtr topWin) {',
      '    try {',
      '      Guid iid = new Guid("618736e0-3c3d-11cf-810c-00aa00389b71");',
      '      object acc = null;',
      '      AccessibleObjectFromWindow(topWin, 0xFFFFFFFCu, ref iid, out acc);',
      '      IntPtr res;',
      '      SendMessageTimeout(topWin, 0x003D, IntPtr.Zero, (IntPtr)(-25), 2, 150, out res);',
      '      SendMessageTimeout(topWin, 0x003D, IntPtr.Zero, (IntPtr)(-4), 2, 150, out res);',
      '      foreach (var rh in GetRenderHosts(topWin)) {',
      '        object rAcc = null;',
      '        AccessibleObjectFromWindow(rh, 0xFFFFFFFCu, ref iid, out rAcc);',
      '        SendMessageTimeout(rh, 0x003D, IntPtr.Zero, (IntPtr)(-25), 2, 150, out res);',
      '        SendMessageTimeout(rh, 0x003D, IntPtr.Zero, (IntPtr)(-4), 2, 150, out res);',
      '      }',
      '    } catch {}',
      '  }',
      '  public static void SendCtrlKey(byte vk) {',
      '    keybd_event(0x11, 0, 0, UIntPtr.Zero);',
      '    keybd_event(vk, 0, 0, UIntPtr.Zero);',
      '    System.Threading.Thread.Sleep(45);',
      '    keybd_event(vk, 0, 2, UIntPtr.Zero);',
      '    keybd_event(0x11, 0, 2, UIntPtr.Zero);',
      '  }',
      '  public static void PressEnter() {',
      '    keybd_event(0x0D, 0, 0, UIntPtr.Zero);',
      '    System.Threading.Thread.Sleep(45);',
      '    keybd_event(0x0D, 0, 2, UIntPtr.Zero);',
      '  }',
      '  public static void CloseExtensionsTabIfFocused() {',
      '    IntPtr fg = GetForegroundWindow();',
      '    if (fg == IntPtr.Zero) return;',
      '    if (!Cls(fg).Equals("Chrome_WidgetWin_1", StringComparison.OrdinalIgnoreCase)) return;',
      '    if (Txt(fg).IndexOf("Extensions", StringComparison.OrdinalIgnoreCase) < 0) return;',
      '    SendCtrlKey(0x57);',
      '  }',
      '  public static void ClickAt(int x, int y) {',
      '    POINT oldP; GetCursorPos(out oldP);',
      '    SetCursorPos(x, y); System.Threading.Thread.Sleep(45);',
      '    mouse_event(2, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(40);',
      '    mouse_event(4, 0, 0, 0, UIntPtr.Zero); System.Threading.Thread.Sleep(45);',
      '    SetCursorPos(oldP.X, oldP.Y);',
      '  }',
      '  public static IntPtr FindFolderEdit(IntPtr dlg) {',
      '    foreach (int id in new int[] { 1152, 1148 }) {',
      '      IntPtr d = GetDlgItem(dlg, id);',
      '      if (d != IntPtr.Zero && Cls(d).Equals("Edit", StringComparison.OrdinalIgnoreCase)) return d;',
      '    }',
      '    IntPtr found = IntPtr.Zero;',
      '    EnumChildWindows(dlg, (c, l) => {',
      '      if (Cls(c).Equals("ComboBoxEx32", StringComparison.OrdinalIgnoreCase)) {',
      '        EnumChildWindows(c, (cc, ll) => {',
      '          if (Cls(cc).Equals("Edit", StringComparison.OrdinalIgnoreCase)) { found = cc; return false; }',
      '          return true;',
      '        }, IntPtr.Zero);',
      '        if (found != IntPtr.Zero) return false;',
      '      }',
      '      return true;',
      '    }, IntPtr.Zero);',
      '    if (found != IntPtr.Zero) return found;',
      '    EnumChildWindows(dlg, (c, l) => {',
      '      if (Cls(c).Equals("Edit", StringComparison.OrdinalIgnoreCase)) { found = c; return false; }',
      '      return true;',
      '    }, IntPtr.Zero);',
      '    return found;',
      '  }',
      '}',
      "'@",
      '[void][CrAuto]::SetProcessDPIAware()',
      '$folderPath = $env:URC_EXT_FOLDER',
      '$procName = $env:URC_BROWSER_PROC',
      '$extUrl = $env:URC_EXT_URL',
      'if (-not $folderPath -or -not (Test-Path -LiteralPath $folderPath)) { Write-Output "NO_FOLDER"; exit 0 }',
      'function Get-ExtensionsWindows {',
      '  $pids = @{}',
      '  Get-Process -Name $procName -ErrorAction SilentlyContinue | ForEach-Object { $pids[[uint32]$_.Id] = $true }',
      '  $extList = New-Object System.Collections.Generic.List[IntPtr]',
      '  $otherList = New-Object System.Collections.Generic.List[IntPtr]',
      '  $fg = [CrAuto]::GetForegroundWindow()',
      '  $cb = [CrAuto+EnumWindowsProc]{',
      '    param($h, $l)',
      '    if ([CrAuto]::IsWindowVisible($h)) {',
      '      if ([CrAuto]::Cls($h) -eq "Chrome_WidgetWin_1" -and $pids.ContainsKey([CrAuto]::Pid($h))) {',
      '        $t = [CrAuto]::Txt($h)',
      '        if ($t -match "Extensions") {',
      '          if ($h -eq $fg) { $extList.Insert(0, $h) } else { $extList.Add($h) }',
      '        } elseif ($t.Length -gt 0) {',
      '          $otherList.Add($h)',
      '        }',
      '      }',
      '    }',
      '    return $true',
      '  }',
      '  [void][CrAuto]::EnumWindows($cb, [IntPtr]::Zero)',
      '  return @{ Ext = $extList; Other = $otherList }',
      '}',
      'function Get-BrowserFolderDialog {',
      '  $pids = @{}',
      '  Get-Process -Name $procName -ErrorAction SilentlyContinue | ForEach-Object { $pids[[uint32]$_.Id] = $true }',
      '  $script:foundDlg = [IntPtr]::Zero',
      '  $cb = [CrAuto+EnumWindowsProc]{',
      '    param($h, $l)',
      '    if ([CrAuto]::IsWindowVisible($h) -and [CrAuto]::Cls($h) -eq "#32770" -and $pids.ContainsKey([CrAuto]::Pid($h))) {',
      '      $e = [CrAuto]::FindFolderEdit($h)',
      '      if ($e -ne [IntPtr]::Zero) { $script:foundDlg = $h; return $false }',
      '    }',
      '    return $true',
      '  }',
      '  [void][CrAuto]::EnumWindows($cb, [IntPtr]::Zero)',
      '  return $script:foundDlg',
      '}',
      'function Activate-UiaElement($el, $win) {',
      '  $inv = $null',
      '  if ($el.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$inv) -and $inv) {',
      '    $inv.Invoke(); return $true',
      '  }',
      '  $rect = $el.Current.BoundingRectangle',
      '  if ($rect.Width -gt 4 -and $rect.Height -gt 4) {',
      '    if ([CrAuto]::IsIconic($win)) { [void][CrAuto]::ShowWindow($win, 9); Start-Sleep -Milliseconds 220 }',
      '    [void][CrAuto]::SetForegroundWindow($win)',
      '    [void][CrAuto]::BringWindowToTop($win)',
      '    Start-Sleep -Milliseconds 140',
      '    [CrAuto]::ClickAt([int]($rect.Left + ($rect.Width / 2)), [int]($rect.Top + ($rect.Height / 2)))',
      '    return $true',
      '  }',
      '  return $false',
      '}',
      'function Find-And-Trigger-InRoot($root, $win, [ref]$toggledDevMode, [ref]$openedNav) {',
      '  $all = $root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)',
      '  if (-not $all -or $all.Count -eq 0) { return $false }',
      '  foreach ($el in $all) {',
      '    $nm = ""; $aid = ""; $en = $false',
      '    try { $nm = [string]$el.Current.Name } catch {}',
      '    try { $aid = [string]$el.Current.AutomationId } catch {}',
      '    try { $en = [bool]$el.Current.IsEnabled } catch {}',
      '    if (($aid -eq "loadUnpacked" -or $nm -match "Load unpacked") -and $en) {',
      '      if (Activate-UiaElement $el $win) { return $true }',
      '    }',
      '  }',
      '  if (-not $toggledDevMode.Value) {',
      '    foreach ($el in $all) {',
      '      $nm = ""; $aid = ""; $en = $false',
      '      try { $nm = [string]$el.Current.Name } catch {}',
      '      try { $aid = [string]$el.Current.AutomationId } catch {}',
      '      try { $en = [bool]$el.Current.IsEnabled } catch {}',
      '      if ($aid -eq "devMode" -or $nm -match "Developer mode") {',
      '        $tp = $null',
      '        if ($el.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$tp) -and $tp) {',
      '          if ($tp.Current.ToggleState -eq [System.Windows.Automation.ToggleState]::Off) {',
      '            $tp.Toggle()',
      '            $toggledDevMode.Value = $true',
      '            Start-Sleep -Milliseconds 650',
      '          } else {',
      '            $toggledDevMode.Value = $true',
      '          }',
      '          return $false',
      '        }',
      '      }',
      '    }',
      '    foreach ($el in $all) {',
      '      $nm = ""; $ct = ""; $en = $false',
      '      try { $nm = [string]$el.Current.Name } catch {}',
      '      try { $ct = [string]$el.Current.ControlType.ProgrammaticName } catch {}',
      '      try { $en = [bool]$el.Current.IsEnabled } catch {}',
      '      if ($nm -match "Developer mode" -and $en -and $ct -match "Button|CheckBox|Custom|Pane") {',
      '        if (Activate-UiaElement $el $win) {',
      '          $toggledDevMode.Value = $true',
      '          Start-Sleep -Milliseconds 650',
      '          return $false',
      '        }',
      '      }',
      '    }',
      '  }',
      '  if (-not $openedNav.Value) {',
      '    foreach ($el in $all) {',
      '      $nm = ""; $ct = ""; $en = $false',
      '      try { $nm = [string]$el.Current.Name } catch {}',
      '      try { $ct = [string]$el.Current.ControlType.ProgrammaticName } catch {}',
      '      try { $en = [bool]$el.Current.IsEnabled } catch {}',
      '      if ($en -and $ct -match "Button" -and $nm -match "Open extensions menu|Main menu|Navigation") {',
      '        if (Activate-UiaElement $el $win) {',
      '          $openedNav.Value = $true',
      '          Start-Sleep -Milliseconds 450',
      '          return $false',
      '        }',
      '      }',
      '    }',
      '  }',
      '  return $false',
      '}',
      '$ae = [System.Windows.Automation.AutomationElement]',
      '$clicked = $false',
      '$toggledDevMode = $false',
      '$openedNav = $false',
      '$navigatedToExt = $false',
      '$sawWin = $false',
      '$sawExtWin = $false',
      '$focusedOnce = $false',
      '$deadline = (Get-Date).AddSeconds(18)',
      '$startAt = Get-Date',
      'Start-Sleep -Milliseconds 900',
      'while ((Get-Date) -lt $deadline -and -not $clicked) {',
      '  $res = Get-ExtensionsWindows',
      '  $extWins = $res.Ext',
      '  $otherWins = $res.Other',
      '  if ($extWins.Count -gt 0) { $sawExtWin = $true; $sawWin = $true }',
      '  elseif ($otherWins.Count -gt 0) { $sawWin = $true }',
      '  if ($extWins.Count -eq 0 -and $otherWins.Count -gt 0 -and -not $navigatedToExt -and $extUrl -and (((Get-Date) - $startAt).TotalSeconds -ge 1.8)) {',
      '    $wNav = $otherWins[0]',
      '    try {',
      '      if ([CrAuto]::IsIconic($wNav)) { [void][CrAuto]::ShowWindow($wNav, 9); Start-Sleep -Milliseconds 220 }',
      '      $wrNav = New-Object CrAuto+RECT',
      '      if ([CrAuto]::GetWindowRect($wNav, [ref]$wrNav) -and ($wrNav.Right - $wrNav.Left) -lt 1050) {',
      '        [void][CrAuto]::ShowWindow($wNav, 3); Start-Sleep -Milliseconds 220',
      '      }',
      '      [void][CrAuto]::SetForegroundWindow($wNav)',
      '      [void][CrAuto]::BringWindowToTop($wNav)',
      '      Start-Sleep -Milliseconds 220',
      '      [System.Windows.Forms.Clipboard]::SetText($extUrl)',
      '      [CrAuto]::SendCtrlKey(0x54)',
      '      Start-Sleep -Milliseconds 280',
      '      [CrAuto]::SendCtrlKey(0x4C)',
      '      Start-Sleep -Milliseconds 140',
      '      [CrAuto]::SendCtrlKey(0x56)',
      '      Start-Sleep -Milliseconds 140',
      '      [CrAuto]::PressEnter()',
      '      Start-Sleep -Milliseconds 250',
      '      [System.Windows.Forms.Clipboard]::SetText($folderPath)',
      '      $navigatedToExt = $true',
      '      Start-Sleep -Milliseconds 700',
      '      continue',
      '    } catch {}',
      '  }',
      '  $targets = if ($extWins.Count -gt 0) { $extWins } elseif (((Get-Date) - $startAt).TotalSeconds -ge 8) { $otherWins } else { $null }',
      '  if ($targets) {',
      '    foreach ($w in $targets) {',
      '      try {',
      '        if (-not $focusedOnce -and [CrAuto]::Txt($w) -match "Extensions") {',
      '          if ([CrAuto]::IsIconic($w)) { [void][CrAuto]::ShowWindow($w, 9); Start-Sleep -Milliseconds 220 }',
      '          $wr = New-Object CrAuto+RECT',
      '          if ([CrAuto]::GetWindowRect($w, [ref]$wr) -and ($wr.Right - $wr.Left) -lt 1050) {',
      '            [void][CrAuto]::ShowWindow($w, 3); Start-Sleep -Milliseconds 220',
      '          }',
      '          [void][CrAuto]::SetForegroundWindow($w)',
      '          [void][CrAuto]::BringWindowToTop($w)',
      '          $focusedOnce = $true',
      '          Start-Sleep -Milliseconds 250',
      '        }',
      '        [CrAuto]::WakeChromiumA11y($w)',
      '        Start-Sleep -Milliseconds 120',
      '        $rhs = [CrAuto]::GetRenderHosts($w)',
      '        foreach ($rh in $rhs) {',
      '          try {',
      '            $rRoot = $ae::FromHandle($rh)',
      '            if ($rRoot -and (Find-And-Trigger-InRoot $rRoot $w ([ref]$toggledDevMode) ([ref]$openedNav))) { $clicked = $true; break }',
      '          } catch {}',
      '        }',
      '        if ($clicked) { break }',
      '        $topRoot = $ae::FromHandle($w)',
      '        if ($topRoot -and (Find-And-Trigger-InRoot $topRoot $w ([ref]$toggledDevMode) ([ref]$openedNav))) { $clicked = $true; break }',
      '      } catch {}',
      '    }',
      '  }',
      '  if (-not $clicked) { Start-Sleep -Milliseconds 400 }',
      '}',
      'if (-not $clicked) {',
      '  if ($sawExtWin) { Write-Output "BTN_NOT_FOUND" } elseif ($sawWin) { Write-Output "EXT_TAB_NOT_FOUND" } else { Write-Output "NO_BROWSER_WIN" }',
      '  exit 0',
      '}',
      '$dlg = [IntPtr]::Zero',
      '$dlgDeadline = (Get-Date).AddSeconds(7)',
      'while ((Get-Date) -lt $dlgDeadline) {',
      '  $dlg = Get-BrowserFolderDialog',
      '  if ($dlg -ne [IntPtr]::Zero) { break }',
      '  Start-Sleep -Milliseconds 200',
      '}',
      'if ($dlg -eq [IntPtr]::Zero) { Write-Output "BTN_CLICKED_NO_DIALOG"; exit 0 }',
      'try { [System.Windows.Forms.Clipboard]::SetText($folderPath) } catch {}',
      'Start-Sleep -Milliseconds 250',
      '$edit = [CrAuto]::FindFolderEdit($dlg)',
      'if ($edit -eq [IntPtr]::Zero) { Write-Output "DIALOG_OPENED"; exit 0 }',
      '[void][CrAuto]::SetForegroundWindow($dlg)',
      'Start-Sleep -Milliseconds 120',
      '$er = New-Object CrAuto+RECT',
      'if ([CrAuto]::GetWindowRect($edit, [ref]$er)) {',
      '  [CrAuto]::ClickAt([int](($er.Left + $er.Right) / 2), [int](($er.Top + $er.Bottom) / 2))',
      '} else {',
      '  [void][CrAuto]::SetFocus($edit)',
      '}',
      'Start-Sleep -Milliseconds 100',
      '[CrAuto]::SendCtrlKey(0x41)',
      'Start-Sleep -Milliseconds 60',
      '[CrAuto]::SendCtrlKey(0x56)',
      'Start-Sleep -Milliseconds 180',
      '$okBtn = [CrAuto]::GetDlgItem($dlg, 1)',
      'if ($okBtn -ne [IntPtr]::Zero) {',
      '  [void][CrAuto]::SendMsg($okBtn, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)',
      '} else {',
      '  [CrAuto]::PressEnter()',
      '}',
      'Start-Sleep -Milliseconds 650',
      '$stillOpen = Get-BrowserFolderDialog',
      'if ($stillOpen -ne [IntPtr]::Zero) {',
      '  [void][CrAuto]::SetForegroundWindow($stillOpen)',
      '  [CrAuto]::PressEnter()',
      '  Start-Sleep -Milliseconds 650',
      '  $stillOpen = Get-BrowserFolderDialog',
      '}',
      'if ($stillOpen -eq [IntPtr]::Zero) {',
      '  Start-Sleep -Milliseconds 350',
      '  [CrAuto]::CloseExtensionsTabIfFocused()',
      '  Write-Output "AUTO_LOADED"',
      '} else {',
      '  Write-Output "DIALOG_OPENED"',
      '}',
    ].join('\r\n');

    let finished = false;
    const cleanup = () => {
      try {
        if (fs.existsSync(psPath)) fs.unlinkSync(psPath);
      } catch {}
    };
    const done = (status) => {
      if (finished) return;
      finished = true;
      cleanup();
      resolve({ autoLoadStatus: status });
    };

    try {
      fs.writeFileSync(psPath, psScript, 'utf8');
    } catch {
      done('SCRIPT_ERROR');
      return;
    }

    const extUrl = browser === 'edge' ? 'edge://extensions' : 'chrome://extensions';
    const child = spawn(
      'powershell.exe',
      ['-NoProfile', '-NonInteractive', '-STA', '-WindowStyle', 'Hidden', '-ExecutionPolicy', 'Bypass', '-File', psPath],
      {
        windowsHide: true,
        stdio: ['ignore', 'pipe', 'ignore'],
        env: {
          ...process.env,
          URC_EXT_FOLDER: folderPath,
          URC_BROWSER_PROC: procName,
          URC_EXT_URL: extUrl,
        },
      }
    );

    let stdout = '';
    const timer = setTimeout(() => {
      try {
        child.kill();
      } catch {}
      done('TIMEOUT');
    }, 28000);

    child.stdout.on('data', (chunk) => {
      stdout += String(chunk || '');
    });
    child.on('error', () => {
      clearTimeout(timer);
      done('SCRIPT_ERROR');
    });
    child.on('close', () => {
      clearTimeout(timer);
      const token =
        stdout
          .split(/\r?\n/)
          .map((s) => s.trim())
          .filter(Boolean)
          .pop() || 'BTN_NOT_FOUND';
      done(token);
    });
  });
}

ipcMain.handle('desktop:quick-setup-chromium-extension', async (_event, payload) => {
  const browser = payload?.browser === 'edge' ? 'edge' : 'chrome';
  const browserLabel = browser === 'edge' ? 'Edge' : 'Chrome';
  const extensionsUrl = browser === 'edge' ? 'edge://extensions' : 'chrome://extensions';
  try {
    sendFirefoxSetupProgress(18, `Preparing ${browserLabel} extension...`);
    const extracted = extractBundledChromiumExtension();
    if (!extracted.ok) return extracted;

    sendFirefoxSetupProgress(40, `Opening ${browserLabel}...`);
    const exe = findInstalledChromiumExe(browser);
    if (!exe) {
      sendFirefoxSetupProgress(100, `${browserLabel} not detected`);
      return {
        ...extracted,
        browser,
        extensionsUrl,
        browserLaunched: false,
        autoLoadStatus: 'NO_BROWSER_EXE',
      };
    }

    try {
      const child = spawn(exe, ['--force-renderer-accessibility', extensionsUrl], {
        detached: true,
        stdio: 'ignore',
        windowsHide: false,
      });
      child.unref();
    } catch {
      sendFirefoxSetupProgress(100, `Could not launch ${browserLabel}`);
      return {
        ...extracted,
        browser,
        extensionsUrl,
        browserLaunched: false,
        autoLoadStatus: 'LAUNCH_ERROR',
      };
    }

    try {
      clipboard.writeText(extracted.folderPath);
    } catch {}

    sendFirefoxSetupProgress(66, `Loading into ${browserLabel}...`);
    const { autoLoadStatus } = await autoLoadChromiumUnpackedExtension(browser, extracted.folderPath);

    if (autoLoadStatus === 'AUTO_LOADED') {
      sendFirefoxSetupProgress(92, 'Finalizing connection...');
    } else {
      sendFirefoxSetupProgress(100, 'Could not finish automatically');
    }

    if (mainWindow && !mainWindow.isDestroyed()) {
      try {
        if (mainWindow.isMinimized()) mainWindow.restore();
        mainWindow.show();
        mainWindow.focus();
      } catch {}
    }

    return {
      ...extracted,
      browser,
      extensionsUrl,
      browserLaunched: true,
      autoLoadStatus,
    };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

ipcMain.handle('desktop:select-ser-folder', async (_event, payload) => {
  try {
    const win = mainWindow && !mainWindow.isDestroyed() ? mainWindow : undefined;
    const rawInit = typeof payload?.initialPath === 'string' ? payload.initialPath.trim() : '';
    const defaultPath = rawInit && fs.existsSync(rawInit) ? path.resolve(rawInit) : getDefaultOutputFolder();
    const title = payload?.reqMonth && payload?.reqDateLabel
      ? `Select Parent SER Folder (with Month subfolders: ${payload.reqMonth}) for ${payload.reqDateLabel}`
      : 'Select Parent SER Folder Containing Month Subfolders';
    const res = await dialog.showOpenDialog(win, {
      title,
      defaultPath,
      properties: ['openDirectory'],
    });
    if (res.canceled || !res.filePaths || res.filePaths.length === 0) {
      return { cancelled: true };
    }
    const folderPath = path.resolve(res.filePaths[0]);
    const folderName = path.basename(folderPath);
    let childDirNames = [];
    try {
      childDirNames = fs
        .readdirSync(folderPath, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => d.name);
    } catch {}
    return { cancelled: false, folderPath, folderName, childDirNames };
  } catch (err) {
    return { cancelled: true, error: err instanceof Error ? err.message : String(err) };
  }
});

const KNOWN_MONTH_TOKENS = [
  'january', 'jan', 'february', 'feb', 'march', 'mar', 'april', 'apr',
  'may', 'june', 'jun', 'july', 'jul', 'august', 'aug',
  'september', 'sep', 'sept', 'october', 'oct', 'november', 'nov', 'december', 'dec',
];

function isAnyKnownMonthFolder(dirName) {
  const lower = String(dirName || '').trim().toLowerCase();
  if (!lower) return false;
  return KNOWN_MONTH_TOKENS.some((tok) =>
    tok.length <= 4 ? lower === tok : lower === tok || lower.includes(tok)
  );
}

function isMonthFolderMatch(dirName, monthFull, monthShort) {
  const lower = String(dirName || '').trim().toLowerCase();
  const mf = String(monthFull || '').trim().toLowerCase();
  const ms = String(monthShort || '').trim().toLowerCase();
  if (!lower || !mf) return false;
  return lower === mf || (Boolean(ms) && lower === ms) || lower.includes(mf);
}

function isDateFolderMatch(dirName, dateTokens) {
  const trimmed = String(dirName || '').trim();
  if (!trimmed) return false;
  return dateTokens.some((tok) => {
    if (!tok) return false;
    return trimmed === tok || new RegExp(`^${tok}(?:\\D|$)`).test(trimmed);
  });
}

function listImmediateSubdirs(dirPath) {
  try {
    return fs
      .readdirSync(dirPath, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith('~$') && d.name !== 'node_modules' && d.name !== '.git')
      .map((d) => ({ name: d.name, fullPath: path.join(dirPath, d.name) }));
  } catch {
    return [];
  }
}

function findMatchingDateDirs(baseDir, dateTokens, maxDepth = 4) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    for (const sub of listImmediateSubdirs(dir)) {
      if (isDateFolderMatch(sub.name, dateTokens)) {
        out.push(sub.fullPath);
      } else {
        walk(sub.fullPath, depth + 1);
      }
    }
  };
  walk(baseDir, 0);
  return out;
}

function collectExcelFilesInDir(baseDir, maxDepth = 3) {
  const out = [];
  const walk = (dir, depth) => {
    if (depth > maxDepth) return;
    let entries = [];
    try {
      entries = fs.readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith('~$') || entry.name === 'node_modules' || entry.name === '.git') continue;
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) {
        walk(full, depth + 1);
      } else if (entry.isFile() && /\.(xlsx|xlsm|xls)$/i.test(entry.name)) {
        out.push({ fullPath: full, name: entry.name });
      }
    }
  };
  walk(baseDir, 0);
  return out;
}

ipcMain.handle('desktop:scan-ser-folder', async (_event, payload) => {
  try {
    const rawPath = typeof payload?.folderPath === 'string' ? payload.folderPath.trim() : '';
    if (!rawPath || !fs.existsSync(rawPath)) {
      return { ok: false, error: 'Selected folder does not exist.' };
    }
    const rootDir = path.resolve(rawPath);
    const folderName = path.basename(rootDir);

    const rawSpecs = Array.isArray(payload?.daySpecs) ? payload.daySpecs : [];
    const fallbackCompactDates = Array.isArray(payload?.compactDates)
      ? payload.compactDates.map((d) => String(d || '').trim()).filter(Boolean)
      : [];

    const daySpecs =
      rawSpecs.length > 0
        ? rawSpecs
            .map((s) => ({
              monthFull: String(s?.monthFull || '').trim(),
              monthShort: String(s?.monthShort || '').trim(),
              dateTokens: Array.isArray(s?.dateTokens)
                ? s.dateTokens.map((t) => String(t || '').trim()).filter(Boolean)
                : [],
            }))
            .filter((s) => s.dateTokens.length > 0)
        : fallbackCompactDates.map((ds) => ({
            monthFull: '',
            monthShort: '',
            dateTokens: [ds],
          }));

    const topSubdirs = listImmediateSubdirs(rootDir);
    const hasMonthSubdirsInRoot = topSubdirs.some((d) => isAnyKnownMonthFolder(d.name));
    const rootIsExplicitMonth = isAnyKnownMonthFolder(folderName);
    const matchedFileMap = new Map();

    const addFile = (fullPath, name) => {
      if (matchedFileMap.has(fullPath)) return;
      matchedFileMap.set(fullPath, {
        fullPath,
        name,
        relativePath: path.relative(rootDir, fullPath).replace(/\\/g, '/'),
      });
    };

    for (const day of daySpecs) {
      const candidateDateDirs = new Set();

      // 1. Month subfolders inside selected parent folder (supports mmmm, MMMM, Mmmm, MMM)
      const monthSubdirs = day.monthFull
        ? topSubdirs.filter((d) => isMonthFolderMatch(d.name, day.monthFull, day.monthShort))
        : [];
      for (const mDir of monthSubdirs) {
        for (const dPath of findMatchingDateDirs(mDir.fullPath, day.dateTokens, 4)) {
          candidateDateDirs.add(dPath);
        }
      }

      // 2. Fallback only if selected rootDir itself is a Month/direct folder without Month subfolders inside
      if (!hasMonthSubdirsInRoot) {
        const rootMatchesMonth =
          !day.monthFull || isMonthFolderMatch(folderName, day.monthFull, day.monthShort);
        const allowDirectDateChildren = rootMatchesMonth || !rootIsExplicitMonth;
        if (allowDirectDateChildren) {
          for (const dSub of topSubdirs) {
            if (isDateFolderMatch(dSub.name, day.dateTokens)) {
              candidateDateDirs.add(dSub.fullPath);
            }
          }
          if (isDateFolderMatch(folderName, day.dateTokens)) {
            candidateDateDirs.add(rootDir);
          }
        }
      }

      // 3. Inside each matched date folder, find Annex C-2 Significant Event Report_<date>_Unit 1/2
      for (const dateDir of candidateDateDirs) {
        const excelInDateDir = collectExcelFilesInDir(dateDir, 3).filter(
          (f) => !/^(WER\s|WESM_Daily|PowerExport|SER_|Resumption_)/i.test(f.name)
        );
        const exactUnitAnnex = excelInDateDir.filter((f) =>
          day.dateTokens.some((tok) =>
            new RegExp(`^Annex\\s*C-2\\s*Significant\\s*Event\\s*Report_${tok}_Unit\\s*[12]`, 'i').test(f.name)
          )
        );
        const picked =
          exactUnitAnnex.length > 0
            ? exactUnitAnnex
            : excelInDateDir.filter((f) => /^Annex\s*C-2\s*Significant\s*Event\s*Report_/i.test(f.name));

        for (const f of picked) {
          addFile(f.fullPath, f.name);
        }
      }
    }

    const files = Array.from(matchedFileMap.values()).map((f) => ({
      name: f.name,
      relativePath: f.relativePath,
      base64: fs.readFileSync(f.fullPath).toString('base64'),
    }));

    return { ok: true, folderPath: rootDir, folderName, files };
  } catch (err) {
    return {
      ok: false,
      error: err instanceof Error ? err.message : String(err),
    };
  }
});

let updateInProgress = false;
let pendingStagedUpdate = null;

function cleanupStagedUpdateFile(staged) {
  if (staged && staged.stagingExe) {
    try {
      if (fs.existsSync(staged.stagingExe)) fs.unlinkSync(staged.stagingExe);
    } catch {}
  }
}

function spawnSelfUpdateInstaller(staged) {
  const { stagingExe, targetExe, tagName, fileSize, totalBytes, sha256 } = staged;

  try {
    fs.writeFileSync(
      getInstalledReleaseMarkerPath(),
      JSON.stringify({
        tagName,
        sha256: sha256 || null,
        updatedAt: new Date().toISOString(),
      }),
      'utf8'
    );
  } catch {
    // non-fatal marker write
  }

  const escapeVbs = (p) => String(p || '').replace(/[\r\n]/g, '').replace(/"/g, '""');
  const safeSrc = escapeVbs(stagingExe);
  const safeDst = escapeVbs(targetExe);
  const vbsPath = path.join(os.tmpdir(), `urc_wesm_self_update_${Date.now()}.vbs`);
  const vbsScript = [
    'On Error Resume Next',
    'Dim fso, sh, src, dst, i, updated, f',
    'Set fso = CreateObject("Scripting.FileSystemObject")',
    'Set sh = CreateObject("WScript.Shell")',
    `src = "${safeSrc}"`,
    `dst = "${safeDst}"`,
    'updated = False',
    'WScript.Sleep 800',
    'For i = 1 To 45',
    '  Err.Clear',
    '  If fso.FileExists(dst) Then',
    '    Set f = fso.GetFile(dst)',
    '    If Err.Number = 0 Then',
    '      If (f.Attributes And 1) = 1 Then f.Attributes = f.Attributes - 1',
    '    End If',
    '    Err.Clear',
    '  End If',
    '  fso.CopyFile src, dst, True',
    '  If Err.Number = 0 Then',
    '    updated = True',
    '    Exit For',
    '  End If',
    '  WScript.Sleep 1000',
    'Next',
    'If updated Then',
    '  Err.Clear',
    '  fso.DeleteFile src, True',
    '  sh.Run """" & dst & """", 1, False',
    'End If',
    'Err.Clear',
    'fso.DeleteFile WScript.ScriptFullName, True',
  ].join('\r\n');
  const vbsBuf = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(vbsScript, 'utf16le')]);
  fs.writeFileSync(vbsPath, vbsBuf);

  sendUpdateProgress({
    active: true,
    tagName,
    stage: 'installing',
    percent: 100,
    downloadedBytes: fileSize,
    totalBytes: totalBytes || fileSize,
    message: `Installing ${tagName} and restarting URC-WESM Suite...`,
  });

  const wscriptExe = process.env.SystemRoot
    ? path.join(process.env.SystemRoot, 'System32', 'wscript.exe')
    : 'wscript.exe';
  const child = spawn(wscriptExe, ['//B', '//Nologo', vbsPath], {
    detached: true,
    windowsHide: true,
    stdio: 'ignore',
  });
  child.unref();

  setTimeout(() => {
    shutdownServer();
    app.quit();
  }, 450);
}

function isAllowedGitHubDownloadUrl(rawUrl) {
  try {
    const parsed = new URL(String(rawUrl || '').trim());
    if (parsed.protocol !== 'https:') return false;
    const host = parsed.hostname.toLowerCase();
    return (
      host === 'github.com' ||
      host === 'objects.githubusercontent.com' ||
      host === 'release-assets.githubusercontent.com' ||
      host.endsWith('.githubusercontent.com')
    );
  } catch {
    return false;
  }
}

function sendUpdateProgress(payload) {
  try {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send('desktop:update-progress', payload);
    }
  } catch {}
}

async function resolveExeDownloadUrl({ owner, repo, tagName, downloadUrl }) {
  if (downloadUrl && isAllowedGitHubDownloadUrl(downloadUrl) && /\.exe(?:$|\?)/i.test(downloadUrl)) {
    return downloadUrl;
  }
  const cleanOwner = String(owner || 'urcwesm').trim();
  const cleanRepo = String(repo || 'WesmSuite_v1.0.0').trim();
  const cleanTag = String(tagName || '').trim();
  if (!/^[A-Za-z0-9_.-]+$/.test(cleanOwner) || !/^[A-Za-z0-9_.-]+$/.test(cleanRepo) || !cleanTag) {
    return null;
  }

  const urlsToTry = [
    `https://github.com/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/releases/expanded_assets/${encodeURIComponent(cleanTag)}`,
    `https://github.com/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/releases/tag/${encodeURIComponent(cleanTag)}`,
  ];

  for (const pageUrl of urlsToTry) {
    try {
      const res = await fetch(pageUrl, {
        headers: { 'User-Agent': 'URC-WESM-Suite-Updater' },
        cache: 'no-store',
      });
      if (!res.ok) continue;
      const html = await res.text();
      const matches = Array.from(html.matchAll(/href="(\/[^"]+\/releases\/download\/[^"]+\.exe(?:\?[^"]*)?)"/gi)).map(
        (m) => `https://github.com${m[1]}`
      );
      if (matches.length > 0) {
        const preferred = matches.find((u) => /URC-WESM-Suite\.exe/i.test(u)) || matches[0];
        if (isAllowedGitHubDownloadUrl(preferred)) {
          return preferred;
        }
      }
    } catch {
      // try next fallback URL
    }
  }
  return null;
}

function resolveTargetExecutablePath() {
  const portableFile = process.env.PORTABLE_EXECUTABLE_FILE;
  if (portableFile && fs.existsSync(portableFile)) {
    return path.resolve(portableFile);
  }
  return path.resolve(app.getPath('exe'));
}

let cachedExeSha256 = null;

function computeFileSha256(filePath) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const stream = fs.createReadStream(filePath);
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('end', () => resolve(hash.digest('hex').toLowerCase()));
    stream.on('error', reject);
  });
}

function getInstalledReleaseMarkerPath() {
  return path.join(app.getPath('userData'), 'installed-release.json');
}

ipcMain.handle('desktop:get-executable-info', async () => {
  try {
    const targetExe = resolveTargetExecutablePath();
    const isPackagedExe = !/^electron(\.exe)?$/i.test(path.basename(targetExe));
    if (!cachedExeSha256 && fs.existsSync(targetExe)) {
      cachedExeSha256 = await computeFileSha256(targetExe);
    }

    let installedTag = null;
    try {
      const markerPath = getInstalledReleaseMarkerPath();
      if (fs.existsSync(markerPath)) {
        const marker = JSON.parse(fs.readFileSync(markerPath, 'utf8'));
        if (
          marker &&
          typeof marker.tagName === 'string' &&
          typeof marker.sha256 === 'string' &&
          cachedExeSha256 &&
          marker.sha256.toLowerCase() === cachedExeSha256.toLowerCase()
        ) {
          installedTag = marker.tagName;
        }
      }
    } catch {
      // ignore corrupted marker
    }

    return {
      sha256: cachedExeSha256,
      installedTag,
      isPackagedExe,
    };
  } catch {
    return {
      sha256: null,
      installedTag: null,
      isPackagedExe: false,
    };
  }
});

ipcMain.handle('desktop:apply-update', async (_event, payload) => {
  if (updateInProgress) {
    return { ok: false, error: 'An update is already downloading.' };
  }

  const tagName = String(payload?.tagName || '').trim() || 'latest';
  let stagingExe = '';

  try {
    updateInProgress = true;
    sendUpdateProgress({
      active: true,
      tagName,
      stage: 'starting',
      percent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      message: `Locating ${tagName} update package...`,
    });

    if (process.platform !== 'win32') {
      throw new Error('Automatic EXE self-update is only supported on Windows.');
    }

    const targetExe = resolveTargetExecutablePath();
    if (/^electron(\.exe)?$/i.test(path.basename(targetExe))) {
      throw new Error('Cannot auto-replace unpackaged Electron runtime. Run the packaged URC-WESM-Suite.exe build.');
    }

    try {
      fs.accessSync(path.dirname(targetExe), fs.constants.W_OK);
    } catch {
      throw new Error(
        `Write permission denied for "${path.dirname(targetExe)}". Move URC-WESM-Suite.exe to Desktop or Documents to auto-update.`
      );
    }

    const exeUrl = await resolveExeDownloadUrl({
      owner: payload?.owner,
      repo: payload?.repo,
      tagName,
      downloadUrl: payload?.downloadUrl,
    });

    if (!exeUrl || !isAllowedGitHubDownloadUrl(exeUrl)) {
      throw new Error(`No downloadable URC-WESM-Suite.exe asset found in release ${tagName}.`);
    }

    const response = await fetch(exeUrl, {
      redirect: 'follow',
      headers: { 'User-Agent': 'URC-WESM-Suite-Updater' },
    });

    if (!response.ok || !response.body) {
      throw new Error(`Failed to download update (${response.status} ${response.statusText}).`);
    }

    if (response.url && !isAllowedGitHubDownloadUrl(response.url)) {
      throw new Error('Blocked redirect to unexpected download host.');
    }

    const totalBytes = Number(response.headers.get('content-length') || 0);
    stagingExe = path.join(os.tmpdir(), `URC-WESM-Suite-update-${Date.now()}.exe`);
    const fileStream = fs.createWriteStream(stagingExe);
    const reader = response.body.getReader();

    let downloadedBytes = 0;
    let lastEmitTs = 0;

    try {
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!value || value.length === 0) continue;

        downloadedBytes += value.length;
        const okToContinue = fileStream.write(Buffer.from(value));
        if (!okToContinue) {
          await new Promise((resolve, reject) => {
            fileStream.once('drain', resolve);
            fileStream.once('error', reject);
          });
        }

        const now = Date.now();
        if (now - lastEmitTs >= 150) {
          lastEmitTs = now;
          const percent = totalBytes > 0 ? Math.min(99, Math.round((downloadedBytes / totalBytes) * 100)) : 0;
          const dlMb = (downloadedBytes / (1024 * 1024)).toFixed(1);
          const totMb = totalBytes > 0 ? ` / ${(totalBytes / (1024 * 1024)).toFixed(1)} MB` : ' MB';
          sendUpdateProgress({
            active: true,
            tagName,
            stage: 'downloading',
            percent,
            downloadedBytes,
            totalBytes,
            message: `Downloading ${tagName} (${dlMb}${totMb})...`,
          });
        }
      }
    } finally {
      await new Promise((resolve, reject) => {
        fileStream.on('finish', resolve);
        fileStream.on('error', reject);
        fileStream.end();
      });
    }

    sendUpdateProgress({
      active: true,
      tagName,
      stage: 'verifying',
      percent: 99,
      downloadedBytes,
      totalBytes: totalBytes || downloadedBytes,
      message: 'Verifying downloaded executable...',
    });

    const stat = fs.statSync(stagingExe);
    if (stat.size < 1_000_000) {
      throw new Error('Downloaded update file is incomplete or invalid.');
    }

    const headerBuf = Buffer.alloc(2);
    const fd = fs.openSync(stagingExe, 'r');
    try {
      fs.readSync(fd, headerBuf, 0, 2, 0);
    } finally {
      fs.closeSync(fd);
    }
    if (headerBuf[0] !== 0x4d || headerBuf[1] !== 0x5a) {
      throw new Error('Downloaded file is not a valid Windows executable.');
    }

    let newSha256 = null;
    try {
      newSha256 = await computeFileSha256(stagingExe);
    } catch {
      // non-fatal hash compute
    }

    const staged = {
      stagingExe,
      targetExe,
      tagName,
      fileSize: stat.size,
      totalBytes: totalBytes || stat.size,
      sha256: newSha256,
    };

    if (payload?.deferRestart === true) {
      if (pendingStagedUpdate && pendingStagedUpdate.stagingExe !== stagingExe) {
        cleanupStagedUpdateFile(pendingStagedUpdate);
      }
      pendingStagedUpdate = staged;
      sendUpdateProgress({
        active: false,
        tagName,
        stage: 'ready',
        percent: 100,
        downloadedBytes: stat.size,
        totalBytes: totalBytes || stat.size,
        message: `${tagName} downloaded and ready to install.`,
      });
      updateInProgress = false;
      return { ok: true, staged: true, relaunching: false };
    }

    spawnSelfUpdateInstaller(staged);
    return { ok: true, relaunching: true };
  } catch (err) {
    if (stagingExe) {
      try {
        if (fs.existsSync(stagingExe)) fs.unlinkSync(stagingExe);
      } catch {}
    }
    const message = err instanceof Error ? err.message : String(err);
    sendUpdateProgress({
      active: false,
      tagName,
      stage: 'error',
      percent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      message,
    });
    updateInProgress = false;
    return { ok: false, error: message };
  }
});

ipcMain.handle('desktop:install-staged-update', async () => {
  if (updateInProgress) {
    return { ok: false, error: 'An update is already installing.' };
  }
  if (!pendingStagedUpdate || !pendingStagedUpdate.stagingExe || !fs.existsSync(pendingStagedUpdate.stagingExe)) {
    pendingStagedUpdate = null;
    return { ok: false, error: 'Downloaded update file is no longer available. Please download again.' };
  }
  let staged = null;
  try {
    updateInProgress = true;
    staged = pendingStagedUpdate;
    pendingStagedUpdate = null;
    spawnSelfUpdateInstaller(staged);
    return { ok: true, relaunching: true };
  } catch (err) {
    if (staged && staged.stagingExe && fs.existsSync(staged.stagingExe)) {
      pendingStagedUpdate = staged;
    }
    const message = err instanceof Error ? err.message : String(err);
    sendUpdateProgress({
      active: false,
      tagName: staged?.tagName || 'latest',
      stage: 'error',
      percent: 0,
      downloadedBytes: 0,
      totalBytes: 0,
      message,
    });
    updateInProgress = false;
    return { ok: false, error: message };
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
  if (mainWindow && !mainWindow.isDestroyed()) {
    try {
      mainWindow.webContents.session.flushStorageData();
    } catch {}
  }
  shutdownServer();
});
