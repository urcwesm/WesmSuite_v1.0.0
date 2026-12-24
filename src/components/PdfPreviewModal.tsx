import React, { useEffect, useState } from 'react';
import { Download, Eye, X } from 'lucide-react';
import { GeneratedFilePayload, triggerBlobDownload } from '../utils/wesmGenerators';

interface PdfPreviewModalProps {
  file: GeneratedFilePayload | null;
  files?: GeneratedFilePayload[];
  onSelectFile?: (file: GeneratedFilePayload) => void;
  onClose: () => void;
}

export const PdfPreviewModal: React.FC<PdfPreviewModalProps> = ({
  file,
  files,
  onSelectFile,
  onClose,
}) => {
  const [blobUrl, setBlobUrl] = useState<string>('');

  useEffect(() => {
    if (!file) {
      setBlobUrl('');
      return;
    }
    const url = URL.createObjectURL(file.blob);
    setBlobUrl(url);
    return () => {
      URL.revokeObjectURL(url);
    };
  }, [file]);

  if (!file) return null;

  const pdfList = files && files.length > 1 ? files : null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs animate-fade-in">
      <div
        className="flex h-[88vh] w-[900px] max-w-[96vw] flex-col overflow-hidden rounded-3xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        <div
          className="flex items-center justify-between gap-4 border-b px-6 py-4"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div className="flex min-w-0 items-center gap-2.5">
            <Eye className="h-5 w-5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
            <div className="min-w-0">
              <h3 className="font-display truncate text-sm font-bold">{file.fileName}</h3>
              <p className="font-mono-tabular text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                Official PDF Preview · {file.sizeLabel}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => triggerBlobDownload(file.blob, file.fileName)}
              className="btn-3d inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold text-white"
              style={{ backgroundColor: 'var(--theme-acc2)' }}
            >
              <Download className="h-3.5 w-3.5" />
              Download PDF
            </button>
            <button
              type="button"
              onClick={onClose}
              className="rounded-2xl p-2 transition-all hover:bg-white/10"
              aria-label="Close PDF preview"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {pdfList && onSelectFile && (
          <div
            className="flex shrink-0 items-center gap-2 overflow-x-auto border-b px-5 py-2"
            style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
          >
            {pdfList.map((item) => {
              const active = item.fileName === file.fileName;
              return (
                <button
                  key={item.fileName}
                  type="button"
                  onClick={() => onSelectFile(item)}
                  className="shrink-0 truncate rounded-xl border px-3 py-1 text-[11px] font-bold transition-colors"
                  style={{
                    backgroundColor: active ? 'var(--theme-acc1)' : 'var(--theme-input)',
                    borderColor: active ? 'var(--theme-acc1)' : 'var(--theme-border)',
                    color: active ? '#fff' : 'var(--theme-text)',
                  }}
                >
                  {item.fileName}
                </button>
              );
            })}
          </div>
        )}

        <div className="flex-1 bg-slate-900">
          {blobUrl ? (
            <iframe
              src={blobUrl}
              title={file.fileName}
              className="h-full w-full border-0 bg-white"
            />
          ) : null}
        </div>
      </div>
    </div>
  );
};
