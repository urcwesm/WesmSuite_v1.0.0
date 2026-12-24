const IDB_NAME = 'urc_wesm_remembered_files_v1';
const IDB_STORE = 'files';
const SB_FILE_KEY = 'remembered_sb_file';
const SER_FILES_KEY = 'remembered_ser_files';

export interface RememberedSbFileRecord {
  fileName: string;
  buffer: ArrayBuffer;
  savedAt: string;
}

export interface RememberedSerFilesRecord {
  folderDisplay: string;
  files: { name: string; relativePath: string; base64: string }[];
  savedAt: string;
}

function openRememberedDb(): Promise<IDBDatabase> {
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
    req.onerror = () => reject(req.error || new Error('Failed to open remembered files store'));
  });
}

export async function saveRememberedSbFile(record: RememberedSbFileRecord): Promise<void> {
  try {
    const db = await openRememberedDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record, SB_FILE_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to store SB file'));
    });
  } catch {
    // Non-fatal in private browsing
  }
}

export async function loadRememberedSbFile(): Promise<RememberedSbFileRecord | null> {
  try {
    const db = await openRememberedDb();
    return await new Promise<RememberedSbFileRecord | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(SB_FILE_KEY);
      req.onsuccess = () => resolve((req.result as RememberedSbFileRecord) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function saveRememberedSerFiles(record: RememberedSerFilesRecord): Promise<void> {
  try {
    const db = await openRememberedDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(record, SER_FILES_KEY);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error || new Error('Failed to store SER files'));
    });
  } catch {
    // Non-fatal
  }
}

export async function loadRememberedSerFiles(): Promise<RememberedSerFilesRecord | null> {
  try {
    const db = await openRememberedDb();
    return await new Promise<RememberedSerFilesRecord | null>((resolve) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(SER_FILES_KEY);
      req.onsuccess = () => resolve((req.result as RememberedSerFilesRecord) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}
