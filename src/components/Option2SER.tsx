import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowLeft,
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
import { EmailHelperModal } from './EmailHelperModal';
import { PdfPreviewModal } from './PdfPreviewModal';
import { SignaturePositionModal } from './SignaturePositionModal';

interface Option2SERProps {
  settings: AppSettings;
  onBack: () => void;
  windowControls?: React.ReactNode;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onRecordGenerated: (rec: GeneratedReportRecord) => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
}

export const Option2SER: React.FC<Option2SERProps> = ({
  settings,
  onBack,
  windowControls,
  onUpdateSettings,
  onRecordGenerated,
  onLog,
}) => {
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
  const [showSigModal, setShowSigModal] = useState<boolean>(false);
  const [showEmailModal, setShowEmailModal] = useState<boolean>(false);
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
        label: `Warning: End Date & Time is earlier than Start (${totalHrs.toFixed(2)} hrs)`,
      };
    }
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return {
      valid: true,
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
      setError('End Date & Time cannot be earlier than Start Date & Time.');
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
        sigPos: settings.serSigPos,
      };

      const files = await generateSerPackage(payloadData);
      setGeneratedFiles(files);

      for (const f of files) {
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

      // Export all generated files into configured Output Folder subfolder (with PDF download fallback)
      const startDtLocal = parseLocalIsoDate(startDate);
      const compactDate = formatMmDdYyyyCompact(startDtLocal);
      const unitFolder =
        unitSelection === 'unit1'
          ? 'Unit 1'
          : unitSelection === 'unit2'
            ? 'Unit 2'
            : 'Unit 1 & Unit 2';
      const pdfs = files.filter((f) => f.fileType === 'pdf');
      const xlsxCount = files.length - pdfs.length;
      const exportRes = await exportFilesToOutputFolder({
        files,
        subfolderSegments: ['Generated Significant Report', `${compactDate}_${unitFolder}`],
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
          ? `Saved ${files.length} SER files to '${exportRes.folderDisplay}'`
          : `Generated ${files.length} SER Excel & PDF file(s)`,
        'success'
      );
      setShowEmailModal(true);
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
            02. Significant Event Report (SER)
          </span>
        </div>
        {windowControls}
      </div>

      <div className="mx-auto w-full max-w-5xl flex-1 space-y-5 overflow-y-auto p-5">
        <div
          className="rounded-3xl border p-6 shadow-xl"
          style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
        >
        <div className="grid gap-4 md:grid-cols-2">
          <div>
            <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              Unit Type
            </label>
            <select
              value={unitSelection}
              onChange={(e) => setUnitSelection(e.target.value as SerFormData['unitSelection'])}
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm shadow-inner outline-none focus:ring-2 focus:ring-emerald-500/40"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: 'var(--theme-border)',
                color: 'var(--theme-text)',
              }}
            >
              <option value="unit1">UNIT 1 (30 MW)</option>
              <option value="unit2">UNIT 2 (16 MW)</option>
              <option value="both">UNIT 1 & UNIT 2 (30 MW & 16 MW)</option>
            </select>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              Cause Code
            </label>
            <div className="flex gap-2">
              <select
                value={CAUSE_CODES.includes(causeCode) ? causeCode : '__custom'}
                onChange={(e) => {
                  if (e.target.value !== '__custom') setCauseCode(e.target.value);
                }}
                className="w-36 rounded-2xl border px-3.5 py-2.5 text-sm shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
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
                className="font-mono-tabular flex-1 rounded-2xl border px-3.5 py-2.5 text-sm shadow-inner outline-none focus:ring-2 focus:ring-emerald-500/40"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              Type of Event
            </label>
            <select
              value={eventType}
              onChange={(e) => setEventType(e.target.value)}
              className="w-full rounded-2xl border px-3.5 py-2.5 text-sm shadow-inner outline-none focus:ring-2 focus:ring-emerald-500/40"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: 'var(--theme-border)',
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

          <div>
            <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              Start Date & Time (HH : MM)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={startDate}
                onChange={(e) => setStartDate(e.target.value)}
                className="flex-1 rounded-2xl border px-3.5 py-2 text-sm shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
              <input
                type="number"
                min={0}
                max={23}
                value={startHour}
                onChange={(e) => setStartHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
                className="font-mono-tabular w-16 rounded-2xl border px-2 py-2 text-center text-sm shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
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
                className="font-mono-tabular w-16 rounded-2xl border px-2 py-2 text-center text-sm shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>
          </div>

          <div>
            <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              End Date & Time (HH : MM)
            </label>
            <div className="flex items-center gap-2">
              <input
                type="date"
                value={endDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="flex-1 rounded-2xl border px-3.5 py-2 text-sm shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
              <input
                type="number"
                min={0}
                max={23}
                value={endHour}
                onChange={(e) => setEndHour(Math.max(0, Math.min(23, Number(e.target.value) || 0)))}
                className="font-mono-tabular w-16 rounded-2xl border px-2 py-2 text-center text-sm shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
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
                className="font-mono-tabular w-16 rounded-2xl border px-2 py-2 text-center text-sm shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>
          </div>
        </div>

        <div
          className={`mt-3 inline-flex items-center gap-2 text-xs font-bold font-mono-tabular ${
            durationInfo.valid ? 'text-sky-400' : 'text-red-400'
          }`}
        >
          <Clock className="h-3.5 w-3.5" />
          {durationInfo.label}
        </div>

        <div className="mt-4">
          <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
            Event Summary
          </label>
          <textarea
            rows={4}
            value={summary}
            onChange={(e) => setSummary(e.target.value)}
            placeholder="Describe root cause, unit trip/derating details, and operational actions..."
            className="w-full rounded-2xl border p-3.5 text-sm shadow-inner outline-none focus:ring-2 focus:ring-emerald-500/40"
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text)',
            }}
          />
        </div>

        {/* e-Signature Controls */}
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
              disabled={!settings.serSigDataUrl}
              onClick={() => setShowSigModal(true)}
              className="btn-3d inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2 text-xs font-bold text-white disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--theme-acc1)' }}
            >
              <Eye className="h-3.5 w-3.5" />
              Preview & Position
            </button>
            {settings.serSigDataUrl && (
              <button
                type="button"
                onClick={() => {
                  onUpdateSettings({ serSigDataUrl: '', serSigName: '' });
                  onLog('Removed SER e-Signature', 'info');
                }}
                className="btn-3d inline-flex items-center gap-1.5 rounded-2xl bg-red-600/90 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-600 whitespace-nowrap shrink-0"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Remove
              </button>
            )}
            <span className="text-xs font-semibold" style={{ color: 'var(--theme-glow)' }}>
              {settings.serSigName || 'No signature image attached'}
            </span>
          </div>

          <button
            type="button"
            onClick={handleGenerate}
            disabled={generating}
            className="btn-3d inline-flex items-center gap-2 rounded-2xl px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap shrink-0"
            style={{ backgroundColor: 'var(--theme-acc2)' }}
          >
            <FileText className="h-4 w-4" />
            {generating ? 'Generating Reports...' : 'Generate Reports & PDF'}
          </button>
        </div>

        {error && (
          <div className="mt-4 flex items-center gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs font-semibold text-red-400">
            <AlertTriangle className="h-4 w-4 shrink-0" />
            {error}
          </div>
        )}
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
              style={{ backgroundColor: 'var(--theme-acc2)' }}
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
                      onClick={() => previewPdf(file)}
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
        initialPos={settings.serSigPos}
        serPreview={{
          unit: getUnitSpecs(unitSelection)[0],
          eventType,
          causeCode,
          sDateStr: formatMmDdYyyy(parseLocalIsoDate(startDate)),
          sTimeStr: `${String(startHour).padStart(2, '0')}:${String(startMinute).padStart(2, '0')}`,
          eDateStr: formatMmDdYyyy(parseLocalIsoDate(endDate)),
          eTimeStr: `${String(endHour).padStart(2, '0')}:${String(endMinute).padStart(2, '0')}`,
          summary,
        }}
        onConfirm={(pos: SigPosition) => {
          onUpdateSettings({ serSigPos: pos });
          onLog(`Updated SER e-Signature placement (${pos.relX}pt, ${pos.relY}pt)`, 'info');
        }}
        onClose={() => setShowSigModal(false)}
      />

      <PdfPreviewModal
        file={previewPdfFile}
        onClose={() => setPreviewPdfFile(null)}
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
      </div>
    </div>
  );
};
