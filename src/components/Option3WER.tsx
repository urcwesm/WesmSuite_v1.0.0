import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CalendarCheck2,
  CheckCircle2,
  ChevronDown,
  Download,
  Eraser,
  Eye,
  FileSpreadsheet,
  FolderSearch,
  ImagePlus,
  Mail,
  RefreshCw,
  Table2,
  Trash2,
  Upload,
  X,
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
  getTuesdayForWeekIso,
  getWeekdayName,
  parseLocalIsoDate,
} from '../utils/dateHelpers';
import {
  base64ToUint8Array,
  buildWerScanDaySpecs,
  GeneratedFilePayload,
  generateWerPackage,
  parsePowerExportBuffer,
  PowerExportParseResult,
  scanSerExcelFiles,
  triggerBlobDownload,
} from '../utils/wesmGenerators';
import { exportFilesToOutputFolder } from '../utils/outputDirectory';
import {
  loadRememberedSbFile,
  loadRememberedSerFiles,
  saveRememberedSbFile,
  saveRememberedSerFiles,
} from '../utils/rememberedFilesStore';
import { getOptionLayoutStyle } from '../utils/optionLayoutStyle';
import { getLayoutProfile } from './DashboardLayouts';
import { EmailHelperModal } from './EmailHelperModal';
import { GenerationProgressOverlay } from './GenerationProgressOverlay';
import { PdfPreviewModal } from './PdfPreviewModal';
import { PostGeneratePdfPromptModal } from './PostGeneratePdfPromptModal';
import { OptionShell } from './OptionShell';
import { SignaturePositionModal } from './SignaturePositionModal';

interface Option3WERProps {
  layoutId?: string;
  settings: AppSettings;
  onBack: () => void;
  windowControls?: React.ReactNode;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onRecordGenerated: (rec: GeneratedReportRecord) => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
}

const WER_LAST_DAYS_STORAGE_KEY = 'urc_wesm_opt3_last_days_v1';

interface SavedWerDayValues {
  unit1Mwh: string;
  unit2Mwh: string;
}

function loadSavedWerDayValues(): SavedWerDayValues[] | null {
  try {
    const raw = localStorage.getItem(WER_LAST_DAYS_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length !== 7) return null;
    return parsed.map((item) => ({
      unit1Mwh: typeof item?.unit1Mwh === 'string' ? item.unit1Mwh : String(item?.unit1Mwh ?? '0'),
      unit2Mwh: typeof item?.unit2Mwh === 'string' ? item.unit2Mwh : String(item?.unit2Mwh ?? '0'),
    }));
  } catch {
    return null;
  }
}

function saveWerDayValues(rows: WerDayRow[]): void {
  try {
    const payload: SavedWerDayValues[] = rows.slice(0, 7).map((r) => ({
      unit1Mwh: r.unit1Mwh,
      unit2Mwh: r.unit2Mwh,
    }));
    localStorage.setItem(WER_LAST_DAYS_STORAGE_KEY, JSON.stringify(payload));
  } catch {
    // ignore storage quota errors
  }
}

function buildWeekRows(startIso: string, prevRows?: Pick<WerDayRow, 'unit1Mwh' | 'unit2Mwh'>[]): WerDayRow[] {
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
    return prof.modules.find((m) => m.id === 'wer')?.icon || FileSpreadsheet;
  }, [layoutId]);
  const initialStart = getNextTuesdayIso();
  const [savedInitialDays] = useState<SavedWerDayValues[] | null>(() => loadSavedWerDayValues());
  const [startDate, setStartDate] = useState<string>(initialStart);
  const [weekNo, setWeekNo] = useState<string>(String(computeWerWeekNumber(initialStart)));
  const [rows, setRows] = useState<WerDayRow[]>(() =>
    buildWeekRows(initialStart, savedInitialDays || undefined)
  );
  const [scannedEvents, setScannedEvents] = useState<ScannedSerEvent[]>([]);
  const [warningMsg, setWarningMsg] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('');
  const [generating, setGenerating] = useState<boolean>(false);
  const [generatedFiles, setGeneratedFiles] = useState<GeneratedFilePayload[]>([]);
  const [savedFolderNote, setSavedFolderNote] = useState<string>('');
  const [savedFolderPath, setSavedFolderPath] = useState<string>('');
  const [savedToFolder, setSavedToFolder] = useState<boolean>(false);
  const [previewPdfFile, setPreviewPdfFile] = useState<GeneratedFilePayload | null>(null);
  const [showPdfPrompt, setShowPdfPrompt] = useState<boolean>(false);
  const [showSigModal, setShowSigModal] = useState<boolean>(false);
  const [showEmailModal, setShowEmailModal] = useState<boolean>(false);
  const [showGeneratedList, setShowGeneratedList] = useState<boolean>(true);
  const [scanningSer, setScanningSer] = useState<boolean>(false);
  const [extractingSb, setExtractingSb] = useState<boolean>(false);
  const [scannedFolderLabel, setScannedFolderLabel] = useState<string>(settings.serScanDirectory || '');
  const [rememberedSbLabel, setRememberedSbLabel] = useState<string>(settings.sbFilePath || settings.sbFileName || '');
  const openEmailAfterPreviewRef = useRef<boolean>(false);
  const didAutoRestoreRef = useRef<boolean>(false);

  const [tuesdayAlert, setTuesdayAlert] = useState<{
    purpose: 'dateChange' | 'scan' | 'generate';
    chosenIso: string;
    chosenLabel: string;
    weekdayName: string;
    suggestedTuesdayIso: string;
    suggestedTuesdayLabel: string;
  } | null>(null);

  const [monthMismatchPrompt, setMonthMismatchPrompt] = useState<{
    dateLabel: string;
    reqMonth: string;
    selectedName: string;
    hasAnyMonthSubfolders: boolean;
    onReselect: () => void;
    onConfirm: () => Promise<void>;
  } | null>(null);

  const [scanResultAlert, setScanResultAlert] = useState<{
    count: number;
    folderDisplay: string;
    dateRangeLabel: string;
  } | null>(null);
  const [showExtractedModal, setShowExtractedModal] = useState<boolean>(false);

  const powerExportRef = useRef<HTMLInputElement>(null);
  const serFilesRef = useRef<HTMLInputElement>(null);
  const sigInputRef = useRef<HTMLInputElement>(null);

  const isDesktop = typeof window !== 'undefined' && Boolean(window.desktopAPI?.isDesktop);

  const isTuesday = useMemo(() => {
    return parseLocalIsoDate(startDate).getDay() === 2;
  }, [startDate]);

  const applyParsedPowerExport = useCallback(
    (res: PowerExportParseResult, sourceName: string, targetIso: string, silent = false) => {
      if (res.errorMessage) {
        if (!silent) {
          setWarningMsg(res.errorMessage);
          onLog(`PowerExport validation failed: ${res.errorMessage}`, 'warn');
        }
        return false;
      }

      const nextRows = buildWeekRows(targetIso).map((r) => {
        const hit = res.dayMap[r.isoDate];
        return hit
          ? { ...r, unit1Mwh: String(hit.v1), unit2Mwh: String(hit.v2) }
          : { ...r, unit1Mwh: '0', unit2Mwh: '0' };
      });
      setRows(nextRows);

      if (res.incompleteDates.length > 0 || res.missingDates.length > 0) {
        const parts: string[] = ['Incomplete data detected for the selected week:'];
        if (res.incompleteDates.length > 0) {
          parts.push(`Incomplete / red-text dates: ${res.incompleteDates.join(', ')}`);
        }
        if (res.missingDates.length > 0) {
          parts.push(`Missing dates in file: ${res.missingDates.join(', ')}`);
        }
        setWarningMsg(parts.join(' · '));
        onLog(`PowerExport loaded with warnings from '${sourceName}'`, 'warn');
      } else {
        setWarningMsg('');
        setStatusMsg(`Extracted complete Day 1 to Day 7 values from ${sourceName}.`);
        onLog(
          `${silent ? 'Auto-extracted' : 'Extracted'} complete 7-day PowerExport data from '${sourceName}'`,
          silent ? 'info' : 'success'
        );
      }
      return true;
    },
    [onLog]
  );

  const restoreRememberedSb = useCallback(
    async (targetIso: string, silent = false): Promise<boolean> => {
      setExtractingSb(true);
      if (!silent) {
        setWarningMsg('');
        setStatusMsg('');
      }
      try {
        if (isDesktop && window.desktopAPI?.readFile && settings.sbFilePath) {
          const resFile = await window.desktopAPI.readFile({ filePath: settings.sbFilePath });
          if (resFile.ok && resFile.base64) {
            const name = resFile.fileName || settings.sbFileName || 'SB File';
            setRememberedSbLabel(resFile.filePath || settings.sbFilePath);
            const parsed = parsePowerExportBuffer(base64ToUint8Array(resFile.base64), targetIso);
            return applyParsedPowerExport(parsed, name, targetIso, silent);
          }
          if (!silent && resFile.error) {
            setWarningMsg(resFile.error);
            onLog(resFile.error, 'warn');
          }
        }

        const cached = await loadRememberedSbFile();
        if (cached?.buffer) {
          setRememberedSbLabel(settings.sbFilePath || cached.fileName);
          const parsed = parsePowerExportBuffer(cached.buffer, targetIso);
          return applyParsedPowerExport(parsed, cached.fileName, targetIso, silent);
        }
        return false;
      } catch (err) {
        if (!silent) {
          const msg = err instanceof Error ? err.message : 'Failed to extract remembered SB file';
          setWarningMsg(msg);
          onLog(msg, 'error');
        }
        return false;
      } finally {
        setExtractingSb(false);
      }
    },
    [applyParsedPowerExport, isDesktop, onLog, settings.sbFileName, settings.sbFilePath]
  );

  const getSevenCompactDates = (baseIso: string): string[] => {
    const arr: string[] = [];
    for (let i = 0; i < 7; i++) {
      arr.push(formatMmDdYyyyCompact(parseLocalIsoDate(addDaysIso(baseIso, i))));
    }
    return arr;
  };

  const restoreRememberedSer = useCallback(
    async (targetIso: string, showPopup = false): Promise<number> => {
      if (isDesktop && settings.serScanDirectory && window.desktopAPI?.scanSerFolder) {
        setScanningSer(true);
        if (showPopup) setWarningMsg('');
        try {
          const compactDates = getSevenCompactDates(targetIso);
          const daySpecs = buildWerScanDaySpecs(targetIso).map((s) => ({
            monthFull: s.monthFull,
            monthShort: s.monthShort,
            dateTokens: s.dateTokens,
          }));
          const res = await window.desktopAPI.scanSerFolder({
            folderPath: settings.serScanDirectory,
            compactDates,
            daySpecs,
          });
          if (!res.ok) {
            if (showPopup) throw new Error(res.error || 'Failed to scan remembered SER folder.');
            return 0;
          }
          setScannedFolderLabel(settings.serScanDirectory);
          const matched = await scanSerExcelFiles(res.files || [], targetIso);
          setScannedEvents(matched);
          const startLabel = formatMmDdYyyy(parseLocalIsoDate(targetIso));
          const endLabel = formatMmDdYyyy(parseLocalIsoDate(addDaysIso(targetIso, 6)));
          if (showPopup) {
            setStatusMsg(
              `Scanned '${settings.serScanDirectory}': extracted ${matched.length} matching Annex C-2 event(s) for ${startLabel} – ${endLabel}.`
            );
            setScanResultAlert({
              count: matched.length,
              folderDisplay: settings.serScanDirectory,
              dateRangeLabel: `${startLabel} – ${endLabel}`,
            });
          }
          onLog(
            `${showPopup ? 'Scanned' : 'Auto-scanned'} '${settings.serScanDirectory}': ${matched.length} SER event(s) for ${startLabel} – ${endLabel}`,
            'info'
          );
          return matched.length;
        } catch (err) {
          if (showPopup) {
            const msg = err instanceof Error ? err.message : 'Failed to scan SER folder';
            setWarningMsg(msg);
            onLog(msg, 'error');
          }
          return 0;
        } finally {
          setScanningSer(false);
        }
      }

      const cached = await loadRememberedSerFiles();
      if (cached && cached.files.length > 0) {
        setScanningSer(true);
        try {
          setScannedFolderLabel(cached.folderDisplay || settings.serScanDirectory || '');
          const matched = await scanSerExcelFiles(cached.files, targetIso);
          setScannedEvents(matched);
          const startLabel = formatMmDdYyyy(parseLocalIsoDate(targetIso));
          const endLabel = formatMmDdYyyy(parseLocalIsoDate(addDaysIso(targetIso, 6)));
          if (showPopup) {
            setStatusMsg(
              `Re-scanned cached '${cached.folderDisplay}': found ${matched.length} matching Annex C-2 event(s) for ${startLabel} – ${endLabel}.`
            );
            setScanResultAlert({
              count: matched.length,
              folderDisplay: cached.folderDisplay,
              dateRangeLabel: `${startLabel} – ${endLabel}`,
            });
          }
          onLog(
            `${showPopup ? 'Re-scanned' : 'Auto-scanned'} '${cached.folderDisplay}': ${matched.length} SER event(s)`,
            'info'
          );
          return matched.length;
        } catch {
          return 0;
        } finally {
          setScanningSer(false);
        }
      }
      return 0;
    },
    [isDesktop, onLog, settings.serScanDirectory]
  );

  useEffect(() => {
    if (didAutoRestoreRef.current) return;
    didAutoRestoreRef.current = true;
    void (async () => {
      await restoreRememberedSer(startDate, false);
    })();
  }, [restoreRememberedSer, startDate]);

  const applyStartDate = (newIso: string) => {
    setStartDate(newIso);
    setWeekNo(String(computeWerWeekNumber(newIso)));
    setRows((prev) => buildWeekRows(newIso, prev));
    if (newIso !== startDate) {
      setScannedEvents([]);
      setStatusMsg('');
      void restoreRememberedSer(newIso, false);
    }
  };

  const openTuesdayAlert = (iso: string, purpose: 'dateChange' | 'scan' | 'generate') => {
    const dt = parseLocalIsoDate(iso);
    const tuesdayIso = getTuesdayForWeekIso(iso);
    const tuesdayDt = parseLocalIsoDate(tuesdayIso);
    setTuesdayAlert({
      purpose,
      chosenIso: iso,
      chosenLabel: formatMmDdYyyy(dt),
      weekdayName: getWeekdayName(dt),
      suggestedTuesdayIso: tuesdayIso,
      suggestedTuesdayLabel: formatMmDdYyyy(tuesdayDt),
    });
  };

  const handleDateChange = (newIso: string) => {
    if (!newIso) return;
    applyStartDate(newIso);
    const dt = parseLocalIsoDate(newIso);
    if (dt.getDay() !== 2) {
      openTuesdayAlert(newIso, 'dateChange');
    }
  };

  const handleRowChange = (idx: number, field: 'unit1Mwh' | 'unit2Mwh', val: string) => {
    setRows((prev) => {
      const next = prev.map((r, i) => (i === idx ? { ...r, [field]: val } : r));
      saveWerDayValues(next);
      return next;
    });
  };

  const handleClearValues = () => {
    setRows((prev) => {
      const next = prev.map((r) => ({ ...r, unit1Mwh: '0', unit2Mwh: '0' }));
      saveWerDayValues(next);
      return next;
    });
    onLog('Cleared 7-day generation values in WER', 'info');
  };

  const handlePowerExportUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setWarningMsg('');
    setStatusMsg('');
    setExtractingSb(true);

    try {
      const buf = await file.arrayBuffer();
      await saveRememberedSbFile({
        fileName: file.name,
        buffer: buf,
        savedAt: new Date().toISOString(),
      });
      onUpdateSettings({ sbFileName: file.name });
      setRememberedSbLabel(file.name);
      const res = parsePowerExportBuffer(buf, startDate);
      applyParsedPowerExport(res, file.name, startDate, false);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to parse PowerExport file';
      setWarningMsg(msg);
      onLog(msg, 'error');
    } finally {
      setExtractingSb(false);
    }
  };

  const handleExtractSbClick = async () => {
    if (isDesktop && window.desktopAPI?.selectFile) {
      const sel = await window.desktopAPI.selectFile({
        title: 'Select SB / PowerExport Excel File',
        initialPath: settings.sbFilePath || settings.serScanDirectory || settings.outputDirectory,
        filters: [{ name: 'Excel & CSV Files', extensions: ['xlsx', 'xlsm', 'xls', 'xlsb', 'csv'] }],
      });
      if (sel.cancelled || !sel.base64 || !sel.fileName) return;
      setWarningMsg('');
      setStatusMsg('');
      setExtractingSb(true);
      try {
        const bytes = base64ToUint8Array(sel.base64);
        await saveRememberedSbFile({
          fileName: sel.fileName,
          buffer: bytes.slice().buffer,
          savedAt: new Date().toISOString(),
        });
        onUpdateSettings({
          sbFilePath: sel.filePath || settings.sbFilePath,
          sbFileName: sel.fileName,
        });
        setRememberedSbLabel(sel.filePath || sel.fileName);
        const res = parsePowerExportBuffer(bytes, startDate);
        applyParsedPowerExport(res, sel.fileName, startDate, false);
      } catch (err) {
        const msg = err instanceof Error ? err.message : 'Failed to parse PowerExport file';
        setWarningMsg(msg);
        onLog(msg, 'error');
      } finally {
        setExtractingSb(false);
      }
      return;
    }

    powerExportRef.current?.click();
  };

  const runDesktopFolderScan = async (folderPath: string, targetIso: string) => {
    if (!window.desktopAPI?.scanSerFolder) return;
    setScanningSer(true);
    setWarningMsg('');
    try {
      const compactDates = getSevenCompactDates(targetIso);
      const daySpecs = buildWerScanDaySpecs(targetIso).map((s) => ({
        monthFull: s.monthFull,
        monthShort: s.monthShort,
        dateTokens: s.dateTokens,
      }));
      const res = await window.desktopAPI.scanSerFolder({ folderPath, compactDates, daySpecs });
      if (!res.ok) {
        throw new Error(res.error || 'Failed to scan folder.');
      }
      onUpdateSettings({ serScanDirectory: folderPath });
      setScannedFolderLabel(folderPath);
      const matched = await scanSerExcelFiles(res.files || [], targetIso);
      setScannedEvents(matched);
      const endLabel = formatMmDdYyyy(parseLocalIsoDate(addDaysIso(targetIso, 6)));
      const startLabel = formatMmDdYyyy(parseLocalIsoDate(targetIso));
      setStatusMsg(
        `Scanned '${folderPath}': extracted ${matched.length} matching Annex C-2 event(s) for ${startLabel} – ${endLabel}.`
      );
      onLog(`Scanned '${folderPath}'; extracted ${matched.length} Annex C-2 SER event(s)`, 'info');
      setScanResultAlert({
        count: matched.length,
        folderDisplay: folderPath,
        dateRangeLabel: `${startLabel} – ${endLabel}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to scan SER folder';
      setWarningMsg(msg);
      onLog(msg, 'error');
    } finally {
      setScanningSer(false);
    }
  };

  const isAnyMonthDirName = (dirName: string): boolean => {
    const lower = dirName.trim().toLowerCase();
    if (!lower) return false;
    const months = [
      'january', 'jan', 'february', 'feb', 'march', 'mar', 'april', 'apr',
      'may', 'june', 'jun', 'july', 'jul', 'august', 'aug',
      'september', 'sep', 'sept', 'october', 'oct', 'november', 'nov', 'december', 'dec',
    ];
    return months.some((tok) => (tok.length <= 4 ? lower === tok : lower === tok || lower.includes(tok)));
  };

  const getWeekMonthsInfo = (targetIso: string) => {
    const specs = buildWerScanDaySpecs(targetIso);
    const uniqueMonths: { monthFull: string; monthShort: string }[] = [];
    const seen = new Set<string>();
    for (const s of specs) {
      if (!seen.has(s.monthFull)) {
        seen.add(s.monthFull);
        uniqueMonths.push({ monthFull: s.monthFull, monthShort: s.monthShort });
      }
    }
    const startLabel = formatMmDdYyyy(parseLocalIsoDate(targetIso));
    const endLabel = formatMmDdYyyy(parseLocalIsoDate(addDaysIso(targetIso, 6)));
    return {
      uniqueMonths,
      monthsLabel: uniqueMonths.map((m) => m.monthFull).join(' & '),
      dateRangeLabel: `${startLabel} – ${endLabel}`,
    };
  };

  const dirMatchesMonth = (dirName: string, monthFull: string, monthShort: string): boolean => {
    const lower = dirName.trim().toLowerCase();
    const mf = monthFull.trim().toLowerCase();
    const ms = monthShort.trim().toLowerCase();
    if (!lower || !mf) return false;
    return lower === mf || (Boolean(ms) && lower === ms) || lower.includes(mf);
  };

  const proceedScanFolder = async (targetIso: string) => {
    const { uniqueMonths, monthsLabel, dateRangeLabel } = getWeekMonthsInfo(targetIso);

    if (isDesktop && window.desktopAPI?.selectSerFolder) {
      const sel = await window.desktopAPI.selectSerFolder({
        initialPath: settings.serScanDirectory || settings.outputDirectory,
        reqMonth: monthsLabel,
        reqDateLabel: dateRangeLabel,
      });
      if (sel.cancelled || !sel.folderPath) return;

      const selName = sel.folderName || '';
      const childDirs = sel.childDirNames || [];
      const hasAnyMonthSubfolders = childDirs.some((d) => isAnyMonthDirName(d));
      const hasMatchingWeekMonthChild = uniqueMonths.some((m) =>
        childDirs.some((d) => dirMatchesMonth(d, m.monthFull, m.monthShort))
      );

      if (!hasAnyMonthSubfolders || !hasMatchingWeekMonthChild) {
        setMonthMismatchPrompt({
          dateLabel: dateRangeLabel,
          reqMonth: monthsLabel,
          selectedName: selName,
          hasAnyMonthSubfolders,
          onReselect: () => void proceedScanFolder(targetIso),
          onConfirm: () => runDesktopFolderScan(sel.folderPath!, targetIso),
        });
        return;
      }

      await runDesktopFolderScan(sel.folderPath, targetIso);
      return;
    }

    serFilesRef.current?.click();
  };

  const handleScanButtonClick = () => {
    const dt = parseLocalIsoDate(startDate);
    if (dt.getDay() !== 2) {
      openTuesdayAlert(startDate, 'scan');
      return;
    }
    void proceedScanFolder(startDate);
  };

  const processBrowserScannedFiles = async (files: File[], folderDisplay: string, targetIso: string) => {
    setScanningSer(true);
    setWarningMsg('');
    try {
      onUpdateSettings({ serScanDirectory: folderDisplay });
      setScannedFolderLabel(folderDisplay);
      const matched = await scanSerExcelFiles(files, targetIso);
      setScannedEvents(matched);

      // Persist Annex C-2 files in IndexedDB so changing weeks or reopening remembers this folder in browser mode
      const cacheCandidates = files.filter(
        (f) =>
          !f.name.startsWith('~$') &&
          /\.(xlsx|xlsm|xls)$/i.test(f.name) &&
          !/^(WER\s|WESM_Daily|PowerExport|SER_|Resumption_)/i.test(f.name)
      );
      if (cacheCandidates.length > 0) {
        const serialized = await Promise.all(
          cacheCandidates.map(async (f) => {
            const bytes = new Uint8Array(await f.arrayBuffer());
            let binary = '';
            const chunk = 0x8000;
            for (let i = 0; i < bytes.length; i += chunk) {
              binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
            }
            return {
              name: f.name,
              relativePath: (f.webkitRelativePath || f.name).replace(/\\/g, '/'),
              base64: btoa(binary),
            };
          })
        );
        await saveRememberedSerFiles({
          folderDisplay,
          files: serialized,
          savedAt: new Date().toISOString(),
        });
      }

      const startLabel = formatMmDdYyyy(parseLocalIsoDate(targetIso));
      const endLabel = formatMmDdYyyy(parseLocalIsoDate(addDaysIso(targetIso, 6)));
      setStatusMsg(
        `Scanned '${folderDisplay}': found ${matched.length} matching Significant Event Report(s) for ${startLabel} – ${endLabel}.`
      );
      onLog(`Scanned '${folderDisplay}' (${files.length} file(s)); matched ${matched.length} SER outage event(s)`, 'info');
      setScanResultAlert({
        count: matched.length,
        folderDisplay,
        dateRangeLabel: `${startLabel} – ${endLabel}`,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to scan SER folder';
      setWarningMsg(msg);
      onLog(msg, 'error');
    } finally {
      setScanningSer(false);
    }
  };

  const handleScanSerFiles = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const fileList = e.target.files;
    if (!fileList || fileList.length === 0) return;
    const files = Array.from(fileList);
    e.target.value = '';

    const firstRel = files[0]?.webkitRelativePath || '';
    const rootFolderName = firstRel.includes('/') ? firstRel.split('/')[0] : 'Selected Files';

    if (firstRel.includes('/')) {
      const { uniqueMonths, monthsLabel, dateRangeLabel } = getWeekMonthsInfo(startDate);
      const subFolders = Array.from(
        new Set(files.map((f) => (f.webkitRelativePath || '').split('/')[1] || '').filter(Boolean))
      );
      const hasAnyMonthSubfolders = subFolders.some((d) => isAnyMonthDirName(d));
      const hasMatchingWeekMonthChild = uniqueMonths.some((m) =>
        subFolders.some((d) => dirMatchesMonth(d, m.monthFull, m.monthShort))
      );

      if (!hasAnyMonthSubfolders || !hasMatchingWeekMonthChild) {
        setMonthMismatchPrompt({
          dateLabel: dateRangeLabel,
          reqMonth: monthsLabel,
          selectedName: rootFolderName,
          hasAnyMonthSubfolders,
          onReselect: () => serFilesRef.current?.click(),
          onConfirm: () => processBrowserScannedFiles(files, rootFolderName, startDate),
        });
        return;
      }
    }

    await processBrowserScannedFiles(files, rootFolderName, startDate);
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

  const handleAttachSigClick = async () => {
    if (isDesktop && window.desktopAPI?.selectFile) {
      const sel = await window.desktopAPI.selectFile({
        title: 'Select e-Signature Image (WER)',
        initialPath: settings.werSigFilePath || settings.serSigFilePath || settings.outputDirectory,
        filters: [{ name: 'Image Files', extensions: ['png', 'jpg', 'jpeg'] }],
        asDataUrl: true,
      });
      if (sel.cancelled || !sel.dataUrl || !sel.fileName) return;
      onUpdateSettings({
        werSigDataUrl: sel.dataUrl,
        werSigName: sel.fileName,
        werSigFilePath: sel.filePath || settings.werSigFilePath,
      });
      onLog(`Attached WER e-Signature '${sel.fileName}'`, 'info');
      return;
    }
    sigInputRef.current?.click();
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

  const handleOpenSigPreview = async () => {
    if (scannedEvents.length === 0) {
      await restoreRememberedSer(startDate, false);
    }
    setShowSigModal(true);
  };

  const executeGenerate = async (targetIso: string) => {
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
      let eventsForCompile = scannedEvents;
      // Auto-scan saved SER folder or remembered SER archive on Generate for targetIso 7-day range
      if (eventsForCompile.length === 0) {
        if (isDesktop && settings.serScanDirectory && window.desktopAPI?.scanSerFolder) {
          try {
            const daySpecs = buildWerScanDaySpecs(targetIso).map((s) => ({
              monthFull: s.monthFull,
              monthShort: s.monthShort,
              dateTokens: s.dateTokens,
            }));
            const autoScan = await window.desktopAPI.scanSerFolder({
              folderPath: settings.serScanDirectory,
              compactDates: getSevenCompactDates(targetIso),
              daySpecs,
            });
            if (autoScan.ok && autoScan.files && autoScan.files.length > 0) {
              eventsForCompile = await scanSerExcelFiles(autoScan.files, targetIso);
              if (eventsForCompile.length > 0) {
                setScannedEvents(eventsForCompile);
                onLog(
                  `Auto-scanned '${settings.serScanDirectory}': included ${eventsForCompile.length} SER event(s)`,
                  'info'
                );
              }
            }
          } catch {
            // non-fatal auto-scan fallback
          }
        } else {
          try {
            const cached = await loadRememberedSerFiles();
            if (cached && cached.files.length > 0) {
              eventsForCompile = await scanSerExcelFiles(cached.files, targetIso);
              if (eventsForCompile.length > 0) {
                setScannedEvents(eventsForCompile);
                onLog(
                  `Auto-scanned remembered '${cached.folderDisplay}': included ${eventsForCompile.length} SER event(s)`,
                  'info'
                );
              }
            }
          } catch {
            // non-fatal auto-scan fallback
          }
        }
      }

      const files = await generateWerPackage({
        startIso: targetIso,
        weekNo: weekNo.trim(),
        rows,
        scannedEvents: eventsForCompile,
        sigDataUrl: settings.werSigDataUrl,
        sigPos: settings.werSigPos,
        sigPos2: settings.werSigPos2 ?? settings.werSigPos,
      });

      const exportRes = await exportFilesToOutputFolder({
        files,
        subfolderSegments: ['Generated Weekly Event Report', `WEEK ${weekNo.trim()}`],
        configuredPath: settings.outputDirectory,
        downloadFallback: false,
      });

      if (exportRes.cancelled) {
        onLog('WER save cancelled — existing file(s) kept unchanged', 'warn');
        return;
      }

      const finalFiles = files.map((f, idx) => ({
        ...f,
        fileName: exportRes.savedFileNames[idx] || f.fileName,
      }));
      setGeneratedFiles(finalFiles);
      setShowGeneratedList(true);

      for (const f of finalFiles) {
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
          ? `Saved Week ${weekNo} WER files to '${exportRes.folderDisplay}'`
          : `Generated Weekly Event Reports for Week ${weekNo} (${finalFiles.length} files)`,
        'success'
      );
      if (pdfs.length > 0) {
        setShowPdfPrompt(true);
      } else {
        setShowEmailModal(true);
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to compile WER package';
      setWarningMsg(msg);
      onLog(msg, 'error');
    } finally {
      setGenerating(false);
    }
  };

  const handleGenerate = () => {
    const dt = parseLocalIsoDate(startDate);
    if (dt.getDay() !== 2) {
      openTuesdayAlert(startDate, 'generate');
      return;
    }
    void executeGenerate(startDate);
  };

  const emailSubject = useMemo(() => {
    const pad = String(parseInt(weekNo, 10) || 1).padStart(2, '0');
    return `WEEKLY EVENT REPORT from week ${pad}`;
  }, [weekNo]);

  const emailBody = useMemo(() => {
    const pad = String(parseInt(weekNo, 10) || 1).padStart(2, '0');
    return `Good Day!\n\n\tSending you Weekly Event Report from WEEK ${pad}\n\tPlease see attached file.\n\nThanks.`;
  }, [weekNo]);

  const borderColor = optStyle.isHighContrast ? 'var(--theme-text)' : 'var(--theme-border)';
  const cardBg = optStyle.isGlass
    ? 'color-mix(in srgb, var(--theme-card) 82%, transparent)'
    : 'var(--theme-card)';

  const asideMeta = (
    <div className={optStyle.isLeftSidebar || optStyle.isRightSidebar ? 'space-y-1.5' : 'flex flex-wrap items-center gap-x-4 gap-y-1'}>
      <div className="font-mono-tabular font-bold" style={{ color: 'var(--theme-glow)' }}>
        Week {weekNo || '—'} · {scannedEvents.length} SER
      </div>
      <div className="font-mono-tabular">
        U1: {totals.t1.toFixed(1)} · U2: {totals.t2.toFixed(1)} MWh
      </div>
    </div>
  );

  const isNarrowPanel = Boolean(optStyle.isSplit || optStyle.isAsymmetric);

  const werControlsBlock = (
    <div className="space-y-4">
      <div className={`grid gap-4 ${isNarrowPanel ? 'grid-cols-1' : 'md:grid-cols-12'}`}>
        <div className={`min-w-0 ${isNarrowPanel ? '' : 'md:col-span-5'}`}>
          <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
            Start Date (Tuesday Recommended)
          </label>
          <input
            type="date"
            value={startDate}
            onChange={(e) => handleDateChange(e.target.value)}
            className={`w-full min-w-0 ${optStyle.inputClass} px-3 py-2.5 text-sm outline-none`}
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor,
              color: 'var(--theme-text)',
            }}
          />
          {!isTuesday && (
            <p className="mt-1 text-xs text-amber-500 dark:text-amber-400">
              Selected date is not a Tuesday (recommended start day).
            </p>
          )}
        </div>

        <div className={`min-w-0 ${isNarrowPanel ? '' : 'md:col-span-3'}`}>
          <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
            Week No.
          </label>
          <input
            type="text"
            value={weekNo}
            onChange={(e) => setWeekNo(e.target.value)}
            className={`font-mono-tabular w-full min-w-0 ${optStyle.inputClass} px-3 py-2.5 text-sm outline-none`}
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor,
              color: 'var(--theme-text)',
            }}
          />
        </div>

        <div className={`min-w-0 ${isNarrowPanel ? '' : 'md:col-span-4'}`}>
          <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
            7-Day Coverage
          </label>
          <div
            className={`flex min-w-0 flex-wrap items-center justify-between gap-2 ${optStyle.subPanelClass} px-3.5 py-2.5 text-sm`}
            style={{ backgroundColor: 'var(--theme-panel)', borderColor }}
          >
            <span className="text-xs font-semibold shrink-0" style={{ color: 'var(--theme-sub)' }}>
              Period
            </span>
            <span className="font-mono-tabular text-xs font-bold whitespace-nowrap" style={{ color: 'var(--theme-glow)' }}>
              {rows[0]?.dateStr} – {rows[rows.length - 1]?.dateStr}
            </span>
          </div>
        </div>
      </div>

      <div
        className={`flex flex-wrap items-center justify-between gap-2 ${optStyle.subPanelClass} p-2.5`}
        style={{ backgroundColor: 'var(--theme-panel)', borderColor }}
      >
        <div className="flex flex-wrap items-center gap-2">
          <input
            ref={powerExportRef}
            type="file"
            accept=".xlsx,.xlsm,.xls,.xlsb,.csv"
            onChange={handlePowerExportUpload}
            className="hidden"
          />
          <button
            type="button"
            onClick={() => void handleExtractSbClick()}
            disabled={extractingSb}
            className={`${optStyle.btnClass} inline-flex items-center gap-1.5 ${isNarrowPanel ? 'px-3 py-2' : 'px-3.5 py-2.5'} max-w-full text-xs font-bold text-white whitespace-nowrap shrink-0 disabled:opacity-50`}
            style={{ backgroundColor: 'var(--theme-acc1)' }}
          >
            <Upload className="h-3.5 w-3.5 shrink-0" />
            <span className="truncate">{extractingSb ? 'Extracting SB...' : 'Extract Generation from SB File'}</span>
          </button>

          <input
            ref={serFilesRef}
            type="file"
            multiple
            accept=".xlsx,.xlsm,.xls"
            onChange={handleScanSerFiles}
            className="hidden"
            {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
          />
          <button
            type="button"
            onClick={handleScanButtonClick}
            disabled={scanningSer}
            title="Select the parent SER folder that contains Month subfolders (e.g., March, April). Automatically scans the matching Month subfolder(s) and Date folders (mmddyyyy) for the 7-day range starting from Start Date."
            className={`${optStyle.btnClass} inline-flex items-center gap-1.5 border ${isNarrowPanel ? 'px-3 py-2' : 'px-3.5 py-2.5'} text-xs font-bold hover:bg-white/5 whitespace-nowrap shrink-0 disabled:opacity-50`}
            style={{ backgroundColor: 'var(--theme-input)', borderColor }}
          >
            <FolderSearch className="h-3.5 w-3.5 shrink-0" />
            {scanningSer ? 'Scanning...' : `Scan SER Folder (${scannedEvents.length})`}
          </button>

          <button
            type="button"
            onClick={() => setShowExtractedModal(true)}
            className={`${optStyle.btnClass} inline-flex items-center gap-1.5 border ${isNarrowPanel ? 'px-3 py-2' : 'px-3.5 py-2.5'} text-xs font-bold hover:bg-white/5 whitespace-nowrap shrink-0`}
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor,
              color: scannedEvents.length > 0 ? 'var(--theme-glow)' : 'var(--theme-sub)',
            }}
            title="View extracted Annex C-2 Outage Events"
          >
            <Table2 className="h-3.5 w-3.5 shrink-0" />
            Extracted Events ({scannedEvents.length})
          </button>
        </div>

        <button
          type="button"
          onClick={handleClearValues}
          className={`${optStyle.btnClass} inline-flex items-center gap-1.5 border ${isNarrowPanel ? 'px-3 py-2' : 'px-3.5 py-2.5'} text-xs font-bold hover:bg-white/5 whitespace-nowrap shrink-0`}
          style={{ backgroundColor: 'var(--theme-input)', borderColor }}
        >
          <Eraser className="h-3.5 w-3.5 shrink-0" />
          Clear Values
        </button>
      </div>

      {(rememberedSbLabel || scannedFolderLabel) && (
        <div className="flex flex-wrap items-center gap-x-5 gap-y-1.5 text-[11px]" style={{ color: 'var(--theme-sub)' }}>
          {rememberedSbLabel && (
            <div className="flex items-center gap-1.5 min-w-0">
              <span>SB File:</span>
              <span className="font-mono-tabular truncate max-w-[300px] font-semibold" style={{ color: 'var(--theme-glow)' }} title={rememberedSbLabel}>
                {rememberedSbLabel}
              </span>
              <button
                type="button"
                onClick={() => void restoreRememberedSb(startDate, false)}
                disabled={extractingSb}
                className="inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[10px] font-bold hover:bg-white/10 disabled:opacity-50"
                style={{ borderColor, color: 'var(--theme-text)' }}
                title="Re-extract generation values from remembered SB file for current week"
              >
                <RefreshCw className={`h-2.5 w-2.5 ${extractingSb ? 'animate-spin' : ''}`} />
                Re-extract
              </button>
            </div>
          )}
          {scannedFolderLabel && (
            <div className="flex items-center gap-1.5 min-w-0">
              <span>SER Folder:</span>
              <span className="font-mono-tabular truncate max-w-[300px] font-semibold" style={{ color: 'var(--theme-glow)' }} title={scannedFolderLabel}>
                {scannedFolderLabel}
              </span>
              <button
                type="button"
                onClick={() => void restoreRememberedSer(startDate, true)}
                disabled={scanningSer}
                className="inline-flex items-center gap-1 rounded-lg border px-1.5 py-0.5 text-[10px] font-bold hover:bg-white/10 disabled:opacity-50"
                style={{ borderColor, color: 'var(--theme-text)' }}
                title="Re-scan remembered SER folder for current week"
              >
                <RefreshCw className={`h-2.5 w-2.5 ${scanningSer ? 'animate-spin' : ''}`} />
                Re-scan
              </button>
            </div>
          )}
        </div>
      )}

      {warningMsg && (
        <div className={`flex items-center gap-2 ${optStyle.subPanelClass} border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs font-semibold text-amber-600 dark:text-amber-300`}>
          <AlertTriangle className="h-4 w-4 shrink-0" />
          {warningMsg}
        </div>
      )}

      {statusMsg && !warningMsg && (
        <div className={`flex items-center gap-2 ${optStyle.subPanelClass} border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs font-semibold text-emerald-600 dark:text-emerald-300`}>
          <CheckCircle2 className="h-4 w-4 shrink-0" />
          {statusMsg}
        </div>
      )}
    </div>
  );

  const werTableBlock = (
    <div className={`overflow-x-auto ${optStyle.subPanelClass}`} style={{ borderColor }}>
      <table className="w-full border-collapse text-left text-xs">
        <thead>
          <tr
            className="border-b font-bold"
            style={{ backgroundColor: 'var(--theme-panel)', borderColor, color: 'var(--theme-sub)' }}
          >
            <th className={`${isNarrowPanel ? 'px-3 py-2.5' : 'px-4 py-3'}`}>Day & Date</th>
            <th className={`${isNarrowPanel ? 'px-2.5 py-2.5' : 'px-4 py-3'}`}>Unit 1 (30 MW) MWh</th>
            <th className={`${isNarrowPanel ? 'px-2.5 py-2.5' : 'px-4 py-3'}`}>Unit 2 (16 MW) MWh</th>
          </tr>
        </thead>
        <tbody className="divide-y" style={{ borderColor }}>
          {rows.map((r, idx) => (
            <tr key={r.isoDate} className="hover:bg-white/[0.02]">
              <td className={`${isNarrowPanel ? 'px-3 py-2' : 'px-4 py-2'} font-semibold whitespace-nowrap`}>{r.dayLabel}</td>
              <td className={`${isNarrowPanel ? 'px-2.5 py-1.5' : 'px-4 py-1.5'}`}>
                <input
                  type="text"
                  value={r.unit1Mwh}
                  onChange={(e) => handleRowChange(idx, 'unit1Mwh', e.target.value)}
                  className={`font-mono-tabular ${isNarrowPanel ? 'w-full min-w-[78px] max-w-[128px]' : 'w-36 sm:w-40'} ${optStyle.inputClass} px-3 py-1.5 text-right text-xs outline-none focus:ring-2 focus:ring-purple-500/40`}
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    borderColor,
                    color: 'var(--theme-text)',
                  }}
                />
              </td>
              <td className={`${isNarrowPanel ? 'px-2.5 py-1.5' : 'px-4 py-1.5'}`}>
                <input
                  type="text"
                  value={r.unit2Mwh}
                  onChange={(e) => handleRowChange(idx, 'unit2Mwh', e.target.value)}
                  className={`font-mono-tabular ${isNarrowPanel ? 'w-full min-w-[78px] max-w-[128px]' : 'w-36 sm:w-40'} ${optStyle.inputClass} px-3 py-1.5 text-right text-xs outline-none focus:ring-2 focus:ring-purple-500/40`}
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    borderColor,
                    color: 'var(--theme-text)',
                  }}
                />
              </td>
            </tr>
          ))}
          <tr style={{ backgroundColor: 'var(--theme-panel)' }}>
            <td className={`${isNarrowPanel ? 'px-3 py-2.5' : 'px-4 py-3'} font-bold`}>7-Day Total (MWh)</td>
            <td className={`font-mono-tabular ${isNarrowPanel ? 'px-2.5 py-2.5' : 'px-4 py-3'} font-bold whitespace-nowrap`} style={{ color: 'var(--theme-glow)' }}>
              {totals.t1.toFixed(2)} MWh
            </td>
            <td className={`font-mono-tabular ${isNarrowPanel ? 'px-2.5 py-2.5' : 'px-4 py-3'} font-bold whitespace-nowrap`} style={{ color: 'var(--theme-glow)' }}>
              {totals.t2.toFixed(2)} MWh
            </td>
          </tr>
        </tbody>
      </table>
    </div>
  );

  const werFooterBar = (
    <div
      className={`flex flex-wrap items-center justify-between gap-3 ${optStyle.subPanelClass} p-4`}
      style={{ backgroundColor: 'var(--theme-panel)', borderColor }}
    >
      <div className="flex min-w-0 flex-wrap items-center gap-2">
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
          className={`${optStyle.btnClass} inline-flex items-center gap-1.5 border px-3.5 py-2 text-xs font-bold hover:bg-white/5 whitespace-nowrap shrink-0`}
          style={{ backgroundColor: 'var(--theme-input)', borderColor }}
        >
          <ImagePlus className="h-3.5 w-3.5" />
          Attach Signature
        </button>
        <button
          type="button"
          disabled={!settings.werSigDataUrl || scanningSer}
          onClick={() => void handleOpenSigPreview()}
          className={`${optStyle.btnClass} inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white disabled:opacity-40 disabled:pointer-events-none whitespace-nowrap shrink-0`}
          style={{ backgroundColor: 'var(--theme-acc1)' }}
        >
          <Eye className="h-3.5 w-3.5" />
          {scanningSer ? 'Scanning SER...' : 'Preview & Position'}
        </button>
        {settings.werSigDataUrl && (
          <button
            type="button"
            onClick={() => onUpdateSettings({ werSigDataUrl: '', werSigName: '', werSigFilePath: '' })}
            className={`${optStyle.btnClass} inline-flex items-center gap-1.5 bg-red-600/90 px-3.5 py-2 text-xs font-bold text-white hover:bg-red-600 whitespace-nowrap shrink-0`}
          >
            <Trash2 className="h-3.5 w-3.5" />
            Remove
          </button>
        )}
        <span className="min-w-0 max-w-[200px] truncate text-xs font-semibold" style={{ color: 'var(--theme-glow)' }}>
          {settings.werSigName || 'No signature image attached'}
        </span>
      </div>

      <button
        type="button"
        onClick={handleGenerate}
        disabled={generating}
        className={`${optStyle.btnClass} inline-flex items-center justify-center gap-2 max-w-full px-5 py-2.5 text-xs font-bold text-white disabled:opacity-50 disabled:pointer-events-none whitespace-nowrap shrink-0`}
        style={{ backgroundColor: 'var(--theme-acc3)' }}
      >
        <FileSpreadsheet className="h-4 w-4 shrink-0" />
        {generating ? 'Compiling WER...' : 'Generate Weekly Reports (Excel & PDF)'}
      </button>
    </div>
  );

  const hasLeftSidebarPanel =
    optStyle.shell === 'left-sidebar' ||
    optStyle.shell === 'plant-asymmetric' ||
    optStyle.shell === 'floating-glass';

  const generatedFilesLeftPanel = generatedFiles.length > 0 && (
    <div className="space-y-1.5 animate-fade-in">
      <button
        type="button"
        onClick={() => setShowGeneratedList((prev) => !prev)}
        aria-expanded={showGeneratedList}
        className={`${optStyle.btnClass} flex w-full items-center justify-between gap-2 border px-2.5 py-1.5 text-left text-[11px] font-bold`}
        style={{
          backgroundColor: 'var(--theme-input)',
          borderColor,
          color: 'var(--theme-text)',
        }}
      >
        <span className="truncate">Generated Files ({generatedFiles.length})</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${
            showGeneratedList ? 'rotate-180' : ''
          }`}
          style={{ color: 'var(--theme-sub)' }}
        />
      </button>

      {showGeneratedList && (
        <ul
          className="divide-y rounded-lg border overflow-hidden"
          style={{ borderColor, backgroundColor: 'var(--theme-panel)' }}
        >
          {generatedFiles.map((file) => (
            <li
              key={file.fileName}
              className="px-2.5 py-1.5 text-[10px] leading-snug break-all"
              style={{ color: 'var(--theme-text)' }}
              title={file.fileName}
            >
              {file.fileName}
            </li>
          ))}
        </ul>
      )}
    </div>
  );

  return (
    <OptionShell
      layoutId={layoutId}
      accentColor="var(--theme-acc3)"
      title="Weekly Event Report (WER)"
      moduleTag="WER"
      moduleIcon={ModuleIcon}
      windowControls={windowControls}
      onBack={onBack}
      asideMeta={asideMeta}
      asideContent={hasLeftSidebarPanel && generatedFiles.length > 0 ? generatedFilesLeftPanel : undefined}
    >
      {optStyle.isSplit ? (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-2 items-stretch">
            <div className={optStyle.cardClass} style={{ backgroundColor: cardBg, borderColor }}>
              <h3 className="mb-3 font-display text-sm font-bold">Period & Data Sources</h3>
              {werControlsBlock}
            </div>
            <div className={optStyle.cardClass} style={{ backgroundColor: cardBg, borderColor }}>
              <h3 className="mb-3 font-display text-sm font-bold">7-Day Generation Table</h3>
              {werTableBlock}
            </div>
          </div>
          {werFooterBar}
        </div>
      ) : optStyle.isAsymmetric ? (
        <div className="space-y-4">
          <div className="grid gap-4 lg:grid-cols-12 items-stretch">
            <div className={`lg:col-span-5 ${optStyle.cardClass}`} style={{ backgroundColor: cardBg, borderColor }}>
              {werControlsBlock}
            </div>
            <div className={`lg:col-span-7 ${optStyle.cardClass}`} style={{ backgroundColor: cardBg, borderColor }}>
              {werTableBlock}
            </div>
          </div>
          {werFooterBar}
        </div>
      ) : (
        <div className={optStyle.cardClass} style={{ backgroundColor: cardBg, borderColor }}>
          {optStyle.isHighContrast && (
            <div className="mb-4 flex items-center justify-between border-b-2 pb-2" style={{ borderColor }}>
              <span className="font-display text-xs font-black uppercase tracking-wider">01. Weekly Event Compilation</span>
              <span className="font-mono-tabular text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Excel & PDF
              </span>
            </div>
          )}
          {werControlsBlock}
          <div className="mt-5">{werTableBlock}</div>
          <div className="mt-5">{werFooterBar}</div>
        </div>
      )}

      {!hasLeftSidebarPanel && generatedFiles.some((f) => f.fileType === 'pdf') && (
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
              style={{ backgroundColor: 'var(--theme-acc3)' }}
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
                      onClick={() => setPreviewPdfFile(file)}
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
        initialPos2={settings.werSigPos2 ?? settings.werSigPos}
        werPreview={{
          rows,
          unit1Events: scannedEvents.filter((e) => e.unit === 'Unit 1'),
          unit2Events: scannedEvents.filter((e) => e.unit === 'Unit 2'),
        }}
        onConfirm={(pos1: SigPosition, pos2?: SigPosition) => {
          const p2 = pos2 ?? pos1;
          onUpdateSettings({ werSigPos: pos1, werSigPos2: p2 });
          onLog(
            `Updated WER e-Signature placements — Unit01(${pos1.relX}pt, ${pos1.relY}pt), Unit02(${p2.relX}pt, ${p2.relY}pt)`,
            'info'
          );
        }}
        onClose={() => setShowSigModal(false)}
      />

      <GenerationProgressOverlay
        isOpen={generating}
        title="Generating Weekly Event Reports"
        stage="Compiling Excel workbooks, exporting official PDF, and saving files..."
        accentColor="var(--theme-acc3)"
      />

      <PostGeneratePdfPromptModal
        isOpen={showPdfPrompt}
        pdfFiles={generatedFiles.filter((f) => f.fileType === 'pdf')}
        accentColor="var(--theme-acc3)"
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

      {tuesdayAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
          <div
            className="w-full max-w-md overflow-hidden rounded-3xl border shadow-2xl"
            style={{
              backgroundColor: 'var(--theme-card)',
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-5 py-4"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400">
                  <CalendarCheck2 className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="font-display text-sm font-bold">Set Start Date to Tuesday</h3>
                  <p className="text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                    Tuesday is recommended for 7-day WER coverage
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTuesdayAlert(null)}
                className="rounded-xl p-1.5 hover:bg-white/10"
                aria-label="Close Tuesday alert"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5 text-xs">
              <p className="leading-relaxed" style={{ color: 'var(--theme-text)' }}>
                Selected date <strong className="font-mono-tabular">{tuesdayAlert.chosenLabel}</strong> is a{' '}
                <strong className="text-amber-400">{tuesdayAlert.weekdayName}</strong>. Please set the Start Date to{' '}
                <strong>Tuesday</strong> (<span className="font-mono-tabular">{tuesdayAlert.suggestedTuesdayLabel}</span>)
                {tuesdayAlert.purpose === 'scan'
                  ? ' before scanning Significant Event Report folders.'
                  : tuesdayAlert.purpose === 'generate'
                    ? ' before compiling Weekly Event Reports.'
                    : '.'}
              </p>
              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    const p = tuesdayAlert.purpose;
                    const chosen = tuesdayAlert.chosenIso;
                    setTuesdayAlert(null);
                    if (p === 'scan') {
                      void proceedScanFolder(chosen);
                    } else if (p === 'generate') {
                      void executeGenerate(chosen);
                    }
                  }}
                  className="btn-3d rounded-2xl border px-3.5 py-2 text-xs font-bold"
                  style={{ borderColor: 'var(--theme-border)' }}
                >
                  {tuesdayAlert.purpose === 'dateChange'
                    ? `Keep ${tuesdayAlert.weekdayName}`
                    : 'Continue Anyway'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const p = tuesdayAlert.purpose;
                    const tueIso = tuesdayAlert.suggestedTuesdayIso;
                    applyStartDate(tueIso);
                    setTuesdayAlert(null);
                    onLog(`Adjusted WER Start Date to Tuesday (${tuesdayAlert.suggestedTuesdayLabel})`, 'info');
                    if (p === 'scan') {
                      void proceedScanFolder(tueIso);
                    }
                  }}
                  className="btn-3d inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold text-white"
                  style={{ backgroundColor: 'var(--theme-acc3)' }}
                >
                  <CalendarCheck2 className="h-3.5 w-3.5" />
                  Set to Tuesday ({tuesdayAlert.suggestedTuesdayLabel})
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {monthMismatchPrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
          <div
            className="w-full max-w-md overflow-hidden rounded-3xl border shadow-2xl"
            style={{
              backgroundColor: 'var(--theme-card)',
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-5 py-4"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-amber-500/20 text-amber-400">
                  <AlertTriangle className="h-5 w-5" />
                </span>
                <h3 className="font-display text-sm font-bold">
                  {monthMismatchPrompt.hasAnyMonthSubfolders
                    ? 'Matching Month Subfolder Not Found'
                    : 'Select Parent Folder With Month Subfolders'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setMonthMismatchPrompt(null)}
                className="rounded-xl p-1.5 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5 text-xs">
              {monthMismatchPrompt.hasAnyMonthSubfolders ? (
                <p className="leading-relaxed">
                  Selected folder <strong>&apos;{monthMismatchPrompt.selectedName}&apos;</strong> has Month subfolders inside,
                  but none matching <strong>{monthMismatchPrompt.reqMonth}</strong> for{' '}
                  <strong className="font-mono-tabular">{monthMismatchPrompt.dateLabel}</strong> were found.
                </p>
              ) : (
                <p className="leading-relaxed">
                  Selected folder <strong>&apos;{monthMismatchPrompt.selectedName}&apos;</strong> does not contain Month subfolders
                  inside (expected <strong>{monthMismatchPrompt.reqMonth}</strong> for{' '}
                  <strong className="font-mono-tabular">{monthMismatchPrompt.dateLabel}</strong>). Please select the parent
                  SER folder containing Month subfolders so end-of-month weeks scan both months automatically.
                </p>
              )}
              <div className="flex flex-wrap items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setMonthMismatchPrompt(null)}
                  className="btn-3d rounded-2xl border px-3.5 py-2 text-xs font-bold"
                  style={{ borderColor: 'var(--theme-border)' }}
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const fn = monthMismatchPrompt.onConfirm;
                    setMonthMismatchPrompt(null);
                    void fn();
                  }}
                  className="btn-3d rounded-2xl border px-3.5 py-2 text-xs font-bold hover:bg-white/5"
                  style={{ borderColor: 'var(--theme-border)' }}
                >
                  Scan Anyway
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const reselect = monthMismatchPrompt.onReselect;
                    setMonthMismatchPrompt(null);
                    reselect();
                  }}
                  className="btn-3d rounded-2xl px-4 py-2 text-xs font-bold text-white"
                  style={{ backgroundColor: 'var(--theme-acc3)' }}
                >
                  Select Another Folder
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {scanResultAlert && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
          <div
            className="w-full max-w-md overflow-hidden rounded-3xl border shadow-2xl"
            style={{
              backgroundColor: 'var(--theme-card)',
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-5 py-4"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-emerald-500/20 text-emerald-400">
                  <FolderSearch className="h-5 w-5" />
                </span>
                <h3 className="font-display text-sm font-bold">SER Folder Scan</h3>
              </div>
              <button
                type="button"
                onClick={() => setScanResultAlert(null)}
                className="rounded-xl p-1.5 hover:bg-white/10"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-4 p-5 text-xs">
              <p className="leading-relaxed">
                Found <strong className="text-emerald-400">{scanResultAlert.count}</strong> matching Significant Event
                Report(s) for week <span className="font-mono-tabular">{scanResultAlert.dateRangeLabel}</span> in:
              </p>
              <div
                className="rounded-2xl border p-3 font-mono-tabular text-[11px] break-all"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
              >
                {scanResultAlert.folderDisplay}
              </div>
              <div className="flex justify-end gap-2">
                {scanResultAlert.count > 0 && (
                  <button
                    type="button"
                    onClick={() => {
                      setScanResultAlert(null);
                      setShowExtractedModal(true);
                    }}
                    className="btn-3d inline-flex items-center gap-1.5 rounded-2xl border px-4 py-2 text-xs font-bold hover:bg-white/5"
                    style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-glow)' }}
                  >
                    <Table2 className="h-3.5 w-3.5" />
                    View Extracted Events
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setScanResultAlert(null)}
                  className="btn-3d rounded-2xl px-5 py-2 text-xs font-bold text-white"
                  style={{ backgroundColor: 'var(--theme-acc3)' }}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showExtractedModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
          <div
            className="flex max-h-[85vh] w-full max-w-5xl flex-col overflow-hidden rounded-3xl border shadow-2xl"
            style={{
              backgroundColor: 'var(--theme-card)',
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-5 py-4"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
            >
              <div className="flex items-center gap-2.5">
                <span className="flex h-9 w-9 items-center justify-center rounded-2xl bg-purple-500/20 text-purple-300">
                  <Table2 className="h-5 w-5" />
                </span>
                <div>
                  <h3 className="font-display text-sm font-bold">
                    Extracted Annex C-2 Outage Events ({scannedEvents.length})
                  </h3>
                  <p className="text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                    Auto-pasted into the Outage State sheet when generating Weekly Event Reports
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowExtractedModal(false)}
                className="rounded-xl p-1.5 hover:bg-white/10"
                aria-label="Close extracted events"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-5">
              {scannedEvents.length === 0 ? (
                <div
                  className="rounded-2xl border p-8 text-center text-xs"
                  style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)', color: 'var(--theme-sub)' }}
                >
                  No Annex C-2 events extracted yet. Click <strong>Scan SER Folder</strong> to scan your parent SER folder for the selected 7-day period.
                </div>
              ) : (
                <div className="overflow-x-auto rounded-2xl border" style={{ borderColor: 'var(--theme-border)' }}>
                  <table className="w-full border-collapse text-left text-xs">
                    <thead>
                      <tr className="border-b font-bold" style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}>
                        <th className="px-3 py-2.5 text-center">#</th>
                        <th className="px-3 py-2.5">Unit</th>
                        <th className="px-3 py-2.5">Date Out</th>
                        <th className="px-3 py-2.5">Time Out</th>
                        <th className="px-3 py-2.5">Date In</th>
                        <th className="px-3 py-2.5">Time In</th>
                        <th className="px-3 py-2.5">Classification</th>
                        <th className="px-3 py-2.5 text-center">Code</th>
                        <th className="px-3 py-2.5">Remarks</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y" style={{ borderColor: 'var(--theme-border)' }}>
                      {scannedEvents.map((ev, i) => (
                        <tr key={`${ev.fileName}_${i}`} className="align-top">
                          <td className="font-mono-tabular px-3 py-2.5 text-center font-bold whitespace-nowrap">{i + 1}</td>
                          <td className="px-3 py-2.5 font-bold whitespace-nowrap">{ev.unit}</td>
                          <td className="font-mono-tabular px-3 py-2.5 whitespace-nowrap">{ev.dateOut || '—'}</td>
                          <td className="font-mono-tabular px-3 py-2.5 whitespace-nowrap">{ev.timeOut || '—'}</td>
                          <td className="font-mono-tabular px-3 py-2.5 whitespace-nowrap">{ev.dateIn || '—'}</td>
                          <td className="font-mono-tabular px-3 py-2.5 whitespace-nowrap">{ev.timeIn || '—'}</td>
                          <td className="px-3 py-2.5 whitespace-nowrap">{ev.classification}</td>
                          <td className="font-mono-tabular px-3 py-2.5 text-center whitespace-nowrap">{ev.causeCode || '—'}</td>
                          <td className="px-3 py-2.5 min-w-[220px]" style={{ color: 'var(--theme-sub)' }}>{ev.remarks}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div
              className="flex justify-end border-t px-5 py-3.5"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
            >
              <button
                type="button"
                onClick={() => setShowExtractedModal(false)}
                className="btn-3d rounded-2xl px-5 py-2 text-xs font-bold text-white"
                style={{ backgroundColor: 'var(--theme-acc3)' }}
              >
                Close
              </button>
            </div>
          </div>
        </div>
      )}
    </OptionShell>
  );
};
