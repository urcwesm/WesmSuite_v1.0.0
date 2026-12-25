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

export interface DuplicateConflictRequest {
  folderName: string;
  suggestedFolderName: string;
  parentLabel: string;
  duplicateFileNames: string[];
  existingFolderNamesLower: Set<string>;
}

export type DuplicateConflictResolution =
  | { action: 'overwrite' }
  | { action: 'rename'; folderName: string }
  | { action: 'cancel' };

type DuplicateConflictResolver = (
  request: DuplicateConflictRequest
) => Promise<DuplicateConflictResolution>;

let activeConflictResolver: DuplicateConflictResolver | null = null;

export function registerDuplicateConflictResolver(
  resolver: DuplicateConflictResolver | null
): void {
  activeConflictResolver = resolver;
}

export interface ExportToFolderResult {
  savedToFolder: boolean;
  folderDisplay: string;
  fileCount: number;
  fallbackDownloaded: boolean;
  cancelled?: boolean;
  savedFileNames: string[];
  savedPaths?: string[];
}

function splitFileName(name: string): { stem: string; ext: string } {
  const dot = name.lastIndexOf('.');
  if (dot > 0) {
    return { stem: name.slice(0, dot), ext: name.slice(dot) };
  }
  return { stem: name, ext: '' };
}

function sanitizeFolderSegment(raw: string): string {
  return raw.trim().replace(/[<>:"/\\|?*]+/g, '_');
}

function buildUniqueFolderName(baseName: string, takenLower: Set<string>): string {
  const cleanBase = sanitizeFolderSegment(baseName) || 'Duplicate';
  let n = 1;
  while (n < 1000) {
    const candidate = `${cleanBase} (${n})`;
    if (!takenLower.has(candidate.toLowerCase())) {
      return candidate;
    }
    n++;
  }
  return `${cleanBase}_${Date.now()}`;
}

function getHistoryFileNamesLower(): Set<string> {
  const out = new Set<string>();
  try {
    const raw = localStorage.getItem('urc_wesm_generated_history_v1');
    if (!raw) return out;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return out;
    for (const item of parsed) {
      if (item && typeof item.fileName === 'string' && item.fileName.trim()) {
        out.add(item.fileName.trim().toLowerCase());
      }
    }
  } catch {
    // ignore storage errors
  }
  return out;
}

async function resolveFolderConflict(params: {
  subfolderSegments: string[];
  parentLabel: string;
  duplicateFileNames: string[];
  existingFolderNames: string[];
}): Promise<{ cancelled: boolean; subfolderSegments: string[] }> {
  const { subfolderSegments, parentLabel, duplicateFileNames, existingFolderNames } = params;
  if (duplicateFileNames.length === 0 || !activeConflictResolver) {
    return { cancelled: false, subfolderSegments };
  }

  const isMultiSeg = subfolderSegments.length >= 2;
  const baseFolderName = isMultiSeg
    ? subfolderSegments[subfolderSegments.length - 1]
    : splitFileName(duplicateFileNames[0]).stem || subfolderSegments[0] || 'Generated';
  const currentFolderDisplay =
    subfolderSegments[subfolderSegments.length - 1] || baseFolderName;

  const existingLower = new Set(existingFolderNames.map((n) => n.toLowerCase()));
  if (isMultiSeg) {
    existingLower.add(currentFolderDisplay.toLowerCase());
  }

  const suggestedFolderName = buildUniqueFolderName(baseFolderName, existingLower);
  const resolution = await activeConflictResolver({
    folderName: currentFolderDisplay,
    suggestedFolderName,
    parentLabel,
    duplicateFileNames,
    existingFolderNamesLower: existingLower,
  });

  if (resolution.action === 'cancel') {
    return { cancelled: true, subfolderSegments };
  }

  if (resolution.action === 'rename') {
    const newSeg = sanitizeFolderSegment(resolution.folderName) || suggestedFolderName;
    const nextSegments = isMultiSeg
      ? [...subfolderSegments.slice(0, -1), newSeg]
      : [...subfolderSegments, newSeg];
    return { cancelled: false, subfolderSegments: nextSegments };
  }

  return { cancelled: false, subfolderSegments };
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
 * When a duplicate file exists, asks to create a separate renamed folder or overwrite the existing folder.
 * In desktop (.exe) mode, writes straight to disk using the exact path set in Settings.
 * In web mode, uses the linked FileSystemDirectoryHandle or falls back to browser downloads.
 */
export async function exportFilesToOutputFolder(params: {
  files: { fileName: string; blob: Blob }[];
  subfolderSegments: string[];
  configuredPath: string;
  fallbackFiles?: { fileName: string; blob: Blob }[];
  downloadFallback?: boolean;
  renameFileIfDuplicate?: boolean;
}): Promise<ExportToFolderResult> {
  const {
    files,
    subfolderSegments,
    configuredPath,
    fallbackFiles,
    downloadFallback = true,
    renameFileIfDuplicate = false,
  } = params;

  const workingFiles = files.map((f) => ({ ...f }));
  let targetSegments = [...subfolderSegments];
  let checkedDisk = false;

  // Desktop (.exe) direct filesystem check & write into the exact Settings Output Folder
  const desktopApi = typeof window !== 'undefined' ? window.desktopAPI : undefined;
  if (desktopApi?.isDesktop && desktopApi.saveFilesToFolder) {
    try {
      let baseDir = (configuredPath || '').trim();
      if ((!baseDir || baseDir === 'Desktop\\GENERATED FILES') && desktopApi.getDefaultOutputFolder) {
        baseDir = await desktopApi.getDefaultOutputFolder();
      }

      if (!renameFileIfDuplicate && desktopApi.checkExistingFiles) {
        const checkRes = await desktopApi.checkExistingFiles({
          baseDir,
          subfolderSegments: targetSegments,
          fileNames: workingFiles.map((f) => f.fileName),
        });
        if (checkRes?.ok) {
          checkedDisk = true;
          const existingList = checkRes.existingFiles || [];
          if (existingList.length > 0) {
            const resolved = await resolveFolderConflict({
              subfolderSegments: targetSegments,
              parentLabel: checkRes.targetDir || baseDir,
              duplicateFileNames: existingList,
              existingFolderNames: checkRes.siblingDirs || [],
            });
            if (resolved.cancelled) {
              return {
                savedToFolder: false,
                folderDisplay: checkRes.targetDir || baseDir,
                fileCount: 0,
                fallbackDownloaded: false,
                cancelled: true,
                savedFileNames: [],
              };
            }
            targetSegments = resolved.subfolderSegments;
          }
        }
      }

      const payloadFiles = await Promise.all(
        workingFiles.map(async (f) => ({
          fileName: f.fileName,
          base64: await blobToBase64(f.blob),
        }))
      );
      const res = await desktopApi.saveFilesToFolder({
        baseDir,
        subfolderSegments: targetSegments,
        files: payloadFiles,
        renameDuplicates: renameFileIfDuplicate,
      });
      if (res?.ok && res.savedDir) {
        const savedNames =
          Array.isArray(res.savedFileNames) && res.savedFileNames.length > 0
            ? res.savedFileNames
            : workingFiles.map((f) => f.fileName);
        return {
          savedToFolder: true,
          folderDisplay: res.savedDir,
          fileCount: res.fileCount ?? workingFiles.length,
          fallbackDownloaded: false,
          savedFileNames: savedNames,
          savedPaths: Array.isArray(res.savedPaths) ? res.savedPaths : [],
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
        const resolveDir = async (segs: string[], create: boolean) => {
          let cur = handle;
          for (const seg of segs) {
            const cleanSeg = sanitizeFolderSegment(seg);
            if (cleanSeg) {
              cur = await cur.getDirectoryHandle(cleanSeg, { create });
            }
          }
          return cur;
        };

        if (!checkedDisk) {
          checkedDisk = true;
          let existingDir: FileSystemDirectoryHandle | null = null;
          try {
            existingDir = await resolveDir(targetSegments, false);
          } catch {
            existingDir = null;
          }

          if (existingDir) {
            const allFilesLower = new Set<string>();
            const listDir = targetSegments.length >= 2
              ? await resolveDir(targetSegments.slice(0, -1), false).catch(() => handle)
              : existingDir;
            const siblingDirs: string[] = [];

            const iterFiles = existingDir as FileSystemDirectoryHandle & {
              keys?: () => AsyncIterable<string>;
            };
            if (typeof iterFiles.keys === 'function') {
              try {
                for await (const entryName of iterFiles.keys()) {
                  allFilesLower.add(entryName.toLowerCase());
                }
              } catch {
                // ignore
              }
            }

            const iterSiblings = listDir as FileSystemDirectoryHandle & {
              values?: () => AsyncIterable<FileSystemHandle>;
            };
            if (typeof iterSiblings.values === 'function') {
              try {
                for await (const entry of iterSiblings.values()) {
                  if (entry.kind === 'directory') siblingDirs.push(entry.name);
                }
              } catch {
                // ignore
              }
            }

            const existingList: string[] = [];
            for (const f of workingFiles) {
              if (allFilesLower.has(f.fileName.toLowerCase())) {
                existingList.push(f.fileName);
                continue;
              }
              try {
                await existingDir.getFileHandle(f.fileName, { create: false });
                existingList.push(f.fileName);
              } catch {
                // file does not exist yet
              }
            }

            if (existingList.length > 0) {
              if (renameFileIfDuplicate) {
                for (const f of workingFiles) {
                  if (allFilesLower.has(f.fileName.toLowerCase())) {
                    const { stem, ext } = splitFileName(f.fileName);
                    let n = 1;
                    while (n < 10000) {
                      const cand = `${stem} (${n})${ext}`;
                      if (!allFilesLower.has(cand.toLowerCase())) {
                        f.fileName = cand;
                        allFilesLower.add(cand.toLowerCase());
                        break;
                      }
                      n++;
                    }
                  }
                }
              } else {
                const subDisplay = targetSegments.filter(Boolean).join('\\');
                const resolved = await resolveFolderConflict({
                  subfolderSegments: targetSegments,
                  parentLabel: subDisplay ? `${handle.name}\\${subDisplay}` : handle.name,
                  duplicateFileNames: existingList,
                  existingFolderNames: siblingDirs,
                });
                if (resolved.cancelled) {
                  return {
                    savedToFolder: false,
                    folderDisplay: subDisplay ? `${handle.name}\\${subDisplay}` : handle.name,
                    fileCount: 0,
                    fallbackDownloaded: false,
                    cancelled: true,
                    savedFileNames: [],
                  };
                }
                targetSegments = resolved.subfolderSegments;
              }
            }
          }
        }

        const dir = await resolveDir(targetSegments, true);
        const subDisplay = targetSegments.filter(Boolean).join('\\');
        const folderLabel = subDisplay ? `${handle.name}\\${subDisplay}` : handle.name;

        for (const f of workingFiles) {
          const fileHandle = await dir.getFileHandle(f.fileName, { create: true });
          const writable = await fileHandle.createWritable();
          await writable.write(f.blob);
          await writable.close();
        }
        return {
          savedToFolder: true,
          folderDisplay: folderLabel,
          fileCount: workingFiles.length,
          fallbackDownloaded: false,
          savedFileNames: workingFiles.map((f) => f.fileName),
        };
      }
    } catch {
      // Fall through cleanly to browser download
    }
  }

  // Fallback duplicate check against generated history when no local disk folder is bound (e.g. Web Preview)
  if (!checkedDisk && !renameFileIfDuplicate) {
    const historyLower = getHistoryFileNamesLower();
    const existingList = workingFiles
      .map((f) => f.fileName)
      .filter((name) => historyLower.has(name.toLowerCase()));
    if (existingList.length > 0) {
      const subDisplay = targetSegments.filter(Boolean).join('\\');
      const folderLabel = subDisplay ? `${configuredPath}\\${subDisplay}` : configuredPath;
      const resolved = await resolveFolderConflict({
        subfolderSegments: targetSegments,
        parentLabel: folderLabel,
        duplicateFileNames: existingList,
        existingFolderNames: [],
      });
      if (resolved.cancelled) {
        return {
          savedToFolder: false,
          folderDisplay: folderLabel,
          fileCount: 0,
          fallbackDownloaded: false,
          cancelled: true,
          savedFileNames: [],
        };
      }
      targetSegments = resolved.subfolderSegments;
    }
  }

  const finalSubDisplay = targetSegments.filter(Boolean).join('\\');
  const finalFolderDisplay = finalSubDisplay ? `${configuredPath}\\${finalSubDisplay}` : configuredPath;

  if (!downloadFallback) {
    return {
      savedToFolder: false,
      folderDisplay: finalFolderDisplay,
      fileCount: 0,
      fallbackDownloaded: false,
      savedFileNames: workingFiles.map((f) => f.fileName),
    };
  }

  const downloadList = fallbackFiles ? fallbackFiles : workingFiles;
  downloadList.forEach((f, idx) => {
    setTimeout(() => {
      triggerBlobDownload(f.blob, f.fileName);
    }, idx * 180);
  });

  return {
    savedToFolder: false,
    folderDisplay: finalFolderDisplay,
    fileCount: downloadList.length,
    fallbackDownloaded: true,
    savedFileNames: downloadList.map((f) => f.fileName),
  };
}
