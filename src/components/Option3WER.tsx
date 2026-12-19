import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
  CheckCircle2,
  Download,
  Eraser,
  Eye,
  FileSpreadsheet,
  FolderSearch,
  ImagePlus,
  Mail,
  Trash2,
  Upload,
} from 'lucide-react';
import { DEFAULT_WER_CC, DEFAULT_WER_TO } from '../constants/themes';
import {
  AppSettings,
  GeneratedReportRecord,
  ScannedSerEvent,
  SigPosition,
  WerDayRow,
} from '../types/wesm';
import {
  addDaysIso,
  computeWerWeekNumber,
  formatMmDdYyyy,
  formatMmDdYyyyCompact,
  formatShortDayLabel,
  getNextTuesdayIso,
  parseLocalIsoDate,
} from '../utils/dateHelpers';
import {
  GeneratedFilePayload,
  generateWerPackage,
  parsePowerExportFile,
  scanSerExcelFiles,
  triggerBlobDownload,
} from '../utils/wesmGenerators';
import { exportFilesToOutputFolder } from '../utils/outputDirectory';
import { EmailHelperModal } from './EmailHelperModal';
import { PdfPreviewModal } from './PdfPreviewModal';
import { SignaturePositionModal } from './SignaturePositionModal';

interface Option3WERProps {
  settings: AppSettings;
  onBack: () => void;
  windowControls?: React.ReactNode;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onRecordGenerated: (rec: GeneratedReportRecord) => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
}

function buildWeekRows(startIso: string, prevRows?: WerDayRow[]): WerDayRow[] {
  const rows: WerDayRow[] = [];
  for (let i = 0; i < 7; i++) {
    const iso = addDaysIso(startIso, i);
    const dt = parseLocalIsoDate(iso);
    const prev = prevRows?.[i];
    rows.push({
      isoDate: iso,
      dateStr: formatMmDdYyyy(dt),
      dayLabel: `Day ${i + 1} (${formatShortDayLabel(dt)})`,
      unit1Mwh: prev ? prev.unit1Mwh : '0',
      unit2Mwh: prev ? prev.unit2Mwh : '0',
    });
  }
  return rows;
}

export const Option3WER: React.FC<Option3WERProps> = ({
  settings,
  onBack,
  windowControls,
  onUpdateSettings,
  onRecordGenerated,
  onLog,
}) => {
  const initialStart = getNextTuesdayIso();
  const [startDate, setStartDate] = useState<string>(initialStart);
  const [weekNo, setWeekNo] = useState<string>(String(computeWerWeekNumber(initialStart)));
  const [rows, setRows] = useState<WerDayRow[]>(() => buildWeekRows(initialStart));
  const [scannedEvents, setScannedEvents] = useState<ScannedSerEvent[]>([]);
  const [warningMsg, setWarningMsg] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [generating, setGenerating] = useState<boolean>(false);
  const [generatedFiles, setGeneratedFiles] = useState<GeneratedFilePayload[]>([]);
  const [savedFolderNote, setSavedFolderNote] = useState<string>('');
  const [savedFolderPath, setSavedFolderPath] = useState<string>('');
  const [savedToFolder, setSavedToFolder] = useState<boolean>(false);
  const [previewPdfFile, setPreviewPdfFile] = useState<GeneratedFilePayload | null>(null);
  const [showSigModal, setShowSigModal] = useState<boolean>(false);
  const [showEmailModal, setShowEmailModal] = useState<boolean>(false);

  const powerExportRef = useRef<HTMLInputElement>(null);
  const serFilesRef = useRef<HTMLInputElement>(null);
  const sigInputRef = useRef<HTMLInputElement>(null);

  const isTuesday = useMemo(() => {
    return parseLocalIsoDate(startDate).getDay() === 2;
  }, [startDate]);

  const handleDateChange = (newIso: string) => {
    setStartDate(newIso);
    setWeekNo(String(computeWerWeekNumber(newIso)));
    setRows((prev) => buildWeekRows(newIso, prev));
  };

  const handleRowChange = (idx: number, field: 'unit1Mwh' | 'unit2Mwh', val: string) => {
    setRows((prev) =>
      prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r))
    );
  };

  const handleClearValues = () => {
    setRows((prev) => prev.map((r) => ({ ...r, unit1Mwh: '0', unit2Mwh: '0' })));
    onLog('Cleared 7-day generation values in WER', 'info');
  };

  const handlePowerExportUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setWarningMsg('');
    setStatusMsg('');

    try {
      const res = await parsePowerExportFile(file, startDate);
      if (res.errorMessage) {
        setWarningMsg(res.errorMessage);
        onLog(`PowerExport validation failed: ${res.errorMessage}`, 'warn');
        return;
      }

      setRows((prev) =>
        prev.map((r) => {
          const hit = res.dayMap[r.isoDate];
          return hit
            ? { ...r, unit1Mwh: String(hit.v1), unit2Mwh: String(hit.v2) }
            : { ...r, unit1Mwh: '0', unit2Mwh: '0' };
        })
      );

      if (res.incompleteDates.length > 0 || res.missingDates.length > 0) {
        const parts: string[] = ['Incomplete data detected for the selected week:'];
        if (res.incompleteDates.length > 0) {
          parts.push(`Incomplete / red-text dates: ${res.incompleteDates.join(', ')}`);
        }
        if (res.missingDates.length > 0) {
          parts.push(`Missing dates in file: ${res.missingDates.join(', ')}`);
        }
        setWarningMsg(parts.join(' · '));
        onLog(`PowerExport loaded with warnings from '${file.name}'`, 'warn');
      } else {
        setStatusMsg(`Extracted complete Day 1 to Day 7 values from ${file.name}.`);
        onLog(`Extracted complete 7-day PowerExport data from '${file.name}'`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse PowerExport file';
      setWarningMsg(msg);
      onLog(msg, 'error');
    }
  };

  const handleScanSerFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    try {
      const matched = await scanSerExcelFiles(files, startDate);
      setScannedEvents(matched);
      setStatusMsg(
        `Scanned ${files.length} file(s): found ${matched.length} matching Significant Event Report(s) for this week.`
      );
      onLog(`Scanned ${files.length} SER file(s); matched ${matched.length} outage event(s)`, 'info');
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to scan SER files';
      setWarningMsg(msg);
    }
  };

  const handleSigUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      onUpdateSettings({
        werSigDataUrl: String(reader.result || ''),
        werSigName: file.name,
      });
      onLog(`Attached WER e-Signature '${file.name}'`, 'info');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const totals = useMemo(() => {
    let t1 = 0;
    let t2 = 0;
    for (const r of rows) {
      t1 += parseFloat(r.unit1Mwh) || 0;
      t2 += parseFloat(r.unit2Mwh) || 0;
    }
    return { t1, t2 };
  }, [rows]);

  const handleGenerate = async () => {
    setWarningMsg('');
    if (!/^\d+$/.test(weekNo.trim())) {
      setWarningMsg('Enter numeric Week Number.');
      return;
    }
    for (let i = 0; i < rows.length; i++) {
      if (
        Number.isNaN(parseFloat(rows[i].unit1Mwh)) ||
        Number.isNaN(parseFloat(rows[i].unit2Mwh))
      ) {
        setWarningMsg(`Invalid numeric MWh value on Day ${i + 1}.`);
        return;
      }
    }

    setGenerating(true);
    try {
      const files = await generateWerPackage({
        startIso: startDate,
        weekNo: weekNo.trim(),
        rows,
        scannedEvents,
        sigDataUrl: settings.werSigDataUrl,
        sigPos: settings.werSigPos,
      });
      setGeneratedFiles(files);

      for (const f of files) {
        onRecordGenerated({
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}_${f.fileName}`,
          module: 'WER',
          fileName: f.fileName,
          fileType: f.fileType,
          timestamp: new Date().toISOString(),
          sizeLabel: f.sizeLabel,
          dataBase64: f.base64,
        });
      }

      const compactStart = formatMmDdYyyyCompact(parseLocalIsoDate(startDate));
      const pdfs = files.filter((f) => f.fileType === 'pdf');
      const xlsxCount = files.length - pdfs.length;
      const exportRes = await exportFilesToOutputFolder({
        files,
        subfolderSegments: ['Generated Weekly Event Report', `${compactStart}_Week${weekNo.trim()}`],
        configuredPath: settings.outputDirectory,
        downloadFallback: false,
      });

      setSavedToFolder(exportRes.savedToFolder);
      setSavedFolderPath(exportRes.savedToFolder ? exportRes.folderDisplay : '');
      setSavedFolderNote(
        exportRes.savedToFolder
          ? `Saved all ${files.length} files to Output Folder: ${exportRes.folderDisplay}`
          : `Ready: ${files.length} files generated (${pdfs.length} PDF, ${xlsxCount} Excel). Click Open Outlook Web Compose to prepare them for dragging.`
      );
      onLog(
        exportRes.savedToFolder
          ? `Saved Week ${weekNo} WER files to '${exportRes.folderDisplay}'`
          : `Generated Weekly Event Reports for Week ${weekNo} (${files.length} files)`,
        'success'
      );
      setShowEmailModal(true);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to compile WER package';
      setWarningMsg(msg);
      onLog(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const emailSubject = useMemo(() => {
    const pad = String(parseInt(weekNo, 10) || 1).padStart(2, '0');
    return `WEEKLY EVENT REPORT from week ${pad}`;
  }, [weekNo]);

  const emailBody = useMemo(() => {
    const pad = String(parseInt(weekNo, 10) || 1).padStart(2, '0');
    return `Good Day!\n\n\tSending you Weekly Event Report from WEEK ${pad}\n\tPlease see attached file.\n\nThanks.`;
  }, [weekNo]);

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
            03. Weekly Event Report (WER)
          </span>
        </div>
        {windowControls}
      </div>

      <div className="mx-auto w-full max-w-5xl flex-1 space-y-5 overflow-y-auto p-5">
        <div
          className="rounded-3xl border p-6 shadow-xl"
          style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
        >
        <div className="grid gap-4 md:grid-cols-12">
          <div className="md:col-span-4">
            <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              Start Date (Tuesday Recommended)
            </label>
            <input
              type="date"
              value={startDate}
              onChange={(e) => handleDateChange(e.target.value)}
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm shadow-inner outline-none"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: 'var(--theme-border)',
                color: 'var(--theme-text)',
              }}
            />
            {!isTuesday && (
              <p className="mt-1 text-xs text-amber-400">
                Selected date is not a Tuesday (recommended start day).
              </p>
            )}
          </div>

          <div className="md:col-span-2">
            <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              Week No.
            </label>
            <input
              type="text"
              value={weekNo}
              onChange={(e) => setWeekNo(e.target.value)}
              className="font-mono-tabular w-full rounded-2xl border px-3.5 py-2.5 text-sm shadow-inner outline-none"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: 'var(--theme-border)',
                color: 'var(--theme-text)',
              }}
            />
          </div>

          <div className="flex flex-wrap items-end gap-2.5 md:col-span-6">
            <input
              ref={powerExportRef}
              type="file"
              accept=".xlsx,.xlsm,.xls,.xlsb,.csv"
              onChange={handlePowerExportUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => powerExportRef.current?.click()}
              className="btn-3d inline-flex items-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--theme-acc1)' }}
            >
              <Upload className="h-3.5 w-3.5" />
              Extract Data from PowerExport
            </button>

            <input
              ref={serFilesRef}
              type="file"
              multiple
              accept=".xlsx,.xlsm,.xls"
              onChange={handleScanSerFiles}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => serFilesRef.current?.click()}
              className="btn-3d inline-flex items-center gap-2 rounded-2xl border px-4 py-2.5 text-xs font-bold hover:bg-white/5 whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
            >
              <FolderSearch className="h-3.5 w-3.5" />
              Scan SER Files ({scannedEvents.length})
            </button>

            <button
              type="button"
              onClick={handleClearValues}
              className="btn-3d inline-flex items-center gap-1.5 rounded-2xl border px-3.5 py-2.5 text-xs font-bold hover:bg-white/5 whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
            >
              <Eraser className="h-3.5 w-3.5" />
              Clear Values
            </button>
          </div>
        </div>

        {warningMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs font-semibold text-amber-300">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {warningMsg}
          </div>
        )}

        {statusMsg && !warningMsg && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-300">
            <CheckCircle2 className="h-4 w-4 shrink-0" />
            {statusMsg}
          </div>
        )}

        {/* 7-Day Generation Table */}
        <div className="mt-5 overflow-x-auto rounded-2xl border shadow-inner" style={{ borderColor: 'var(--theme-border)' }}>
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr
                className="border-b font-bold"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
              >
                <th className="px-4 py-3">Day & Date</th>
                <th className="px-4 py-3">Unit 1 (30 MW) MWh</th>
                <th className="px-4 py-3">Unit 2 (16 MW) MWh</th>
              </tr>
            </thead>
            <tbody className="divide-y" style={{ borderColor: 'var(--theme-border)' }}>
              {rows.map((r, idx) => (
                <tr key={r.isoDate} className="hover:bg-white/[0.02]">
                  <td className="px-4 py-2 font-semibold">{r.dayLabel}</td>
                  <td className="px-4 py-1.5">
                    <input
                      type="text"
                      value={r.unit1Mwh}
                      onChange={(e) => handleRowChange(idx, 'unit1Mwh', e.target.value)}
                      className="font-mono-tabular w-40 rounded-xl border px-3 py-1.5 text-right text-xs shadow-inner outline-none focus:ring-2 focus:ring-purple-500/40"
                      style={{
                        backgroundColor: 'var(--theme-input)',
                        borderColor: 'var(--theme-border)',
                        color: 'var(--theme-text)',
                      }}
                    />
                  </td>
                  <td className="px-4 py-1.5">
                    <input
                      type="text"
                      value={r.unit2Mwh}
                      onChange={(e) => handleRowChange(idx, 'unit2Mwh', e.target.value)}
                      className="font-mono-tabular w-40 rounded-xl border px-3 py-1.5 text-right text-xs shadow-inner outline-none focus:ring-2 focus:ring-purple-500/40"
                      style={{
                        backgroundColor: 'var(--theme-input)',
                        borderColor: 'var(--theme-border)',
                        color: 'var(--theme-text)',
                      }}
                    />
                  </td>
                </tr>
              ))}
              <tr style={{ backgroundColor: 'var(--theme-panel)' }}>
                <td className="px-4 py-3 font-bold">7-Day Total (MWh)</td>
                <td className="font-mono-tabular px-4 py-3 font-bold" style={{ color: 'var(--theme-glow)' }}>
                  {totals.t1.toFixed(2)} MWh
                </td>
                <td className="font-mono-tabular px-4 py-3 font-bold" style={{ color: 'var(--theme-glow)' }}>
                  {totals.t2.toFixed(2)} MWh
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        {/* Scanned SER Outage Events */}
        {scannedEvents.length > 0 && (
          <div className="mt-4 rounded-2xl border p-4 shadow-inner" style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}>
            <div className="mb-2 text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              Matched SER Outage Events ({scannedEvents.length})
            </div>
            <div className="space-y-1.5 text-xs">
              {scannedEvents.map((ev, i) => (
                <div key={`${ev.fileName}_${i}`} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border px-3 py-2" style={{ borderColor: 'var(--theme-border)' }}>
                  <span className="font-bold">{ev.unit} · {ev.classification}</span>
                  <span className="font-mono-tabular" style={{ color: 'var(--theme-sub)' }}>
                    {ev.dateOut} {ev.timeOut} → {ev.dateIn} {ev.timeIn} (Code {ev.causeCode || '0'})
                  </span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* e-Signature & Generate Bar */}
        <div
          className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-4 shadow-inner"
          style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
        >
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              ref={sigInputRef}
              type="file"
              accept="image/png,image/jpeg,image/jpg"
              onChange={handleSigUpload}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => sigInputRef.current?.click()}
              className="btn-3d inline-flex items-center gap-1.5 rounded-2xl border px-3.5 py-2 text-xs font-bold hover:bg-white/5 whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
            >
              <ImagePlus className="h-3.5 w-3.5" />
              Attach Signature
            </button>
            <button
              type="button"
              disabled={!settings.werSigDataUrl}
              onClick={() => setShowSigModal(true)}
              className="btn-3d inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-bold text-white disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--theme-acc1)' }}
            >
              <Eye className="h-3.5 w-3.5" />
              Preview & Position
            </button>
            {settings.werSigDataUrl && (
              <button
                type="button"
                onClick={() => onUpdateSettings({ werSigDataUrl: '', werSigName: '' })}
                className="btn-3d inline-flex items-center gap-1.5 rounded-2xl bg-red-600/90 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-600 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </button>
            )}
            <span className="text-xs font-semibold" style={{ color: 'var(--theme-glow)' }}>
              {settings.werSigName || 'No signature image attached'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating}
            className="btn-3d inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap shrink-0"
            style={{ backgroundColor: 'var(--theme-acc3)' }}
          >
            <FileSpreadsheet className="h-4 w-4" />
            {generating ? 'Compiling WER...' : 'Generate Weekly Reports (Excel & PDF)'}
          </button>
        </div>
      </div>

      {generatedFiles.some((f) => f.fileType === 'pdf') && (
        <div
          className="rounded-3xl border p-5 shadow-xl animate-fade-in"
          style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
        >
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <CheckCircle2 className="h-5 w-5 text-emerald-400" />
              <div>
                <h3 className="font-display text-sm font-bold">Generated PDF</h3>
                {savedFolderNote && (
                  <p className="mt-0.5 text-[11px] font-semibold text-emerald-400">
                    {savedFolderNote}
                  </p>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowEmailModal(true)}
              className="btn-3d inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold text-white whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--theme-acc3)' }}
            >
              <Mail className="h-3.5 w-3.5" />
              Outlook Web Email Helper
            </button>
          </div>

          <div
            className="divide-y rounded-2xl border shadow-inner"
            style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
          >
            {generatedFiles
              .filter((file) => file.fileType === 'pdf')
              .map((file) => (
                <div key={file.fileName} className="flex items-center justify-between gap-4 px-4 py-3 text-xs">
                  <span className="truncate font-bold">{file.fileName}</span>
                  <div className="flex items-center gap-2.5 shrink-0">
                    <span className="font-mono-tabular" style={{ color: 'var(--theme-sub)' }}>
                      {file.sizeLabel}
                    </span>
                    <button
                      type="button"
                      onClick={() => setPreviewPdfFile(file)}
                      className="btn-3d inline-flex items-center gap-1 rounded-2xl border px-3 py-1.5 text-xs font-bold"
                      style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)', color: 'var(--theme-glow)' }}
                    >
                      <Eye className="h-3.5 w-3.5" />
                      Preview PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => triggerBlobDownload(file.blob, file.fileName)}
                      className="btn-3d inline-flex items-center gap-1 rounded-2xl px-3 py-1.5 text-xs font-bold text-white"
                      style={{ backgroundColor: 'var(--theme-acc3)' }}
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
        mode="wer"
        sigDataUrl={settings.werSigDataUrl}
        initialPos={settings.werSigPos}
        werPreview={{ rows, unitKey: 'Unit 1' }}
        onConfirm={(pos: SigPosition) => {
          onUpdateSettings({ werSigPos: pos });
          onLog(`Updated WER e-Signature placement (${pos.relX}pt, ${pos.relY}pt)`, 'info');
        }}
        onClose={() => setShowSigModal(false)}
      />

      <PdfPreviewModal
        file={previewPdfFile}
        onClose={() => setPreviewPdfFile(null)}
      />

      <EmailHelperModal
        isOpen={showEmailModal}
        mode="wer"
        toValue={settings.werTo}
        ccValue={settings.werCc}
        defaultTo={DEFAULT_WER_TO}
        defaultCc={DEFAULT_WER_CC}
        subject={emailSubject}
        body={emailBody}
        files={generatedFiles}
        savedToFolder={savedToFolder}
        savedFolderPath={savedFolderPath}
        onSaveRecipients={(to, cc) => onUpdateSettings({ werTo: to, werCc: cc })}
        onLog={onLog}
        onClose={() => setShowEmailModal(false)}
      />
      </div>
    </div>
  );
};
