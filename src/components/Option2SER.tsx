import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  BookmarkPlus,
  CheckCircle2,
  ChevronDown,
  Clock,
  Download,
  Edit3,
  Eye,
  FileSpreadsheet,
  FileText,
  History,
  ImagePlus,
  Mail,
  Plus,
  RotateCcw,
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
  SerSavedDraft,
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
import { LoopingTimeInput } from './LoopingTimeInput';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PostGeneratePdfPromptModal } from './PostGeneratePdfPromptModal';
import { OptionShell } from './OptionShell';
import { SignaturePositionModal } from './SignaturePositionModal';

const SER_DRAFTS_STORAGE_KEY = 'urc_wesm_ser_drafts_v1';

function loadSavedSerDrafts(): SerSavedDraft[] {
  try {
    const raw = localStorage.getItem(SER_DRAFTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((d) => d && typeof d === 'object' && typeof d.id === 'string')
      .map((d) => {
        const hasValidEnd =
          typeof d.endDate === 'string' &&
          d.endDate.trim() !== '' &&
          typeof d.endHour === 'number' &&
          typeof d.endMinute === 'number';
        return {
          id: String(d.id),
          stage: d.stage === 'final' && hasValidEnd ? 'final' : 'prefinal',
          unitSelection:
            d.unitSelection === 'unit2' || d.unitSelection === 'both' ? d.unitSelection : 'unit1',
          causeCode: typeof d.causeCode === 'string' ? d.causeCode : '0',
          eventType:
            typeof d.eventType === 'string' && EVENT_TYPES.includes(d.eventType)
              ? d.eventType
              : EVENT_TYPES[0],
          startDate: typeof d.startDate === 'string' && d.startDate ? d.startDate : getTodayIso(),
          startHour:
            typeof d.startHour === 'number' ? Math.max(0, Math.min(23, d.startHour)) : 0,
          startMinute:
            typeof d.startMinute === 'number' ? Math.max(0, Math.min(59, d.startMinute)) : 0,
          endDate: typeof d.endDate === 'string' ? d.endDate : '',
          endHour:
            typeof d.endHour === 'number' ? Math.max(0, Math.min(23, d.endHour)) : null,
          endMinute:
            typeof d.endMinute === 'number' ? Math.max(0, Math.min(59, d.endMinute)) : null,
          includeResumptionInInitial: Boolean(d.includeResumptionInInitial),
          summary: typeof d.summary === 'string' ? d.summary : '',
          createdAt: typeof d.createdAt === 'string' ? d.createdAt : new Date().toISOString(),
          updatedAt: typeof d.updatedAt === 'string' ? d.updatedAt : new Date().toISOString(),
          lastGeneratedFiles: Array.isArray(d.lastGeneratedFiles) ? d.lastGeneratedFiles : undefined,
          savedFolderDisplay:
            typeof d.savedFolderDisplay === 'string' ? d.savedFolderDisplay : undefined,
        } satisfies SerSavedDraft;
      });
  } catch {
    return [];
  }
}

function persistSerDrafts(drafts: SerSavedDraft[]): void {
  try {
    localStorage.setItem(SER_DRAFTS_STORAGE_KEY, JSON.stringify(drafts.slice(0, 50)));
  } catch {
    // ignore storage quota errors
  }
}

const SER_END_PREF_STORAGE_KEY = 'urc_wesm_ser_end_mode_v1';

function loadSerEndModePref(): 'now' | 'blank' {
  try {
    return localStorage.getItem(SER_END_PREF_STORAGE_KEY) === 'now' ? 'now' : 'blank';
  } catch {
    return 'blank';
  }
}

function saveSerEndModePref(mode: 'now' | 'blank'): void {
  try {
    localStorage.setItem(SER_END_PREF_STORAGE_KEY, mode);
  } catch {
    // ignore storage errors
  }
}

const SER_GENERATED_FILES_STORAGE_KEY = 'urc_wesm_ser_generated_files_v1';

function loadSavedGeneratedFileNames(): string[] {
  try {
    const raw = localStorage.getItem(SER_GENERATED_FILES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim() !== '');
  } catch {
    return [];
  }
}

function persistGeneratedFileNames(names: string[]): void {
  try {
    localStorage.setItem(SER_GENERATED_FILES_STORAGE_KEY, JSON.stringify(names.slice(0, 500)));
  } catch {
    // ignore storage quota errors
  }
}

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

  const initialNow = useMemo(() => new Date(), []);
  const today = getTodayIso();
  const initialEndPref = useMemo(() => loadSerEndModePref(), []);

  const [unitSelection, setUnitSelection] = useState<SerFormData['unitSelection']>('unit1');
  const [causeCode, setCauseCode] = useState<string>('0');
  const [eventType, setEventType] = useState<string>(EVENT_TYPES[0]);
  const [startDate, setStartDate] = useState<string>(today);
  const [startHour, setStartHour] = useState<number>(initialNow.getHours());
  const [startMinute, setStartMinute] = useState<number>(initialNow.getMinutes());
  // Remembers whether "Use Now" or "Leave Blank" was chosen last time
  const [endDate, setEndDate] = useState<string>(() => (initialEndPref === 'now' ? today : ''));
  const [endHour, setEndHour] = useState<number | null>(() =>
    initialEndPref === 'now' ? initialNow.getHours() : null
  );
  const [endMinute, setEndMinute] = useState<number | null>(() =>
    initialEndPref === 'now' ? initialNow.getMinutes() : null
  );
  const [includeResumptionInInitial, setIncludeResumptionInInitial] = useState<boolean>(false);
  const [summary, setSummary] = useState<string>('');

  const [savedDrafts, setSavedDrafts] = useState<SerSavedDraft[]>(() => loadSavedSerDrafts());
  const [editingDraftId, setEditingDraftId] = useState<string | null>(null);
  const [lastGenStage, setLastGenStage] = useState<'prefinal' | 'final' | null>(null);

  const [error, setError] = useState<string>('');
  const [generating, setGenerating] = useState<boolean>(false);
  const [generatedFiles, setGeneratedFiles] = useState<GeneratedFilePayload[]>([]);
  const [savedGeneratedFileNames, setSavedGeneratedFileNames] = useState<string[]>(() =>
    loadSavedGeneratedFileNames()
  );
  const [savedFolderNote, setSavedFolderNote] = useState<string>('');
  const [savedFolderPath, setSavedFolderPath] = useState<string>('');
  const [savedToFolder, setSavedToFolder] = useState<boolean>(false);
  const [previewPdfFile, setPreviewPdfFile] = useState<GeneratedFilePayload | null>(null);
  const [showPdfPrompt, setShowPdfPrompt] = useState<boolean>(false);
  const [showSigModal, setShowSigModal] = useState<boolean>(false);
  const [showEmailModal, setShowEmailModal] = useState<boolean>(false);
  const [showGeneratedList, setShowGeneratedList] = useState<boolean>(true);
  const [showSavedReports, setShowSavedReports] = useState<boolean>(true);

  const openEmailAfterPreviewRef = useRef<boolean>(false);
  const sigInputRef = useRef<HTMLInputElement>(null);
  const formTopRef = useRef<HTMLDivElement>(null);
  const endDateInputRef = useRef<HTMLInputElement>(null);

  const isEndFullyBlank = !endDate.trim() && endHour === null && endMinute === null;
  const isEndComplete = Boolean(endDate.trim()) && endHour !== null && endMinute !== null;
  const isEndPartial = !isEndFullyBlank && !isEndComplete;

  const durationInfo = useMemo(() => {
    if (isEndFullyBlank) {
      return {
        mode: 'prefinal' as const,
        valid: true,
        totalMins: 0,
        label: includeResumptionInInitial
          ? 'Initial Report · End Date/Time blank (generates 3 Excel files incl. Resumption, no PDF)'
          : 'Initial Report · End Date/Time blank (generates 2 Excel files, no PDF)',
      };
    }
    if (isEndPartial) {
      return {
        mode: 'partial' as const,
        valid: false,
        totalMins: 0,
        label:
          'Incomplete End Date/Time — fill both Date & Time for Final Report, or clear for Initial Report',
      };
    }
    const s = parseLocalIsoDate(startDate);
    s.setHours(startHour, startMinute, 0, 0);
    const e = parseLocalIsoDate(endDate);
    e.setHours(endHour ?? 0, endMinute ?? 0, 0, 0);
    const diffMs = e.getTime() - s.getTime();
    const totalMins = Math.round(diffMs / 60000);
    const totalHrs = diffMs / (1000 * 60 * 60);
    if (totalMins < 0) {
      return {
        mode: 'final' as const,
        valid: false,
        totalMins,
        label: `Warning: End Date & Time is earlier than Start (${totalHrs.toFixed(2)} hrs)`,
      };
    }
    if (totalMins < 1) {
      return {
        mode: 'final' as const,
        valid: false,
        totalMins,
        label: `Warning: Minimum duration is 1 minute (0h 0m)`,
      };
    }
    const hrs = Math.floor(totalMins / 60);
    const mins = totalMins % 60;
    return {
      mode: 'final' as const,
      valid: true,
      totalMins,
      label: `Final Report · Duration: ${totalHrs.toFixed(2)} hrs (${hrs}h ${mins}m)`,
    };
  }, [endDate, endHour, endMinute, includeResumptionInInitial, isEndFullyBlank, isEndPartial, startDate, startHour, startMinute]);

  const activeEditingDraft = useMemo(
    () => savedDrafts.find((d) => d.id === editingDraftId) || null,
    [editingDraftId, savedDrafts]
  );

  const upsertSavedDraft = (opts: {
    stage: 'prefinal' | 'final';
    lastGeneratedFiles?: string[];
    savedFolderDisplay?: string;
  }): SerSavedDraft => {
    const nowIso = new Date().toISOString();
    const existing = editingDraftId ? savedDrafts.find((d) => d.id === editingDraftId) : undefined;
    const record: SerSavedDraft = {
      id: existing?.id || `ser_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      stage: opts.stage,
      unitSelection,
      causeCode: causeCode.trim(),
      eventType,
      startDate,
      startHour,
      startMinute,
      endDate: opts.stage === 'prefinal' ? '' : endDate,
      endHour: opts.stage === 'prefinal' ? null : endHour,
      endMinute: opts.stage === 'prefinal' ? null : endMinute,
      includeResumptionInInitial,
      summary: summary.trim(),
      createdAt: existing?.createdAt || nowIso,
      updatedAt: nowIso,
      lastGeneratedFiles: opts.lastGeneratedFiles ?? existing?.lastGeneratedFiles,
      savedFolderDisplay: opts.savedFolderDisplay ?? existing?.savedFolderDisplay,
    };
    const next = [record, ...savedDrafts.filter((d) => d.id !== record.id)];
    setSavedDrafts(next);
    persistSerDrafts(next);
    setEditingDraftId(record.id);
    return record;
  };

  const handleSaveDraftOnly = () => {
    setError('');
    if (!/^\d+$/.test(causeCode.trim())) {
      setError('Cause Code must be numbers only before saving.');
      return;
    }
    if (!summary.trim()) {
      setError('Enter Event Summary before saving a draft.');
      return;
    }
    if (isEndPartial) {
      setError(
        'Either fill both End Date & End Time, or click "Leave Blank" to save as an Initial Report.'
      );
      return;
    }
    const stage: 'prefinal' | 'final' = isEndFullyBlank ? 'prefinal' : 'final';
    upsertSavedDraft({ stage });
    onLog(
      `Saved ${stage === 'prefinal' ? 'Initial' : 'Final'} SER draft (${startDate} ${String(startHour).padStart(2, '0')}:${String(startMinute).padStart(2, '0')})`,
      'info'
    );
  };

  const handleLoadDraftForEdit = (draft: SerSavedDraft) => {
    setError('');
    setUnitSelection(draft.unitSelection);
    setCauseCode(draft.causeCode);
    setEventType(draft.eventType);
    setStartDate(draft.startDate);
    setStartHour(draft.startHour);
    setStartMinute(draft.startMinute);
    setEndDate(draft.endDate || '');
    setEndHour(draft.endHour);
    setEndMinute(draft.endMinute);
    setIncludeResumptionInInitial(Boolean(draft.includeResumptionInInitial));
    setSummary(draft.summary);
    setEditingDraftId(draft.id);
    onLog(
      `Loaded ${draft.stage === 'prefinal' ? 'Initial' : 'Final'} SER (${draft.startDate}) for editing`,
      'info'
    );
    formTopRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    setTimeout(() => {
      endDateInputRef.current?.focus();
    }, 200);
  };

  const handleDeleteDraft = (id: string) => {
    const next = savedDrafts.filter((d) => d.id !== id);
    setSavedDrafts(next);
    persistSerDrafts(next);
    if (editingDraftId === id) {
      setEditingDraftId(null);
    }
    onLog('Removed saved SER entry from list', 'info');
  };

  const handleStartNewBlank = () => {
    const freshNow = new Date();
    const endPref = loadSerEndModePref();
    setError('');
    setEditingDraftId(null);
    setUnitSelection('unit1');
    setCauseCode('0');
    setEventType(EVENT_TYPES[0]);
    setStartDate(getTodayIso());
    setStartHour(freshNow.getHours());
    setStartMinute(freshNow.getMinutes());
    setEndDate(endPref === 'now' ? getTodayIso() : '');
    setEndHour(endPref === 'now' ? freshNow.getHours() : null);
    setEndMinute(endPref === 'now' ? freshNow.getMinutes() : null);
    setIncludeResumptionInInitial(false);
    setSummary('');
  };

  const handleClearEndToPreFinal = () => {
    setError('');
    saveSerEndModePref('blank');
    setEndDate('');
    setEndHour(null);
    setEndMinute(null);
  };

  const handleFillEndNow = () => {
    const d = new Date();
    setError('');
    saveSerEndModePref('now');
    setEndDate(getTodayIso());
    setEndHour(d.getHours());
    setEndMinute(d.getMinutes());
  };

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
    if (isEndPartial) {
      setError(
        'Complete both End Date & End Time for the Final Report, or click "Leave Blank" to generate the 2 Initial Report files.'
      );
      return;
    }
    if (!durationInfo.valid) {
      setError(
        durationInfo.totalMins < 0
          ? 'End Date & Time cannot be earlier than Start Date & Time.'
          : 'Duration must be at least 1 minute before generating Final reports.'
      );
      return;
    }

    const stage: 'prefinal' | 'final' = isEndFullyBlank ? 'prefinal' : 'final';

    setGenerating(true);
    try {
      const payloadData: SerFormData = {
        unitSelection,
        causeCode: causeCode.trim(),
        eventType,
        startDate,
        startHour,
        startMinute,
        endDate: stage === 'prefinal' ? '' : endDate,
        endHour: stage === 'prefinal' ? null : endHour,
        endMinute: stage === 'prefinal' ? null : endMinute,
        stage,
        includeResumptionInInitial,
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

      // Export all generated files into Generated Significant Report/<mmddyyyy>/<unit1|unit2|both>
      const startDtLocal = parseLocalIsoDate(startDate);
      const compactDate = formatMmDdYyyyCompact(startDtLocal);
      const unitFolder =
        unitSelection === 'unit1'
          ? 'unit1'
          : unitSelection === 'unit2'
            ? 'unit2'
            : 'both';
      const exportRes = await exportFilesToOutputFolder({
        files,
        subfolderSegments: ['Generated Significant Report', compactDate, unitFolder],
        configuredPath: settings.outputDirectory,
        downloadFallback: stage === 'prefinal',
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
      setSavedGeneratedFileNames((prev) => {
        const newNames = finalFiles.map((f) => f.fileName).filter((name) => name.trim() !== '');
        const uniqueNew = Array.from(new Set(newNames));
        const next = [...uniqueNew, ...prev.filter((name) => !uniqueNew.includes(name))];
        persistGeneratedFileNames(next);
        return next;
      });
      setLastGenStage(stage);
      setShowGeneratedList(true);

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

      upsertSavedDraft({
        stage,
        lastGeneratedFiles: finalFiles.map((f) => f.fileName),
        savedFolderDisplay: exportRes.savedToFolder ? exportRes.folderDisplay : undefined,
      });

      const pdfs = finalFiles.filter((f) => f.fileType === 'pdf');
      const xlsxCount = finalFiles.length - pdfs.length;

      setSavedToFolder(exportRes.savedToFolder);
      setSavedFolderPath(exportRes.savedToFolder ? exportRes.folderDisplay : '');
      setSavedFolderNote(
        exportRes.savedToFolder
          ? stage === 'prefinal'
            ? `Initial Report (${xlsxCount} Excel files, no PDF) saved to: ${exportRes.folderDisplay}`
            : `Final Report (${finalFiles.length} files) saved to: ${exportRes.folderDisplay}`
          : stage === 'prefinal'
            ? `Ready (Initial Report): ${xlsxCount} Excel files generated without PDF. Saved below so you can complete the Final Report later.`
            : `Ready (Final Report): ${finalFiles.length} files generated (${pdfs.length} PDF, ${xlsxCount} Excel). Click Open Outlook Web Compose to prepare them.`
      );
      onLog(
        exportRes.savedToFolder
          ? `Saved ${finalFiles.length} ${stage === 'prefinal' ? 'Initial Report' : 'Final Report'} SER file(s) to '${exportRes.folderDisplay}'`
          : `Generated ${finalFiles.length} ${stage === 'prefinal' ? 'Initial Report' : 'Final Report'} SER file(s)`,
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

  const handleClearGeneratedFiles = () => {
    setSavedGeneratedFileNames([]);
    setGeneratedFiles([]);
    setSavedFolderNote('');
    try {
      localStorage.removeItem(SER_GENERATED_FILES_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }
    onLog('Cleared Option 2 generated files list', 'info');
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
      <div className="font-mono-tabular">
        {durationInfo.mode === 'prefinal' ? 'Initial Report (End Blank)' : durationInfo.label}
      </div>
    </div>
  );

  const isSingleColForm = Boolean(optStyle.isSplit || optStyle.isAsymmetric);

  const editingBanner = activeEditingDraft && (
    <div
      className={`mb-4 flex flex-wrap items-center justify-between gap-2 border px-3.5 py-2.5 text-xs ${optStyle.subPanelClass}`}
      style={{
        backgroundColor:
          activeEditingDraft.stage === 'prefinal'
            ? 'rgba(245, 158, 11, 0.12)'
            : 'rgba(16, 185, 129, 0.1)',
        borderColor:
          activeEditingDraft.stage === 'prefinal'
            ? 'rgba(245, 158, 11, 0.45)'
            : 'rgba(16, 185, 129, 0.4)',
      }}
    >
      <div className="flex items-center gap-2 min-w-0">
        <Edit3
          className={`h-4 w-4 shrink-0 ${
            activeEditingDraft.stage === 'prefinal' ? 'text-amber-500' : 'text-emerald-500'
          }`}
        />
        <span className="font-semibold">
          {activeEditingDraft.stage === 'prefinal'
            ? 'Editing Initial Report — Fill End Date & Time below to complete the Final Report (with Resumption & PDF).'
            : 'Editing Saved Final Report — Update any field and regenerate.'}
        </span>
      </div>
      <button
        type="button"
        onClick={handleStartNewBlank}
        className={`${optStyle.btnClass} inline-flex items-center gap-1 border px-2.5 py-1 text-[11px] font-bold hover:bg-white/10 shrink-0`}
        style={{ backgroundColor: 'var(--theme-input)', borderColor }}
      >
        <Plus className="h-3 w-3" />
        New Blank SER
      </button>
    </div>
  );

  const serFormCore = (
    <div ref={formTopRef} className={`grid gap-4 ${isSingleColForm ? 'grid-cols-1' : 'md:grid-cols-2'}`}>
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
          Start Date & Time (HH : MM · Scroll or ▲▼)
        </label>
        <div className="flex min-w-0 flex-wrap sm:flex-nowrap items-center gap-2">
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
          <LoopingTimeInput
            hour={startHour}
            minute={startMinute}
            onChangeHour={(v) => setStartHour(v ?? 0)}
            onChangeMinute={(v) => setStartMinute(v ?? 0)}
            inputClass={optStyle.inputClass}
            borderColor={borderColor}
            labelPrefix="Start Time"
          />
        </div>
      </div>

      <div className="min-w-0">
        <div className="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
          <label className="text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
            End Date & Time <span className="font-normal opacity-80">(Optional · Blank = Initial Report)</span>
          </label>
          <div className="flex items-center gap-1">
            {isEndFullyBlank ? (
              <button
                type="button"
                onClick={handleFillEndNow}
                className="rounded-lg px-2 py-0.5 text-[10px] font-bold border hover:bg-white/10"
                style={{ backgroundColor: 'var(--theme-input)', borderColor, color: 'var(--theme-glow)' }}
                title="Fill End Date & Time with current date/time"
              >
                Use Now
              </button>
            ) : (
              <button
                type="button"
                onClick={handleClearEndToPreFinal}
                className="inline-flex items-center gap-1 rounded-lg px-2 py-0.5 text-[10px] font-bold border border-amber-500/40 bg-amber-500/10 text-amber-600 dark:text-amber-300 hover:bg-amber-500/20"
                title="Clear End Date & Time to switch back to Initial Report (2 Excel files, no PDF)"
              >
                <RotateCcw className="h-2.5 w-2.5" />
                Leave Blank
              </button>
            )}
          </div>
        </div>
        <div className="flex min-w-0 flex-wrap sm:flex-nowrap items-center gap-2">
          <input
            ref={endDateInputRef}
            type="date"
            value={endDate}
            onChange={(e) => {
              const val = e.target.value;
              setEndDate(val);
              if (!val) {
                setEndHour(null);
                setEndMinute(null);
              } else if (endHour === null && endMinute === null) {
                setEndHour(startHour);
                setEndMinute(startMinute);
              }
            }}
            className={`min-w-0 flex-1 ${optStyle.inputClass} px-2.5 py-2 text-sm outline-none`}
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor,
              color: endDate ? 'var(--theme-text)' : 'var(--theme-sub)',
            }}
          />
          <LoopingTimeInput
            hour={endHour}
            minute={endMinute}
            allowBlank
            onChangeHour={(v) => setEndHour(v)}
            onChangeMinute={(v) => setEndMinute(v)}
            onInitializeFromBlank={({ hour, minute }) => {
              if (!endDate.trim()) {
                setEndDate(startDate || getTodayIso());
              }
              if (hour !== undefined) {
                setEndHour(hour);
                if (endMinute === null) setEndMinute(startMinute);
              }
              if (minute !== undefined) {
                setEndMinute(minute);
                if (endHour === null) setEndHour(startHour);
              }
            }}
            inputClass={optStyle.inputClass}
            borderColor={borderColor}
            labelPrefix="End Time"
          />
        </div>
      </div>
    </div>
  );

  const summaryBlock = (
    <div className={optStyle.isSplit || optStyle.isAsymmetric ? 'flex flex-col flex-1' : 'mt-4'}>
      <div
        className={`mb-2 inline-flex items-center gap-2 text-xs font-bold font-mono-tabular ${
          durationInfo.mode === 'prefinal'
            ? 'text-amber-600 dark:text-amber-400'
            : durationInfo.valid
              ? 'text-emerald-600 dark:text-emerald-400'
              : 'text-red-500 dark:text-red-400'
        }`}
      >
        <Clock className="h-3.5 w-3.5 shrink-0" />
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

      <div className={`flex flex-wrap items-center gap-2 ${isSingleColForm ? 'w-full' : ''}`}>
        {durationInfo.mode === 'prefinal' && (
          <label
            className="inline-flex cursor-pointer items-center gap-2 rounded border px-3 py-2 text-xs font-semibold select-none whitespace-nowrap"
            style={{ backgroundColor: 'var(--theme-input)', borderColor, color: 'var(--theme-text)' }}
            title="Also generate the Resumption Excel file (with blank Resumption date/time) during Initial Report"
          >
            <input
              type="checkbox"
              checked={includeResumptionInInitial}
              onChange={(e) => setIncludeResumptionInInitial(e.target.checked)}
              className="h-3.5 w-3.5 accent-amber-500"
            />
            <span>Include Resumption Excel</span>
          </label>
        )}
        <button
          type="button"
          onClick={handleSaveDraftOnly}
          className={`${optStyle.btnClass} inline-flex items-center justify-center gap-1.5 border px-3 py-2.5 text-xs font-bold hover:bg-white/5 whitespace-nowrap shrink-0`}
          style={{ backgroundColor: 'var(--theme-input)', borderColor }}
          title="Save current form to the Saved SER Reports list without generating files yet"
        >
          <BookmarkPlus className="h-3.5 w-3.5" />
          Save Draft
        </button>
        <button
          type="button"
          onClick={handleGenerate}
          disabled={generating}
          className={`${optStyle.btnClass} inline-flex items-center justify-center gap-2 px-4 py-2.5 text-xs font-bold text-white disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap shrink-0 ${
            isSingleColForm ? 'flex-1' : ''
          }`}
          style={{
            backgroundColor:
              durationInfo.mode === 'prefinal' ? '#d97706' : 'var(--theme-acc2)',
          }}
        >
          {durationInfo.mode === 'prefinal' ? (
            <FileSpreadsheet className="h-4 w-4 shrink-0" />
          ) : (
            <FileText className="h-4 w-4 shrink-0" />
          )}
          {generating
            ? 'Generating Reports...'
            : durationInfo.mode === 'prefinal'
              ? includeResumptionInInitial
                ? 'Generate Initial Report (3 Excel Files)'
                : 'Generate Initial Report (2 Excel Files)'
              : 'Generate Final Report & PDF'}
        </button>
      </div>
    </div>
  );

  const hasLeftSidebarPanel =
    optStyle.shell === 'left-sidebar' ||
    optStyle.shell === 'plant-asymmetric' ||
    optStyle.shell === 'floating-glass';

  const generatedFilesLeftPanel = savedGeneratedFileNames.length > 0 && (
    <div className="space-y-1.5 animate-fade-in">
      <div className="flex items-center gap-1.5">
        <button
          type="button"
          onClick={() => setShowGeneratedList((prev) => !prev)}
          aria-expanded={showGeneratedList}
          className={`${optStyle.btnClass} flex min-w-0 flex-1 items-center justify-between gap-2 border px-2.5 py-1.5 text-left text-[11px] font-bold`}
          style={{
            backgroundColor: 'var(--theme-input)',
            borderColor,
            color: 'var(--theme-text)',
          }}
        >
          <span className="truncate">Generated Files ({savedGeneratedFileNames.length})</span>
          <ChevronDown
            className={`h-3.5 w-3.5 shrink-0 transition-transform ${
              showGeneratedList ? 'rotate-180' : ''
            }`}
            style={{ color: 'var(--theme-sub)' }}
          />
        </button>
        <button
          type="button"
          onClick={handleClearGeneratedFiles}
          className={`${optStyle.btnClass} inline-flex shrink-0 items-center justify-center border px-2 py-1.5 text-[10px] font-bold text-red-500 hover:bg-red-500/10`}
          style={{
            backgroundColor: 'var(--theme-input)',
            borderColor,
          }}
          title="Clear saved generated files list"
          aria-label="Clear generated files list"
        >
          Clear
        </button>
      </div>

      {showGeneratedList && (
        <ul
          className="divide-y rounded-lg border overflow-hidden"
          style={{ borderColor, backgroundColor: 'var(--theme-panel)' }}
        >
          {savedGeneratedFileNames.map((fileName) => (
            <li
              key={fileName}
              className="px-2.5 py-1.5 text-[10px] leading-snug break-all"
              style={{ color: 'var(--theme-text)' }}
              title={fileName}
            >
              {fileName}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  const preFinalCount = savedDrafts.filter((d) => d.stage === 'prefinal').length;
  const finalCount = savedDrafts.filter((d) => d.stage === 'final').length;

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
      asideContent={hasLeftSidebarPanel && savedGeneratedFileNames.length > 0 ? generatedFilesLeftPanel : undefined}
    >
      {optStyle.isSplit ? (
        <div className="grid gap-5 lg:grid-cols-2 items-stretch">
          <div className={optStyle.cardClass} style={{ backgroundColor: cardBg, borderColor }}>
            <h3 className="mb-4 font-display text-sm font-bold">Event Parameters</h3>
            {editingBanner}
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
            {editingBanner}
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
                {durationInfo.mode === 'prefinal'
                  ? `Initial (${includeResumptionInInitial ? '3' : '2'} Excel)`
                  : 'Final (Excel & PDF)'}
              </span>
            </div>
          )}
          {editingBanner}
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

      {!hasLeftSidebarPanel &&
        savedGeneratedFileNames.length > 0 &&
        (generatedFiles.length === 0 || savedGeneratedFileNames.length > generatedFiles.length) && (
          <div
            className={`${optStyle.cardClass} animate-fade-in`}
            style={{ backgroundColor: cardBg, borderColor }}
          >
            {generatedFilesLeftPanel}
          </div>
        )}

      {!hasLeftSidebarPanel && generatedFiles.length > 0 && (
        <div
          className={`${optStyle.cardClass} animate-fade-in`}
          style={{ backgroundColor: cardBg, borderColor }}
        >
          <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <CheckCircle2
                className={`h-4 w-4 ${
                  lastGenStage === 'prefinal' ? 'text-amber-500' : 'text-emerald-500'
                }`}
              />
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  <h3 className="font-display text-xs font-bold">
                    {lastGenStage === 'prefinal'
                      ? 'Generated Initial Report (No PDF)'
                      : 'Generated Final Report (Complete)'}
                  </h3>
                  <span
                    className={`rounded px-1.5 py-0.5 text-[9px] font-bold uppercase ${
                      lastGenStage === 'prefinal'
                        ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                        : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                    }`}
                  >
                    {lastGenStage === 'prefinal' ? 'Initial Report' : 'Final Report'}
                  </span>
                </div>
                {savedFolderNote && (
                  <p className="mt-0.5 text-[10px] font-semibold text-emerald-600 dark:text-emerald-400">
                    {savedFolderNote}
                  </p>
                )}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={handleClearGeneratedFiles}
                className={`${optStyle.btnClass} inline-flex items-center gap-1 border px-2.5 py-1.5 text-[11px] font-bold text-red-500 hover:bg-red-500/10 whitespace-nowrap shrink-0`}
                style={{ backgroundColor: 'var(--theme-input)', borderColor }}
                title="Clear saved generated files list"
              >
                <Trash2 className="h-3 w-3" />
                Clear
              </button>
              <button
                type="button"
                onClick={() => setShowEmailModal(true)}
                className={`${optStyle.btnClass} inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white whitespace-nowrap shrink-0`}
                style={{ backgroundColor: 'var(--theme-acc2)' }}
              >
                <Mail className="h-3 w-3" />
                Outlook Web Email Helper
              </button>
            </div>
          </div>

          <div
            className={`divide-y ${optStyle.subPanelClass}`}
            style={{ borderColor, backgroundColor: 'var(--theme-panel)' }}
          >
            {generatedFiles.map((file) => (
              <div key={file.fileName} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 text-[11px]">
                <div className="min-w-0 flex-1 flex items-center gap-1.5">
                  <span
                    className={`rounded px-1 py-0.5 text-[9px] font-bold uppercase shrink-0 ${
                      file.fileType === 'pdf'
                        ? 'bg-rose-500/15 text-rose-500'
                        : 'bg-emerald-500/15 text-emerald-500'
                    }`}
                  >
                    {file.fileType}
                  </span>
                  <span className="min-w-0 truncate font-semibold">{file.fileName}</span>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 shrink-0">
                  <span className="font-mono-tabular text-[10px]" style={{ color: 'var(--theme-sub)' }}>
                    {file.sizeLabel}
                  </span>
                  {file.fileType === 'pdf' && (
                    <button
                      type="button"
                      onClick={() => previewPdf(file)}
                      className={`${optStyle.btnClass} inline-flex items-center gap-1 border px-2 py-1 text-[10px] font-bold whitespace-nowrap`}
                      style={{ backgroundColor: 'var(--theme-input)', borderColor, color: 'var(--theme-glow)' }}
                    >
                      <Eye className="h-3 w-3" />
                      Preview PDF
                    </button>
                  )}
                  {lastGenStage !== 'prefinal' ? (
                    <button
                      type="button"
                      onClick={() => triggerBlobDownload(file.blob, file.fileName)}
                      className={`${optStyle.btnClass} inline-flex items-center gap-1 px-2 py-1 text-[10px] font-bold text-white whitespace-nowrap`}
                      style={{ backgroundColor: 'var(--theme-acc2)' }}
                    >
                      <Download className="h-3 w-3" />
                      Download
                    </button>
                  ) : (
                    <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-600 dark:text-emerald-300">
                      Saved
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      <div className={optStyle.cardClass} style={{ backgroundColor: cardBg, borderColor }}>
        <button
          type="button"
          onClick={() => setShowSavedReports((prev) => !prev)}
          aria-expanded={showSavedReports}
          className={`${optStyle.btnClass} ${showSavedReports ? 'mb-3' : ''} flex w-full flex-wrap items-center justify-between gap-2 border px-3 py-2 text-left`}
          style={{
            backgroundColor: 'var(--theme-input)',
            borderColor,
            color: 'var(--theme-text)',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <History className="h-4 w-4 shrink-0" style={{ color: 'var(--theme-acc2)' }} />
            <h3 className="font-display text-sm font-bold truncate">
              Saved SER Reports (Resume Initial or Edit Final)
            </h3>
          </div>
          <div className="flex items-center gap-2 text-[11px] font-bold shrink-0">
            <span className="rounded bg-amber-500/15 px-2 py-0.5 text-amber-600 dark:text-amber-300">
              Initial: {preFinalCount}
            </span>
            <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-600 dark:text-emerald-300">
              Final: {finalCount}
            </span>
            <ChevronDown
              className={`h-4 w-4 shrink-0 transition-transform ${
                showSavedReports ? 'rotate-180' : ''
              }`}
              style={{ color: 'var(--theme-sub)' }}
            />
          </div>
        </button>

        {showSavedReports && (savedDrafts.length === 0 ? (
          <div
            className={`${optStyle.subPanelClass} border px-4 py-5 text-center text-xs`}
            style={{ backgroundColor: 'var(--theme-panel)', borderColor, color: 'var(--theme-sub)' }}
          >
            No saved SER reports yet. Leave End Date & Time blank and generate to save an Initial Report you can complete later.
          </div>
        ) : (
          <div
            className={`divide-y ${optStyle.subPanelClass}`}
            style={{ backgroundColor: 'var(--theme-panel)', borderColor }}
          >
            {savedDrafts.map((draft) => {
              const isPre = draft.stage === 'prefinal';
              const isCurrentlyLoaded = draft.id === editingDraftId;
              const startDisp = `${formatMmDdYyyy(parseLocalIsoDate(draft.startDate))} ${String(draft.startHour).padStart(2, '0')}:${String(draft.startMinute).padStart(2, '0')}`;
              const endDisp =
                !isPre && draft.endDate && draft.endHour !== null && draft.endMinute !== null
                  ? `${formatMmDdYyyy(parseLocalIsoDate(draft.endDate))} ${String(draft.endHour).padStart(2, '0')}:${String(draft.endMinute).padStart(2, '0')}`
                  : 'Blank (Pending Resumption)';
              const uTag =
                draft.unitSelection === 'unit1'
                  ? 'Unit 1'
                  : draft.unitSelection === 'unit2'
                    ? 'Unit 2'
                    : 'Unit 1 & 2';

              return (
                <div
                  key={draft.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs"
                  style={
                    isCurrentlyLoaded
                      ? { backgroundColor: 'rgba(245, 158, 11, 0.07)' }
                      : undefined
                  }
                >
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded px-2 py-0.5 text-[10px] font-bold uppercase ${
                          isPre
                            ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                            : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
                        }`}
                      >
                        {isPre ? 'Initial Report' : 'Final Report'}
                      </span>
                      <span className="font-bold">{uTag}</span>
                      <span className="font-mono-tabular opacity-75">Code {draft.causeCode}</span>
                      <span className="opacity-80">{draft.eventType}</span>
                      {isCurrentlyLoaded && (
                        <span className="text-[10px] font-bold text-sky-500 uppercase">
                          · Editing Now
                        </span>
                      )}
                    </div>
                    <div className="font-mono-tabular text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                      Start: <strong style={{ color: 'var(--theme-text)' }}>{startDisp}</strong>
                      {'  ·  '}
                      End:{' '}
                      <strong
                        style={{
                          color: isPre ? '#f59e0b' : 'var(--theme-text)',
                        }}
                      >
                        {endDisp}
                      </strong>
                    </div>
                    {draft.summary && (
                      <p className="truncate text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                        {draft.summary}
                      </p>
                    )}
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={() => handleLoadDraftForEdit(draft)}
                      className={`${optStyle.btnClass} inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap`}
                      style={{
                        backgroundColor: isPre ? '#d97706' : 'var(--theme-acc1)',
                      }}
                    >
                      <Edit3 className="h-3.5 w-3.5" />
                      {isPre ? 'Complete Final Report' : 'Edit Again'}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDeleteDraft(draft.id)}
                      className={`${optStyle.btnClass} inline-flex items-center gap-1 border px-2.5 py-1.5 text-xs font-bold text-red-500 hover:bg-red-500/10 whitespace-nowrap`}
                      style={{ borderColor }}
                      title="Delete saved SER entry"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        ))}
      </div>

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
          eDateStr: isEndComplete ? formatMmDdYyyy(parseLocalIsoDate(endDate)) : '',
          eTimeStr:
            isEndComplete && endHour !== null && endMinute !== null
              ? `${String(endHour).padStart(2, '0')}:${String(endMinute).padStart(2, '0')}`
              : '',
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
        title={
          durationInfo.mode === 'prefinal'
            ? 'Generating Initial SER Report'
            : 'Generating Final SER Report & PDF'
        }
        stage={
          durationInfo.mode === 'prefinal'
            ? includeResumptionInInitial
              ? 'Building Annex C-2, SER & Resumption Excel files (no PDF) and saving...'
              : 'Building Annex C-2 & SER Excel files (no Resumption or PDF) and saving...'
            : 'Building Excel workbooks, exporting official PDF, and saving files...'
        }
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
