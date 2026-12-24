import React, { useMemo, useState } from 'react';
import { AlertTriangle, Calendar, CheckCircle2, Download, FileSpreadsheet } from 'lucide-react';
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
import { getOptionLayoutStyle } from '../utils/optionLayoutStyle';
import { getLayoutProfile } from './DashboardLayouts';
import { GenerationProgressOverlay } from './GenerationProgressOverlay';
import { OptionShell } from './OptionShell';

interface Option1LogsheetProps {
  layoutId?: string;
  outputDirectory: string;
  onBack: () => void;
  windowControls?: React.ReactNode;
  onRecordGenerated: (rec: GeneratedReportRecord) => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
}

export const Option1Logsheet: React.FC<Option1LogsheetProps> = ({
  layoutId = 'layout_1',
  outputDirectory,
  onBack,
  windowControls,
  onRecordGenerated,
  onLog,
}) => {
  const optStyle = useMemo(() => getOptionLayoutStyle(layoutId), [layoutId]);
  const ModuleIcon = useMemo(() => {
    const prof = getLayoutProfile(layoutId);
    return prof.modules.find((m) => m.id === 'logsheet')?.icon || FileSpreadsheet;
  }, [layoutId]);
  const today = getTodayIso();
  const [startDate, setStartDate] = useState(today);
  const [endDate, setEndDate] = useState(today);
  const [customName, setCustomName] = useState('');
  const [error, setError] = useState('');
  const [generating, setGenerating] = useState(false);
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

  const executeGeneration = async () => {
    setError('');
    const d1 = parseLocalIsoDate(startDate);
    const d2 = parseLocalIsoDate(endDate);
    if (d2 < d1) {
      setError('End Date cannot be earlier than Start Date.');
      return;
    }

    setGenerating(true);
    try {
      const result = await generateLogsheetWorkbook(startDate, endDate, customName);
      const exportRes = await exportFilesToOutputFolder({
        files: [result.payload],
        subfolderSegments: ['Generated WESM Logsheet'],
        configuredPath: outputDirectory,
      });
      if (exportRes.cancelled) {
        onLog(`Save cancelled for '${result.payload.fileName}' — existing file kept unchanged`, 'warn');
        return;
      }

      const finalName = exportRes.savedFileNames[0] || result.payload.fileName;
      const finalPayload: GeneratedFilePayload = { ...result.payload, fileName: finalName };
      setLastOutput({
        ...result,
        payload: finalPayload,
        savedFolderLabel: exportRes.savedToFolder
          ? `Saved to Output Folder: ${exportRes.folderDisplay}`
          : 'Downloaded to browser Downloads (link an Output Folder in Settings for direct save)',
      });

      onRecordGenerated({
        id: `${Date.now()}_${finalName}`,
        module: 'Logsheet',
        fileName: finalName,
        fileType: 'xlsx',
        timestamp: new Date().toISOString(),
        sizeLabel: finalPayload.sizeLabel,
        dataBase64: finalPayload.base64,
      });
      onLog(
        exportRes.savedToFolder
          ? `Saved WESM Logsheet '${finalName}' to '${exportRes.folderDisplay}' (${result.sheetCount} sheets)`
          : `Generated WESM Logsheet '${finalName}' (${result.sheetCount} sheets)`,
        'success'
      );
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
    executeGeneration();
  };

  const borderColor = optStyle.isHighContrast ? 'var(--theme-text)' : 'var(--theme-border)';
  const cardBg = optStyle.isGlass
    ? 'color-mix(in srgb, var(--theme-card) 82%, transparent)'
    : 'var(--theme-card)';

  const asideMeta = (
    <div className={optStyle.isLeftSidebar || optStyle.isRightSidebar ? 'space-y-1.5' : 'flex flex-wrap items-center gap-x-4 gap-y-1'}>
      <div className="font-mono-tabular font-bold" style={{ color: 'var(--theme-glow)' }}>
        {previewInfo.valid ? `${previewInfo.days} day tab(s)` : 'Invalid range'}
      </div>
      <div className="truncate max-w-[200px]" title={previewInfo.fileName}>
        {previewInfo.fileName}
      </div>
      <div>Format: Excel (.xlsx)</div>
    </div>
  );

  const formFields = (
    <div
      className={
        optStyle.isSplit
          ? 'space-y-4'
          : optStyle.isAsymmetric
            ? 'grid gap-4 md:grid-cols-2'
            : 'grid gap-5 md:grid-cols-3'
      }
    >
      <div className="min-w-0">
        <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
          <Calendar className="h-3.5 w-3.5 shrink-0" />
          Start Date
        </label>
        <input
          type="date"
          value={startDate}
          onChange={(e) => setStartDate(e.target.value)}
          className={`w-full min-w-0 ${optStyle.inputClass} px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-sky-500/40`}
          style={{
            backgroundColor: 'var(--theme-input)',
            borderColor,
            color: 'var(--theme-text)',
          }}
        />
      </div>

      <div className="min-w-0">
        <label className="mb-1.5 flex items-center gap-1.5 text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
          <Calendar className="h-3.5 w-3.5 shrink-0" />
          End Date
        </label>
        <input
          type="date"
          value={endDate}
          onChange={(e) => setEndDate(e.target.value)}
          className={`w-full min-w-0 ${optStyle.inputClass} px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-sky-500/40`}
          style={{
            backgroundColor: 'var(--theme-input)',
            borderColor,
            color: 'var(--theme-text)',
          }}
        />
      </div>

      <div className={`min-w-0 ${optStyle.isAsymmetric ? 'md:col-span-2' : ''}`}>
        <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
          Custom File Name (Optional)
        </label>
        <input
          type="text"
          value={customName}
          onChange={(e) => setCustomName(e.target.value)}
          placeholder={previewInfo.fileName.replace(/\.xlsx$/, '')}
          className={`w-full min-w-0 ${optStyle.inputClass} px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-sky-500/40`}
          style={{
            backgroundColor: 'var(--theme-input)',
            borderColor,
            color: 'var(--theme-text)',
          }}
        />
      </div>
    </div>
  );

  const previewAndAction = (
    <div
      className={`flex min-w-0 ${
        optStyle.isSplit || optStyle.isAsymmetric
          ? 'h-full flex-col justify-between gap-4'
          : 'mt-5 flex-wrap items-center justify-between gap-4'
      } ${optStyle.subPanelClass} px-4 py-3.5`}
      style={{ backgroundColor: 'var(--theme-panel)', borderColor }}
    >
      <div className="min-w-0 space-y-1 text-xs">
        <div className="font-bold">
          Target Workbook:{' '}
          <span className="font-mono-tabular break-all" style={{ color: 'var(--theme-glow)' }}>
            {previewInfo.fileName}
          </span>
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
        className={`${optStyle.btnClass} inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white whitespace-nowrap shrink-0 disabled:opacity-50 disabled:pointer-events-none ${
          optStyle.isSplit || optStyle.isAsymmetric ? 'w-full' : ''
        }`}
        style={{ backgroundColor: 'var(--theme-acc1)' }}
      >
        <ModuleIcon className="h-4 w-4 shrink-0" />
        {generating ? 'Generating Logsheet...' : 'Generate Logsheet (.xlsx)'}
      </button>
    </div>
  );

  return (
    <OptionShell
      layoutId={layoutId}
      accentColor="var(--theme-acc1)"
      title="WESM Daily Logsheet"
      moduleTag="Daily"
      moduleIcon={ModuleIcon}
      windowControls={windowControls}
      onBack={onBack}
      asideMeta={asideMeta}
    >
      {optStyle.isSplit ? (
        <div className="grid gap-5 lg:grid-cols-2 items-stretch">
          <div className={optStyle.cardClass} style={{ backgroundColor: cardBg, borderColor }}>
            <h3 className="mb-4 font-display text-sm font-bold">Date Range & File Naming</h3>
            {formFields}
            {error && (
              <div className={`mt-4 flex items-center gap-2 ${optStyle.subPanelClass} border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-400`}>
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}
          </div>
          <div className={optStyle.cardClass} style={{ backgroundColor: cardBg, borderColor }}>
            <h3 className="mb-4 font-display text-sm font-bold">Workbook Preview & Export</h3>
            {previewAndAction}
          </div>
        </div>
      ) : optStyle.isAsymmetric ? (
        <div className="grid gap-4 lg:grid-cols-12 items-stretch">
          <div className={`lg:col-span-7 ${optStyle.cardClass}`} style={{ backgroundColor: cardBg, borderColor }}>
            {formFields}
            {error && (
              <div className={`mt-4 flex items-center gap-2 ${optStyle.subPanelClass} border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-400`}>
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}
          </div>
          <div className={`lg:col-span-5 ${optStyle.cardClass}`} style={{ backgroundColor: cardBg, borderColor }}>
            {previewAndAction}
          </div>
        </div>
      ) : (
        <div className={optStyle.cardClass} style={{ backgroundColor: cardBg, borderColor }}>
          {optStyle.isHighContrast && (
            <div className="mb-4 flex items-center justify-between border-b-2 pb-2" style={{ borderColor }}>
              <span className="font-display text-xs font-black uppercase tracking-wider">01. Workbook Parameters</span>
              <span className="font-mono-tabular text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Excel (.xlsx)
              </span>
            </div>
          )}
          {formFields}
          {error && (
            <div className={`mt-4 flex items-center gap-2 ${optStyle.subPanelClass} border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-400`}>
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}
          {previewAndAction}
        </div>
      )}

      {lastOutput && (
        <div
          className={`flex flex-wrap items-center justify-between gap-4 ${optStyle.cardClass} animate-fade-in`}
          style={{ backgroundColor: cardBg, borderColor }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-3">
            <CheckCircle2 className="h-5 w-5 text-emerald-500 shrink-0" />
            <div className="min-w-0">
              <div className="truncate text-sm font-bold">{lastOutput.payload.fileName}</div>
              <div className="text-xs font-mono-tabular" style={{ color: 'var(--theme-sub)' }}>
                {lastOutput.sheetCount} sheets · {lastOutput.payload.sizeLabel}
              </div>
              {lastOutput.savedFolderLabel && (
                <div className="text-[11px] font-semibold text-emerald-500 dark:text-emerald-400">
                  {lastOutput.savedFolderLabel}
                </div>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => triggerBlobDownload(lastOutput.payload.blob, lastOutput.payload.fileName)}
            className={`${optStyle.btnClass} inline-flex items-center gap-1.5 border px-4 py-2 text-xs font-bold hover:bg-white/5 whitespace-nowrap shrink-0`}
            style={{ backgroundColor: 'var(--theme-input)', borderColor }}
          >
            <Download className="h-3.5 w-3.5" />
            Download Again
          </button>
        </div>
      )}

      <GenerationProgressOverlay
        isOpen={generating}
        title="Generating WESM Logsheet"
        stage="Building daily worksheet tabs and saving workbook..."
        accentColor="var(--theme-acc1)"
      />
    </OptionShell>
  );
};
