import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Clock,
  Download,
  Eye,
  FileText,
  ImagePlus,
  Mail,
  Trash2,
} from 'lucide-react';
import {
  CAUSE_CODES,
  DEFAULT_SER_CC,
  DEFAULT_SER_TO,
  EVENT_TYPES,
} from '../constants/themes';
import {
  AppSettings,
  GeneratedReportRecord,
  SerFormData,
  SigPosition,
} from '../types/wesm';
import {
  formatLongDate,
  formatMmDdYyyy,
  formatMmDdYyyyCompact,
  getTodayIso,
  parseLocalIsoDate,
} from '../utils/dateHelpers';
import {
  GeneratedFilePayload,
  generateSerPackage,
  getUnitSpecs,
  triggerBlobDownload,
} from '../utils/wesmGenerators';
import { exportFilesToOutputFolder } from '../utils/outputDirectory';
import { getOptionLayoutStyle } from '../utils/optionLayoutStyle';
import { getLayoutProfile } from './DashboardLayouts';
import { EmailHelperModal } from './EmailHelperModal';
import { GenerationProgressOverlay } from './GenerationProgressOverlay';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PostGeneratePdfPromptModal } from './PostGeneratePdfPromptModal';
import { OptionShell } from './OptionShell';
import { SignaturePositionModal } from './SignaturePositionModal';

interface Option2SERProps {
  layoutId?: string;
  settings: AppSettings;
  onBack: () => void;
  windowControls?: React.ReactNode;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onRecordGenerated: (rec: GeneratedReportRecord) => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
}

export const Option2SER: React.FC<Option2SERProps> = ({
  layoutId = 'layout_1',
  settings,
  onBack,
  windowControls,
  onUpdateSettings,
  onRecordGenerated,
  onLog,
}) => {
  const optStyle = useMemo(() => getOptionLayoutStyle(layoutId), [layoutId]);
  const ModuleIcon = useMemo(() => {
    const prof = getLayoutProfile(layoutId);
    return prof.modules.find((m) => m.id === 'ser')?.icon || AlertTriangle;
  }, [layoutId]);
  const now = new Date();
  const today = getTodayIso();

  const [unitSelection, setUnitSelection] = useState<SerFormData['unitSelection']>('unit1');
  const [causeCode, setCauseCode] = useState<string>('0');
  const [eventType, setEventType] = useState<string>(EVENT_TYPES[0]);
  const [startDate, setStartDate] = useState<string>(today);
  const [startHour, setStartHour] = useState<number>(now.getHours());
  const [startMinute, setStartMinute] = useState<number>(now.getMinutes());
  const [endDate, setEndDate] = useState<string>(today);
  const [endHour, setEndHour] = useState<number>(now.getHours());
  const [endMinute, setEndMinute] = useState<number>(now.getMinutes());
  const [summary, setSummary] = useState<string>('');

  const [error, setError] = useState<string>('');
  const [generating, setGenerating] = useState<boolean>(false);
  const [generatedFiles, setGeneratedFiles] = useState<GeneratedFilePayload[]>([]);
  const [savedFolderNote, setSavedFolderNote] = useState<string>('');
  const [savedFolderPath, setSavedFolderPath] = useState<string>('');
  const [savedToFolder, setSavedToFolder] = useState<boolean>(false);
  const [previewPdfFile, setPreviewPdfFile] = useState<GeneratedFilePayload | null>(null);
  const [showPdfPrompt, setShowPdfPrompt] = useState<boolean>(false);
  const [showSigModal, setShowSigModal] = useState<boolean>(false);
  const [showEmailModal, setShowEmailModal] = useState<boolean>(false);
  const openEmailAfterPreviewRef = useRef<boolean>(false);
  const sigInputRef = useRef<HTMLInputElement>(null);

  const durationInfo = useMemo(() => {
    const s = parseLocalIsoDate(startDate);
    s.setHours(startHour, startMinute, 0, 0);
    const e = parseLocalIsoDate(endDate);
    e.setHours(endHour, endMinute, 0, 0);
    const diffMs = e.getTime() - s.getTime();
    const totalMins = Math.round(diffMs / 60000);
    const totalHrs = diffMs / (1000 * 60 * 60);
    if (totalMins < 0) {
      return {
        valid: false,
        totalMins,
        label: `Warning: End Date & Time is earlier than Start (${totalHrs.toFixed(2)} hrs)`,
      };
    }
    if (totalMins < 1) {
      return {
        valid: false,
        totalMins,
        label: `Warning: Minimum duration is 1 minute (0h 0m)`,
      };
    }
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return {
      valid: true,
      totalMins,
      label: `Duration: ${totalHrs.toFixed(2)} hrs (${hrs}h ${mins}m)`,
    };
  }, [startDate, startHour, startMinute, endDate, endHour, endMinute]);

  const handleSigUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      onUpdateSettings({
        serSigDataUrl: dataUrl,
        serSigName: file.name,
      });
      onLog(`Attached SER e-Signature '${file.name}'`, 'info');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAttachSigClick = async () => {
    if (window.desktopAPI?.isDesktop && window.desktopAPI.selectFile) {
      const sel = await window.desktopAPI.selectFile({
        title: 'Select e-Signature Image (SER)',
        initialPath: settings.serSigFilePath || settings.werSigFilePath || settings.outputDirectory,
        filters: [{ name: 'Image Files', extensions: ['png', 'jpg', 'jpeg'] }],
        asDataUrl: true,
      });
      if (sel.cancelled || !sel.dataUrl || !sel.fileName) return;
      onUpdateSettings({
        serSigDataUrl: sel.dataUrl,
        serSigName: sel.fileName,
        serSigFilePath: sel.filePath || settings.serSigFilePath,
      });
      onLog(`Attached SER e-Signature '${sel.fileName}'`, 'info');
      return;
    }
    sigInputRef.current?.click();
  };

  const handleGenerate = async () => {
    setError('');
    if (!/^\d+$/.test(causeCode.trim())) {
      setError('Cause Code must be numbers only.');
      return;
    }
    if (!summary.trim()) {
      setError('Enter Event Summary before generating reports.');
      return;
    }
    if (!durationInfo.valid) {
      setError(
        durationInfo.totalMins < 0
          ? 'End Date & Time cannot be earlier than Start Date & Time.'
          : 'Duration must be at least 1 minute before generating reports.'
      );
      return;
    }

    setGenerating(true);
    try {
      const payloadData: SerFormData = {
        unitSelection,
        causeCode: causeCode.trim(),
        eventType,
        startDate,
        startHour,
        startMinute,
        endDate,
        endHour,
        endMinute,
        summary: summary.trim(),
        sigDataUrl: settings.serSigDataUrl,
        sigFileName: settings.serSigName,
        sigPos:
          unitSelection === 'unit2'
            ? (settings.serSigPos2 ?? settings.serSigPos)
            : settings.serSigPos,
        sigPos2: settings.serSigPos2 ?? settings.serSigPos,
      };

      const files = await generateSerPackage(payloadData);

      // Export all generated files into configured Output Folder subfolder (prompts Rename/Overwrite/Cancel on duplicates)
      const startDtLocal = parseLocalIsoDate(startDate);
      const compactDate = formatMmDdYyyyCompact(startDtLocal);
      const unitFolder =
        unitSelection === 'unit1'
          ? 'Unit 1'
          : unitSelection === 'unit2'
            ? 'Unit 2'
            : 'Unit 1 & Unit 2';
      const exportRes = await exportFilesToOutputFolder({
        files,
        subfolderSegments: ['Generated Significant Report', `${compactDate}_${unitFolder}`],
        configuredPath: settings.outputDirectory,
        downloadFallback: false,
      });

      if (exportRes.cancelled) {
        onLog('SER save cancelled — existing file(s) kept unchanged', 'warn');
        return;
      }

      const finalFiles = files.map((f, idx) => ({
        ...f,
        fileName: exportRes.savedFileNames[idx] || f.fileName,
      }));
      setGeneratedFiles(finalFiles);

      for (const f of finalFiles) {
        onRecordGenerated({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${f.fileName}`,
          module: 'SER',
          fileName: f.fileName,
          fileType: f.fileType,
          timestamp: new Date().toISOString(),
          sizeLabel: f.sizeLabel,
          dataBase64: f.base64,
        });
      }

      const pdfs = finalFiles.filter((f) => f.fileType === 'pdf');
      const xlsxCount = finalFiles.length - pdfs.length;

      setSavedToFolder(exportRes.savedToFolder);
      setSavedFolderPath(exportRes.savedToFolder ? exportRes.folderDisplay : '');
      setSavedFolderNote(
        exportRes.savedToFolder
          ? `Saved all ${finalFiles.length} files to Output Folder: ${exportRes.folderDisplay}`
          : `Ready: ${finalFiles.length} files generated (${pdfs.length} PDF, ${xlsxCount} Excel). Click Open Outlook Web Compose to prepare them for dragging.`
      );
      onLog(
        exportRes.savedToFolder
          ? `Saved ${finalFiles.length} SER files to '${exportRes.folderDisplay}'`
          : `Generated ${finalFiles.length} SER Excel & PDF file(s)`,
        'success'
      );
      if (pdfs.length > 0) {
        setShowPdfPrompt(true);
      } else {
        setShowEmailModal(true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to generate SER package';
      setError(msg);
      onLog(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const previewPdf = (file: GeneratedFilePayload) => {
    setPreviewPdfFile(file);
  };

  const emailSubject = useMemo(() => {
    const code = formatMmDdYyyyCompact(parseLocalIsoDate(startDate));
    return `Significant Event Report_URC_${code}_per Resolution no. 21`;
  }, [startDate]);

  const emailBody = useMemo(() => {
    const longDt = formatLongDate(parseLocalIsoDate(startDate));
    const uTxt =
      unitSelection === 'unit1'
        ? 'Unit 1'
        : unitSelection === 'unit2'
          ? 'Unit 2'
          : 'Unit 1 & Unit 2';
    return `Dear ERC Licensing and Market Monitoring Division,\n\u00A0\n\nGood day!\n\nPlease see significant event report of Universal Robina Corporation for ${longDt} for ${uTxt} in compliance to ERC Resolution No. 21, Series of 2016.\n\nFor your information and reference.\n\n\n\nThank you very much and for your acknowledgement, please.\n\n\n\n\n\n\n\nBest regards,\n\n\n\nHernane M. Bocol, Jr.\n\nURC`;
  }, [startDate, unitSelection]);

  const borderColor = optStyle.isHighContrast ? 'var(--theme-text)' : 'var(--theme-border)';
  const cardBg = optStyle.isGlass
    ? 'color-mix(in srgb, var(--theme-card) 82%, transparent)'
    : 'var(--theme-card)';

  const unitLabel =
    unitSelection === 'unit1' ? 'Unit 1 (30 MW)' : unitSelection === 'unit2' ? 'Unit 2 (16 MW)' : 'Unit 1 & 2';

  const asideMeta = (
    <div className={optStyle.isLeftSidebar || optStyle.isRightSidebar ? 'space-y-1.5' : 'flex flex-wrap items-center gap-x-4 gap-y-1'}>
      <div className="font-bold" style={{ color: 'var(--theme-glow)' }}>
        {unitLabel}
      </div>
      <div className="font-mono-tabular">Code {causeCode || '—'}</div>
      <div className="font-mono-tabular">{durationInfo.label}</div>
    </div>
  );

  const isSingleColForm = Boolean(optStyle.isSplit || optStyle.isAsymmetric);

  const serFormCore = (
    <div className={`grid gap-4 ${isSingleColForm ? 'grid-cols-1' : 'md:grid-cols-2'}`}>
      <div className="min-w-0">
        <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
          Unit Type
        </label>
        <select
          value={unitSelection}
          onChange={(e) => setUnitSelection(e.target.value as SerFormData['unitSelection'])}
          className={`w-full min-w-0 ${optStyle.inputClass} px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-500/40`}
          style={{
            backgroundColor: 'var(--theme-input)',
            borderColor,
            color: 'var(--theme-text)',
          }}
        >
          <option value="unit1">UNIT 1 (30 MW)</option>
          <option value="unit2">UNIT 2 (16 MW)</option>
          <option value="both">UNIT 1 & UNIT 2 (30 MW & 16 MW)</option>
        </select>
      </div>

      <div className="min-w-0">
        <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
          Cause Code
        </label>
        <div className="flex min-w-0 gap-2">
          <select
            value={CAUSE_CODES.includes(causeCode) ? causeCode : '__custom'}
            onChange={(e) => {
              if (e.target.value !== '__custom') setCauseCode(e.target.value);
            }}
            className={`w-28 sm:w-32 shrink-0 ${optStyle.inputClass} px-2.5 py-2.5 text-sm outline-none`}
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor,
              color: 'var(--theme-text)',
            }}
          >
            {CAUSE_CODES.map((c) => (
              <option key={c} value={c}>
                Code {c}
              </option>
            ))}
            {!CAUSE_CODES.includes(causeCode) && <option value="__custom">Custom</option>}
          </select>
          <input
            type="text"
            value={causeCode}
            onChange={(e) => setCauseCode(e.target.value)}
            placeholder="Numeric code"
            className={`font-mono-tabular min-w-0 flex-1 ${optStyle.inputClass} px-3 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-500/40`}
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor,
              color: 'var(--theme-text)',
            }}
          />
        </div>
      </div>

      <div className={`min-w-0 ${isSingleColForm ? '' : 'md:col-span-2'}`}>
        <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
          Type of Event
        </label>
        <select
          value={eventType}
          onChange={(e) => setEventType(e.target.value)}
          className={`w-full min-w-0 ${optStyle.inputClass} px-3.5 py-2.5 text-sm outline-none focus:ring-2 focus:ring-emerald-500/40`}
          style={{
            backgroundColor: 'var(--theme-input)',
            borderColor,
            color: 'var(--theme-text)',
          }}
        >
          {EVENT_TYPES.map((ev) => (
            <option key={ev} value={ev}>
              {ev}
            </option>
          ))}
        </select>
      </div>

      <div className="min-w-0">
        <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
          Start Date & Time (HH : MM)
        </label>
        <div className="flex min-w-0 flex-wrap sm:flex-nowrap items-center gap-1.5">
          <input
            type="date"
            value={startDate}
            onChange={(e) => setStartDate(e.target.value)}
            className={`min-w-0 flex-1 ${optStyle.inputClass} px-2.5 py-2 text-sm outline-none`}
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor,
              color: 'var(--theme-text)',
            }}
          />
          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="number"
              min={0}
              max={23}
              value={startHour}
              onChange={(e) => setStartHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
              className={`font-mono-tabular w-14 shrink-0 ${optStyle.inputClass} px-1.5 py-2 text-center text-sm outline-none`}
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor,
                color: 'var(--theme-text)',
              }}
            />
            <span>:</span>
            <input
              type="number"
              min={0}
              max={59}
              value={startMinute}
              onChange={(e) => setStartMinute(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
              className={`font-mono-tabular w-14 shrink-0 ${optStyle.inputClass} px-1.5 py-2 text-center text-sm outline-none`}
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor,
                color: 'var(--theme-text)',
              }}
            />
          </div>
        </div>
      </div>

      <div className="min-w-0">
        <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
          End Date & Time (HH : MM)
        </label>
        <div className="flex min-w-0 flex-wrap sm:flex-nowrap items-center gap-1.5">
          <input
            type="date"
            value={endDate}
            onChange={(e) => setEndDate(e.target.value)}
            className={`min-w-0 flex-1 ${optStyle.inputClass} px-2.5 py-2 text-sm outline-none`}
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor,
              color: 'var(--theme-text)',
            }}
          />
          <div className="flex items-center gap-1.5 shrink-0">
            <input
              type="number"
              min={0}
              max={23}
              value={endHour}
              onChange={(e) => setEndHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
              className={`font-mono-tabular w-14 shrink-0 ${optStyle.inputClass} px-1.5 py-2 text-center text-sm outline-none`}
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor,
                color: 'var(--theme-text)',
              }}
            />
            <span>:</span>
            <input
              type="number"
              min={0}
              max={59}
              value={endMinute}
              onChange={(e) => setEndMinute(Math.max(0, Math.min(59, Number(e.target.value) || 0)))}
              className={`font-mono-tabular w-14 shrink-0 ${optStyle.inputClass} px-1.5 py-2 text-center text-sm outline-none`}
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor,
                color: 'var(--theme-text)',
              }}
            />
          </div>
        </div>
      </div>
    </div>
  );

  const summaryBlock = (
    <div className={optStyle.isSplit || optStyle.isAsymmetric ? 'flex flex-col flex-1' : 'mt-4'}>
      <div
        className={`mb-2 inline-flex items-center gap-2 text-xs font-bold font-mono-tabular ${
          durationInfo.valid ? 'text-sky-600 dark:text-sky-400' : 'text-red-500 dark:text-red-400'
        }`}
      >
        <Clock className="h-3.5 w-3.5" />
        {durationInfo.label}
      </div>
      <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
        Event Summary
      </label>
      <textarea
        rows={optStyle.isSplit ? 6 : 4}
        value={summary}
        onChange={(e) => setSummary(e.target.value)}
        placeholder="Describe root cause, unit trip/derating details, and operational actions..."
        className={`w-full flex-1 ${optStyle.inputClass} p-3.5 text-sm outline-none focus:ring-2 focus:ring-emerald-500/40`}
        style={{
          backgroundColor: 'var(--theme-input)',
          borderColor,
          color: 'var(--theme-text)',
        }}
      />
    </div>
  );

  const sigAndGenerateBar = (
    <div
      className={`${
        isSingleColForm ? 'mt-4 flex-col items-stretch' : 'mt-5 flex-wrap items-center justify-between'
      } flex gap-3 ${optStyle.subPanelClass} p-3.5`}
      style={{ backgroundColor: 'var(--theme-panel)', borderColor }}
    >
      <div className="flex flex-wrap items-center gap-2">
        <input
          ref={sigInputRef}
          type="file"
          accept="image/png,image/jpeg,image/jpg"
          onChange={handleSigUpload}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => void handleAttachSigClick()}
          className={`${optStyle.btnClass} inline-flex items-center gap-1.5 border px-3 py-2 text-xs font-bold hover:bg-white/5 whitespace-nowrap shrink-0`}
          style={{ backgroundColor: 'var(--theme-input)', borderColor }}
        >
          <ImagePlus className="h-3.5 w-3.5" />
          Attach Signature
        </button>
        <button
          type="button"
          disabled={!settings.serSigDataUrl}
          onClick={() => setShowSigModal(true)}
          className={`${optStyle.btnClass} inline-flex items-center gap-1.5 px-3 py-2 text-xs font-bold text-white disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap shrink-0`}
          style={{ backgroundColor: 'var(--theme-acc1)' }}
        >
          <Eye className="h-3.5 w-3.5" />
          Preview & Position
        </button>
        {settings.serSigDataUrl && (
          <button
            type="button"
            onClick={() => {
              onUpdateSettings({ serSigDataUrl: '', serSigName: '', serSigFilePath: '' });
              onLog('Removed SER e-Signature', 'info');
            }}
            className={`${optStyle.btnClass} inline-flex items-center gap-1.5 bg-red-600/90 px-3 py-2 text-xs font-bold text-white hover:bg-red-600 whitespace-nowrap shrink-0`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remove
          </button>
        )}
        <span className="min-w-0 truncate text-xs font-semibold" style={{ color: 'var(--theme-glow)' }}>
          {settings.serSigName || 'No signature image attached'}
        </span>
      </div>

      <button
        type="button"
        onClick={handleGenerate}
        disabled={generating}
        className={`${optStyle.btnClass} inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap shrink-0 ${
          isSingleColForm ? 'w-full' : ''
        }`}
        style={{ backgroundColor: 'var(--theme-acc2)' }}
      >
        <FileText className="h-4 w-4 shrink-0" />
        {generating ? 'Generating Reports...' : 'Generate Reports & PDF'}
      </button>
    </div>
  );

  return (
    <OptionShell
      layoutId={layoutId}
      accentColor="var(--theme-acc2)"
      title="Significant Event Report (SER)"
      moduleTag="SER"
      moduleIcon={ModuleIcon}
      windowControls={windowControls}
      onBack={onBack}
      asideMeta={asideMeta}
    >
      {optStyle.isSplit ? (
        <div className="grid gap-5 lg:grid-cols-2 items-stretch">
          <div className={optStyle.cardClass} style={{ backgroundColor: cardBg, borderColor }}>
            <h3 className="mb-4 font-display text-sm font-bold">Event Parameters</h3>
            {serFormCore}
          </div>
          <div className={`flex flex-col ${optStyle.cardClass}`} style={{ backgroundColor: cardBg, borderColor }}>
            <h3 className="mb-2 font-display text-sm font-bold">Summary & Export</h3>
            {summaryBlock}
            {sigAndGenerateBar}
            {error && (
              <div className={`mt-4 flex items-center gap-2 ${optStyle.subPanelClass} border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-500 dark:text-red-400`}>
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}
          </div>
        </div>
      ) : optStyle.isAsymmetric ? (
        <div className="grid gap-4 lg:grid-cols-12 items-stretch">
          <div className={`lg:col-span-7 ${optStyle.cardClass}`} style={{ backgroundColor: cardBg, borderColor }}>
            {serFormCore}
            {error && (
              <div className={`mt-4 flex items-center gap-2 ${optStyle.subPanelClass} border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-500 dark:text-red-400`}>
                <AlertTriangle className="h-4 w-4 shrink-0" />
                {error}
              </div>
            )}
          </div>
          <div className={`lg:col-span-5 flex flex-col ${optStyle.cardClass}`} style={{ backgroundColor: cardBg, borderColor }}>
            {summaryBlock}
            {sigAndGenerateBar}
          </div>
        </div>
      ) : (
        <div className={optStyle.cardClass} style={{ backgroundColor: cardBg, borderColor }}>
          {optStyle.isHighContrast && (
            <div className="mb-4 flex items-center justify-between border-b-2 pb-2" style={{ borderColor }}>
              <span className="font-display text-xs font-black uppercase tracking-wider">01. Significant Event Details</span>
              <span className="font-mono-tabular text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Excel & PDF
              </span>
            </div>
          )}
          {serFormCore}
          {summaryBlock}
          {sigAndGenerateBar}
          {error && (
            <div className={`mt-4 flex items-center gap-2 ${optStyle.subPanelClass} border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-500 dark:text-red-400`}>
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {error}
            </div>
          )}
        </div>
      )}

      {generatedFiles.some((f) => f.fileType === 'pdf') && (
        <div
          className={`${optStyle.cardClass} animate-fade-in`}
          style={{ backgroundColor: cardBg, borderColor }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-500" />
              <div>
                <h3 className="font-display text-sm font-bold">Generated PDF</h3>
                {savedFolderNote && (
                  <p className="mt-0.5 text-[11px] font-semibold text-emerald-600 dark:text-emerald-400">
                    {savedFolderNote}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowEmailModal(true)}
              className={`${optStyle.btnClass} inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white whitespace-nowrap shrink-0`}
              style={{ backgroundColor: 'var(--theme-acc2)' }}
            >
              <Mail className="h-3.5 w-3.5" />
              Outlook Web Email Helper
            </button>
          </div>

          <div
            className={`divide-y ${optStyle.subPanelClass}`}
            style={{ borderColor, backgroundColor: 'var(--theme-panel)' }}
          >
            {generatedFiles
              .filter((file) => file.fileType === 'pdf')
              .map((file) => (
                <div key={file.fileName} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                  <span className="min-w-0 flex-1 truncate font-bold">{file.fileName}</span>
                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <span className="font-mono-tabular" style={{ color: 'var(--theme-sub)' }}>
                      {file.sizeLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => previewPdf(file)}
                      className={`${optStyle.btnClass} inline-flex items-center gap-1 border px-3 py-1.5 text-xs font-bold whitespace-nowrap`}
                      style={{ backgroundColor: 'var(--theme-input)', borderColor, color: 'var(--theme-glow)' }}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Preview PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerBlobDownload(file.blob, file.fileName)}
                      className={`${optStyle.btnClass} inline-flex items-center gap-1 px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap`}
                      style={{ backgroundColor: 'var(--theme-acc2)' }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download
                    </button>
                  </div>
                </div>
              ))}
          </div>
        </div>
      )}

      <SignaturePositionModal
        isOpen={showSigModal}
        mode="ser"
        sigDataUrl={settings.serSigDataUrl}
        initialPos={
          unitSelection === 'unit2'
            ? (settings.serSigPos2 ?? settings.serSigPos)
            : settings.serSigPos
        }
        initialPos2={settings.serSigPos2 ?? settings.serSigPos}
        serPreview={{
          unitSelection,
          unit: getUnitSpecs(unitSelection)[0],
          units: getUnitSpecs(unitSelection),
          eventType,
          causeCode,
          sDateStr: formatMmDdYyyy(parseLocalIsoDate(startDate)),
          sTimeStr: `${String(startHour).padStart(2, '0')}:${String(startMinute).padStart(2, '0')}`,
          eDateStr: formatMmDdYyyy(parseLocalIsoDate(endDate)),
          eTimeStr: `${String(endHour).padStart(2, '0')}:${String(endMinute).padStart(2, '0')}`,
          summary,
        }}
        onConfirm={(pos1: SigPosition, pos2?: SigPosition) => {
          if (unitSelection === 'unit2') {
            onUpdateSettings({ serSigPos2: pos1 });
            onLog(`Updated SER Unit 2 e-Signature placement (${pos1.relX}pt, ${pos1.relY}pt)`, 'info');
          } else if (unitSelection === 'unit1') {
            onUpdateSettings({ serSigPos: pos1 });
            onLog(`Updated SER Unit 1 e-Signature placement (${pos1.relX}pt, ${pos1.relY}pt)`, 'info');
          } else {
            const p2 = pos2 ?? pos1;
            onUpdateSettings({ serSigPos: pos1, serSigPos2: p2 });
            onLog(
              `Updated SER e-Signature placements — U1(${pos1.relX}pt, ${pos1.relY}pt), U2(${p2.relX}pt, ${p2.relY}pt)`,
              'info'
            );
          }
        }}
        onClose={() => setShowSigModal(false)}
      />

      <GenerationProgressOverlay
        isOpen={generating}
        title="Generating SER Reports & PDF"
        stage="Building Excel workbooks, exporting official PDF, and saving files..."
        accentColor="var(--theme-acc2)"
      />

      <PostGeneratePdfPromptModal
        isOpen={showPdfPrompt}
        pdfFiles={generatedFiles.filter((f) => f.fileType === 'pdf')}
        accentColor="var(--theme-acc2)"
        onPreview={(file) => {
          setShowPdfPrompt(false);
          openEmailAfterPreviewRef.current = true;
          setPreviewPdfFile(file);
        }}
        onSkip={() => {
          setShowPdfPrompt(false);
          setShowEmailModal(true);
        }}
      />

      <PdfPreviewModal
        file={previewPdfFile}
        files={generatedFiles.filter((f) => f.fileType === 'pdf')}
        onSelectFile={(f) => setPreviewPdfFile(f)}
        onClose={() => {
          setPreviewPdfFile(null);
          if (openEmailAfterPreviewRef.current) {
            openEmailAfterPreviewRef.current = false;
            setShowEmailModal(true);
          }
        }}
      />

      <EmailHelperModal
        isOpen={showEmailModal}
        mode="ser"
        toValue={settings.serTo}
        ccValue={settings.serCc}
        defaultTo={DEFAULT_SER_TO}
        defaultCc={DEFAULT_SER_CC}
        subject={emailSubject}
        body={emailBody}
        files={generatedFiles}
        savedToFolder={savedToFolder}
        savedFolderPath={savedFolderPath}
        onSaveRecipients={(to, cc) => onUpdateSettings({ serTo: to, serCc: cc })}
        onLog={onLog}
        onClose={() => setShowEmailModal(false)}
      />
    </OptionShell>
  );
};
