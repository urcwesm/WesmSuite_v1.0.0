import React, { useEffect, useMemo, useState } from 'react';
import { FolderGit2, FolderPen, FolderSync, X } from 'lucide-react';
import type {
  DuplicateConflictRequest,
  DuplicateConflictResolution,
} from '../utils/outputDirectory';

interface DuplicateFileModalProps {
  request: DuplicateConflictRequest | null;
  onResolve: (resolution: DuplicateConflictResolution) => void;
}

function sanitizeFolderName(raw: string): string {
  return raw.trim().replace(/[<>:"/\\|?*]+/g, '_');
}

export const DuplicateFileModal: React.FC<DuplicateFileModalProps> = ({
  request,
  onResolve,
}) => {
  const [folderName, setFolderName] = useState('');

  useEffect(() => {
    setFolderName(request ? request.suggestedFolderName : '');
  }, [request]);

  const validation = useMemo(() => {
    if (!request) return { ok: true, error: '', cleaned: '' };
    const cleaned = sanitizeFolderName(folderName);
    if (!cleaned || cleaned === '.' || cleaned === '..') {
      return { ok: false, error: 'Enter a valid folder name.', cleaned: '' };
    }
    if (request.existingFolderNamesLower.has(cleaned.toLowerCase())) {
      return { ok: false, error: 'A folder with this name already exists.', cleaned };
    }
    return { ok: true, error: '', cleaned };
  }, [request, folderName]);

  if (!request) return null;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="dup-modal-title"
    >
      <div
        className="flex w-full max-w-md max-h-[85vh] flex-col overflow-hidden rounded-3xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        <div
          className="flex shrink-0 items-center justify-between gap-3 border-b px-5 py-3.5"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-amber-500/20 text-amber-400">
              <FolderGit2 className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h3 id="dup-modal-title" className="font-display text-sm font-extrabold">
                Duplicate File Detected
              </h3>
              <p className="truncate text-[11px]" style={{ color: 'var(--theme-sub)' }} title={request.parentLabel}>
                {request.folderName}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onResolve({ action: 'cancel' })}
            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border transition-colors hover:bg-white/10"
            style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
            aria-label="Close"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="min-h-0 flex-1 space-y-3 overflow-y-auto px-5 py-4 text-xs">
          <p style={{ color: 'var(--theme-sub)' }}>
            This folder already contains duplicate file(s). Save into a new separate folder by renaming it, or overwrite the existing folder.
          </p>

          <div
            className="max-h-28 space-y-1 overflow-y-auto rounded-2xl border p-3 font-mono-tabular text-[11px]"
            style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)', color: 'var(--theme-sub)' }}
          >
            {request.duplicateFileNames.map((name) => (
              <div key={name} className="truncate" title={name}>
                • {name}
              </div>
            ))}
          </div>

          <label className="block space-y-1.5">
            <span className="flex items-center gap-1 text-[11px] font-bold" style={{ color: 'var(--theme-text)' }}>
              <FolderPen className="h-3.5 w-3.5 text-emerald-400" />
              Separate folder name
            </span>
            <input
              type="text"
              value={folderName}
              onChange={(e) => setFolderName(e.target.value)}
              className="w-full rounded-xl border px-3 py-2 font-mono-tabular text-xs outline-none focus:ring-2 focus:ring-sky-500/40"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: validation.error ? '#ef4444' : 'var(--theme-border)',
                color: 'var(--theme-text)',
              }}
            />
            {validation.error && (
              <div className="text-[11px] font-medium text-red-400">{validation.error}</div>
            )}
          </label>
        </div>

        <div
          className="flex shrink-0 flex-wrap items-center justify-end gap-2.5 border-t px-5 py-3"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <button
            type="button"
            onClick={() => onResolve({ action: 'cancel' })}
            className="btn-3d inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-bold hover:bg-white/10"
            style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onResolve({ action: 'overwrite' })}
            className="btn-3d inline-flex items-center gap-1.5 rounded-xl bg-amber-600 px-4 py-2 text-xs font-bold text-white hover:bg-amber-500"
          >
            <FolderSync className="h-3.5 w-3.5" />
            Overwrite Folder
          </button>
          <button
            type="button"
            disabled={!validation.ok}
            onClick={() => onResolve({ action: 'rename', folderName: validation.cleaned })}
            className="btn-3d inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white disabled:opacity-50 disabled:pointer-events-none"
            style={{ backgroundColor: 'var(--theme-acc2)' }}
          >
            <FolderPen className="h-3.5 w-3.5" />
            Rename Folder
          </button>
        </div>
      </div>
    </div>
  );
};
