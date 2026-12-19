import React, { useMemo, useState } from 'react';
import { AlertTriangle, ArrowLeft, Calendar, CheckCircle2, Download, FileSpreadsheet } from 'lucide-react';
import { GeneratedReportRecord } from '../types/wesm';
import {
  formatLongDate,
  formatUpperMonthDay,
  getTodayIso,
  parseLocalIsoDate,
} from '../utils/dateHelpers';
import {
  GeneratedFilePayload,
  generateLogsheetWorkbook,
  triggerBlobDownload,
} from '../utils/wesmGenerators';
import { exportFilesToOutputFolder } from '../utils/outputDirectory';

interface Option1LogsheetProps {
  existingNames: string[];
  outputDirectory: string;
  onBack: () => void;
  windowControls?: React.ReactNode;
  onRecordGenerated: (rec: GeneratedReportRecord) => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
}

export const Option1Logsheet: React.FC<Option1LogsheetProps> = ({
  existingNames,
  outputDirectory,
  onBack,
  windowControls,
  onRecordGenerated,
  onLog,
}) => {
  const today = getTodayIso();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [customName, setCustomName] = useState('');
  const [error, setError] = useState('');
  const [generating, setGenerating] = useState(false);
  const [duplicatePrompt, setDuplicatePrompt] = useState<{
    fileName: string;
    altName: string;
  } | null>(null);
  const [lastOutput, setLastOutput] = useState<{
    payload: GeneratedFilePayload;
    sheetCount: number;
    savedFolderLabel?: string;
  } | null>(null);

  const previewInfo = useMemo(() => {
    const d1 = parseLocalIsoDate(startDate);
    const d2 = parseLocalIsoDate(endDate);
    if (d2 < d1) {
      return { valid: false, days: 0, fileName: 'Invalid date range', sheets: [] as string[] };
    }
    const diffDays = Math.round((d2.getTime() - d1.getTime()) / (1000 * 60 * 60 * 24)) + 1;
    const m1 = formatUpperMonthDay(d1);
    const m2 = formatUpperMonthDay(d2);
    const yr = d2.getFullYear();
    const defName = `${m1} TO ${m2}(${yr})`;
    const cleanCustom = customName.trim().replace(/\.(xlsx|xlsm)$/i, '');
    const fileName = `${cleanCustom || defName}.xlsx`;

    const sheets: string[] = [];
    const c = new Date(d1.getTime());
    for (let i = 0; i < Math.min(diffDays, 31); i++) {
      sheets.push(formatLongDate(c));
      c.setDate(c.getDate() + 1);
    }

    return { valid: true, days: diffDays, fileName, sheets };
  }, [startDate, endDate, customName]);

  const executeGeneration = async (overrideName?: string) => {
    setError('');
    const d1 = parseLocalIsoDate(startDate);
    const d2 = parseLocalIsoDate(endDate);
    if (d2 < d1) {
      setError('End Date cannot be earlier than Start Date.');
      return;
    }

    setGenerating(true);
    try {
      const nameToUse = overrideName ?? customName;
      const result = await generateLogsheetWorkbook(startDate, endDate, nameToUse);
      const exportRes = await exportFilesToOutputFolder({
        files: [result.payload],
        subfolderSegments: ['Generated WESM Logsheet'],
        configuredPath: outputDirectory,
      });
      setLastOutput({
        ...result,
        savedFolderLabel: exportRes.savedToFolder
          ? `Saved to Output Folder: ${exportRes.folderDisplay}`
          : 'Downloaded to browser Downloads (link an Output Folder in Settings for direct save)',
      });

      onRecordGenerated({
        id: `${Date.now()}_${result.payload.fileName}`,
        module: 'Logsheet',
        fileName: result.payload.fileName,
        fileType: 'xlsx',
        timestamp: new Date().toISOString(),
        sizeLabel: result.payload.sizeLabel,
        dataBase64: result.payload.base64,
      });
      onLog(
        exportRes.savedToFolder
          ? `Saved WESM Logsheet '${result.payload.fileName}' to '${exportRes.folderDisplay}' (${result.sheetCount} sheets)`
          : `Generated WESM Logsheet '${result.payload.fileName}' (${result.sheetCount} sheets)`,
        'success'
      );
      setDuplicatePrompt(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate WESM Logsheet';
      setError(msg);
      onLog(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerateClick = () => {
    setError('');
    if (!previewInfo.valid) {
      setError('End Date cannot be earlier than Start Date.');
      return;
    }
    if (existingNames.includes(previewInfo.fileName)) {
      const base = previewInfo.fileName.replace(/\.xlsx$/i, '');
      let n = 1;
      while (existingNames.includes(`${base} (${n}).xlsx`)) n++;
      setDuplicatePrompt({
        fileName: previewInfo.fileName,
        altName: `${base} (${n}).xlsx`,
      });
      return;
    }
    executeGeneration();
  };

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in">
      <div
        className="app-drag-region flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5 shadow-sm select-none"
        style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
      >
        <div className="app-no-drag flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={onBack}
            className="btn-3d inline-flex items-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500 whitespace-nowrap shrink-0"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </button>
          <span className="font-display truncate text-base font-extrabold tracking-tight">
            01. WESM Daily Logsheet
          </span>
        </div>
        {windowControls}
      </div>

      <div className="mx-auto w-full max-w-5xl flex-1 space-y-5 overflow-y-auto p-5">
        <div
          className="rounded-3xl border p-6 shadow-xl"
          style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
        >
        <div className="grid gap-5 md:grid-cols-3">
          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              <Calendar className="h-3.5 w-3.5" />
              Start Date
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm shadow-inner outline-none focus:ring-2 focus:ring-sky-500/40"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: 'var(--theme-border)',
                color: 'var(--theme-text)',
              }}
            />
          </div>

          <div>
            <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              <Calendar className="h-3.5 w-3.5" />
              End Date
            </label>
            <input
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm shadow-inner outline-none focus:ring-2 focus:ring-sky-500/40"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: 'var(--theme-border)',
                color: 'var(--theme-text)',
              }}
            />
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              Custom File Name (Optional)
            </label>
            <input
              type="text"
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
              placeholder={previewInfo.fileName.replace(/\.xlsx$/, '')}
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm shadow-inner outline-none focus:ring-2 focus:ring-sky-500/40"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: 'var(--theme-border)',
                color: 'var(--theme-text)',
              }}
            />
          </div>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}

        <div
          className="mt-5 flex flex-wrap items-center justify-between gap-4 rounded-2xl border px-4 py-3.5 shadow-inner"
          style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
        >
          <div className="space-y-0.5 text-xs">
            <div className="font-bold">
              Target Workbook: <span className="font-mono-tabular" style={{ color: 'var(--theme-glow)' }}>{previewInfo.fileName}</span>
            </div>
            <div style={{ color: 'var(--theme-sub)' }}>
              {previewInfo.valid
                ? `${previewInfo.days} daily worksheet tab(s): ${previewInfo.sheets.slice(0, 3).join(', ')}${
                    previewInfo.days > 3 ? ` … +${previewInfo.days - 3} more` : ''
                  }`
                : 'Adjust Start and End Date to preview tabs.'}
            </div>
          </div>

          <button
            type="button"
            onClick={handleGenerateClick}
            disabled={generating}
            className="btn-3d inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-xs font-bold text-white whitespace-nowrap shrink-0 disabled:opacity-50 disabled:pointer-events-none"
            style={{ backgroundColor: 'var(--theme-acc1)' }}
          >
            <FileSpreadsheet className="h-4 w-4" />
            {generating ? 'Generating Logsheet...' : 'Generate Logsheet (.xlsx)'}
          </button>
        </div>
      </div>

      {duplicatePrompt && (
        <div
          className="rounded-3xl border border-amber-500/50 p-6 shadow-xl animate-fade-in"
          style={{ backgroundColor: 'var(--theme-card)' }}
        >
          <div className="flex items-start gap-3">
            <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-amber-400" />
            <div className="flex-1 space-y-3">
              <div>
                <h4 className="font-display text-sm font-bold text-amber-400">
                  Duplicate Item Detected
                </h4>
                <p className="mt-1 text-xs" style={{ color: 'var(--theme-sub)' }}>
                  <strong style={{ color: 'var(--theme-text)' }}>{duplicatePrompt.fileName}</strong> was already generated in your history. Choose how to proceed:
                </p>
              </div>
              <div className="flex flex-wrap gap-2.5">
                <button
                  type="button"
                  onClick={() => executeGeneration(duplicatePrompt.altName)}
                  className="btn-3d rounded-2xl px-4 py-2 text-xs font-bold text-white"
                  style={{ backgroundColor: 'var(--theme-acc2)' }}
                >
                  Auto-Rename ({duplicatePrompt.altName})
                </button>
                <button
                  type="button"
                  onClick={() => executeGeneration()}
                  className="btn-3d rounded-2xl bg-amber-600 px-4 py-2 text-xs font-bold text-white"
                >
                  Overwrite / Re-Generate
                </button>
                <button
                  type="button"
                  onClick={() => setDuplicatePrompt(null)}
                  className="btn-3d rounded-2xl border px-4 py-2 text-xs font-bold"
                  style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
                >
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {lastOutput && (
        <div
          className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border p-5 shadow-xl animate-fade-in"
          style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
        >
          <div className="flex items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
            <div>
              <div className="text-sm font-bold">{lastOutput.payload.fileName}</div>
              <div className="text-xs font-mono-tabular" style={{ color: 'var(--theme-sub)' }}>
                {lastOutput.sheetCount} sheets · {lastOutput.payload.sizeLabel}
              </div>
              {lastOutput.savedFolderLabel && (
                <div className="text-[11px] font-semibold text-emerald-400">
                  {lastOutput.savedFolderLabel}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => triggerBlobDownload(lastOutput.payload.blob, lastOutput.payload.fileName)}
            className="btn-3d inline-flex items-center gap-1.5 rounded-2xl border px-4 py-2 text-xs font-bold hover:bg-white/5"
            style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
          >
            <Download className="h-3.5 w-3.5" />
            Download Again
          </button>
        </div>
      )}
      </div>
    </div>
  );
};
