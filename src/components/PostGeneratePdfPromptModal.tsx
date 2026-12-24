import React from 'react';
import { CheckCircle2, Eye, FastForward } from 'lucide-react';
import type { GeneratedFilePayload } from '../utils/wesmGenerators';

interface PostGeneratePdfPromptModalProps {
  isOpen: boolean;
  pdfFiles: GeneratedFilePayload[];
  accentColor?: string;
  onPreview: (file: GeneratedFilePayload) => void;
  onSkip: () => void;
}

export const PostGeneratePdfPromptModal: React.FC<PostGeneratePdfPromptModalProps> = ({
  isOpen,
  pdfFiles,
  accentColor = 'var(--theme-acc2)',
  onPreview,
  onSkip,
}) => {
  if (!isOpen || pdfFiles.length === 0) return null;

  return (
    <div
      className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pdf-prompt-title"
    >
      <div
        className="w-full max-w-md overflow-hidden rounded-3xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        <div
          className="flex items-center gap-3 border-b px-5 py-4"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-400">
            <CheckCircle2 className="h-5 w-5" />
          </span>
          <div>
            <h3 id="pdf-prompt-title" className="font-display text-sm font-extrabold">
              PDF Generated Successfully
            </h3>
            <p className="text-[11px]" style={{ color: 'var(--theme-sub)' }}>
              Would you like to preview the generated PDF or skip?
            </p>
          </div>
        </div>

        <div className="space-y-3 px-5 py-4 text-xs">
          <div
            className="divide-y rounded-2xl border"
            style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
          >
            {pdfFiles.map((f) => (
              <div key={f.fileName} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                <span className="truncate font-semibold" title={f.fileName}>
                  {f.fileName}
                </span>
                <span className="shrink-0 font-mono-tabular text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                  {f.sizeLabel}
                </span>
              </div>
            ))}
          </div>
        </div>

        <div
          className="flex items-center justify-end gap-2.5 border-t px-5 py-3.5"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <button
            type="button"
            onClick={onSkip}
            className="btn-3d inline-flex items-center gap-1.5 rounded-xl border px-4 py-2 text-xs font-bold"
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text)',
            }}
          >
            <FastForward className="h-3.5 w-3.5" />
            Skip
          </button>
          <button
            type="button"
            onClick={() => onPreview(pdfFiles[0])}
            className="btn-3d inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white"
            style={{ backgroundColor: accentColor }}
          >
            <Eye className="h-3.5 w-3.5" />
            View PDF Preview
          </button>
        </div>
      </div>
    </div>
  );
};
