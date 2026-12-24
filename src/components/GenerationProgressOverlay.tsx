import React from 'react';
import { Loader2 } from 'lucide-react';

interface GenerationProgressOverlayProps {
  isOpen: boolean;
  title: string;
  stage: string;
  accentColor?: string;
}

export const GenerationProgressOverlay: React.FC<GenerationProgressOverlayProps> = ({
  isOpen,
  title,
  stage,
  accentColor = 'var(--theme-acc1)',
}) => {
  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-[55] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in"
      role="status"
      aria-live="polite"
      aria-busy="true"
    >
      <div
        className="w-full max-w-sm rounded-3xl border p-6 text-center shadow-2xl space-y-4"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl shadow-lg" style={{ backgroundColor: accentColor }}>
          <Loader2 className="h-7 w-7 animate-spin text-white" />
        </div>

        <div className="space-y-1">
          <h3 className="font-display text-base font-extrabold">{title}</h3>
          <p className="text-xs" style={{ color: 'var(--theme-sub)' }}>
            {stage}
          </p>
        </div>

        <div
          className="relative h-2.5 w-full overflow-hidden rounded-full border"
          style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
        >
          <div
            className="absolute inset-y-0 left-0 w-2/5 rounded-full"
            style={{
              backgroundColor: accentColor,
              animation: 'wesm-indeterminate 1.25s ease-in-out infinite',
            }}
          />
        </div>
      </div>

      <style>{`
        @keyframes wesm-indeterminate {
          0% { transform: translateX(-110%); }
          50% { transform: translateX(130%); }
          100% { transform: translateX(260%); }
        }
      `}</style>
    </div>
  );
};
