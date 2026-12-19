import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Check,
  CheckCircle2,
  Copy,
  Crosshair,
  Download,
  Eraser,
  ExternalLink,
  FileCode2,
  RotateCcw,
  SlidersHorizontal,
  Upload,
  X,
} from 'lucide-react';
import { GeneratedReportRecord } from '../types/wesm';
import { getTodayIso, getTomorrowIso } from '../utils/dateHelpers';
import {
  compressNominationGrid,
  generateNmmsForecastXml,
  intervalIndexToLabel,
} from '../utils/wesmGenerators';
import { exportFilesToOutputFolder } from '../utils/outputDirectory';

interface Option4NominationProps {
  outputDirectory?: string;
  onBack: () => void;
  windowControls?: React.ReactNode;
  onRecordGenerated: (rec: GeneratedReportRecord) => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
}

interface CalibrationSettings {
  portalUrl: string;
  resourceId: string;
  stepDelayMs: number;
  startCoordX: number;
  startCoordY: number;
  cellStepX: number;
  cellStepY: number;
  autoCompress: boolean;
}

const DAILY_STORAGE_KEY = 'urc_wesm_opt4_daily_v1';
const CALIBRATION_STORAGE_KEY = 'urc_wesm_opt4_calibration_v1';
const INTERVAL_HEADERS = ['05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55', '00'];

const DEFAULT_CALIBRATION: CalibrationSettings = {
  portalUrl: 'https://nmms.wesm.ph',
  resourceId: '08KBFPP_G01',
  stepDelayMs: 120,
  startCoordX: 420,
  startCoordY: 310,
  cellStepX: 54,
  cellStepY: 24,
  autoCompress: true,
};

function createFilledGrid(defaultValue: number): number[][] {
  return Array.from({ length: 24 }, () => Array.from({ length: 12 }, () => defaultValue));
}

function loadDailyState(): { date: string; grid: number[][] } {
  const fallback = {
    date: getTodayIso(),
    grid: createFilledGrid(19.7),
  };
  try {
    const raw = localStorage.getItem(DAILY_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.grid) && parsed.grid.length === 24) {
      return {
        date: parsed.date || fallback.date,
        grid: parsed.grid,
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function loadCalibration(): CalibrationSettings {
  try {
    const raw = localStorage.getItem(CALIBRATION_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_CALIBRATION };
    return { ...DEFAULT_CALIBRATION, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_CALIBRATION };
  }
}

export const Option4Nomination: React.FC<Option4NominationProps> = ({
  outputDirectory = '',
  onBack,
  windowControls,
  onRecordGenerated,
  onLog,
}) => {
  const [activeTab, setActiveTab] = useState<'daily' | 'dayAhead'>('daily');

  const initialDaily = useMemo(() => loadDailyState(), []);
  const [dailyDate, setDailyDate] = useState(initialDaily.date);
  const [dailyGrid, setDailyGrid] = useState<number[][]>(initialDaily.grid);

  const [dapDate, setDapDate] = useState(getTomorrowIso());
  const [dapGrid, setDapGrid] = useState<number[][]>(() => createFilledGrid(19.7));

  // Drag-selection range (PS1 DataGridView style)
  const [selStart, setSelStart] = useState<{ h: number; m: number }>({ h: 0, m: 0 });
  const [selEnd, setSelEnd] = useState<{ h: number; m: number }>({ h: 0, m: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [typingBuffer, setTypingBuffer] = useState<string>('');
  const [inlineEditing, setInlineEditing] = useState<{ h: number; m: number; text: string } | null>(null);

  const [xmlPreview, setXmlPreview] = useState<string>('');
  const [copiedXml, setCopiedXml] = useState<boolean>(false);
  const [pasteFeedback, setPasteFeedback] = useState<string>('');

  // Calibration & Upload modals
  const [calibration, setCalibration] = useState<CalibrationSettings>(() => loadCalibration());
  const [showCalibrateModal, setShowCalibrateModal] = useState<boolean>(false);
  const [showUploadModal, setShowUploadModal] = useState<boolean>(false);
  const [copiedBlocksText, setCopiedBlocksText] = useState<boolean>(false);

  const gridContainerRef = useRef<HTMLDivElement>(null);

  // Auto-save Daily Nomination state in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(
        DAILY_STORAGE_KEY,
        JSON.stringify({
          date: dailyDate,
          resource: calibration.resourceId,
          grid: dailyGrid,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [dailyDate, dailyGrid, calibration.resourceId]);

  // Global mouseup listener to cleanly end drag selection even outside table
  useEffect(() => {
    const handleUp = () => setIsDragging(false);
    window.addEventListener('mouseup', handleUp);
    return () => window.removeEventListener('mouseup', handleUp);
  }, []);

  const currentDate = activeTab === 'daily' ? dailyDate : dapDate;
  const setCurrentDate = activeTab === 'daily' ? setDailyDate : setDapDate;
  const currentGrid = activeTab === 'daily' ? dailyGrid : dapGrid;
  const setCurrentGrid = activeTab === 'daily' ? setDailyGrid : setDapGrid;

  const selectionBounds = useMemo(() => {
    const startIdx = selStart.h * 12 + selStart.m;
    const endIdx = selEnd.h * 12 + selEnd.m;
    const minIdx = Math.min(startIdx, endIdx);
    const maxIdx = Math.max(startIdx, endIdx);
    const minH = Math.floor(minIdx / 12);
    const minM = minIdx % 12;
    const maxH = Math.floor(maxIdx / 12);
    const maxM = maxIdx % 12;
    const count = maxIdx - minIdx + 1;
    return { minIdx, maxIdx, minH, maxH, minM, maxM, count };
  }, [selStart, selEnd]);

  const blocks = useMemo(() => compressNominationGrid(currentGrid), [currentGrid]);

  const applyValueToSelection = (rawNum: number) => {
    const clamped = Math.max(0, Math.min(50, Math.round(rawNum * 100) / 100));
    const { minIdx, maxIdx, count } = selectionBounds;
    setCurrentGrid((prev) =>
      prev.map((row, rIdx) =>
        row.map((v, cIdx) => {
          const idx = rIdx * 12 + cIdx;
          return idx >= minIdx && idx <= maxIdx ? clamped : v;
        })
      )
    );
    return count;
  };

  const commitTypingBuffer = () => {
    if (!typingBuffer) return;
    const num = parseFloat(typingBuffer);
    if (Number.isFinite(num)) {
      const count = applyValueToSelection(num);
      setPasteFeedback(`Applied ${Math.max(0, Math.min(50, Math.round(num * 100) / 100)).toFixed(1)} MW to ${count} cell(s).`);
      setTimeout(() => setPasteFeedback(''), 2500);
    }
    setTypingBuffer('');
  };

  const currentTimeIdx = selEnd.h * 12 + selEnd.m;

  const handleTimeSliderChange = (rawIdxStr: string) => {
    const targetIdx = Math.max(0, Math.min(287, parseInt(rawIdxStr, 10) || 0));
    const nextH = Math.floor(targetIdx / 12);
    const nextM = targetIdx % 12;
    setSelEnd({ h: nextH, m: nextM });
  };

  const handleCellMouseDown = (h: number, m: number, e: React.MouseEvent) => {
    if (inlineEditing && inlineEditing.h === h && inlineEditing.m === m) {
      return;
    }
    if (inlineEditing) {
      const num = parseFloat(inlineEditing.text);
      if (Number.isFinite(num)) {
        applyValueToSelection(num);
      }
      setInlineEditing(null);
    }
    if (typingBuffer) {
      commitTypingBuffer();
    }

    if (e.shiftKey) {
      setSelEnd({ h, m });
    } else {
      setSelStart({ h, m });
      setSelEnd({ h, m });
      setIsDragging(true);
    }
    gridContainerRef.current?.focus({ preventScroll: true });
  };

  const handleCellMouseEnter = (h: number, m: number) => {
    if (isDragging) {
      setSelEnd({ h, m });
    }
  };

  const handleCellDoubleClick = (h: number, m: number) => {
    setSelStart({ h, m });
    setSelEnd({ h, m });
    setTypingBuffer('');
    setInlineEditing({ h, m, text: String(currentGrid[h][m]) });
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (inlineEditing) return;

    // Allow Ctrl+V / Cmd+V to trigger onPaste naturally
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return;

    // Allow typing digits or decimal directly into the dragged/selected cells
    if (/^[0-9.]$/.test(e.key)) {
      e.preventDefault();
      setTypingBuffer((prev) => {
        if (e.key === '.' && prev.includes('.')) return prev;
        return prev + e.key;
      });
      return;
    }

    if (e.key === 'Backspace') {
      e.preventDefault();
      setTypingBuffer((prev) => prev.slice(0, -1));
      return;
    }

    if (e.key === 'Enter') {
      e.preventDefault();
      if (typingBuffer) {
        commitTypingBuffer();
      }
      return;
    }

    if (e.key === 'Escape') {
      e.preventDefault();
      setTypingBuffer('');
      return;
    }

    if (e.key === 'Delete') {
      e.preventDefault();
      setTypingBuffer('');
      const count = applyValueToSelection(0);
      onLog(`Cleared ${count} selected cell(s) to 0.0 MW`, 'info');
      return;
    }

    // Arrow key navigation
    if (['ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.key)) {
      e.preventDefault();
      if (typingBuffer) commitTypingBuffer();
      let nh = selStart.h;
      let nm = selStart.m;
      if (e.key === 'ArrowUp') nh = Math.max(0, nh - 1);
      if (e.key === 'ArrowDown') nh = Math.min(23, nh + 1);
      if (e.key === 'ArrowLeft') nm = Math.max(0, nm - 1);
      if (e.key === 'ArrowRight') nm = Math.min(11, nm + 1);
      setSelStart({ h: nh, m: nm });
      setSelEnd({ h: nh, m: nm });
    }
  };

  const applyPastedText = (rawText: string) => {
    const lines = rawText
      .replace(/\r\n/g, '\n')
      .replace(/\r/g, '\n')
      .split('\n')
      .filter((l, idx, arr) => !(idx === arr.length - 1 && l.trim() === ''));

    if (lines.length === 0) return;

    const startH = selectionBounds.minH;
    const startM = selectionBounds.minM;
    let pastedCount = 0;
    let lastValidVal: number | null = null;

    setCurrentGrid((prev) => {
      const next = prev.map((r) => [...r]);
      for (let rOff = 0; rOff < lines.length; rOff++) {
        const targetH = startH + rOff;
        if (targetH >= 24) break;
        const cols = lines[rOff].split('\t');
        for (let cOff = 0; cOff < cols.length; cOff++) {
          const targetM = startM + cOff;
          if (targetM >= 12) break;
          const cleaned = cols[cOff].replace(/,/g, '').trim();
          const num = parseFloat(cleaned);
          if (Number.isFinite(num) && num >= 0 && num <= 50) {
            const rounded = Math.round(num * 100) / 100;
            next[targetH][targetM] = rounded;
            lastValidVal = rounded;
            pastedCount++;
          }
        }
      }
      return next;
    });

    if (pastedCount > 0 && lastValidVal !== null) {
      setPasteFeedback(
        `Pasted ${pastedCount} cell(s) starting at ${startH + 1}:${INTERVAL_HEADERS[startM]}`
      );
      onLog(`Pasted ${pastedCount} Excel MW value(s) into Option 4 grid`, 'success');
      setTimeout(() => setPasteFeedback(''), 3500);
    } else {
      setPasteFeedback('No valid numeric MW values (0–50) found in clipboard.');
      setTimeout(() => setPasteFeedback(''), 3000);
    }
  };

  const handleGridPaste = (e: React.ClipboardEvent) => {
    if (inlineEditing) return;
    const text = e.clipboardData.getData('text/plain');
    if (text) {
      e.preventDefault();
      setTypingBuffer('');
      applyPastedText(text);
    }
  };

  const handleClearGrid = () => {
    setTypingBuffer('');
    setInlineEditing(null);
    setCurrentGrid(createFilledGrid(0));
    setXmlPreview('');
    setPasteFeedback('Cleared all 288 grid intervals to 0.0 MW.');
    setTimeout(() => setPasteFeedback(''), 2500);
    onLog(`Cleared ${activeTab === 'daily' ? 'Daily' : 'Day Ahead'} Option 4 grid to 0.0 MW`, 'warn');
  };

  const handleGenerateXml = async (autoDownload = true) => {
    const { payload, xmlText, blocks: outBlocks } = generateNmmsForecastXml({
      mode: activeTab,
      targetDateIso: currentDate,
      resourceName: calibration.resourceId.trim() || '08KBFPP_G01',
      grid: currentGrid,
    });
    setXmlPreview(xmlText);
    let savedMsg = '';
    if (autoDownload) {
      const exportRes = await exportFilesToOutputFolder({
        files: [payload],
        subfolderSegments: ['Generated NMMS Nomination'],
        configuredPath: outputDirectory,
      });
      if (exportRes.savedToFolder) {
        savedMsg = ` to '${exportRes.folderDisplay}'`;
        setPasteFeedback(`Saved ${payload.fileName} to Output Folder (${exportRes.folderDisplay})`);
        setTimeout(() => setPasteFeedback(''), 3500);
      }
    }

    onRecordGenerated({
      id: `${Date.now()}_${payload.fileName}`,
      module: 'Nomination',
      fileName: payload.fileName,
      fileType: 'xml',
      timestamp: new Date().toISOString(),
      sizeLabel: payload.sizeLabel,
      dataBase64: payload.base64,
    });
    onLog(
      `Generated NMMS XML '${payload.fileName}'${savedMsg} (${outBlocks.length} compressed blocks)`,
      'success'
    );
  };

  const handleOpenUpload = () => {
    handleGenerateXml(false);
    setShowUploadModal(true);
    onLog(`Prepared ${blocks.length} compressed NMMS blocks for portal upload`, 'info');
  };

  const handleSaveCalibration = (nextCal: CalibrationSettings) => {
    setCalibration(nextCal);
    try {
      localStorage.setItem(CALIBRATION_STORAGE_KEY, JSON.stringify(nextCal));
    } catch {
      // ignore storage errors
    }
    onLog(`Saved Option 4 NMMS calibration (${nextCal.resourceId}, ${nextCal.stepDelayMs}ms)`, 'success');
    setShowCalibrateModal(false);
  };

  const isDaily = activeTab === 'daily';
  const gridAccent = isDaily ? '#059669' : '#2563EB';
  const gridTint = isDaily ? 'rgba(5, 150, 105, 0.16)' : 'rgba(37, 99, 235, 0.16)';
  const selectedTint = isDaily ? 'rgba(16, 185, 129, 0.38)' : 'rgba(59, 130, 246, 0.38)';

  return (
    <div className="flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in">
      {/* Standalone Option 4 Top Header Bar */}
      <div
        className="app-drag-region flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2 shadow-sm select-none"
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
            04. NMMS Nomination Uploader
          </span>
        </div>
        {windowControls}
      </div>

      {/* Compact Desktop Workspace Body */}
      <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
        {/* Compact Control Bar: Mode Tabs + Date + Time Slider + Action Buttons */}
        <div
          className="shrink-0 space-y-2 rounded-2xl border px-3 py-2.5 shadow-md"
          style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setActiveTab('daily')}
                className={`btn-3d rounded-xl px-3 py-1.5 text-[11px] font-bold text-white transition-all whitespace-nowrap shrink-0 ${
                  isDaily ? 'ring-2 ring-emerald-400' : 'opacity-70 hover:opacity-100'
                }`}
                style={{ backgroundColor: '#059669' }}
              >
                Daily Nomination (Auto-Saves)
              </button>
              <button
                type="button"
                onClick={() => setActiveTab('dayAhead')}
                className={`btn-3d rounded-xl px-3 py-1.5 text-[11px] font-bold text-white transition-all whitespace-nowrap shrink-0 ${
                  !isDaily ? 'ring-2 ring-sky-400' : 'opacity-70 hover:opacity-100'
                }`}
                style={{ backgroundColor: '#2563EB' }}
              >
                Day Ahead Nomination (Tomorrow · 19.7 MW)
              </button>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={handleClearGrid}
                className="btn-3d inline-flex items-center gap-1 rounded-xl bg-red-600/90 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-red-500 whitespace-nowrap shrink-0"
              >
                <Eraser className="h-3.5 w-3.5" />
                Clear
              </button>

              <button
                type="button"
                onClick={() => {
                  setTypingBuffer('');
                  setCurrentGrid(createFilledGrid(19.7));
                }}
                className="btn-3d inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold hover:bg-white/5 whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset 19.7
              </button>

              <button
                type="button"
                onClick={() => setShowCalibrateModal(true)}
                className="btn-3d inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-[11px] font-bold text-white whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--theme-acc3)' }}
              >
                <Crosshair className="h-3.5 w-3.5" />
                Calibrate
              </button>

              <button
                type="button"
                onClick={handleOpenUpload}
                className="btn-3d inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold text-white whitespace-nowrap shrink-0"
                style={{ backgroundColor: 'var(--theme-acc1)' }}
              >
                <Upload className="h-3.5 w-3.5" />
                Upload
              </button>

              <button
                type="button"
                onClick={() => handleGenerateXml(true)}
                className="btn-3d inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-[11px] font-bold text-white whitespace-nowrap shrink-0"
                style={{ backgroundColor: gridAccent }}
              >
                <FileCode2 className="h-3.5 w-3.5" />
                Generate NMMS XML
              </button>
            </div>
          </div>

          <div
            className="flex flex-wrap items-center gap-3 rounded-xl border px-3 py-1.5 shadow-inner"
            style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
          >
            <div className="flex items-center gap-2 shrink-0">
              <label className="text-[11px] font-bold whitespace-nowrap" style={{ color: 'var(--theme-sub)' }}>
                Delivery Date
              </label>
              <input
                type="date"
                value={currentDate}
                onChange={(e) => setCurrentDate(e.target.value)}
                className="rounded-lg border px-2 py-1 text-[11px] shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>

            <div className="flex min-w-[260px] flex-1 items-center gap-3">
              <span className="text-[11px] font-bold whitespace-nowrap" style={{ color: 'var(--theme-sub)' }}>
                Time Slider
              </span>
              <input
                type="range"
                min={0}
                max={287}
                step={1}
                value={currentTimeIdx}
                onChange={(e) => handleTimeSliderChange(e.target.value)}
                onMouseUp={() => gridContainerRef.current?.focus({ preventScroll: true })}
                onTouchEnd={() => gridContainerRef.current?.focus({ preventScroll: true })}
                className="h-2 flex-1 cursor-pointer accent-emerald-500"
                style={{ accentColor: gridAccent }}
              />
              <span className="font-mono-tabular text-[11px] font-bold whitespace-nowrap" style={{ color: 'var(--theme-glow)' }}>
                {intervalIndexToLabel(selectionBounds.minIdx)} → {intervalIndexToLabel(currentTimeIdx)} ({selectionBounds.count})
              </span>
            </div>
          </div>

          {pasteFeedback && (
            <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1 text-[11px] font-semibold text-sky-300">
              {pasteFeedback}
            </div>
          )}
        </div>

        {/* Main Split: Compact PS1 24x12 Grid (Left) + Blocks & XML Preview (Right) */}
        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[auto_minmax(0,1fr)]">
          {/* 24 x 12 Drag-Selectable + Keyboard-Editable Grid (Compact PS1 DataGridView cell sizing) */}
          <div
            ref={gridContainerRef}
            tabIndex={0}
            onKeyDown={handleGridKeyDown}
            onPaste={handleGridPaste}
            className="self-start overflow-x-auto rounded-xl border shadow-md outline-none focus:ring-2 focus:ring-sky-500/40"
            style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
          >
            <table className="w-auto table-fixed border-collapse select-none text-center font-mono-tabular text-[10.5px]">
              <colgroup>
                <col className="w-[38px]" />
                {INTERVAL_HEADERS.map((hdr) => (
                  <col key={hdr} className="w-[50px]" />
                ))}
              </colgroup>
              <thead>
                <tr className="h-[22px]" style={{ backgroundColor: 'var(--theme-panel)', color: 'var(--theme-sub)' }}>
                  <th
                    className="h-[22px] border-b border-r p-0 text-center text-[10px] font-bold"
                    style={{ borderColor: 'var(--theme-border)' }}
                  >
                    Hr
                  </th>
                  {INTERVAL_HEADERS.map((hdr) => (
                    <th
                      key={hdr}
                      className="h-[22px] border-b border-r p-0 text-center text-[10px] font-bold"
                      style={{ borderColor: 'var(--theme-border)' }}
                    >
                      :{hdr}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {currentGrid.map((row, h) => (
                  <tr key={h} className="h-[20px]">
                    <td
                      className="h-[20px] border-b border-r p-0 text-center text-[10px] font-bold leading-[19px]"
                      style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
                    >
                      {h + 1}
                    </td>
                    {row.map((val, m) => {
                      const cellIdx = h * 12 + m;
                      const isSelected =
                        cellIdx >= selectionBounds.minIdx &&
                        cellIdx <= selectionBounds.maxIdx;
                      const isPrimary = selStart.h === h && selStart.m === m;
                      const isInline = inlineEditing?.h === h && inlineEditing?.m === m;

                      return (
                        <td
                          key={m}
                          onMouseDown={(e) => handleCellMouseDown(h, m, e)}
                          onMouseEnter={() => handleCellMouseEnter(h, m)}
                          onDoubleClick={() => handleCellDoubleClick(h, m)}
                          className="h-[20px] cursor-cell overflow-hidden border-b border-r p-0 transition-colors"
                          style={{
                            borderColor: 'var(--theme-border)',
                            backgroundColor: isSelected
                              ? selectedTint
                              : val > 0
                                ? gridTint
                                : 'transparent',
                            outline: isPrimary ? `2px solid ${gridAccent}` : 'none',
                            outlineOffset: '-2px',
                          }}
                        >
                          {isInline ? (
                            <input
                              type="text"
                              autoFocus
                              value={inlineEditing.text}
                              onChange={(e) =>
                                setInlineEditing({ h, m, text: e.target.value })
                              }
                              onFocus={(e) => e.currentTarget.select()}
                              onBlur={() => {
                                const num = parseFloat(inlineEditing.text);
                                if (Number.isFinite(num)) {
                                  applyValueToSelection(num);
                                }
                                setInlineEditing(null);
                              }}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  const num = parseFloat(inlineEditing.text);
                                  if (Number.isFinite(num)) {
                                    applyValueToSelection(num);
                                  }
                                  setInlineEditing(null);
                                  gridContainerRef.current?.focus({ preventScroll: true });
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setInlineEditing(null);
                                  gridContainerRef.current?.focus({ preventScroll: true });
                                }
                              }}
                              className="h-[19px] w-full bg-transparent p-0 text-center font-mono-tabular text-[10.5px] font-bold leading-[19px] outline-none"
                              style={{ color: 'var(--theme-text)' }}
                            />
                          ) : (
                            <div className="h-[19px] overflow-hidden whitespace-nowrap p-0 font-medium leading-[19px]">
                              {isSelected && typingBuffer ? typingBuffer : val.toFixed(1)}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          {/* Right Column: Compressed Schedule Blocks + XML Output */}
          <div className="flex min-h-0 min-w-0 flex-col gap-3">
            <div
              className="flex min-h-0 flex-1 flex-col rounded-2xl border p-3.5 shadow-md"
              style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
            >
              <h3 className="font-display mb-2 shrink-0 text-xs font-bold">
                Compressed Schedule Blocks ({blocks.length})
              </h3>
              <div className="min-h-0 flex-1 overflow-y-auto rounded-xl border shadow-inner" style={{ borderColor: 'var(--theme-border)' }}>
                <table className="w-full border-collapse text-left text-[11px]">
                  <thead className="sticky top-0">
                    <tr style={{ backgroundColor: 'var(--theme-panel)', color: 'var(--theme-sub)' }}>
                      <th className="border-b px-2.5 py-1.5" style={{ borderColor: 'var(--theme-border)' }}>Block</th>
                      <th className="border-b px-2.5 py-1.5" style={{ borderColor: 'var(--theme-border)' }}>Window</th>
                      <th className="border-b px-2.5 py-1.5 text-right" style={{ borderColor: 'var(--theme-border)' }}>Intv.</th>
                      <th className="border-b px-2.5 py-1.5 text-right" style={{ borderColor: 'var(--theme-border)' }}>MW</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y font-mono-tabular" style={{ borderColor: 'var(--theme-border)' }}>
                    {blocks.map((b, i) => (
                      <tr key={`${b.startIdx}_${i}`}>
                        <td className="px-2.5 py-1">#{i + 1}</td>
                        <td className="px-2.5 py-1">{b.startTime} – {b.endTime}</td>
                        <td className="px-2.5 py-1 text-right">{b.intervalCount}</td>
                        <td className="px-2.5 py-1 text-right font-semibold" style={{ color: 'var(--theme-glow)' }}>
                          {b.mw.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            <div
              className="flex min-h-0 flex-1 flex-col rounded-2xl border p-3.5 shadow-md"
              style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
            >
              <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
                <h3 className="font-display text-xs font-bold">NMMS Forecast XML Preview</h3>
                {xmlPreview && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={async () => {
                        await navigator.clipboard.writeText(xmlPreview);
                        setCopiedXml(true);
                        setTimeout(() => setCopiedXml(false), 1800);
                      }}
                      className="btn-3d inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[10.5px] font-bold hover:bg-white/5"
                      style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
                    >
                      {copiedXml ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                      Copy
                    </button>
                    <button
                      type="button"
                      onClick={() => handleGenerateXml(true)}
                      className="btn-3d inline-flex items-center gap-1 rounded-xl px-2.5 py-1 text-[10.5px] font-bold text-white"
                      style={{ backgroundColor: gridAccent }}
                    >
                      <Download className="h-3 w-3" />
                      Save
                    </button>
                  </div>
                )}
              </div>
              <pre
                className="font-mono-tabular min-h-0 flex-1 overflow-auto rounded-xl border p-2.5 text-[10.5px] leading-relaxed shadow-inner"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-sub)',
                }}
              >
                {xmlPreview || 'Click "Generate NMMS XML" or "Upload" to compile the compressed forecast XML.'}
              </pre>
            </div>
          </div>
        </div>
      </div>

      {/* Calibrate Modal */}
      {showCalibrateModal && (
        <CalibrateModal
          calibration={calibration}
          onSave={handleSaveCalibration}
          onClose={() => setShowCalibrateModal(false)}
        />
      )}

      {/* Upload Modal */}
      {showUploadModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
          <div
            className="flex w-[660px] max-w-[95vw] h-[560px] max-h-[90vh] flex-col overflow-hidden rounded-3xl border shadow-2xl animate-fade-in"
            style={{
              backgroundColor: 'var(--theme-card)',
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-6 py-4"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
            >
              <div className="flex items-center gap-2.5">
                <Upload className="h-5 w-5" style={{ color: 'var(--theme-acc1)' }} />
                <h3 className="font-display text-base font-bold">
                  NMMS Nomination Upload ({activeTab === 'daily' ? 'Daily' : 'Day Ahead'})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setShowUploadModal(false)}
                className="rounded-2xl p-2 hover:bg-white/10"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 space-y-4 overflow-y-auto p-6">
              <div
                className="flex items-center gap-3 rounded-2xl border p-4 shadow-inner"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                <div className="text-xs">
                  <div className="font-bold">
                    Ready for Upload: {calibration.resourceId} · {currentDate}
                  </div>
                  <div style={{ color: 'var(--theme-sub)' }}>
                    {blocks.length} compressed schedule block(s) prepared across 288 intervals (delay: {calibration.stepDelayMs}ms).
                  </div>
                </div>
              </div>

              <div
                className="max-h-56 overflow-y-auto rounded-2xl border shadow-inner"
                style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
              >
                <table className="w-full border-collapse text-left text-xs">
                  <thead>
                    <tr style={{ color: 'var(--theme-sub)' }}>
                      <th className="border-b px-3 py-2" style={{ borderColor: 'var(--theme-border)' }}>#</th>
                      <th className="border-b px-3 py-2" style={{ borderColor: 'var(--theme-border)' }}>Start – End</th>
                      <th className="border-b px-3 py-2 text-right" style={{ borderColor: 'var(--theme-border)' }}>Intervals</th>
                      <th className="border-b px-3 py-2 text-right" style={{ borderColor: 'var(--theme-border)' }}>MW</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y font-mono-tabular" style={{ borderColor: 'var(--theme-border)' }}>
                    {blocks.map((b, idx) => (
                      <tr key={`${b.startIdx}_${idx}`}>
                        <td className="px-3 py-1.5">{idx + 1}</td>
                        <td className="px-3 py-1.5">{b.startTime} – {b.endTime}</td>
                        <td className="px-3 py-1.5 text-right">{b.intervalCount}</td>
                        <td className="px-3 py-1.5 text-right font-bold" style={{ color: 'var(--theme-glow)' }}>
                          {b.mw.toFixed(2)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => handleGenerateXml(true)}
                  className="btn-3d inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-bold text-white"
                  style={{ backgroundColor: gridAccent }}
                >
                  <Download className="h-3.5 w-3.5" />
                  Download NMMS XML
                </button>

                <button
                  type="button"
                  onClick={async () => {
                    const tsv = blocks
                      .map((b) => `${b.startTime}\t${b.endTime}\t${b.mw.toFixed(2)}`)
                      .join('\n');
                    await navigator.clipboard.writeText(tsv);
                    setCopiedBlocksText(true);
                    setTimeout(() => setCopiedBlocksText(false), 1800);
                  }}
                  className="btn-3d inline-flex items-center gap-1.5 rounded-2xl border px-4 py-2.5 text-xs font-bold"
                  style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
                >
                  {copiedBlocksText ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <Copy className="h-3.5 w-3.5" />}
                  Copy Schedule Blocks
                </button>

                <a
                  href={calibration.portalUrl || 'https://nmms.wesm.ph'}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="btn-3d ml-auto inline-flex items-center gap-1.5 rounded-2xl px-4 py-2.5 text-xs font-bold text-white"
                  style={{ backgroundColor: 'var(--theme-acc1)' }}
                >
                  <ExternalLink className="h-3.5 w-3.5" />
                  Open NMMS Portal
                </a>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

interface CalibrateModalProps {
  calibration: CalibrationSettings;
  onSave: (next: CalibrationSettings) => void;
  onClose: () => void;
}

const CalibrateModal: React.FC<CalibrateModalProps> = ({
  calibration,
  onSave,
  onClose,
}) => {
  const [draft, setDraft] = useState<CalibrationSettings>(() => ({ ...calibration }));

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
      <div
        className="flex w-[560px] max-w-[95vw] flex-col overflow-hidden rounded-3xl border shadow-2xl animate-fade-in"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-6 py-4"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div className="flex items-center gap-2.5">
            <SlidersHorizontal className="h-5 w-5" style={{ color: 'var(--theme-acc3)' }} />
            <h3 className="font-display text-base font-bold">
              NMMS Upload Calibration
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl p-2 hover:bg-white/10"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="space-y-4 p-6">
          <div>
            <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
              NMMS Portal URL
            </label>
            <input
              type="url"
              value={draft.portalUrl}
              onChange={(e) => setDraft({ ...draft, portalUrl: e.target.value })}
              className="w-full rounded-2xl border px-3.5 py-2.5 text-xs shadow-inner outline-none"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor: 'var(--theme-border)',
                color: 'var(--theme-text)',
              }}
            />
          </div>

          <div className="grid grid-cols-2 gap-4">
            <div>
              <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
                Default Resource ID
              </label>
              <input
                type="text"
                value={draft.resourceId}
                onChange={(e) => setDraft({ ...draft, resourceId: e.target.value })}
                className="font-mono-tabular w-full rounded-2xl border px-3.5 py-2.5 text-xs shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>

            <div>
              <label className="mb-1.5 block text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
                Step Delay (ms)
              </label>
              <input
                type="number"
                min={20}
                max={2000}
                value={draft.stepDelayMs}
                onChange={(e) =>
                  setDraft({ ...draft, stepDelayMs: Math.max(20, Number(e.target.value) || 120) })
                }
                className="font-mono-tabular w-full rounded-2xl border px-3.5 py-2.5 text-xs shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>
          </div>

          <div className="grid grid-cols-4 gap-3">
            <div>
              <label className="mb-1 block text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Origin X
              </label>
              <input
                type="number"
                value={draft.startCoordX}
                onChange={(e) => setDraft({ ...draft, startCoordX: Number(e.target.value) || 0 })}
                className="font-mono-tabular w-full rounded-xl border px-2.5 py-2 text-xs shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Origin Y
              </label>
              <input
                type="number"
                value={draft.startCoordY}
                onChange={(e) => setDraft({ ...draft, startCoordY: Number(e.target.value) || 0 })}
                className="font-mono-tabular w-full rounded-xl border px-2.5 py-2 text-xs shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Step X (px)
              </label>
              <input
                type="number"
                value={draft.cellStepX}
                onChange={(e) => setDraft({ ...draft, cellStepX: Number(e.target.value) || 0 })}
                className="font-mono-tabular w-full rounded-xl border px-2.5 py-2 text-xs shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Step Y (px)
              </label>
              <input
                type="number"
                value={draft.cellStepY}
                onChange={(e) => setDraft({ ...draft, cellStepY: Number(e.target.value) || 0 })}
                className="font-mono-tabular w-full rounded-xl border px-2.5 py-2 text-xs shadow-inner outline-none"
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                }}
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-2.5 border-t pt-4" style={{ borderColor: 'var(--theme-border)' }}>
            <button
              type="button"
              onClick={() => setDraft({ ...DEFAULT_CALIBRATION })}
              className="btn-3d rounded-2xl border px-4 py-2 text-xs font-bold"
              style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
            >
              Reset Defaults
            </button>
            <button
              type="button"
              onClick={() => onSave(draft)}
              className="btn-3d rounded-2xl px-5 py-2 text-xs font-bold text-white"
              style={{ backgroundColor: 'var(--theme-acc3)' }}
            >
              Save Calibration
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
