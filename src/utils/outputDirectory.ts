import { triggerBlobDownload } from './wesmGenerators';

const IDB_NAME = 'urc_wesm_fs_v1';
const IDB_STORE = 'handles';
const OUTPUT_HANDLE_KEY = 'output_directory_handle';

interface DirectoryHandlePermission {
  queryPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
  requestPermission?: (desc: { mode: 'read' | 'readwrite' }) => Promise<'granted' | 'denied' | 'prompt'>;
}

function openFsDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB is unavailable'));
      return;
    }
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open IndexedDB'));
  });
}

export async function saveOutputDirectoryHandle(handle: FileSystemDirectoryHandle): Promise<void> {
  const db = await openFsDb();
  await new Promise<void>((resolve, reject) => {
    const tx = db.transaction(IDB_STORE, 'readwrite');
    tx.objectStore(IDB_STORE).put(handle, OUTPUT_HANDLE_KEY);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to store directory handle'));
  });
}

export async function loadOutputDirectoryHandle(): Promise<FileSystemDirectoryHandle | null> {
  try {
    const db = await openFsDb();
    return await new Promise<FileSystemDirectoryHandle | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(OUTPUT_HANDLE_KEY);
      req.onsuccess = () => resolve((req.result as FileSystemDirectoryHandle) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function clearOutputDirectoryHandle(): Promise<void> {
  try {
    const db = await openFsDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(OUTPUT_HANDLE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export function isDirectoryPickerSupported(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof (window as Window & { showDirectoryPicker?: unknown }).showDirectoryPicker === 'function'
  );
}

export async function pickAndStoreOutputDirectory(): Promise<{
  name?: string;
  cancelled?: boolean;
  error?: string;
}> {
  if (!isDirectoryPickerSupported()) {
    return {
      error:
        'This browser does not support direct local folder linking. Files will export to your browser Downloads folder.',
    };
  }
  try {
    const picker = (
      window as unknown as {
        showDirectoryPicker: (opts?: {
          id?: string;
          mode?: 'read' | 'readwrite';
        }) => Promise<FileSystemDirectoryHandle>;
      }
    ).showDirectoryPicker;
    const handle = await picker({ id: 'urc-wesm-output', mode: 'readwrite' });
    await saveOutputDirectoryHandle(handle);
    return { name: handle.name };
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      return { cancelled: true };
    }
    if (err instanceof DOMException && err.name === 'SecurityError') {
      return {
        error:
          'Folder picker cannot open inside an embedded preview frame. Open this app in its own browser tab to bind a local Output Folder, or use browser Downloads.',
      };
    }
    return {
      error: err instanceof Error ? err.message : 'Unable to access selected folder.',
    };
  }
}

async function ensureReadWritePermission(
  handle: FileSystemDirectoryHandle
): Promise<boolean> {
  const permHandle = handle as FileSystemDirectoryHandle & DirectoryHandlePermission;
  if (!permHandle.queryPermission) return true;
  const current = await permHandle.queryPermission({ mode: 'readwrite' });
  if (current === 'granted') return true;
  if (permHandle.requestPermission) {
    const requested = await permHandle.requestPermission({ mode: 'readwrite' });
    return requested === 'granted';
  }
  return false;
}

export interface ExportToFolderResult {
  savedToFolder: boolean;
  folderDisplay: string;
  fileCount: number;
  fallbackDownloaded: boolean;
}

async function blobToBase64(blob: Blob): Promise<string> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

/**
 * Writes generated report blobs directly into the configured Output Folder's module subfolder
 * (e.g. "<OutputFolder>/Generated Significant Report/12172026_Unit 1/<file>").
 * In desktop (.exe) mode, writes straight to disk using the exact path set in Settings.
 * In web mode, uses the linked FileSystemDirectoryHandle or falls back to browser downloads.
 */
export async function exportFilesToOutputFolder(params: {
  files: { fileName: string; blob: Blob }[];
  subfolderSegments: string[];
  configuredPath: string;
  fallbackFiles?: { fileName: string; blob: Blob }[];
  downloadFallback?: boolean;
}): Promise<ExportToFolderResult> {
  const {
    files,
    subfolderSegments,
    configuredPath,
    fallbackFiles,
    downloadFallback = true,
  } = params;

  // Desktop (.exe) direct filesystem write into the exact Settings Output Folder
  const desktopApi = typeof window !== 'undefined' ? window.desktopAPI : undefined;
  if (desktopApi?.isDesktop && desktopApi.saveFilesToFolder) {
    try {
      let baseDir = (configuredPath || '').trim();
      if (!baseDir && desktopApi.getDefaultOutputFolder) {
        baseDir = await desktopApi.getDefaultOutputFolder();
      }
      const payloadFiles = await Promise.all(
        files.map(async (f) => ({
          fileName: f.fileName,
          base64: await blobToBase64(f.blob),
        }))
      );
      const res = await desktopApi.saveFilesToFolder({
        baseDir,
        subfolderSegments,
        files: payloadFiles,
      });
      if (res?.ok && res.savedDir) {
        return {
          savedToFolder: true,
          folderDisplay: res.savedDir,
          fileCount: res.fileCount ?? files.length,
          fallbackDownloaded: false,
        };
      }
    } catch {
      // Fall through cleanly to browser download fallback
    }
  }

  const handle = await loadOutputDirectoryHandle();

  if (handle) {
    try {
      const granted = await ensureReadWritePermission(handle);
      if (granted) {
        let dir = handle;
        for (const seg of subfolderSegments) {
          const cleanSeg = seg.replace(/[<>:"/\\|?*]+/g, '_').trim();
          if (cleanSeg) {
            dir = await dir.getDirectoryHandle(cleanSeg, { create: true });
          }
        }
        for (const f of files) {
          const fileHandle = await dir.getFileHandle(f.fileName, { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(f.blob);
          await writable.close();
        }
        const subDisplay = subfolderSegments.filter(Boolean).join('\\');
        return {
          savedToFolder: true,
          folderDisplay: subDisplay ? `${handle.name}\\${subDisplay}` : handle.name,
          fileCount: files.length,
          fallbackDownloaded: false,
        };
      }
    } catch {
      // Fall through cleanly to browser download
    }
  }

  if (!downloadFallback) {
    return {
      savedToFolder: false,
      folderDisplay: configuredPath,
      fileCount: 0,
      fallbackDownloaded: false,
    };
  }

  const downloadList = fallbackFiles ?? files;
  downloadList.forEach((f, idx) => {
    setTimeout(() => {
      triggerBlobDownload(f.blob, f.fileName);
    }, idx * 180);
  });

  return {
    savedToFolder: false,
    folderDisplay: configuredPath,
    fileCount: downloadList.length,
    fallbackDownloaded: true,
  };
}
