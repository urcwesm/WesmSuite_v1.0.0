import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  Camera,
  CheckCircle2,
  ChevronDown,
  Clock,
  Crosshair,
  Download,
  Eraser,
  FileCode2,
  Folder,
  FolderOpen,
  Globe,
  HelpCircle,
  Info,
  Layers,
  LayoutGrid,
  Menu,
  Minus,
  Move,
  PlugZap,
  Radio,
  RefreshCw,
  RotateCcw,
  Table2,
  Timer,
  Upload,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { GeneratedReportRecord } from '../types/wesm';
import {
  formatMmDdYyyyCompact,
  getTodayIso,
  getTomorrowIso,
  parseLocalIsoDate,
  toIsoDate,
} from '../utils/dateHelpers';
import { compressNominationGrid } from '../utils/wesmGenerators';
import { exportFilesToOutputFolder } from '../utils/outputDirectory';
import { getOptionLayoutStyle } from '../utils/optionLayoutStyle';
import { getLayoutProfile } from './DashboardLayouts';
import { GenerationProgressOverlay } from './GenerationProgressOverlay';
import { OptionShell } from './OptionShell';
import {
  ComplianceIntervalsTable,
  ComplianceIntervalsWindowPayload,
} from './ComplianceIntervalsWindow';
import { Option4HelpModal } from './Option4HelpModal';

interface Option4NominationProps {
  layoutId?: string;
  outputDirectory?: string;
  isMaximized?: boolean;
  onBack: () => void;
  windowControls?: React.ReactNode;
  onRecordGenerated: (rec: GeneratedReportRecord) => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
}

interface SavedCalibration {
  IconOffX: number;
  IconOffY: number;
  BrowseOffX: number;
  BrowseOffY: number;
  CenterOffX: number;
  CenterOffY: number;
  HasCenter?: boolean;
  filePath?: string;
}

interface NoticeDialogState {
  title: string;
  message: string;
  variant: 'info' | 'success' | 'warn' | 'error';
  folderPath?: string;
}

interface ComplianceDataPoint {
  intervalEnd: string;
  marketDot: number | null;
  actualOutput: number | null;
  probableBreach?: string;
  nonCompliance?: string;
  probation?: string;
}

interface ComplianceScrapePayload {
  jobId?: string;
  ok: boolean;
  mode?: 'full' | 'compliance';
  message?: string;
  capturedAt?: string;
  loginRequired?: boolean;
  compliancePoints: ComplianceDataPoint[];
  complianceColumns?: {
    intervalHeader?: string;
    dotHeader?: string;
    actualHeader?: string;
    probableBreachHeader?: string;
    nonComplianceHeader?: string;
    probationHeader?: string;
  } | null;
  complianceAvailable?: boolean;
  isComplianceSelected?: boolean;
  method?: string;
  switchDebug?: {
    foundComplianceTab?: boolean;
    attemptedSwitch?: boolean;
    compTabTag?: string;
    compTabId?: string;
    compTabClass?: string;
    frameCount?: number;
    lastAction?: string;
  } | null;
  appliedDate?: string;
  appliedMarketEndTime?: string;
  sourceTabTitle?: string;
  sourceTabUrl?: string;
  activePortalTab?: string;
}

function parseComplianceSortKey(intervalEnd: string, fallbackIdx: number): number {
  const timeMatch = intervalEnd.match(/(\d{1,2}):(\d{2})(?::(\d{2}))?/);
  const dateParsed = /[-/]/.test(intervalEnd) ? Date.parse(intervalEnd) : NaN;
  if (Number.isFinite(dateParsed)) return dateParsed;
  if (timeMatch) {
    const h = Number(timeMatch[1]);
    const m = Number(timeMatch[2]);
    const s = timeMatch[3] ? Number(timeMatch[3]) : 0;
    return h * 3600 + m * 60 + s;
  }
  return fallbackIdx;
}

function formatIntervalShortLabel(intervalEnd: string): string {
  const m = intervalEnd.match(/(\d{1,2}:\d{2})(?::\d{2})?/);
  if (m) return m[1].padStart(5, '0');
  return intervalEnd;
}

function getLocalTodayIso(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function getLiveMarketEndTimeStr(): string {
  const now = new Date();
  const totalMin = now.getHours() * 60 + now.getMinutes();
  const ceilEndMin = Math.min(1440, (Math.floor(totalMin / 5) + 1) * 5);
  const hh = String(Math.floor(ceilEndMin / 60)).padStart(2, '0');
  const mm = String(ceilEndMin % 60).padStart(2, '0');
  return `${hh}:${mm}`;
}

function formatTimeOption12h(hhmm: string): string {
  if (hhmm === '24:00') return '24:00 (12:00 MN)';
  const [hStr, mStr] = hhmm.split(':');
  const h = Number(hStr);
  const ap = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 === 0 ? 12 : h % 12;
  return `${hhmm} (${h12}:${mStr} ${ap})`;
}

const COMPLIANCE_INTERVAL_TIME_OPTIONS: Array<{ value: string; label: string }> = Array.from(
  { length: 288 },
  (_, idx) => {
    const mins = (idx + 1) * 5;
    const hh = String(Math.floor(mins / 60)).padStart(2, '0');
    const mm = String(mins % 60).padStart(2, '0');
    const value = `${hh}:${mm}`;
    return { value, label: formatTimeOption12h(value) };
  }
);

function parseIntervalMinutes(raw: string): number | null {
  const s = String(raw || '').trim();
  if (!s) return null;
  if (/\b24:00(?::00)?\b/.test(s)) return 1440;
  const m = s.match(/(?:^|\s|T)(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?(?:\b|$)/i);
  if (!m) return null;
  let h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isFinite(h) || !Number.isFinite(min) || min < 0 || min > 59) return null;
  const ap = (m[4] || '').toUpperCase();
  if (ap === 'PM' && h < 12) h += 12;
  if (ap === 'AM' && h === 12) h = 0;
  if (h === 24 && min === 0) return 1440;
  if (h < 0 || h > 23) return null;
  return h * 60 + min;
}

const DAILY_STORAGE_KEY = 'urc_wesm_opt4_daily_v1';
const DAP_STORAGE_KEY = 'urc_wesm_opt4_dap_v1';
const ACTIVE_TAB_STORAGE_KEY = 'urc_wesm_opt4_active_tab_v1';
const RTD_TIMER_ENABLED_STORAGE_KEY = 'urc_wesm_opt4_rtd_timer_enabled_v1';
const BLOCKS_PANEL_ENABLED_STORAGE_KEY = 'urc_wesm_opt4_blocks_panel_enabled_v1';
const CLOCK_PANEL_ENABLED_STORAGE_KEY = 'urc_wesm_opt4_clock_panel_enabled_v1';
const RTD_MODE_STORAGE_KEY = 'urc_wesm_opt4_rtd_mode_v1';
const RTD_SOUND_STORAGE_KEY = 'urc_wesm_opt4_rtd_sound_v1';
const COMPLIANCE_AUTOFIT_STORAGE_KEY = 'urc_wesm_opt4_compliance_autofit_v1';
const COMPLIANCE_RANGE_STORAGE_KEY = 'urc_wesm_opt4_compliance_range_v1';
const COMPLIANCE_AUTOREFRESH_STORAGE_KEY = 'urc_wesm_opt4_compliance_autorefresh_v1';
const COMPLIANCE_FILTER_MODE_STORAGE_KEY = 'urc_wesm_opt4_compliance_filter_mode_v1';
const PANEL_SIZES_STORAGE_KEY = 'urc_wesm_opt4_panel_sizes_v1';
const MPI_BROWSER_STORAGE_KEY = 'urc_wesm_opt4_mpi_browser_v1';
type MpiBrowserChoice = 'firefox' | 'chrome' | 'edge';
const MPI_BROWSER_LABELS: Record<MpiBrowserChoice, string> = {
  firefox: 'Firefox',
  chrome: 'Chrome',
  edge: 'Edge',
};
function loadSavedMpiBrowser(): MpiBrowserChoice {
  try {
    const raw = localStorage.getItem(MPI_BROWSER_STORAGE_KEY);
    if (raw === 'chrome' || raw === 'edge' || raw === 'firefox') return raw;
  } catch {
    // ignore storage errors
  }
  return 'firefox';
}
const MPI_KEEP_ALIVE_INTERVAL_MS = 5 * 60 * 1000;
const MPI_KEEP_ALIVE_MIN_EXT_VERSION: [number, number, number] = [1, 9, 14];
const MPI_KEEP_ALIVE_AUTONOMOUS_EXT_VERSION: [number, number, number] = [1, 9, 21];
const LATEST_FIREFOX_EXT_VERSION: [number, number, number] = [1, 9, 33];
const LATEST_FIREFOX_EXT_VERSION_STR = '1.9.33';
// Always defaults to OFF on every fresh app startup (not persisted in localStorage)
let sessionMpiKeepAliveEnabled = false;
function isExtVersionAtLeast(ver: string, minParts: [number, number, number]): boolean {
  const m = String(ver || '').match(/^(\d+)\.(\d+)\.(\d+)/);
  if (!m) return false;
  const parts: [number, number, number] = [Number(m[1]), Number(m[2]), Number(m[3])];
  for (let i = 0; i < 3; i++) {
    if (parts[i] > minParts[i]) return true;
    if (parts[i] < minParts[i]) return false;
  }
  return true;
}
const INTERVAL_HEADERS = ['05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55', '00'];
const MAX_MW = 19.7;
const CELL_INPUT_MAX_MW = 20;

const BLOCKS_MIN_H = 110;
const CLOCK_MIN_H = 110;
const RTD_MIN_H = 120;
const BLOCKS_MAX_H = 420;
const CLOCK_MAX_H = 380;
const RTD_MAX_H = 420;
const STACK_GAP_PX = 10;
const STACK_BOTTOM_HANDLE_PX = 10;

interface Option4PanelSizes {
  gridWidth?: number;
  blocksHeight?: number;
  clockHeight?: number;
  rtdHeight?: number;
  stackHeight?: number;
  // Horizontal telemetry column weights (percentages for Executive / Console layouts)
  hBlocksPct?: number;
  hClockPct?: number;
  hRtdPct?: number;
  hBlocksClockPct?: number; // 2-column mode (when RTD timer is hidden)
  // Vertical telemetry stack weights (percentages locked to the bottom of the Cell grid)
  vBlocksPct?: number;
  vClockPct?: number;
  vRtdPct?: number;
  vBlocksClockPct?: number;
}

function clampPanelDim(val: unknown, min: number, max: number): number | undefined {
  const n = Number(val);
  if (!Number.isFinite(n)) return undefined;
  return Math.round(Math.max(min, Math.min(max, n)));
}

function loadSavedPanelSizes(): Option4PanelSizes {
  try {
    const raw = localStorage.getItem(PANEL_SIZES_STORAGE_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return {};
    return {
      gridWidth: clampPanelDim(parsed.gridWidth, 360, 1500),
      blocksHeight: clampPanelDim(parsed.blocksHeight, BLOCKS_MIN_H, BLOCKS_MAX_H),
      clockHeight: clampPanelDim(parsed.clockHeight, CLOCK_MIN_H, CLOCK_MAX_H),
      rtdHeight: clampPanelDim(parsed.rtdHeight, RTD_MIN_H, RTD_MAX_H),
      stackHeight: clampPanelDim(parsed.stackHeight, 120, 900),
      hBlocksPct: clampPanelDim(parsed.hBlocksPct, 18, 64),
      hClockPct: clampPanelDim(parsed.hClockPct, 18, 64),
      hRtdPct: clampPanelDim(parsed.hRtdPct, 18, 64),
      hBlocksClockPct: clampPanelDim(parsed.hBlocksClockPct, 22, 78),
      vBlocksPct: clampPanelDim(parsed.vBlocksPct, 10, 85),
      vClockPct: clampPanelDim(parsed.vClockPct, 10, 85),
      vRtdPct: clampPanelDim(parsed.vRtdPct, 10, 85),
      vBlocksClockPct: clampPanelDim(parsed.vBlocksClockPct, 12, 88),
    };
  } catch {
    return {};
  }
}

type RtdTimingMode = 'plus3' | 'exact';

function loadSavedRtdTimerEnabled(): boolean {
  try {
    const saved = localStorage.getItem(RTD_TIMER_ENABLED_STORAGE_KEY);
    if (saved === 'off' || saved === 'false') return false;
    return true; // Default: ON
  } catch {
    return true;
  }
}

function loadSavedBlocksPanelEnabled(): boolean {
  try {
    const saved = localStorage.getItem(BLOCKS_PANEL_ENABLED_STORAGE_KEY);
    if (saved === 'off' || saved === 'false') return false;
    return true; // Default: ON
  } catch {
    return true;
  }
}

function loadSavedClockPanelEnabled(): boolean {
  try {
    const saved = localStorage.getItem(CLOCK_PANEL_ENABLED_STORAGE_KEY);
    if (saved === 'off' || saved === 'false') return false;
    return true; // Default: ON
  } catch {
    return true;
  }
}

function loadSavedRtdMode(): RtdTimingMode {
  try {
    const saved = localStorage.getItem(RTD_MODE_STORAGE_KEY);
    if (saved === 'plus3') return 'plus3';
    return 'exact'; // Default: Exact
  } catch {
    return 'exact';
  }
}

function loadSavedRtdSound(): boolean {
  try {
    const saved = localStorage.getItem(RTD_SOUND_STORAGE_KEY);
    if (saved === 'off') return false;
    return true; // Default: Sound ON
  } catch {
    return true;
  }
}

function loadSavedComplianceAutoFit(): boolean {
  try {
    const saved = localStorage.getItem(COMPLIANCE_AUTOFIT_STORAGE_KEY);
    if (saved === 'on' || saved === 'true') return true;
    return false; // Default: Auto Fit OFF
  } catch {
    return false;
  }
}

function loadSavedComplianceRange(): '12' | '36' | 'all' {
  try {
    const saved = localStorage.getItem(COMPLIANCE_RANGE_STORAGE_KEY);
    if (saved === '12' || saved === '36' || saved === 'all') return saved;
    return 'all';
  } catch {
    return 'all';
  }
}

function loadSavedComplianceAutoRefresh(): boolean {
  try {
    const saved = localStorage.getItem(COMPLIANCE_AUTOREFRESH_STORAGE_KEY);
    if (saved === 'off' || saved === 'false') return false;
    return true;
  } catch {
    return true;
  }
}

function loadSavedComplianceFilterMode(): 'live' | 'custom' {
  try {
    const saved = localStorage.getItem(COMPLIANCE_FILTER_MODE_STORAGE_KEY);
    if (saved === 'custom') return 'custom';
    return 'live';
  } catch {
    return 'live';
  }
}

function loadSavedActiveTab(): 'daily' | 'dayAhead' {
  try {
    const saved = localStorage.getItem(ACTIVE_TAB_STORAGE_KEY);
    if (saved === 'dayAhead') return 'dayAhead';
    return 'daily';
  } catch {
    return 'daily';
  }
}

type RtdChimeKind = 'increase' | 'decrease' | 'preview';
const rtdChimeWavCache = new Map<RtdChimeKind, string>();

function getRtdChimeWavDataUrl(kind: RtdChimeKind): string {
  const cached = rtdChimeWavCache.get(kind);
  if (cached) return cached;

  const sampleRate = 22050;
  const notes: Array<{ freq: number; start: number; dur: number; amp: number }> =
    kind === 'preview'
      ? [
          { freq: 659.25, start: 0.0, dur: 0.16, amp: 0.5 },
          { freq: 987.77, start: 0.13, dur: 0.24, amp: 0.5 },
        ]
      : kind === 'increase'
        ? [
            { freq: 587.33, start: 0.0, dur: 0.18, amp: 0.55 },
            { freq: 880.0, start: 0.15, dur: 0.22, amp: 0.55 },
            { freq: 587.33, start: 0.45, dur: 0.18, amp: 0.52 },
            { freq: 1174.66, start: 0.6, dur: 0.34, amp: 0.55 },
          ]
        : [
            { freq: 783.99, start: 0.0, dur: 0.18, amp: 0.55 },
            { freq: 622.25, start: 0.16, dur: 0.22, amp: 0.55 },
            { freq: 659.25, start: 0.45, dur: 0.18, amp: 0.52 },
            { freq: 440.0, start: 0.61, dur: 0.36, amp: 0.55 },
          ];

  const totalSec = notes.reduce((max, n) => Math.max(max, n.start + n.dur), 0) + 0.06;
  const numSamples = Math.ceil(sampleRate * totalSec);
  const buffer = new ArrayBuffer(44 + numSamples * 2);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };
  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + numSamples * 2, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true); // PCM chunk size
  view.setUint16(20, 1, true); // PCM format
  view.setUint16(22, 1, true); // mono
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, numSamples * 2, true);

  for (let i = 0; i < numSamples; i++) {
    const t = i / sampleRate;
    let sample = 0;
    for (const n of notes) {
      const local = t - n.start;
      if (local < 0 || local > n.dur) continue;
      const attack = Math.min(1, local / 0.012);
      const release = Math.max(0, 1 - local / n.dur);
      const env = attack * Math.pow(release, 1.35);
      // Fundamental + soft 2nd harmonic so chime carries clearly on laptop speakers
      const tone =
        Math.sin(2 * Math.PI * n.freq * local) * 0.78 +
        Math.sin(2 * Math.PI * n.freq * 2 * local) * 0.22;
      sample += tone * env * n.amp;
    }
    const clamped = Math.max(-0.98, Math.min(0.98, sample));
    view.setInt16(44 + i * 2, Math.round(clamped * 32767), true);
  }

  const bytes = new Uint8Array(buffer);
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  const url = `data:audio/wav;base64,${btoa(binary)}`;
  rtdChimeWavCache.set(kind, url);
  return url;
}

function formatTimerCountdown(totalSeconds: number): string {
  if (totalSeconds <= 0) return 'APPLIED';
  const hrs = Math.floor(totalSeconds / 3600);
  const mins = Math.floor((totalSeconds % 3600) / 60);
  const secs = totalSeconds % 60;
  if (hrs > 0) {
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function formatIntervalRange(idx: number): { start: string; end: string; nextDay: boolean } {
  const dayOffset = Math.floor(idx / 288);
  const wrapped = ((idx % 288) + 288) % 288;
  const startTotalMin = wrapped * 5;
  const endTotalMin = (wrapped + 1) * 5;
  const sH = Math.floor(startTotalMin / 60) % 24;
  const sM = startTotalMin % 60;
  const eH = Math.floor(endTotalMin / 60);
  const eM = endTotalMin % 60;
  const start = `${String(sH).padStart(2, '0')}:${String(sM).padStart(2, '0')}`;
  const end = eH >= 24 ? '24:00' : `${String(eH).padStart(2, '0')}:${String(eM).padStart(2, '0')}`;
  return { start, end, nextDay: dayOffset > 0 };
}

function formatDeltaMw(delta: number): string {
  const rounded = Math.round(delta * 10000) / 10000;
  return `${rounded > 0 ? '+' : ''}${rounded} MW`;
}

function createFilledGrid(defaultValue: number): number[][] {
  return Array.from({ length: 24 }, () => Array.from({ length: 12 }, () => defaultValue));
}

const STRICT_NUMBER_RE = /^(?:\d+(?:\.\d+)?|\.\d+)$/;
const THOUSANDS_NUMBER_RE = /^\d{1,3}(?:,\d{3})+(?:\.\d+)?$/;

function clampMw(raw: number): number {
  return Math.max(0, Math.min(CELL_INPUT_MAX_MW, Math.round(raw * 10000) / 10000));
}

function parseStrictCellNumber(raw: string): number | null {
  let s = String(raw ?? '')
    .replace(/[\u200B-\u200D\uFEFF]/g, '')
    .replace(/\u00A0/g, ' ')
    .trim();
  if (!s) return null;
  // Unwrap Excel quoted CSV/TSV cell text if present
  if (s.length >= 2 && s.startsWith('"') && s.endsWith('"')) {
    s = s.slice(1, -1).trim();
  }
  if (!s) return null;
  const normalized = THOUSANDS_NUMBER_RE.test(s) ? s.replace(/,/g, '') : s;
  if (!STRICT_NUMBER_RE.test(normalized)) return null;
  const num = Number(normalized);
  if (!Number.isFinite(num) || num < 0 || num > CELL_INPUT_MAX_MW) return null;
  return Math.round(num * 10000) / 10000;
}

function extractClipboardMatrixFromStrings(plain: string, html: string): string[][] {
  if (plain && plain.length > 0) {
    const cleaned = plain.replace(/^\uFEFF/, '').replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const rawLines = cleaned.split('\n');
    // Excel always appends a single trailing newline when copying cells
    while (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
      rawLines.pop();
    }
    if (rawLines.length > 0) {
      return rawLines.map((line) => line.split('\t'));
    }
  }
  if (html && typeof DOMParser !== 'undefined') {
    try {
      const doc = new DOMParser().parseFromString(html, 'text/html');
      const rows = Array.from(doc.querySelectorAll('table tr'));
      if (rows.length > 0) {
        const matrix = rows
          .map((tr) =>
            Array.from(tr.querySelectorAll('td, th')).map((cell) =>
              (cell.textContent || '')
                .replace(/[\u200B-\u200D\uFEFF]/g, '')
                .replace(/\u00a0/g, ' ')
                .trim()
            )
          )
          .filter((r) => r.length > 0);
        if (matrix.length > 0) return matrix;
      }
    } catch {
      // ignore malformed HTML clipboard payloads
    }
  }
  return [];
}

function extractClipboardMatrix(clipboardData: DataTransfer | null): string[][] {
  if (!clipboardData) return [];
  const plain = clipboardData.getData('text/plain') || clipboardData.getData('text') || '';
  const html = clipboardData.getData('text/html') || '';
  return extractClipboardMatrixFromStrings(plain, html);
}

function formatGridCell(val: number): string {
  const rounded = Math.round(val * 10000) / 10000;
  return Number.isInteger(rounded) ? `${rounded}.0` : String(rounded);
}

function base64ToBlob(base64: string, mimeType = 'application/xml'): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

function formatBytesLabel(base64: string): string {
  const approxBytes = Math.max(0, Math.floor((base64.length * 3) / 4));
  if (approxBytes < 1024) return `${approxBytes} B`;
  return `${(approxBytes / 1024).toFixed(1)} KB`;
}

function loadDailyState(): { date: string; grid: number[][] } {
  const fallback = {
    date: getTodayIso(),
    grid: createFilledGrid(MAX_MW),
  };
  try {
    const raw = localStorage.getItem(DAILY_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.grid) && parsed.grid.length === 24) {
      const sanitized = parsed.grid.map((row: unknown) =>
        Array.isArray(row) && row.length === 12
          ? row.map((v: unknown) => {
              const n = Number(v);
              return Number.isFinite(n) ? clampMw(n) : MAX_MW;
            })
          : Array.from({ length: 12 }, () => MAX_MW)
      );
      return {
        // Always start Daily Nomination on today's date while preserving the saved grid
        date: fallback.date,
        grid: sanitized,
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

function loadDapState(): { date: string; grid: number[][] } {
  const fallback = {
    date: getTomorrowIso(),
    grid: createFilledGrid(MAX_MW),
  };
  try {
    const raw = localStorage.getItem(DAP_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed.grid) && parsed.grid.length === 24) {
      const sanitized = parsed.grid.map((row: unknown) =>
        Array.isArray(row) && row.length === 12
          ? row.map((v: unknown) => {
              const n = Number(v);
              return Number.isFinite(n) ? clampMw(n) : MAX_MW;
            })
          : Array.from({ length: 12 }, () => MAX_MW)
      );
      return {
        // Always start Day Ahead Nomination on tomorrow's date while preserving the saved grid
        date: fallback.date,
        grid: sanitized,
      };
    }
    return fallback;
  } catch {
    return fallback;
  }
}

export const Option4Nomination: React.FC<Option4NominationProps> = ({
  layoutId = 'layout_1',
  outputDirectory = '',
  isMaximized = false,
  onBack,
  windowControls,
  onRecordGenerated,
  onLog,
}) => {
  const optStyle = useMemo(() => getOptionLayoutStyle(layoutId), [layoutId]);
  const ModuleIcon = useMemo(() => {
    const prof = getLayoutProfile(layoutId);
    return prof.modules.find((m) => m.id === 'nomination')?.icon || FileCode2;
  }, [layoutId]);
  const isDesktop = typeof window !== 'undefined' && Boolean(window.desktopAPI?.isDesktop);
  const [activeTab, setActiveTab] = useState<'daily' | 'dayAhead'>(() => loadSavedActiveTab());

  const initialDaily = useMemo(() => loadDailyState(), []);
  const [dailyDate, setDailyDate] = useState(initialDaily.date);
  const [dailyGrid, setDailyGrid] = useState<number[][]>(initialDaily.grid);

  const initialDap = useMemo(() => loadDapState(), []);
  const [dapDate, setDapDate] = useState(initialDap.date);
  const [dapGrid, setDapGrid] = useState<number[][]>(initialDap.grid);

  // Drag-selection range (PS1 DataGridView style)
  const [selStart, setSelStart] = useState<{ h: number; m: number }>({ h: 0, m: 0 });
  const [selEnd, setSelEnd] = useState<{ h: number; m: number }>({ h: 0, m: 0 });
  const [isDragging, setIsDragging] = useState<boolean>(false);
  const [typingBuffer, setTypingBuffer] = useState<string>('');
  const [inlineEditing, setInlineEditing] = useState<{ h: number; m: number; text: string } | null>(null);

  const [pasteFeedback, setPasteFeedback] = useState<string>('');
  const lastDomPasteAtRef = useRef<number>(0);
  const [liveNow, setLiveNow] = useState<Date>(() => new Date());

  // Real PS1 Desktop status (calibration + registry template)
  const [calibration, setCalibration] = useState<SavedCalibration | null>(null);
  const [templateAvailable, setTemplateAvailable] = useState<boolean | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<{
    connected: boolean;
    mpiTabOpen: boolean;
    tabTitle: string;
    extensionVersion: string;
    connectedBrowser?: MpiBrowserChoice | '';
    bridgePort: number;
    lastKeepAlive?: {
      at: string;
      ok: boolean;
      method: string;
      serverHit: boolean;
      loginRequired: boolean;
    } | null;
  }>({
    connected: false,
    mpiTabOpen: false,
    tabTitle: '',
    extensionVersion: '',
    connectedBrowser: '',
    bridgePort: 47821,
    lastKeepAlive: null,
  });
  const [selectedBrowser, setSelectedBrowser] = useState<MpiBrowserChoice>(() => loadSavedMpiBrowser());
  const selectedBrowserRef = useRef<MpiBrowserChoice>(selectedBrowser);
  selectedBrowserRef.current = selectedBrowser;
  const selectedBrowserLabel = MPI_BROWSER_LABELS[selectedBrowser];
  const connectedBrowserLabel =
    bridgeStatus.connectedBrowser && MPI_BROWSER_LABELS[bridgeStatus.connectedBrowser]
      ? MPI_BROWSER_LABELS[bridgeStatus.connectedBrowser]
      : selectedBrowserLabel;
  useEffect(() => {
    try {
      localStorage.setItem(MPI_BROWSER_STORAGE_KEY, selectedBrowser);
    } catch {
      // ignore storage errors
    }
    void fetch('/api/mpi-bridge/selected-browser', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ browser: selectedBrowser }),
    })
      .then(() => refreshBridgeStatus(selectedBrowser))
      .catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selectedBrowser]);
  const [bridgeChecked, setBridgeChecked] = useState(false);
  const [showFirefoxSetup, setShowFirefoxSetup] = useState<boolean>(false);
  const [showHelpModal, setShowHelpModal] = useState<boolean>(false);
  const [showComplianceGraph, setShowComplianceGraph] = useState<boolean>(false);
  const [showComplianceIntervalsPopup, setShowComplianceIntervalsPopup] = useState<boolean>(false);
  const [compliancePopupPos, setCompliancePopupPos] = useState<{ x: number; y: number } | null>(null);
  const compliancePopupRef = useRef<HTMLDivElement>(null);
  const [complianceLoading, setComplianceLoading] = useState<boolean>(false);
  const [complianceError, setComplianceError] = useState<string>('');
  const [complianceData, setComplianceData] = useState<ComplianceScrapePayload | null>(null);
  const [complianceAutoRefresh, setComplianceAutoRefresh] = useState<boolean>(() => loadSavedComplianceAutoRefresh());
  const [complianceCountdownSec, setComplianceCountdownSec] = useState<number>(60);
  const [complianceRange, setComplianceRange] = useState<'12' | '36' | 'all'>(() => loadSavedComplianceRange());
  const [complianceAutoFit, setComplianceAutoFit] = useState<boolean>(() => loadSavedComplianceAutoFit());
  const [complianceFilterMode, setComplianceFilterMode] = useState<'live' | 'custom'>(() => loadSavedComplianceFilterMode());
  const [complianceTargetDate, setComplianceTargetDate] = useState<string>(() => getLocalTodayIso());
  const [complianceTargetTime, setComplianceTargetTime] = useState<string>(() => getLiveMarketEndTimeStr());
  const [hoveredComplianceIdx, setHoveredComplianceIdx] = useState<number | null>(null);
  const [busyState, setBusyState] = useState<{ title: string; stage: string } | null>(null);
  const [screenshotBusy, setScreenshotBusy] = useState<boolean>(false);
  const [screenshotDoneByTab, setScreenshotDoneByTab] = useState<{
    daily?: { fileName: string; savedPath: string; timeStr: string };
    dayAhead?: { fileName: string; savedPath: string; timeStr: string };
  }>({});
  const [noticeDialog, setNoticeDialog] = useState<NoticeDialogState | null>(null);
  const [rtdTimerEnabled, setRtdTimerEnabled] = useState<boolean>(() => loadSavedRtdTimerEnabled());
  const [blocksPanelEnabled, setBlocksPanelEnabled] = useState<boolean>(() => loadSavedBlocksPanelEnabled());
  const [clockPanelEnabled, setClockPanelEnabled] = useState<boolean>(() => loadSavedClockPanelEnabled());
  const [mpiKeepAliveEnabled, setMpiKeepAliveEnabled] = useState<boolean>(() => sessionMpiKeepAliveEnabled);
  const [showToolsMenu, setShowToolsMenu] = useState<boolean>(false);
  const [showPanelViewMenu, setShowPanelViewMenu] = useState<boolean>(false);
  const [toolsMenuPos, setToolsMenuPos] = useState<{ left: number; top: number; maxHeight: number }>({
    left: 16,
    top: 80,
    maxHeight: 520,
  });
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const toolsMenuDropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!showToolsMenu) setShowPanelViewMenu(false);
  }, [showToolsMenu]);

  useLayoutEffect(() => {
    if (!showToolsMenu) return;
    const updatePos = () => {
      const trigger = toolsMenuRef.current;
      if (!trigger) return;
      const rect = trigger.getBoundingClientRect();
      const menuWidth = 288; // w-72
      const left = Math.max(8, Math.min(rect.left, window.innerWidth - menuWidth - 8));
      const top = Math.max(8, rect.bottom + 8);
      const maxHeight = Math.max(180, window.innerHeight - top - 12);
      setToolsMenuPos({ left: Math.round(left), top: Math.round(top), maxHeight: Math.round(maxHeight) });
    };
    updatePos();
    const handleScroll = (ev: Event) => {
      if (toolsMenuDropdownRef.current && toolsMenuDropdownRef.current.contains(ev.target as Node)) {
        return;
      }
      updatePos();
    };
    window.addEventListener('resize', updatePos);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      window.removeEventListener('resize', updatePos);
      window.removeEventListener('scroll', handleScroll, true);
    };
  }, [showToolsMenu]);
  const [rtdMode, setRtdMode] = useState<RtdTimingMode>(() => loadSavedRtdMode());
  const [rtdSoundEnabled, setRtdSoundEnabled] = useState<boolean>(() => loadSavedRtdSound());
  const [extSetupBusy, setExtSetupBusy] = useState<boolean>(false);
  const [extSetupProgress, setExtSetupProgress] = useState<{
    percent: number;
    label: string;
    state: 'idle' | 'running' | 'done' | 'fallback' | 'error';
  }>(() => ({
    percent: 0,
    label: `Ready to connect ${MPI_BROWSER_LABELS[loadSavedMpiBrowser()]}`,
    state: 'idle',
  }));
  const [extSetupNotice, setExtSetupNotice] = useState<{
    message: string;
    variant: 'success' | 'info' | 'error';
  } | null>(null);
  const [rtdWarning, setRtdWarning] = useState<{
    atTime: string;
    modeLabel: string;
    fromMw: number;
    toMw: number;
    delta: number;
    action: 'increase' | 'decrease';
  } | null>(null);

  const gridContainerRef = useRef<HTMLDivElement>(null);
  const blocksCardRef = useRef<HTMLDivElement>(null);
  const clockCardRef = useRef<HTMLDivElement>(null);
  const rtdCardRef = useRef<HTMLDivElement>(null);
  const horizontalRowRef = useRef<HTMLDivElement>(null);
  const mainSplitRef = useRef<HTMLDivElement>(null);
  const [panelSizes, setPanelSizes] = useState<Option4PanelSizes>(() => loadSavedPanelSizes());
  const panelSizesRef = useRef<Option4PanelSizes>(panelSizes);
  const [activeResizeKey, setActiveResizeKey] = useState<string | null>(null);
  const [gridHeightPx, setGridHeightPx] = useState<number>(504);

  useEffect(() => {
    const el = gridContainerRef.current;
    if (!el) return;
    const measure = () => {
      const h = Math.round(el.getBoundingClientRect().height);
      if (h >= 300) {
        setGridHeightPx((prev) => (Math.abs(prev - h) >= 1 ? h : prev));
      }
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [activeTab]);

  useEffect(() => {
    panelSizesRef.current = panelSizes;
  }, [panelSizes]);

  const persistPanelSizes = (next: Option4PanelSizes) => {
    try {
      const cleaned: Record<string, number> = {};
      (Object.keys(next) as Array<keyof Option4PanelSizes>).forEach((k) => {
        const v = next[k];
        if (typeof v === 'number' && Number.isFinite(v)) cleaned[k] = v;
      });
      if (Object.keys(cleaned).length === 0) {
        localStorage.removeItem(PANEL_SIZES_STORAGE_KEY);
      } else {
        localStorage.setItem(PANEL_SIZES_STORAGE_KEY, JSON.stringify(cleaned));
      }
    } catch {
      // ignore storage errors
    }
  };

  const resetPanelSizeKeys = (keys: Array<keyof Option4PanelSizes>) => {
    setPanelSizes((prev) => {
      const next = { ...prev };
      keys.forEach((k) => delete next[k]);
      panelSizesRef.current = next;
      persistPanelSizes(next);
      return next;
    });
  };

  const startPanelResize = (
    key: string,
    cursor: 'col-resize' | 'row-resize',
    e: React.PointerEvent,
    onMove: (dx: number, dy: number) => Option4PanelSizes
  ) => {
    if (!isMaximized || e.button !== 0) return;
    e.preventDefault();
    e.stopPropagation();

    const startX = e.clientX;
    const startY = e.clientY;
    const prevCursor = document.body.style.cursor;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.cursor = cursor;
    document.body.style.userSelect = 'none';
    setActiveResizeKey(key);

    const handlePointerMove = (ev: PointerEvent) => {
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;
      const next = onMove(dx, dy);
      panelSizesRef.current = next;
      setPanelSizes(next);
    };

    const handlePointerUp = () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
      window.removeEventListener('pointercancel', handlePointerUp);
      document.body.style.cursor = prevCursor;
      document.body.style.userSelect = prevUserSelect;
      setActiveResizeKey(null);
      persistPanelSizes(panelSizesRef.current);
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);
    window.addEventListener('pointercancel', handlePointerUp);
  };

  const lastSeenActiveIdxRef = useRef<number | null>(null);
  const alertedRtdKeysRef = useRef<Set<string>>(new Set());
  const complianceLoadingRef = useRef<boolean>(false);
  const uploadingRef = useRef<boolean>(false);
  const lastCalendarDayRef = useRef<string>(getTodayIso());
  const lastKeepAliveSentAtRef = useRef<number>(0);
  const rtdSoundEnabledRef = useRef<boolean>(rtdSoundEnabled);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const lastAudioElRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    rtdSoundEnabledRef.current = rtdSoundEnabled;
  }, [rtdSoundEnabled]);

  // Silently unlock Web Audio on first user interaction so future timer alerts always play
  useEffect(() => {
    const unlock = () => {
      try {
        const AudioCtx =
          window.AudioContext ||
          (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioCtx) return;
        if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
          audioCtxRef.current = new AudioCtx();
        }
        if (audioCtxRef.current.state === 'suspended') {
          void audioCtxRef.current.resume().catch(() => {});
        }
      } catch {
        // ignore unlock failure
      }
    };
    window.addEventListener('pointerdown', unlock, { passive: true });
    window.addEventListener('keydown', unlock, { passive: true });
    return () => {
      window.removeEventListener('pointerdown', unlock);
      window.removeEventListener('keydown', unlock);
    };
  }, []);

  const playWebAudioFallback = async (kind: RtdChimeKind) => {
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AudioCtx) return;
      if (!audioCtxRef.current || audioCtxRef.current.state === 'closed') {
        audioCtxRef.current = new AudioCtx();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        await ctx.resume();
      }
      if (ctx.state !== 'running') return;

      const now = ctx.currentTime + 0.02;
      const playTone = (freq: number, startOffset: number, duration: number, peakGain: number) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(freq, now + startOffset);
        gain.gain.setValueAtTime(0.0001, now + startOffset);
        gain.gain.exponentialRampToValueAtTime(peakGain, now + startOffset + 0.015);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + startOffset + duration);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(now + startOffset);
        osc.stop(now + startOffset + duration + 0.02);
      };

      if (kind === 'preview') {
        playTone(659.25, 0, 0.16, 0.4);
        playTone(987.77, 0.13, 0.24, 0.4);
      } else if (kind === 'increase') {
        playTone(587.33, 0, 0.18, 0.45);
        playTone(880, 0.15, 0.22, 0.45);
        playTone(587.33, 0.45, 0.18, 0.42);
        playTone(1174.66, 0.6, 0.34, 0.45);
      } else {
        playTone(783.99, 0, 0.18, 0.45);
        playTone(622.25, 0.16, 0.22, 0.45);
        playTone(659.25, 0.45, 0.18, 0.42);
        playTone(440, 0.61, 0.36, 0.45);
      }
    } catch {
      // ignore Web Audio restrictions
    }
  };

  const playRtdAlertSound = (action: 'increase' | 'decrease', preview = false) => {
    const kind: RtdChimeKind = preview ? 'preview' : action;
    try {
      const url = getRtdChimeWavDataUrl(kind);
      const audio = new Audio(url);
      audio.volume = 0.9;
      lastAudioElRef.current = audio;
      const playPromise = audio.play();
      if (playPromise && typeof playPromise.catch === 'function') {
        playPromise.catch(() => {
          void playWebAudioFallback(kind);
        });
      }
    } catch {
      void playWebAudioFallback(kind);
    }
  };

  const handleSetRtdMode = (nextMode: RtdTimingMode) => {
    setRtdMode(nextMode);
    try {
      localStorage.setItem(RTD_MODE_STORAGE_KEY, nextMode);
    } catch {
      // ignore storage errors
    }
  };

  const handleToggleRtdSound = () => {
    const next = !rtdSoundEnabled;
    setRtdSoundEnabled(next);
    rtdSoundEnabledRef.current = next;
    try {
      localStorage.setItem(RTD_SOUND_STORAGE_KEY, next ? 'on' : 'off');
    } catch {
      // ignore storage errors
    }
    if (next) {
      playRtdAlertSound('increase', true);
    }
  };

  useEffect(() => {
    if (!isDesktop || !window.desktopAPI?.onFirefoxSetupProgress) return;
    const unsub = window.desktopAPI.onFirefoxSetupProgress((data) => {
      if (!data || typeof data.percent !== 'number') return;
      setExtSetupProgress((prev) => ({
        percent: Math.max(prev.percent, Math.min(99, data.percent)),
        label: data.label || prev.label,
        state: 'running',
      }));
    });
    return unsub;
  }, [isDesktop]);

  // Smoothly advance bar slightly while Firefox processes the bridge install
  useEffect(() => {
    if (!extSetupBusy) return;
    const id = window.setInterval(() => {
      setExtSetupProgress((prev) => {
        if (prev.state !== 'running' || prev.percent >= 88) return prev;
        return {
          ...prev,
          percent: Math.min(88, prev.percent + 2),
        };
      });
    }, 600);
    return () => window.clearInterval(id);
  }, [extSetupBusy]);

  // Snap progress bar to 100% green once Firefox connects on the current extension version
  useEffect(() => {
    if (bridgeStatus.connected && showFirefoxSetup) {
      const isUpToDate = isExtVersionAtLeast(
        bridgeStatus.extensionVersion || '',
        LATEST_FIREFOX_EXT_VERSION
      );
      if (isUpToDate) {
        setExtSetupProgress({
          percent: 100,
          label: `Connected${bridgeStatus.extensionVersion ? ` (v${bridgeStatus.extensionVersion})` : ''} & ready!`,
          state: 'done',
        });
        setExtSetupNotice(null);
      } else {
        setExtSetupProgress({
          percent: 65,
          label: `Update ready: v${bridgeStatus.extensionVersion || '?'} → v${LATEST_FIREFOX_EXT_VERSION_STR}`,
          state: 'fallback',
        });
      }
    }
  }, [bridgeStatus.connected, bridgeStatus.extensionVersion, showFirefoxSetup]);

  const handleQuickFirefoxSetup = async () => {
    setExtSetupBusy(true);
    setExtSetupNotice(null);

    const isUpToDate = isExtVersionAtLeast(
      bridgeStatus.extensionVersion || '',
      LATEST_FIREFOX_EXT_VERSION
    );

    // Only skip reinstalling when already connected on the latest version (v1.9.33+) for the selected browser
    const matchesSelected =
      !bridgeStatus.connectedBrowser || bridgeStatus.connectedBrowser === selectedBrowser;
    if (bridgeStatus.connected && isUpToDate && matchesSelected) {
      setExtSetupProgress({ percent: 30, label: `Checking ${selectedBrowserLabel} connection...`, state: 'running' });
      try {
        await new Promise((r) => setTimeout(r, 260));
        setExtSetupProgress({ percent: 70, label: 'Verifying MPI tab...', state: 'running' });
        await refreshBridgeStatus();
        await new Promise((r) => setTimeout(r, 260));
        setExtSetupProgress({
          percent: 100,
          label: `Connected${bridgeStatus.extensionVersion ? ` (v${bridgeStatus.extensionVersion})` : ''} & ready!`,
          state: 'done',
        });
      } finally {
        setExtSetupBusy(false);
      }
      return;
    }

    if (selectedBrowser === 'chrome' || selectedBrowser === 'edge') {
      const extUrl = selectedBrowser === 'edge' ? 'edge://extensions' : 'chrome://extensions';
      setExtSetupProgress({ percent: 25, label: `Preparing ${selectedBrowserLabel} extension...`, state: 'running' });
      try {
        if (isDesktop && window.desktopAPI?.quickSetupChromiumExtension) {
          const res = await window.desktopAPI.quickSetupChromiumExtension({
            browser: selectedBrowser,
          });
          if (!res.ok) {
            setExtSetupProgress({ percent: 0, label: 'Setup could not finish', state: 'error' });
            setExtSetupNotice({
              variant: 'error',
              message: res.error || `Could not complete ${selectedBrowserLabel} setup. Please try again.`,
            });
            return;
          }
          if (res.autoLoadStatus === 'AUTO_LOADED') {
            setExtSetupProgress({ percent: 94, label: 'Finalizing connection...', state: 'running' });
            void refreshBridgeStatus(selectedBrowser);
            window.setTimeout(() => void refreshBridgeStatus(selectedBrowser), 900);
            window.setTimeout(() => void refreshBridgeStatus(selectedBrowser), 2000);
            window.setTimeout(() => {
              void refreshBridgeStatus(selectedBrowser);
              setExtSetupProgress((prev) =>
                prev.state === 'done'
                  ? prev
                  : { percent: 100, label: 'Setup complete — connecting...', state: 'done' }
              );
            }, 3200);
            return;
          }
          const statusCode = res.autoLoadStatus || 'UNKNOWN';
          setExtSetupProgress({
            percent: 75,
            label:
              statusCode === 'DIALOG_OPENED'
                ? `Folder dialog open in ${selectedBrowserLabel} — press Ctrl+V & Select Folder`
                : `Auto-load blocked (${statusCode}) — finish once in ${selectedBrowserLabel}`,
            state: 'fallback',
          });
          setExtSetupNotice({
            variant: 'info',
            message: res.browserLaunched
              ? `Could not finish automatically (${statusCode}) — path copied to clipboard (${res.folderPath}). On ${extUrl}, turn on Developer Mode, click "Load unpacked", and paste the path.`
              : `Could not find ${selectedBrowserLabel} automatically (${statusCode}). Path copied to clipboard (${res.folderPath}). Open ${extUrl}, enable Developer Mode, click "Load unpacked", and paste the path.`,
          });
          return;
        }
        if (isDesktop && window.desktopAPI?.prepareChromiumExtension) {
          const res = await window.desktopAPI.prepareChromiumExtension({
            browser: selectedBrowser,
            reveal: true,
            openBrowser: true,
          });
          if (!res.ok) {
            setExtSetupProgress({ percent: 0, label: 'Setup could not finish', state: 'error' });
            setExtSetupNotice({
              variant: 'error',
              message: res.error || `Could not prepare ${selectedBrowserLabel} extension files.`,
            });
            return;
          }
          setExtSetupProgress({ percent: 100, label: 'Extension folder ready!', state: 'done' });
          setExtSetupNotice({
            variant: 'info',
            message: res.browserLaunched
              ? `Opened ${extUrl} and the extension folder (path copied). Turn on Developer Mode, click "Load unpacked", and select: ${res.folderPath}`
              : `Folder opened (path copied): ${res.folderPath}. Open ${extUrl} in ${selectedBrowserLabel}, turn on Developer Mode, click "Load unpacked", and pick that folder.`,
          });
          return;
        }
        setExtSetupProgress({ percent: 55, label: `Downloading ${selectedBrowserLabel} bridge...`, state: 'running' });
        const a = document.createElement('a');
        a.href = '/api/download-chromium-extension';
        a.download = 'URC-WESM-Chrome-Edge-MPI-Bridge.zip';
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        await new Promise((r) => setTimeout(r, 450));
        setExtSetupProgress({ percent: 100, label: 'Download complete!', state: 'done' });
        setExtSetupNotice({
          variant: 'info',
          message: `Unzip the folder, open ${extUrl} in ${selectedBrowserLabel}, enable Developer Mode, and click "Load unpacked" once (stays loaded across restarts).`,
        });
        return;
      } catch (err) {
        setExtSetupProgress({ percent: 0, label: 'Setup could not finish', state: 'error' });
        setExtSetupNotice({
          variant: 'error',
          message: err instanceof Error ? err.message : `Failed to set up ${selectedBrowserLabel} extension.`,
        });
        return;
      } finally {
        setExtSetupBusy(false);
      }
    }

    setExtSetupProgress({ percent: 15, label: 'Preparing connection...', state: 'running' });
    try {
      if (isDesktop && window.desktopAPI?.quickSetupFirefoxExtension) {
        const res = await window.desktopAPI.quickSetupFirefoxExtension();
        if (!res.ok) {
          setExtSetupProgress({ percent: 0, label: 'Setup could not finish', state: 'error' });
          setExtSetupNotice({
            variant: 'error',
            message: res.error || 'Could not complete Firefox setup. Please try again.',
          });
          return;
        }
        if (res.autoLoadStatus === 'AUTO_LOADED') {
          setExtSetupProgress({ percent: 94, label: 'Finalizing connection...', state: 'running' });
          void refreshBridgeStatus();
          window.setTimeout(() => void refreshBridgeStatus(), 900);
          window.setTimeout(() => void refreshBridgeStatus(), 2000);
          window.setTimeout(() => {
            void refreshBridgeStatus();
            setExtSetupProgress((prev) =>
              prev.state === 'done'
                ? prev
                : { percent: 100, label: 'Setup complete — connecting...', state: 'done' }
            );
          }, 3200);
        } else {
          setExtSetupProgress({ percent: 75, label: 'Waiting for Firefox...', state: 'fallback' });
          setExtSetupNotice({
            variant: 'info',
            message: res.firefoxLaunched
              ? 'Could not finish automatically — please try clicking Setup again while Firefox is open.'
              : 'Could not find Firefox automatically. Please open Firefox and try again.',
          });
        }
        return;
      }

      // Web mode: download package smoothly with clear progress
      setExtSetupProgress({ percent: 55, label: 'Downloading Firefox bridge...', state: 'running' });
      const a = document.createElement('a');
      a.href = '/api/download-firefox-extension';
      a.download = 'URC-WESM-Firefox-MPI-Bridge.zip';
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      await new Promise((r) => setTimeout(r, 450));
      setExtSetupProgress({ percent: 100, label: 'Download complete!', state: 'done' });
      setExtSetupNotice({
        variant: 'info',
        message: 'For automatic 1-click setup, open this page in the Windows desktop app.',
      });
    } catch (err) {
      setExtSetupProgress({ percent: 0, label: 'Setup could not finish', state: 'error' });
      setExtSetupNotice({
        variant: 'error',
        message: err instanceof Error ? err.message : 'Failed to run Firefox setup.',
      });
    } finally {
      setExtSetupBusy(false);
    }
  };

  const refreshDesktopStatus = async () => {
    if (!isDesktop || !window.desktopAPI?.opt4GetStatus) return;
    try {
      const res = await window.desktopAPI.opt4GetStatus();
      setCalibration(res.calibration || null);
      setTemplateAvailable(res.isWindows ? Boolean(res.templateAvailable) : null);
    } catch {
      // ignore status refresh failure
    }
  };

  const refreshBridgeStatus = async (browserOverride?: MpiBrowserChoice) => {
    try {
      const targetBrowser = browserOverride || selectedBrowserRef.current;
      const res = await fetch(
        `/api/mpi-bridge/status?browser=${encodeURIComponent(targetBrowser)}`,
        { cache: 'no-store' }
      );
      if (!res.ok) return;
      const data = await res.json();
      if (selectedBrowserRef.current !== targetBrowser) return;
      if (data && data.ok) {
        setBridgeStatus({
          connected: Boolean(data.connected),
          mpiTabOpen: Boolean(data.mpiTabOpen),
          tabTitle: typeof data.tabTitle === 'string' ? data.tabTitle : '',
          extensionVersion: typeof data.extensionVersion === 'string' ? data.extensionVersion : '',
          connectedBrowser:
            data.connectedBrowser === 'chrome' ||
            data.connectedBrowser === 'edge' ||
            data.connectedBrowser === 'firefox'
              ? data.connectedBrowser
              : '',
          bridgePort: Number(data.bridgePort) || 47821,
          lastKeepAlive: data.lastKeepAlive || null,
        });
      }
    } catch {
      // ignore transient network failures
    } finally {
      setBridgeChecked(true);
    }
  };

  useEffect(() => {
    if (isDesktop) {
      void refreshDesktopStatus();
    }
    void refreshBridgeStatus();
    const timer = window.setInterval(() => {
      void refreshBridgeStatus();
    }, 2500);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDesktop]);

  // Auto-save Daily Nomination state in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(
        DAILY_STORAGE_KEY,
        JSON.stringify({
          date: dailyDate,
          grid: dailyGrid,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [dailyDate, dailyGrid]);

  // Auto-save Day-Ahead Nomination state in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(
        DAP_STORAGE_KEY,
        JSON.stringify({
          date: dapDate,
          grid: dapGrid,
        })
      );
    } catch {
      // ignore storage errors
    }
  }, [dapDate, dapGrid]);

  // Auto-save active tab in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, activeTab);
    } catch {
      // ignore storage errors
    }
  }, [activeTab]);

  // Auto-save compliance settings in localStorage
  useEffect(() => {
    try {
      localStorage.setItem(COMPLIANCE_RANGE_STORAGE_KEY, complianceRange);
    } catch {
      // ignore storage errors
    }
  }, [complianceRange]);

  useEffect(() => {
    try {
      localStorage.setItem(COMPLIANCE_AUTOREFRESH_STORAGE_KEY, complianceAutoRefresh ? 'on' : 'off');
    } catch {
      // ignore storage errors
    }
  }, [complianceAutoRefresh]);

  useEffect(() => {
    try {
      localStorage.setItem(COMPLIANCE_FILTER_MODE_STORAGE_KEY, complianceFilterMode);
    } catch {
      // ignore storage errors
    }
  }, [complianceFilterMode]);

  useEffect(() => {
    try {
      localStorage.setItem(RTD_TIMER_ENABLED_STORAGE_KEY, rtdTimerEnabled ? 'on' : 'off');
    } catch {
      // ignore storage errors
    }
  }, [rtdTimerEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(BLOCKS_PANEL_ENABLED_STORAGE_KEY, blocksPanelEnabled ? 'on' : 'off');
    } catch {
      // ignore storage errors
    }
  }, [blocksPanelEnabled]);

  useEffect(() => {
    try {
      localStorage.setItem(CLOCK_PANEL_ENABLED_STORAGE_KEY, clockPanelEnabled ? 'on' : 'off');
    } catch {
      // ignore storage errors
    }
  }, [clockPanelEnabled]);

  useEffect(() => {
    sessionMpiKeepAliveEnabled = mpiKeepAliveEnabled;
    void fetch('/api/mpi-bridge/keepalive-config', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ enabled: mpiKeepAliveEnabled }),
    }).catch(() => {
      // ignore transient network failures
    });
  }, [mpiKeepAliveEnabled]);

  // Fallback silent Keep-Alive trigger for older extensions (v1.9.14–v1.9.20).
  // Bridge v1.9.21+ runs Keep-Alive autonomously inside Firefox every 5 min even when Option 4 is minimized or closed.
  useEffect(() => {
    if (!mpiKeepAliveEnabled) return;
    const extVer = bridgeStatus.extensionVersion || '';
    if (isExtVersionAtLeast(extVer, MPI_KEEP_ALIVE_AUTONOMOUS_EXT_VERSION)) return;

    let cancelled = false;
    let inFlight = false;

    const sendSilentPing = async () => {
      if (cancelled || inFlight) return;
      if (!bridgeStatus.connected || !bridgeStatus.mpiTabOpen) return;
      // Never send keepalive jobs to older extensions (< 1.9.14), which call fetch() and trigger cert popups
      if (!isExtVersionAtLeast(extVer, MPI_KEEP_ALIVE_MIN_EXT_VERSION)) return;
      if (busyState || uploadingRef.current || complianceLoadingRef.current) return;
      if (Date.now() - lastKeepAliveSentAtRef.current < 30000) return;
      inFlight = true;
      lastKeepAliveSentAtRef.current = Date.now();
      try {
        await fetch('/api/mpi-bridge/scrape-enqueue', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ mode: 'keepalive' }),
        });
      } catch {
        // Silent by design: no expired alert or error popup
      } finally {
        inFlight = false;
      }
    };

    const initialTimer = window.setTimeout(() => {
      void sendSilentPing();
    }, 2000);
    const intervalId = window.setInterval(() => {
      void sendSilentPing();
    }, MPI_KEEP_ALIVE_INTERVAL_MS);

    return () => {
      cancelled = true;
      window.clearTimeout(initialTimer);
      window.clearInterval(intervalId);
    };
  }, [mpiKeepAliveEnabled, bridgeStatus.connected, bridgeStatus.mpiTabOpen, bridgeStatus.extensionVersion, busyState]);

  const buildComplianceWindowPayload = (): ComplianceIntervalsWindowPayload => {
    const rawPts = complianceData?.compliancePoints || [];
    const sorted = [...rawPts]
      .map((pt, idx) => ({ pt, key: parseComplianceSortKey(pt.intervalEnd, idx), idx }))
      .sort((a, b) => (a.key !== b.key ? a.key - b.key : a.idx - b.idx))
      .map((item) => item.pt);
    const targetMins =
      complianceFilterMode === 'custom' ? parseIntervalMinutes(complianceTargetTime) : null;
    const cs =
      typeof window !== 'undefined' ? window.getComputedStyle(document.documentElement) : null;
    const tv = (name: string) => (cs ? cs.getPropertyValue(name).trim() : '');
    return {
      points: sorted,
      intervalHeader: complianceData?.complianceColumns?.intervalHeader || 'Interval End',
      probableBreachHeader:
        complianceData?.complianceColumns?.probableBreachHeader || 'Probable Breach Flag',
      targetTimeMinutes: targetMins,
      appliedDate: complianceData?.appliedDate || '',
      themeVars: {
        bg: tv('--theme-bg'),
        card: tv('--theme-card'),
        panel: tv('--theme-panel'),
        input: tv('--theme-input'),
        border: tv('--theme-border'),
        text: tv('--theme-text'),
        sub: tv('--theme-sub'),
        glow: tv('--theme-glow'),
        acc1: tv('--theme-acc1'),
      },
    };
  };

  useEffect(() => {
    if (!isDesktop || !window.desktopAPI?.onComplianceWindowClosed) return;
    return window.desktopAPI.onComplianceWindowClosed(() => {
      setShowComplianceIntervalsPopup(false);
    });
  }, [isDesktop]);

  useEffect(() => {
    if (!isDesktop || !showComplianceIntervalsPopup || !window.desktopAPI?.updateComplianceWindow) return;
    void window.desktopAPI.updateComplianceWindow(buildComplianceWindowPayload());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isDesktop, showComplianceIntervalsPopup, complianceData, complianceFilterMode, complianceTargetTime]);

  useEffect(() => {
    if (!showComplianceGraph) {
      setShowComplianceIntervalsPopup(false);
      if (isDesktop && window.desktopAPI?.closeComplianceWindow) {
        void window.desktopAPI.closeComplianceWindow();
      }
    }
  }, [showComplianceGraph, isDesktop]);

  const openComplianceIntervalsPopup = () => {
    if (isDesktop && window.desktopAPI?.openComplianceWindow) {
      if (showComplianceIntervalsPopup) {
        setShowComplianceIntervalsPopup(false);
        void window.desktopAPI.closeComplianceWindow?.();
      } else {
        setShowComplianceIntervalsPopup(true);
        void window.desktopAPI.openComplianceWindow(buildComplianceWindowPayload());
      }
      return;
    }

    setShowComplianceIntervalsPopup((prev) => {
      const next = !prev;
      if (next && !compliancePopupPos) {
        const popupW = Math.min(820, window.innerWidth - 24);
        const popupH = Math.min(460, window.innerHeight - 24);
        setCompliancePopupPos({
          x: Math.max(12, Math.round((window.innerWidth - popupW) / 2)),
          y: Math.max(12, Math.round((window.innerHeight - popupH) / 2)),
        });
      }
      return next;
    });
  };

  const startCompliancePopupDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const rect = compliancePopupRef.current?.getBoundingClientRect();
    const startLeft = rect?.left ?? compliancePopupPos?.x ?? 40;
    const startTop = rect?.top ?? compliancePopupPos?.y ?? 40;
    const offsetX = e.clientX - startLeft;
    const offsetY = e.clientY - startTop;
    const width = rect?.width ?? 760;

    const handleMove = (ev: PointerEvent) => {
      const safeW = Math.min(width, window.innerWidth);
      const nextX = Math.max(
        -Math.round(safeW - 140),
        Math.min(window.innerWidth - 140, ev.clientX - offsetX)
      );
      const nextY = Math.max(0, Math.min(window.innerHeight - 44, ev.clientY - offsetY));
      setCompliancePopupPos({ x: Math.round(nextX), y: Math.round(nextY) });
    };
    const handleUp = () => {
      window.removeEventListener('pointermove', handleMove);
      window.removeEventListener('pointerup', handleUp);
    };
    window.addEventListener('pointermove', handleMove);
    window.addEventListener('pointerup', handleUp);
  };

  useEffect(() => {
    const handleClickOutside = (e: MouseEvent) => {
      const target = e.target as Node;
      if (
        !toolsMenuRef.current?.contains(target) &&
        !toolsMenuDropdownRef.current?.contains(target)
      ) {
        setShowToolsMenu(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setShowToolsMenu(false);
    };
    window.addEventListener('mousedown', handleClickOutside);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('mousedown', handleClickOutside);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, []);

  // Global mouseup listener to cleanly end drag selection even outside table
  useEffect(() => {
    const handleUp = () => setIsDragging(false);
    window.addEventListener('mouseup', handleUp);
    return () => window.removeEventListener('mouseup', handleUp);
  }, []);

  // Real-time 24-hour clock ticker (updates every second)
  useEffect(() => {
    const syncCalendarDate = (now: Date) => {
      const todayIso = toIsoDate(now);
      if (lastCalendarDayRef.current !== todayIso) {
        lastCalendarDayRef.current = todayIso;
        const tomorrowDt = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
        const tomorrowIso = toIsoDate(tomorrowDt);
        setDailyDate(todayIso);
        setDapDate(tomorrowIso);
        onLog(
          `Forecast dates auto-updated for the new day (Daily: ${todayIso}, Day Ahead: ${tomorrowIso}).`,
          'info'
        );
      }
    };

    const tick = () => {
      const now = new Date();
      setLiveNow(now);
      syncCalendarDate(now);
    };

    const handleVisibilityOrFocus = () => {
      if (document.visibilityState === 'hidden') return;
      tick();
    };

    const timer = window.setInterval(tick, 1000);
    window.addEventListener('focus', handleVisibilityOrFocus);
    document.addEventListener('visibilitychange', handleVisibilityOrFocus);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener('focus', handleVisibilityOrFocus);
      document.removeEventListener('visibilitychange', handleVisibilityOrFocus);
    };
  }, [onLog]);

  const liveHour = liveNow.getHours();
  const liveMinute = liveNow.getMinutes();
  const liveSecond = liveNow.getSeconds();
  const liveCol = Math.floor(liveMinute / 5);
  const liveTimeStr = `${String(liveHour).padStart(2, '0')}:${String(liveMinute).padStart(2, '0')}:${String(liveSecond).padStart(2, '0')}`;
  const liveDateStr = liveNow.toLocaleDateString('en-US', {
    weekday: 'long',
    year: 'numeric',
    month: 'long',
    day: 'numeric',
  });
  const liveStartMin = liveCol * 5;
  const liveEndMin = liveStartMin + 5;
  const liveWindowStart = `${String(liveHour).padStart(2, '0')}:${String(liveStartMin).padStart(2, '0')}`;
  const liveWindowEnd =
    liveEndMin >= 60
      ? `${String(liveHour + 1).padStart(2, '0')}:00`
      : `${String(liveHour).padStart(2, '0')}:${String(liveEndMin).padStart(2, '0')}`;
  const secondsIntoInterval = (liveMinute % 5) * 60 + liveSecond;
  const secondsRemaining = Math.max(0, 300 - secondsIntoInterval);
  const intervalPct = Math.min(100, (secondsIntoInterval / 300) * 100);
  const countdownStr = `${String(Math.floor(secondsRemaining / 60)).padStart(2, '0')}:${String(secondsRemaining % 60).padStart(2, '0')}`;

  const isDaily = activeTab === 'daily';
  const currentDate = isDaily ? dailyDate : dapDate;
  const setCurrentDate = isDaily ? setDailyDate : setDapDate;
  const currentGrid = isDaily ? dailyGrid : dapGrid;
  const setCurrentGrid = isDaily ? setDailyGrid : setDapGrid;

  const dailyFlatGrid = useMemo(() => dailyGrid.flat().map((v) => clampMw(v)), [dailyGrid]);
  const liveActiveIdx = liveHour * 12 + liveCol;

  const rtdOffset = rtdMode === 'exact' ? 0 : 3;

  // Pop up a simple alert modal when entering a changed export interval
  useEffect(() => {
    if (!rtdTimerEnabled) return;
    const todayIso = getTodayIso();
    if (dailyDate !== todayIso) {
      lastSeenActiveIdxRef.current = liveActiveIdx;
      return;
    }

    if (lastSeenActiveIdxRef.current === null) {
      lastSeenActiveIdxRef.current = liveActiveIdx;
      return;
    }

    if (liveActiveIdx !== lastSeenActiveIdxRef.current) {
      lastSeenActiveIdxRef.current = liveActiveIdx;
      const sourceIdx = liveActiveIdx - rtdOffset;
      if (sourceIdx > 0 && sourceIdx < 288) {
        const fromMw = dailyFlatGrid[sourceIdx - 1];
        const toMw = dailyFlatGrid[sourceIdx];
        const delta = Math.round((toMw - fromMw) * 10000) / 10000;
        if (Math.abs(delta) > 0.0001) {
          const alertKey = `${rtdMode}|${dailyDate}|${liveActiveIdx}|${sourceIdx}|${fromMw}|${toMw}`;
          if (!alertedRtdKeysRef.current.has(alertKey)) {
            alertedRtdKeysRef.current.add(alertKey);
            const range = formatIntervalRange(liveActiveIdx);
            const modeLabel = rtdMode === 'exact' ? 'Exact' : '+3 Intv';
            setRtdWarning({
              atTime: range.start,
              modeLabel,
              fromMw,
              toMw,
              delta,
              action: delta > 0 ? 'increase' : 'decrease',
            });
            if (rtdSoundEnabledRef.current) {
              playRtdAlertSound(delta > 0 ? 'increase' : 'decrease');
            }
            onLog(
              `RTD Alert at ${range.start} (${modeLabel}): ${delta > 0 ? 'INCREASE' : 'DECREASE'} export from ${formatGridCell(fromMw)} to ${formatGridCell(toMw)} MW.`,
              'warn'
            );
          }
        }
      }
    }
  }, [dailyDate, dailyFlatGrid, liveActiveIdx, onLog, rtdMode, rtdOffset, rtdTimerEnabled]);

  const rtdSchedule = useMemo(() => {
    const nowMs = liveNow.getTime();
    const currentIntervalStartMs = new Date(
      liveNow.getFullYear(),
      liveNow.getMonth(),
      liveNow.getDate(),
      liveHour,
      liveCol * 5,
      0,
      0
    ).getTime();

    const currentMw = dailyFlatGrid[liveActiveIdx] ?? 0;

    // Collect future value changes shifted by rtdOffset (3 = +3 intervals later, 0 = exact grid interval)
    const upcomingChanges: Array<{
      idx: number;
      offsetFromActive: number;
      fromMw: number;
      toMw: number;
      delta: number;
      action: 'increase' | 'decrease';
      range: { start: string; end: string; nextDay: boolean };
      secLeft: number;
    }> = [];

    const startSourceIdx = Math.max(1, liveActiveIdx + 1 - rtdOffset);
    let lastMw = dailyFlatGrid[startSourceIdx - 1] ?? currentMw;
    for (let sourceIdx = startSourceIdx; sourceIdx < 288; sourceIdx++) {
      const mw = dailyFlatGrid[sourceIdx];
      const delta = Math.round((mw - lastMw) * 10000) / 10000;
      if (Math.abs(delta) > 0.0001) {
        const applyIdx = sourceIdx + rtdOffset;
        const offset = applyIdx - liveActiveIdx;
        if (offset > 0) {
          const changeStartMs = currentIntervalStartMs + offset * 300_000;
          const secLeft = Math.max(0, Math.ceil((changeStartMs - nowMs) / 1000));
          upcomingChanges.push({
            idx: applyIdx,
            offsetFromActive: offset,
            fromMw: lastMw,
            toMw: mw,
            delta,
            action: delta > 0 ? 'increase' : 'decrease',
            range: formatIntervalRange(applyIdx),
            secLeft,
          });
        }
        lastMw = mw;
      }
    }

    const nextChange = upcomingChanges[0] || null;
    const nextChangeProgressPct = nextChange
      ? Math.min(
          100,
          Math.max(
            0,
            (((nextChange.offsetFromActive * 300) - nextChange.secLeft) /
              Math.max(1, nextChange.offsetFromActive * 300)) *
              100
          )
        )
      : 0;

    return {
      currentMw,
      nextChange,
      nextChangeProgressPct,
      upcomingChanges,
    };
  }, [dailyFlatGrid, liveActiveIdx, liveCol, liveHour, liveNow, rtdOffset]);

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
    const clamped = clampMw(rawNum);
    const { minIdx, maxIdx, count } = selectionBounds;
    setCurrentGrid((prev) =>
      prev.map((row, rIdx) =>
        row.map((v, cIdx) => {
          const idx = rIdx * 12 + cIdx;
          return idx >= minIdx && idx <= maxIdx ? clamped : v;
        })
      )
    );
    return { count, clamped };
  };

  const showTemporaryFeedback = (msg: string, ms = 3000) => {
    setPasteFeedback(msg);
    setTimeout(() => setPasteFeedback(''), ms);
  };

  const commitTypingBuffer = () => {
    if (!typingBuffer) return;
    const parsed = parseStrictCellNumber(typingBuffer);
    if (parsed !== null) {
      const { count, clamped } = applyValueToSelection(parsed);
      showTemporaryFeedback(`Applied ${clamped} MW to ${count} cell(s).`, 2500);
    } else {
      showTemporaryFeedback(`Numbers only ranging from 0 to ${CELL_INPUT_MAX_MW}.`, 3000);
    }
    setTypingBuffer('');
  };

  const commitInlineEdit = (rawText: string) => {
    const trimmed = rawText.trim();
    if (!trimmed) return;
    const parsed = parseStrictCellNumber(trimmed);
    if (parsed !== null) {
      applyValueToSelection(parsed);
    } else {
      showTemporaryFeedback(`Numbers only ranging from 0 to ${CELL_INPUT_MAX_MW}.`, 3000);
    }
  };

  const handleCellMouseDown = (h: number, m: number, e: React.MouseEvent) => {
    if (inlineEditing && inlineEditing.h === h && inlineEditing.m === m) {
      return;
    }
    if (inlineEditing) {
      commitInlineEdit(inlineEditing.text);
      setInlineEditing(null);
    }
    if (typingBuffer) {
      commitTypingBuffer();
    }

    if (e.button === 2) {
      // Preserve multi-cell selection if user right-clicks inside the selected range
      const idx = h * 12 + m;
      if (idx < selectionBounds.minIdx || idx > selectionBounds.maxIdx) {
        setSelStart({ h, m });
        setSelEnd({ h, m });
      }
      gridContainerRef.current?.focus({ preventScroll: true });
      return;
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

  const buildSelectedTsv = () => {
    const { minIdx, maxIdx, minH, maxH, count } = selectionBounds;
    const rows: string[] = [];
    for (let h = minH; h <= maxH; h++) {
      const rowVals: string[] = [];
      for (let m = 0; m < 12; m++) {
        const idx = h * 12 + m;
        if (idx >= minIdx && idx <= maxIdx) {
          rowVals.push(formatGridCell(currentGrid[h][m]));
        }
      }
      if (rowVals.length > 0) {
        rows.push(rowVals.join('\t'));
      }
    }
    const startLabel = `Hr ${selectionBounds.minH + 1}:${INTERVAL_HEADERS[selectionBounds.minM]}`;
    const endLabel = `Hr ${selectionBounds.maxH + 1}:${INTERVAL_HEADERS[selectionBounds.maxM]}`;
    const rangeLabel = count === 1 ? startLabel : `${startLabel} – ${endLabel}`;
    return { tsv: rows.join('\n'), count, rangeLabel };
  };

  const writeTextToClipboard = (text: string) => {
    const fallbackExec = () => {
      try {
        const ta = document.createElement('textarea');
        ta.value = text;
        ta.setAttribute('readonly', '');
        ta.style.position = 'fixed';
        ta.style.top = '-9999px';
        ta.style.left = '-9999px';
        ta.style.opacity = '0';
        document.body.appendChild(ta);
        ta.focus();
        ta.select();
        const ok = document.execCommand('copy');
        document.body.removeChild(ta);
        gridContainerRef.current?.focus({ preventScroll: true });
        return ok;
      } catch {
        return false;
      }
    };

    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      void navigator.clipboard.writeText(text).catch(() => {
        fallbackExec();
      });
      return true;
    }
    return fallbackExec();
  };

  const copySelectedCells = () => {
    const { tsv, count, rangeLabel } = buildSelectedTsv();
    if (!tsv) return;
    writeTextToClipboard(tsv);
    setPasteFeedback(`Copied ${count} cell(s) (${rangeLabel})`);
    onLog(`Copied ${count} MW value(s) from Option 4 grid (${rangeLabel})`, 'success');
    setTimeout(() => setPasteFeedback(''), 2500);
  };

  const handleGridKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (inlineEditing) return;

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
      e.preventDefault();
      if (typingBuffer) commitTypingBuffer();
      copySelectedCells();
      return;
    }

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
      scheduleClipboardFallbackPaste();
      return;
    }

    if (e.shiftKey && e.key === 'Insert') {
      scheduleClipboardFallbackPaste();
      return;
    }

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
      const { count } = applyValueToSelection(0);
      onLog(`Cleared ${count} selected cell(s) to 0.0 MW`, 'info');
      return;
    }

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

  const applyPastedMatrix = (
    matrix: string[][],
    startHOverride?: number,
    startMOverride?: number
  ) => {
    if (matrix.length === 0) return;

    const isSingleValue = matrix.length === 1 && matrix[0].length === 1;
    const startH = startHOverride ?? selectionBounds.minH;
    const startM = startMOverride ?? selectionBounds.minM;

    if (isSingleValue) {
      const rawCell = matrix[0][0] ?? '';
      const parsed = parseStrictCellNumber(rawCell);
      if (parsed === null) {
        showTemporaryFeedback(
          `Invalid clipboard value — numbers only ranging from 0 to ${CELL_INPUT_MAX_MW}.`,
          3500
        );
        return;
      }
      if (startHOverride !== undefined && startMOverride !== undefined && selectionBounds.count === 1) {
        setCurrentGrid((prev) => {
          const next = prev.map((r) => [...r]);
          next[startHOverride][startMOverride] = parsed;
          return next;
        });
        showTemporaryFeedback(
          `Pasted ${parsed} MW at Hr ${startHOverride + 1}:${INTERVAL_HEADERS[startMOverride]}`,
          3000
        );
        onLog(`Pasted ${parsed} MW value from Excel into Option 4 grid`, 'success');
      } else {
        const { count } = applyValueToSelection(parsed);
        showTemporaryFeedback(`Pasted ${parsed} MW into ${count} selected cell(s).`, 3000);
        onLog(`Pasted ${parsed} MW into ${count} Option 4 cell(s) from Excel`, 'success');
      }
      return;
    }

    let pastedCount = 0;
    let invalidCount = 0;

    setCurrentGrid((prev) => {
      const next = prev.map((r) => [...r]);
      for (let rOff = 0; rOff < matrix.length; rOff++) {
        const targetH = startH + rOff;
        if (targetH >= 24) break;
        const cols = matrix[rOff];
        for (let cOff = 0; cOff < cols.length; cOff++) {
          const targetM = startM + cOff;
          if (targetM >= 12) break;
          const rawCell = String(cols[cOff] ?? '').trim();
          if (!rawCell) continue;
          const parsed = parseStrictCellNumber(rawCell);
          if (parsed !== null) {
            next[targetH][targetM] = parsed;
            pastedCount++;
          } else {
            invalidCount++;
          }
        }
      }
      return next;
    });

    if (pastedCount > 0) {
      const skipNote =
        invalidCount > 0 ? ` (${invalidCount} skipped: numbers 0–${CELL_INPUT_MAX_MW} only)` : '';
      showTemporaryFeedback(
        `Pasted ${pastedCount} cell(s) starting at Hr ${startH + 1}:${INTERVAL_HEADERS[startM]}${skipNote}`,
        3500
      );
      onLog(`Pasted ${pastedCount} Excel MW value(s) into Option 4 grid${skipNote}`, 'success');
    } else {
      showTemporaryFeedback(
        `No valid numbers (0–${CELL_INPUT_MAX_MW}) found in clipboard${invalidCount > 0 ? ` (${invalidCount} invalid skipped)` : ''}.`,
        3500
      );
    }
  };

  const applyPastedText = (rawText: string) => {
    const rawLines = rawText.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
    while (rawLines.length > 0 && rawLines[rawLines.length - 1] === '') {
      rawLines.pop();
    }
    if (rawLines.length === 0) return;
    applyPastedMatrix(rawLines.map((line) => line.split('\t')));
  };

  const pasteFromSystemClipboard = async (
    startHOverride?: number,
    startMOverride?: number
  ) => {
    let plain = '';
    let html = '';
    try {
      const desktopApi = typeof window !== 'undefined' ? window.desktopAPI : undefined;
      if (desktopApi?.isDesktop && typeof desktopApi.readClipboard === 'function') {
        const res = await desktopApi.readClipboard();
        if (res && res.ok) {
          plain = res.text || '';
          html = res.html || '';
        }
      }
    } catch {
      // fall through to browser Clipboard API
    }

    if (!plain && !html && typeof navigator !== 'undefined' && navigator.clipboard) {
      try {
        if (typeof navigator.clipboard.readText === 'function') {
          plain = await navigator.clipboard.readText();
        }
      } catch {
        showTemporaryFeedback(
          'Clipboard access blocked — click a cell and press Ctrl+V.',
          3500
        );
        return;
      }
    }

    const matrix = extractClipboardMatrixFromStrings(plain, html);
    if (matrix.length === 0) {
      showTemporaryFeedback('Clipboard is empty — copy numbers (0–20) from Excel first.', 3000);
      return;
    }
    setTypingBuffer('');
    setInlineEditing(null);
    applyPastedMatrix(matrix, startHOverride, startMOverride);
    gridContainerRef.current?.focus({ preventScroll: true });
  };

  const scheduleClipboardFallbackPaste = (
    startHOverride?: number,
    startMOverride?: number
  ) => {
    const triggerAt = Date.now();
    window.setTimeout(() => {
      if (lastDomPasteAtRef.current >= triggerAt) return;
      void pasteFromSystemClipboard(startHOverride, startMOverride);
    }, 60);
  };

  const handleGridPaste = (e: React.ClipboardEvent) => {
    if (inlineEditing) return;
    lastDomPasteAtRef.current = Date.now();
    const matrix = extractClipboardMatrix(e.clipboardData);
    if (matrix.length > 0) {
      e.preventDefault();
      e.stopPropagation();
      setTypingBuffer('');
      applyPastedMatrix(matrix);
    } else {
      // DOM paste event fired with empty clipboardData; read directly via Electron/browser clipboard
      e.preventDefault();
      e.stopPropagation();
      void pasteFromSystemClipboard();
    }
  };

  const handleInlineCellPaste = (h: number, m: number, e: React.ClipboardEvent<HTMLInputElement>) => {
    lastDomPasteAtRef.current = Date.now();
    const matrix = extractClipboardMatrix(e.clipboardData);
    e.preventDefault();
    e.stopPropagation();
    setTypingBuffer('');
    setInlineEditing(null);
    if (matrix.length > 0) {
      applyPastedMatrix(matrix, h, m);
      gridContainerRef.current?.focus({ preventScroll: true });
    } else {
      void pasteFromSystemClipboard(h, m);
    }
  };

  const documentPasteHandlerRef = useRef<((e: ClipboardEvent) => void) | null>(null);
  documentPasteHandlerRef.current = (e: ClipboardEvent) => {
    if (e.defaultPrevented || inlineEditing) return;
    if (showFirefoxSetup || showComplianceGraph || showHelpModal || noticeDialog) return;
    const active = document.activeElement as HTMLElement | null;
    if (active) {
      const tag = active.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
        return;
      }
      if (gridContainerRef.current && gridContainerRef.current.contains(active)) {
        // Already handled by handleGridPaste on gridContainerRef
        return;
      }
    }
    lastDomPasteAtRef.current = Date.now();
    const matrix = extractClipboardMatrix(e.clipboardData);
    if (matrix.length > 0) {
      e.preventDefault();
      setTypingBuffer('');
      applyPastedMatrix(matrix);
      gridContainerRef.current?.focus({ preventScroll: true });
    } else {
      e.preventDefault();
      void pasteFromSystemClipboard();
    }
  };

  const documentKeydownPasteRef = useRef<((e: KeyboardEvent) => void) | null>(null);
  documentKeydownPasteRef.current = (e: KeyboardEvent) => {
    if (showFirefoxSetup || showComplianceGraph || showHelpModal || noticeDialog) return;
    const isPasteCombo =
      ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') ||
      (e.shiftKey && e.key === 'Insert');
    if (!isPasteCombo) return;
    const active = document.activeElement as HTMLElement | null;
    if (active) {
      const tag = active.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || active.isContentEditable) {
        return;
      }
      if (gridContainerRef.current && gridContainerRef.current.contains(active)) {
        // Already scheduled by handleGridKeyDown
        return;
      }
    }
    scheduleClipboardFallbackPaste();
  };

  useEffect(() => {
    const pasteListener = (e: ClipboardEvent) => {
      documentPasteHandlerRef.current?.(e);
    };
    const keyListener = (e: KeyboardEvent) => {
      documentKeydownPasteRef.current?.(e);
    };
    document.addEventListener('paste', pasteListener);
    document.addEventListener('keydown', keyListener);
    return () => {
      document.removeEventListener('paste', pasteListener);
      document.removeEventListener('keydown', keyListener);
    };
  }, []);

  const handleGridCopy = (e: React.ClipboardEvent) => {
    if (inlineEditing) return;
    if (typingBuffer) commitTypingBuffer();
    const { tsv, count, rangeLabel } = buildSelectedTsv();
    if (!tsv) return;
    e.preventDefault();
    e.clipboardData.setData('text/plain', tsv);
    setPasteFeedback(`Copied ${count} cell(s) (${rangeLabel})`);
    onLog(`Copied ${count} MW value(s) from Option 4 grid (${rangeLabel})`, 'success');
    setTimeout(() => setPasteFeedback(''), 2500);
  };

  const handleClearGrid = () => {
    setTypingBuffer('');
    setInlineEditing(null);
    setCurrentGrid(createFilledGrid(0));
    setPasteFeedback('Cleared all 288 grid intervals to 0.0 MW.');
    setTimeout(() => setPasteFeedback(''), 2500);
    onLog(`Cleared ${isDaily ? 'Daily' : 'Day Ahead'} Option 4 grid to 0.0 MW`, 'warn');
  };

  const handleResetOption4Defaults = () => {
    const todayIso = getTodayIso();
    const tomorrowIso = getTomorrowIso();
    const defaultGrid = createFilledGrid(MAX_MW);

    setShowToolsMenu(false);
    setTypingBuffer('');
    setInlineEditing(null);
    setSelStart({ h: 0, m: 0 });
    setSelEnd({ h: 0, m: 0 });
    setIsDragging(false);

    // Reset Daily & Day-Ahead Option 4 grids and dates
    setDailyDate(todayIso);
    setDailyGrid(defaultGrid);
    setDapDate(tomorrowIso);
    setDapGrid(createFilledGrid(MAX_MW));
    setActiveTab('daily');

    // Reset RTD Dispatch Timer, Blocks & Real-Time Clock panel defaults (Enabled ON, Exact mode, Sound ON)
    setRtdTimerEnabled(true);
    setBlocksPanelEnabled(true);
    setClockPanelEnabled(true);
    setMpiKeepAliveEnabled(false);
    sessionMpiKeepAliveEnabled = false;
    setRtdMode('exact');
    setRtdSoundEnabled(true);
    rtdSoundEnabledRef.current = true;
    setRtdWarning(null);

    // Reset Compliance Graph defaults (Auto Fit OFF, Range All, Auto Refresh ON, Live mode)
    setComplianceAutoFit(false);
    setComplianceRange('all');
    setComplianceAutoRefresh(true);
    setComplianceFilterMode('live');
    setComplianceTargetDate(getLocalTodayIso());
    setComplianceTargetTime(getLiveMarketEndTimeStr());
    setHoveredComplianceIdx(null);
    setShowComplianceGraph(false);

    // Reset expand-mode custom panel sizes
    setPanelSizes({});
    panelSizesRef.current = {};

    // Persist Option 4 defaults immediately (leaves all other options & app settings untouched)
    try {
      localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ date: todayIso, grid: defaultGrid }));
      localStorage.setItem(DAP_STORAGE_KEY, JSON.stringify({ date: tomorrowIso, grid: createFilledGrid(MAX_MW) }));
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, 'daily');
      localStorage.setItem(RTD_TIMER_ENABLED_STORAGE_KEY, 'on');
      localStorage.setItem(BLOCKS_PANEL_ENABLED_STORAGE_KEY, 'on');
      localStorage.setItem(CLOCK_PANEL_ENABLED_STORAGE_KEY, 'on');
      localStorage.setItem(RTD_MODE_STORAGE_KEY, 'exact');
      localStorage.setItem(RTD_SOUND_STORAGE_KEY, 'on');
      localStorage.setItem(COMPLIANCE_AUTOFIT_STORAGE_KEY, 'off');
      localStorage.setItem(COMPLIANCE_RANGE_STORAGE_KEY, 'all');
      localStorage.setItem(COMPLIANCE_AUTOREFRESH_STORAGE_KEY, 'on');
      localStorage.setItem(COMPLIANCE_FILTER_MODE_STORAGE_KEY, 'live');
      localStorage.removeItem(PANEL_SIZES_STORAGE_KEY);
    } catch {
      // ignore storage errors
    }

    onLog('Reset Option 4 (Nomination Updater) settings and grids to default.', 'info');
    setNoticeDialog({
      title: 'Option 4 Reset to Default',
      message:
        'All Nomination Updater settings and grids have been reset to default (19.7 MW grids, Schedule Blocks ON, Clock ON, RTD Timer ON · Exact · Sound ON, Compliance Graph Auto Fit OFF). Other app modules and settings were not changed.',
      variant: 'success',
    });
  };

  const runMacroExportAndSave = async (): Promise<{
    savedPath?: string;
    fileName: string;
    xmlText: string;
    macroMessage: string;
  } | null> => {
    if (!window.desktopAPI?.opt4ExportXml) {
      setNoticeDialog({
        title: 'Windows Desktop App Required',
        message:
          'Export XML runs the embedded Excel macro (Option4TemplateRaw) from your Windows PC. Open this feature in the Windows Desktop (.exe) app to export the exact NMMS XML.',
        variant: 'info',
      });
      return null;
    }

    setBusyState({
      title: 'Exporting NMMS XML',
      stage: 'Running your embedded Excel macro on Sheet1 & Nom Forecast...',
    });

    let exportMacroRes: Awaited<ReturnType<NonNullable<NonNullable<Window['desktopAPI']>['opt4ExportXml']>>>;
    try {
      exportMacroRes = await window.desktopAPI.opt4ExportXml({
        targetDate: currentDate,
        grid: currentGrid,
      });
    } finally {
      setBusyState(null);
    }

    if (!exportMacroRes?.ok || !exportMacroRes.base64 || !exportMacroRes.fileName) {
      const title = exportMacroRes?.title || 'XML Export Failed';
      const message =
        exportMacroRes?.message || 'Unable to generate XML from the Excel template macro.';
      setNoticeDialog({ title, message, variant: 'error' });
      onLog(`Option 4 XML export failed: ${message}`, 'error');
      void refreshDesktopStatus();
      return null;
    }

    const blob = base64ToBlob(exportMacroRes.base64, 'application/xml');
    const saveRes = await exportFilesToOutputFolder({
      files: [{ fileName: exportMacroRes.fileName, blob }],
      subfolderSegments: ['Generated XML'],
      configuredPath: outputDirectory,
    });

    if (saveRes.cancelled) {
      onLog(
        `Save cancelled for '${exportMacroRes.fileName}' — existing file kept unchanged`,
        'warn'
      );
      return null;
    }

    const finalFileName = saveRes.savedFileNames[0] || exportMacroRes.fileName;
    const savedPath = saveRes.savedPaths?.[0];

    onRecordGenerated({
      id: `${Date.now()}_${finalFileName}`,
      module: 'Nomination',
      fileName: finalFileName,
      fileType: 'xml',
      timestamp: new Date().toISOString(),
      sizeLabel: formatBytesLabel(exportMacroRes.base64),
      dataBase64: exportMacroRes.base64,
    });

    setPasteFeedback(`Exported to Generated XML\\${finalFileName}`);
    setTimeout(() => setPasteFeedback(''), 3500);
    onLog(
      `Exported NMMS XML '${finalFileName}'${saveRes.savedToFolder ? ` to '${saveRes.folderDisplay}'` : ''}`,
      'success'
    );
    void refreshDesktopStatus();

    return {
      savedPath,
      fileName: finalFileName,
      xmlText: exportMacroRes.xmlText || '',
      macroMessage: exportMacroRes.message || '',
    };
  };

  const handleTakeScreenshot = async () => {
    if (screenshotBusy) return;
    setScreenshotBusy(true);
    const now = new Date();
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const forecastDateObj = /^\d{4}-\d{2}-\d{2}$/.test(currentDate)
      ? parseLocalIsoDate(currentDate)
      : now;
    const dateFolder = formatMmDdYyyyCompact(forecastDateObj);
    const subfolder = isDaily ? 'CHANGE NOMINATION' : 'DAYAHEAD NOMINATION';
    const fileName = isDaily ? `${hh}.${mm}.png` : 'DAYAHEAD NOMINATION.png';
    const subfolderSegments = ['SCREENSHOT', subfolder, dateFolder];

    try {
      // 1. Check live Firefox Bridge & MPI tab status
      let latestBridge = bridgeStatus;
      try {
        const statusRes = await fetch(
          `/api/mpi-bridge/status?browser=${encodeURIComponent(selectedBrowserRef.current)}`,
          { cache: 'no-store' }
        );
        if (statusRes.ok) {
          const statusData = await statusRes.json();
          if (statusData?.ok) {
            latestBridge = {
              connected: Boolean(statusData.connected),
              mpiTabOpen: Boolean(statusData.mpiTabOpen),
              tabTitle: typeof statusData.tabTitle === 'string' ? statusData.tabTitle : '',
              extensionVersion:
                typeof statusData.extensionVersion === 'string' ? statusData.extensionVersion : '',
              connectedBrowser:
                statusData.connectedBrowser === 'chrome' ||
                statusData.connectedBrowser === 'edge' ||
                statusData.connectedBrowser === 'firefox'
                  ? statusData.connectedBrowser
                  : '',
              bridgePort: Number(statusData.bridgePort) || 47821,
              lastKeepAlive: statusData.lastKeepAlive || null,
            };
            setBridgeStatus(latestBridge);
          }
        }
      } catch {
        // use cached status
      }

      if (!latestBridge.connected) {
        setShowFirefoxSetup(true);
        throw new Error(
          `${selectedBrowserLabel} MPI Bridge is not connected. Open "${selectedBrowserLabel} Setup" to install v${LATEST_FIREFOX_EXT_VERSION_STR} first.`
        );
      }

      if (!isExtVersionAtLeast(latestBridge.extensionVersion || '', LATEST_FIREFOX_EXT_VERSION)) {
        setShowFirefoxSetup(true);
        throw new Error(
          `${selectedBrowserLabel} Bridge v${LATEST_FIREFOX_EXT_VERSION_STR} is required to prepare MPI Bid/Offer → Date → Nominations automatically. Click "Update ${selectedBrowserLabel} Extension to v${LATEST_FIREFOX_EXT_VERSION_STR}" in ${selectedBrowserLabel} Setup.`
        );
      }

      if (!latestBridge.mpiTabOpen) {
        throw new Error(`No open "- MPI -" tab found in ${selectedBrowserLabel}. Please log in to MPI in ${selectedBrowserLabel} first.`);
      }

      // 2. Ask Firefox Bridge to focus MPI window, click Bid/Offer tab, select currentDate, and click Nominations tab below dates
      const enqRes = await fetch('/api/mpi-bridge/scrape-enqueue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'prepare_nomination_view',
          targetDate: currentDate,
        }),
      });
      const enqData = await enqRes.json();
      if (!enqRes.ok || !enqData?.ok || !enqData.jobId) {
        throw new Error(enqData?.message || `Could not queue MPI navigation in ${selectedBrowserLabel}.`);
      }

      let prepResult: {
        ok: boolean;
        loginRequired?: boolean;
        message?: string;
        appliedDate?: string;
        actualDate?: string;
        dateMatched?: boolean;
        nominationFound?: boolean;
        nominationSelected?: boolean;
        errorCode?: string;
        windowBounds?: { left: number; top: number; width: number; height: number };
      } | null = null;

      const deadline = Date.now() + 38000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 300));
        try {
          const pollRes = await fetch(
            `/api/mpi-bridge/scrape-result/${encodeURIComponent(enqData.jobId)}`,
            { cache: 'no-store' }
          );
          if (!pollRes.ok) continue;
          const pollData = await pollRes.json();
          if (pollData?.pending === false && pollData.result) {
            prepResult = pollData.result;
            break;
          }
        } catch {
          // retry poll
        }
      }

      if (!prepResult) {
        throw new Error(
          `Timed out waiting for ${selectedBrowserLabel} to open Bid/Offer → Nominations (make sure v${LATEST_FIREFOX_EXT_VERSION_STR} is reloaded).`
        );
      }
      if (!prepResult.ok) {
        throw new Error(prepResult.message || `Could not prepare MPI Bid/Offer view in ${selectedBrowserLabel}.`);
      }
      if (prepResult.loginRequired) {
        throw new Error(`MPI login session is required in ${selectedBrowserLabel}. Please log in to MPI first, then click Screenshot again.`);
      }
      if (prepResult.dateMatched !== true) {
        throw new Error(
          prepResult.message ||
            `Screenshot cancelled: MPI date did not match ${currentDate}${
              prepResult.actualDate ? ` (currently showing "${prepResult.actualDate}")` : ''
            }. Please verify the date in ${selectedBrowserLabel} and try again.`
        );
      }
      if (!prepResult.nominationFound) {
        throw new Error(
          prepResult.message ||
            `Screenshot cancelled: Could not open the Nominations tab on MPI Bid/Offer for ${currentDate}. Please open it in ${selectedBrowserLabel} and try again.`
        );
      }

      // Give browser a moment to finish repainting the Nominations view before grabbing pixels
      await new Promise((r) => setTimeout(r, 350));

      const bounds = prepResult.windowBounds;
      const capturePoint =
        bounds && Number.isFinite(bounds.left) && Number.isFinite(bounds.top) && bounds.width > 0 && bounds.height > 0
          ? {
              x: Math.round(bounds.left + bounds.width / 2),
              y: Math.round(bounds.top + bounds.height / 2),
            }
          : undefined;

      const desktopApi = typeof window !== 'undefined' ? window.desktopAPI : undefined;
      if (desktopApi?.isDesktop && desktopApi.captureScreen && desktopApi.saveFilesToFolder) {
        const cap = await desktopApi.captureScreen({
          ...(capturePoint ? { point: capturePoint } : {}),
          ensureMpiAndClockVisible: true,
          preferredBrowser: selectedBrowser,
        });
        if (!cap?.ok || !cap.base64) {
          throw new Error(cap?.error || `Could not capture ${selectedBrowserLabel} screen.`);
        }
        let baseDir = (outputDirectory || '').trim();
        if ((!baseDir || baseDir === 'Desktop\\GENERATED FILES') && desktopApi.getDefaultOutputFolder) {
          baseDir = await desktopApi.getDefaultOutputFolder();
        }
        const saveRes = await desktopApi.saveFilesToFolder({
          baseDir,
          subfolderSegments,
          files: [{ fileName, base64: cap.base64 }],
          renameDuplicates: true,
        });
        if (!saveRes?.ok) {
          throw new Error(saveRes?.error || 'Could not save screenshot.');
        }
        const finalFileName =
          saveRes.savedFileNames?.[0] ||
          (saveRes.savedPaths?.[0] ? saveRes.savedPaths[0].split(/[\\/]/).pop() : fileName) ||
          fileName;
        const savedPath = saveRes.savedPaths?.[0] || `${saveRes.savedDir || baseDir}\\${finalFileName}`;
        const tabKey = isDaily ? 'daily' : 'dayAhead';
        const timeStr = `${hh}:${mm}`;
        setScreenshotDoneByTab((prev) => ({
          ...prev,
          [tabKey]: { fileName: finalFileName, savedPath, timeStr },
        }));
        setPasteFeedback(`Screenshot done (${timeStr}): ${savedPath}`);
        setTimeout(() => setPasteFeedback(''), 5000);
        setNoticeDialog({
          title: 'Screenshot Complete',
          message: `Screenshot saved successfully.${
            finalFileName !== fileName ? ' (Renamed because file already existed)' : ''
          }\n\nMode: ${isDaily ? 'Daily Nomination' : 'Day Ahead Nomination'}\nForecast Date: ${currentDate}\nMPI Row Matched: ${prepResult.appliedDate || prepResult.actualDate || 'unknown'}\nFile: ${finalFileName}\nFolder: ${saveRes.savedDir || `SCREENSHOT\\${subfolder}\\${dateFolder}`}`,
          variant: 'success',
          folderPath: saveRes.savedDir || undefined,
        });
        onLog(`Saved MPI Bid/Offer screenshot (${currentDate}): ${savedPath}`, 'success');
        return;
      }

      // Web fallback: capture screen frame via getDisplayMedia and save/download
      if (!navigator.mediaDevices || typeof navigator.mediaDevices.getDisplayMedia !== 'function') {
        throw new Error('Screen capture is not supported in this browser.');
      }
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: false,
      });
      try {
        const video = document.createElement('video');
        video.srcObject = stream;
        video.muted = true;
        await video.play();
        await new Promise((r) => setTimeout(r, 120));
        const canvas = document.createElement('canvas');
        canvas.width = video.videoWidth || window.innerWidth;
        canvas.height = video.videoHeight || window.innerHeight;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('Could not prepare image canvas.');
        ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise<Blob | null>((resolve) =>
          canvas.toBlob((b) => resolve(b), 'image/png')
        );
        if (!blob) throw new Error('Failed to encode screenshot PNG.');

        const saveRes = await exportFilesToOutputFolder({
          files: [{ fileName, blob }],
          subfolderSegments,
          configuredPath: outputDirectory,
          downloadFallback: true,
          renameFileIfDuplicate: true,
        });
        if (!saveRes.cancelled) {
          const finalFileName = saveRes.savedFileNames?.[0] || fileName;
          const msg = saveRes.savedToFolder
            ? `Screenshot saved: SCREENSHOT/${subfolder}/${dateFolder}/${finalFileName}`
            : `Screenshot downloaded: ${finalFileName}`;
          const tabKey = isDaily ? 'daily' : 'dayAhead';
          const timeStr = `${hh}:${mm}`;
          setScreenshotDoneByTab((prev) => ({
            ...prev,
            [tabKey]: {
              fileName: finalFileName,
              savedPath: `SCREENSHOT/${subfolder}/${dateFolder}/${finalFileName}`,
              timeStr,
            },
          }));
          setPasteFeedback(msg);
          setTimeout(() => setPasteFeedback(''), 5000);
          setNoticeDialog({
            title: 'Screenshot Complete',
            message: `${msg}${
              finalFileName !== fileName ? ' (Renamed because file already existed)' : ''
            }\nMode: ${isDaily ? 'Daily Nomination' : 'Day Ahead Nomination'}\nForecast Date: ${currentDate}`,
            variant: 'success',
          });
          onLog(msg, 'success');
        }
      } finally {
        stream.getTracks().forEach((t) => t.stop());
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      const isUserDisplayCancel =
        (err instanceof DOMException && (err.name === 'AbortError' || err.name === 'NotAllowedError')) ||
        /\bpermission denied\b|\bnotallowederror\b|\babort(?:ed)?\b|\buser\s+cancel/i.test(msg);
      if (!isUserDisplayCancel) {
        onLog(`Screenshot failed: ${msg}`, 'error');
        setNoticeDialog({
          title: 'Screenshot Failed',
          message: msg,
          variant: 'error',
        });
      }
    } finally {
      setScreenshotBusy(false);
    }
  };

  const handleExportXml = async () => {
    const res = await runMacroExportAndSave();
    if (!res) return;
    setNoticeDialog({
      title: 'XML Export Complete',
      message:
        res.macroMessage ||
        `XML exported successfully!\nFolder: Generated XML\nFile: ${res.fileName}`,
      variant: 'success',
    });
  };

  const handleCalibrate = async () => {
    if (!isDesktop || !window.desktopAPI?.opt4Calibrate) {
      setNoticeDialog({
        title: 'Windows Desktop App Required',
        message:
          `1-Click ${selectedBrowserLabel} calibration looks for your open Working - MPI - window and only runs inside the Windows Desktop (.exe) app.`,
        variant: 'info',
      });
      return;
    }

    setBusyState({
      title: 'Silent 1-Click Calibration',
      stage: `Check the Windows prompt, then click once on the Upload Bid icon in ${selectedBrowserLabel}.`,
    });

    let res: Awaited<ReturnType<NonNullable<NonNullable<Window['desktopAPI']>['opt4Calibrate']>>>;
    try {
      res = await window.desktopAPI.opt4Calibrate();
    } finally {
      setBusyState(null);
    }

    if (res?.cancelled) {
      setPasteFeedback('Calibration canceled.');
      setTimeout(() => setPasteFeedback(''), 2500);
      return;
    }

    if (!res?.ok || !res.calibration) {
      setNoticeDialog({
        title: res?.title || 'Calibration Failed',
        message: res?.message || `Unable to save ${selectedBrowserLabel} button calibration.`,
        variant: res?.code === 'FIREFOX_NOT_OPEN' ? 'error' : 'warn',
      });
      if (res?.message) onLog(res.message, 'warn');
      return;
    }

    setCalibration(res.calibration);
    setPasteFeedback('Silent 1-click calibration saved! Ready to upload.');
    setTimeout(() => setPasteFeedback(''), 3500);
    onLog(
      `Saved Option 4 1-click calibration (+${res.calibration.IconOffX}, +${res.calibration.IconOffY})`,
      'success'
    );
  };

  const handleFetchCompliance = async (options?: {
    loadIfNeeded?: boolean;
    refreshCompliance?: boolean;
    silent?: boolean;
    targetDate?: string;
    targetTime?: string;
    forceLive?: boolean;
  }) => {
    if (complianceLoadingRef.current) return;
    complianceLoadingRef.current = true;
    if (!options?.silent) {
      setShowComplianceGraph(true);
    }
    setComplianceError('');
    setComplianceLoading(true);
    setComplianceCountdownSec(60);

    const isLiveRequest =
      Boolean(options?.forceLive) ||
      (options?.targetDate === undefined &&
        options?.targetTime === undefined &&
        complianceFilterMode === 'live');
    const effTargetDate = isLiveRequest
      ? ''
      : (options?.targetDate ?? complianceTargetDate).trim();
    const effTargetTime = isLiveRequest
      ? ''
      : (options?.targetTime ?? complianceTargetTime).trim();

    try {
      let latestConnected = bridgeStatus.connected;
      let latestExtVer = bridgeStatus.extensionVersion;
      try {
        const statusRes = await fetch(
          `/api/mpi-bridge/status?browser=${encodeURIComponent(selectedBrowserRef.current)}`,
          { cache: 'no-store' }
        );
        if (statusRes.ok) {
          const statusData = await statusRes.json();
          if (statusData?.ok) {
            latestConnected = Boolean(statusData.connected);
            latestExtVer =
              typeof statusData.extensionVersion === 'string' ? statusData.extensionVersion : '';
            setBridgeStatus({
              connected: Boolean(statusData.connected),
              mpiTabOpen: Boolean(statusData.mpiTabOpen),
              tabTitle: typeof statusData.tabTitle === 'string' ? statusData.tabTitle : '',
              extensionVersion: latestExtVer,
              connectedBrowser:
                statusData.connectedBrowser === 'chrome' ||
                statusData.connectedBrowser === 'edge' ||
                statusData.connectedBrowser === 'firefox'
                  ? statusData.connectedBrowser
                  : '',
              bridgePort: Number(statusData.bridgePort) || 47821,
              lastKeepAlive: statusData.lastKeepAlive || null,
            });
          }
        }
      } catch {
        // use cached status
      }

      if (!latestConnected) {
        setComplianceError(
          `${selectedBrowserLabel} MPI Bridge extension is not connected. Open "${selectedBrowserLabel} Setup" to load or reload v${LATEST_FIREFOX_EXT_VERSION_STR} in ${selectedBrowserLabel}.`
        );
        return;
      }

      const enqRes = await fetch('/api/mpi-bridge/scrape-enqueue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          mode: 'compliance',
          loadIfNeeded: false,
          refreshCompliance: options?.refreshCompliance ?? true,
          switchToCompliance: !options?.silent,
          allowFrameRetry: false,
          ...(effTargetDate ? { targetDate: effTargetDate } : {}),
          ...(effTargetTime ? { targetTime: effTargetTime } : {}),
        }),
      });
      const enqData = await enqRes.json();
      if (!enqRes.ok || !enqData?.ok || !enqData.jobId) {
        setComplianceError(enqData?.message || 'Unable to start Compliance scan.');
        return;
      }

      const deadline = Date.now() + 26000;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 350));
        try {
          const pollRes = await fetch(
            `/api/mpi-bridge/scrape-result/${encodeURIComponent(enqData.jobId)}`,
            { cache: 'no-store' }
          );
          if (!pollRes.ok) continue;
          const pollData = await pollRes.json();
          if (pollData?.pending === false && pollData.result) {
            const result = pollData.result as ComplianceScrapePayload;
            if (!result.ok) {
              setComplianceError(result.message || `No open MPI URL tabs found in ${selectedBrowserLabel}.`);
              return;
            }
            setComplianceData(result);
            if (isLiveRequest) {
              setComplianceTargetDate(getLocalTodayIso());
              setComplianceTargetTime(getLiveMarketEndTimeStr());
            }
            if (result.loginRequired) {
              setComplianceError(
                `MPI login session is not ready yet. Finish logging in to the MPI tab in ${selectedBrowserLabel}, wait for it to finish loading, then click Refresh.`
              );
              return;
            }
            if ((result.compliancePoints?.length || 0) === 0) {
              const dbg = result.switchDebug;
              const outdatedNote =
                latestExtVer && latestExtVer !== LATEST_FIREFOX_EXT_VERSION_STR
                  ? ` (${selectedBrowserLabel} is still running v${latestExtVer} — update via ${selectedBrowserLabel} Setup and refresh your MPI tab)`
                  : '';
              const diagNote = dbg
                ? ` [${dbg.foundComplianceTab ? `found ${dbg.compTabTag || 'tab'}${dbg.compTabId ? `#${dbg.compTabId}` : ''}, last=${dbg.lastAction}` : 'Compliance tab element not found'}]`
                : '';
              setComplianceError(
                result.isComplianceSelected
                  ? 'No Compliance rows found yet for that date/time inside your open MPI tab.'
                  : `Could not switch to the Compliance tab automatically${outdatedNote}.${diagNote}`
              );
            } else if (!options?.silent) {
              onLog(
                `Loaded ${result.compliancePoints.length} Compliance interval(s) from MPI${
                  effTargetDate || effTargetTime
                    ? ` (${[effTargetDate, effTargetTime].filter(Boolean).join(' ')})`
                    : ''
                }${result.method === 'switched_to_compliance' ? ' (switched to Compliance tab)' : ''}`,
                'success'
              );
            }
            return;
          }
        } catch {
          // retry poll
        }
      }

      setComplianceError(
        `Timed out waiting for ${selectedBrowserLabel} extension (make sure you reloaded v${LATEST_FIREFOX_EXT_VERSION_STR} in ${selectedBrowserLabel}).`
      );
    } catch (err) {
      setComplianceError(err instanceof Error ? err.message : 'Failed to read Compliance tab.');
    } finally {
      complianceLoadingRef.current = false;
      setComplianceLoading(false);
    }
  };

  // Every-minute (60s) real-time auto-update ticker while Compliance Graph modal is open
  useEffect(() => {
    if (!showComplianceGraph || !complianceAutoRefresh) return;
    setComplianceCountdownSec(60);
    const timer = window.setInterval(() => {
      setComplianceCountdownSec((prev) => {
        if (prev <= 1) {
          if (!uploadingRef.current) {
            void handleFetchCompliance({
              loadIfNeeded: true,
              refreshCompliance: true,
              silent: true,
            });
          }
          return 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showComplianceGraph, complianceAutoRefresh]);

  const handleUploadFile = async () => {
    if (uploadingRef.current) return;
    uploadingRef.current = true;
    try {
      // 1. Check live Firefox Companion Extension status
      let latestBridge = bridgeStatus;
      try {
        const statusRes = await fetch(
          `/api/mpi-bridge/status?browser=${encodeURIComponent(selectedBrowserRef.current)}`,
          { cache: 'no-store' }
        );
        if (statusRes.ok) {
          const statusData = await statusRes.json();
          if (statusData?.ok) {
            latestBridge = {
              connected: Boolean(statusData.connected),
              mpiTabOpen: Boolean(statusData.mpiTabOpen),
              tabTitle: typeof statusData.tabTitle === 'string' ? statusData.tabTitle : '',
              extensionVersion:
                typeof statusData.extensionVersion === 'string' ? statusData.extensionVersion : '',
              connectedBrowser:
                statusData.connectedBrowser === 'chrome' ||
                statusData.connectedBrowser === 'edge' ||
                statusData.connectedBrowser === 'firefox'
                  ? statusData.connectedBrowser
                  : '',
              bridgePort: Number(statusData.bridgePort) || 47821,
              lastKeepAlive: statusData.lastKeepAlive || null,
            };
            setBridgeStatus(latestBridge);
          }
        }
      } catch {
        // keep last known status
      }

      if (!latestBridge.connected) {
        setShowFirefoxSetup(true);
        onLog(`${selectedBrowserLabel} MPI Bridge extension is not connected yet — opened ${selectedBrowserLabel} Setup.`, 'warn');
        return;
      }

      if (!latestBridge.mpiTabOpen) {
        setNoticeDialog({
          title: 'MPI Window Not Found',
          message:
            `No open ${selectedBrowserLabel} window with - MPI - in the title was found. Please open it in ${selectedBrowserLabel} first.`,
          variant: 'error',
        });
        onLog(`No open - MPI - window found in ${selectedBrowserLabel}.`, 'warn');
        return;
      }

      if (!isDesktop || !window.desktopAPI?.opt4ExportXml) {
        setNoticeDialog({
          title: 'Windows Desktop App Required',
          message:
            `${selectedBrowserLabel} Bridge is connected and ready, but exporting the real NMMS XML runs your embedded Excel macro (Option4TemplateRaw) inside the Windows Desktop (.exe) app.`,
          variant: 'info',
        });
        return;
      }

      const exported = await runMacroExportAndSave();
      if (!exported) return;

      if (!exported.xmlText.trim()) {
        setNoticeDialog({
          title: 'Empty XML Export',
          message: 'The Excel macro completed, but the exported XML file was empty.',
          variant: 'error',
        });
        return;
      }

      setBusyState({
        title: `Attaching XML in ${selectedBrowserLabel}`,
        stage: `Sending ${exported.fileName} to Bid/Offer in ${selectedBrowserLabel} (safe to move or click your mouse)...`,
      });

      const enqRes = await fetch('/api/mpi-bridge/enqueue', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          fileName: exported.fileName,
          xmlText: exported.xmlText,
          targetDate: currentDate,
        }),
      });
      const enqData = await enqRes.json();
      if (!enqRes.ok || !enqData?.ok || !enqData.jobId) {
        setBusyState(null);
        setNoticeDialog({
          title: enqData?.title || 'Could Not Send XML',
          message: enqData?.message || `Failed to queue XML for ${selectedBrowserLabel} attachment.`,
          variant: 'error',
        });
        if (enqData?.message) onLog(enqData.message, 'error');
        return;
      }

      const deadline = Date.now() + 40000;
      let finalResult: { ok: boolean; code?: string; message?: string } | null = null;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 300));
        try {
          const pollRes = await fetch(`/api/mpi-bridge/result/${encodeURIComponent(enqData.jobId)}`, {
            cache: 'no-store',
          });
          if (!pollRes.ok) continue;
          const pollData = await pollRes.json();
          if (pollData?.ok && pollData.pending === false && pollData.result) {
            finalResult = pollData.result;
            break;
          }
        } catch {
          // retry transient local bridge polling hiccup
        }
      }

      setBusyState(null);
      if (!finalResult) {
        setNoticeDialog({
          title: `${selectedBrowserLabel} Extension Timed Out`,
          message:
            `Did not receive a reply from ${selectedBrowserLabel}. Make sure the - MPI - tab is open and refreshed after loading the extension.`,
          variant: 'warn',
        });
        return;
      }

      if (!finalResult.ok) {
        setNoticeDialog({
          title:
            finalResult.code === 'MPI_NOT_OPEN'
              ? 'MPI Window Not Found'
              : 'Could Not Attach XML',
          message: finalResult.message || 'Unable to attach XML inside your - MPI - window.',
          variant: 'error',
        });
        if (finalResult.message) onLog(finalResult.message, 'error');
        return;
      }

      const successMsg =
        finalResult.message ||
        `Attached ${exported.fileName} in ${selectedBrowserLabel}! Stopped safely before Submit.`;
      setPasteFeedback(successMsg);
      setTimeout(() => setPasteFeedback(''), 5000);
      setNoticeDialog({
        title: 'Ready for Final Review',
        message: successMsg,
        variant: 'success',
      });
      onLog(successMsg, 'success');
    } catch (err) {
      setBusyState(null);
      const msg = err instanceof Error ? err.message : String(err);
      setNoticeDialog({
        title: 'Bridge Connection Error',
        message: msg,
        variant: 'error',
      });
      onLog(`${selectedBrowserLabel} bridge error: ${msg}`, 'error');
    } finally {
      uploadingRef.current = false;
    }
  };

  const gridAccent = isDaily ? '#059669' : '#2563EB';
  const gridTint = isDaily ? 'rgba(5, 150, 105, 0.16)' : 'rgba(37, 99, 235, 0.16)';
  const selectedTint = isDaily ? 'rgba(16, 185, 129, 0.38)' : 'rgba(59, 130, 246, 0.38)';

  const borderColor = optStyle.isHighContrast ? 'var(--theme-text)' : 'var(--theme-border)';
  const cardBg = optStyle.isGlass
    ? 'color-mix(in srgb, var(--theme-card) 82%, transparent)'
    : 'var(--theme-card)';
  const panelBg = optStyle.isGlass
    ? 'color-mix(in srgb, var(--theme-panel) 78%, transparent)'
    : 'var(--theme-panel)';

  const asideMeta = (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 font-mono-tabular">
      <span style={{ color: 'var(--theme-glow)' }}>{isDaily ? 'Daily' : 'Day-Ahead'}</span>
      <span>{blocks.length} blocks</span>
      <span>{liveTimeStr}</span>
    </div>
  );

  const isHorizontalTelemetry = optStyle.isExecutive || optStyle.isConsole;
  const isTelemetryLeft = optStyle.isAsymmetric || optStyle.isHighContrast;
  const cardFrameClass = optStyle.isGlass
    ? 'rounded-3xl border shadow-lg backdrop-blur-md'
    : optStyle.isSharp
      ? 'rounded-sm border-2'
      : optStyle.isHighContrast
        ? 'rounded-lg border-2'
        : optStyle.isCompact
          ? 'rounded-md border border-b-2 shadow-xs'
          : optStyle.isAsymmetric
            ? 'rounded-xl border border-b-[3px] shadow-md'
            : optStyle.isExecutive
              ? 'rounded-lg border'
              : 'rounded-2xl border shadow-md';

  const tabCornerClass = optStyle.isSharp
    ? 'rounded-none'
    : optStyle.isHighContrast
      ? 'rounded-t-md'
      : optStyle.isCompact
        ? 'rounded-t-md'
        : 'rounded-t-xl';

  const controlBodyCorner = optStyle.isSharp
    ? 'rounded-none'
    : optStyle.isGlass
      ? 'rounded-3xl backdrop-blur-md'
      : optStyle.isHighContrast
        ? 'rounded-lg'
        : 'rounded-2xl';

  const customGridWidth = isMaximized ? panelSizes.gridWidth : undefined;
  const customBlocksHeight = isMaximized && isHorizontalTelemetry ? panelSizes.blocksHeight : undefined;
  const customClockHeight = isMaximized && isHorizontalTelemetry ? panelSizes.clockHeight : undefined;
  const customRtdHeight = isMaximized && isHorizontalTelemetry ? panelSizes.rtdHeight : undefined;

  const showBlocksCard = blocksPanelEnabled;
  const showClockCard = clockPanelEnabled;
  const showRtdCard = isDaily && rtdTimerEnabled;
  type HorizontalCardId = 'blocks' | 'clock' | 'rtd';
  const visibleHorizontalCardIds: HorizontalCardId[] = [
    ...(showBlocksCard ? (['blocks'] as const) : []),
    ...(showClockCard ? (['clock'] as const) : []),
    ...(showRtdCard ? (['rtd'] as const) : []),
  ];

  // Exact vertical budget locked to at most the bottom of the Cell grid for side-by-side layouts
  const stackGapTotal = Math.max(0, visibleHorizontalCardIds.length - 1) * STACK_GAP_PX;
  const stackBottomHandlePx = isMaximized && !isHorizontalTelemetry ? STACK_BOTTOM_HANDLE_PX : 0;
  const cardMinHMap: Record<HorizontalCardId, number> = {
    blocks: BLOCKS_MIN_H,
    clock: CLOCK_MIN_H,
    rtd: RTD_MIN_H,
  };
  const stackMinPanelsTotal = visibleHorizontalCardIds.reduce((sum, cid) => sum + cardMinHMap[cid], 0);
  const maxStackBudgetPx = Math.max(110, gridHeightPx - stackBottomHandlePx - stackGapTotal);

  const getStackFlexPct = (id: HorizontalCardId): number => {
    if (visibleHorizontalCardIds.length <= 1) return 100;
    if (visibleHorizontalCardIds.length === 2) {
      if (showBlocksCard && showClockCard) {
        const b = panelSizes.vBlocksClockPct ?? 55;
        return id === 'blocks' ? b : 100 - b;
      }
      if (showBlocksCard && showRtdCard) {
        const b = panelSizes.vBlocksPct ?? 34;
        const r = panelSizes.vRtdPct ?? 35;
        const total = b + r || 100;
        return Math.round(((id === 'blocks' ? b : r) / total) * 1000) / 10;
      }
      // Clock + RTD
      const c = panelSizes.vClockPct ?? 42;
      return id === 'clock' ? c : 100 - c;
    }
    const raw: Record<HorizontalCardId, number> = {
      blocks: panelSizes.vBlocksPct ?? 34,
      clock: panelSizes.vClockPct ?? 31,
      rtd: panelSizes.vRtdPct ?? 35,
    };
    const total = raw.blocks + raw.clock + raw.rtd || 100;
    return Math.round((raw[id] / total) * 1000) / 10;
  };

  // Compute full-height heights for panels above the last one so dragging the bottom handle
  // ONLY resizes the last visible panel instead of compressing/stretching all panels in the stack.
  const fullStackHeights: Record<HorizontalCardId, number> = {
    blocks: 0,
    clock: 0,
    rtd: 0,
  };
  let aboveLastSumPx = 0;
  const lastStackCardId =
    visibleHorizontalCardIds.length > 0
      ? visibleHorizontalCardIds[visibleHorizontalCardIds.length - 1]
      : null;

  if (!isHorizontalTelemetry && visibleHorizontalCardIds.length > 0) {
    const count = visibleHorizontalCardIds.length;
    if (count === 1) {
      fullStackHeights[visibleHorizontalCardIds[0]] = maxStackBudgetPx;
    } else {
      const weights = visibleHorizontalCardIds.map((cid) => getStackFlexPct(cid));
      const weightSum = weights.reduce((a, b) => a + b, 0) || 100;
      let assigned = 0;
      visibleHorizontalCardIds.forEach((cid, i) => {
        if (i === count - 1) {
          fullStackHeights[cid] = Math.max(cardMinHMap[cid], maxStackBudgetPx - assigned);
        } else {
          const minRemaining = visibleHorizontalCardIds
            .slice(i + 1)
            .reduce((sum, other) => sum + cardMinHMap[other], 0);
          const rawH = Math.round((weights[i] / weightSum) * maxStackBudgetPx);
          const maxAllowed = Math.max(0, maxStackBudgetPx - assigned - minRemaining);
          const clampedH = Math.max(Math.min(cardMinHMap[cid], maxAllowed), Math.min(maxAllowed, rawH));
          fullStackHeights[cid] = clampedH;
          assigned += clampedH;
        }
      });
      aboveLastSumPx = assigned;
    }
  }

  const stackMinOuterPx =
    lastStackCardId !== null
      ? Math.min(
          gridHeightPx,
          aboveLastSumPx + cardMinHMap[lastStackCardId] + stackGapTotal + stackBottomHandlePx
        )
      : Math.min(gridHeightPx, stackMinPanelsTotal + stackGapTotal + stackBottomHandlePx);
  const effectiveStackOuterPx =
    isMaximized && !isHorizontalTelemetry && panelSizes.stackHeight !== undefined
      ? Math.max(stackMinOuterPx, Math.min(gridHeightPx, panelSizes.stackHeight))
      : gridHeightPx;
  const stackBudgetPx = Math.max(110, effectiveStackOuterPx - stackBottomHandlePx - stackGapTotal);

  // Compute exact pixel heights: upper panels keep their heights; only the last panel absorbs bottom drag
  // and total height is strictly clamped <= stackBudgetPx (never exceeds Cell grid bottom)
  const stackPanelHeights: Record<HorizontalCardId, number> = {
    blocks: 0,
    clock: 0,
    rtd: 0,
  };
  if (!isHorizontalTelemetry && visibleHorizontalCardIds.length > 0) {
    const count = visibleHorizontalCardIds.length;
    if (count === 1) {
      stackPanelHeights[visibleHorizontalCardIds[0]] = stackBudgetPx;
    } else {
      visibleHorizontalCardIds.forEach((cid, i) => {
        if (i === count - 1) {
          stackPanelHeights[cid] = Math.max(0, stackBudgetPx - aboveLastSumPx);
        } else {
          stackPanelHeights[cid] = fullStackHeights[cid];
        }
      });
    }
  }

  const effectiveBlocksHeight = !isHorizontalTelemetry
    ? stackPanelHeights.blocks
    : customBlocksHeight;
  const effectiveClockHeight = !isHorizontalTelemetry
    ? stackPanelHeights.clock
    : customClockHeight;
  const effectiveRtdHeight = !isHorizontalTelemetry
    ? stackPanelHeights.rtd
    : customRtdHeight;

  const clampPx = (base: number, scale: number, min: number, max: number) =>
    Math.round(Math.max(min, Math.min(max, base * scale)) * 10) / 10;

  const blocksScale =
    effectiveBlocksHeight !== undefined
      ? Math.max(0.64, Math.min(1.5, effectiveBlocksHeight / 215))
      : 1;
  const clockScale =
    effectiveClockHeight !== undefined
      ? Math.max(0.52, Math.min(1.65, effectiveClockHeight / 195))
      : 1;
  const rtdScale =
    effectiveRtdHeight !== undefined
      ? Math.max(0.56, Math.min(1.6, effectiveRtdHeight / 215))
      : 1;
  const gridFontPx =
    customGridWidth !== undefined
      ? clampPx(11, customGridWidth / 644, 8.5, 13.5)
      : undefined;
  const gridHdrFontPx =
    customGridWidth !== undefined
      ? clampPx(10, customGridWidth / 644, 8, 12.5)
      : undefined;

  const renderRowResizeHandle = (
    key: string,
    title: string,
    onStart: (e: React.PointerEvent) => void,
    onReset: () => void
  ) =>
    isMaximized ? (
      <div
        role="separator"
        aria-orientation="horizontal"
        title={`${title} (double-click to reset)`}
        onPointerDown={onStart}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onReset();
        }}
        className="group relative flex h-2.5 shrink-0 cursor-row-resize touch-none select-none items-center justify-center rounded-b-lg"
      >
        <div
          className={`h-1 w-12 rounded-full transition-all ${
            activeResizeKey === key
              ? 'w-16 opacity-100'
              : 'opacity-30 group-hover:w-16 group-hover:opacity-90'
          }`}
          style={{
            backgroundColor: activeResizeKey === key ? gridAccent : 'var(--theme-sub)',
          }}
        />
      </div>
    ) : null;

  const renderColResizeHandle = (
    key: string,
    title: string,
    onStart: (e: React.PointerEvent) => void,
    onReset: () => void,
    wrapperClass = 'w-3'
  ) =>
    isMaximized ? (
      <div
        role="separator"
        aria-orientation="vertical"
        title={`${title} (double-click to reset)`}
        onPointerDown={onStart}
        onDoubleClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onReset();
        }}
        className={`group hidden ${wrapperClass} shrink-0 cursor-col-resize touch-none select-none items-center justify-center lg:flex`}
      >
        <div
          className={`w-1 rounded-full transition-all ${
            activeResizeKey === key
              ? 'h-16 opacity-100'
              : 'h-10 opacity-30 group-hover:h-16 group-hover:opacity-90'
          }`}
          style={{
            backgroundColor: activeResizeKey === key ? gridAccent : 'var(--theme-sub)',
          }}
        />
      </div>
    ) : null;

  const startGridWidthResize = (invert: boolean) => (e: React.PointerEvent) => {
    const startW = gridContainerRef.current?.getBoundingClientRect().width ?? 644;
    const containerW = mainSplitRef.current?.getBoundingClientRect().width ?? window.innerWidth;
    const maxW = isHorizontalTelemetry
      ? Math.max(480, Math.min(1500, Math.floor(containerW - 24)))
      : Math.max(480, Math.min(1400, Math.floor(containerW - 260)));
    startPanelResize('gridWidth', 'col-resize', e, (dx) => ({
      ...panelSizesRef.current,
      gridWidth: clampPanelDim(startW + (invert ? -dx : dx), 360, maxW),
    }));
  };

  const startCardHeightResize = (
    key: 'blocksHeight' | 'clockHeight' | 'rtdHeight',
    ref: React.RefObject<HTMLDivElement | null>,
    minH: number,
    maxH: number
  ) => (e: React.PointerEvent) => {
    const startH = ref.current?.getBoundingClientRect().height ?? minH + 40;
    startPanelResize(key, 'row-resize', e, (_dx, dy) => ({
      ...panelSizesRef.current,
      [key]: clampPanelDim(startH + dy, minH, maxH),
    }));
  };

  const startVerticalSplitResize = (topId: HorizontalCardId, bottomId: HorizontalCardId) => (e: React.PointerEvent) => {
    const baseTopPx = stackPanelHeights[topId];
    const baseBottomPx = stackPanelHeights[bottomId];
    const combinedPx = baseTopPx + baseBottomPx;
    const minTopPx = cardMinHMap[topId];
    const maxTopPx = Math.max(minTopPx, combinedPx - cardMinHMap[bottomId]);
    const pctKey: Record<HorizontalCardId, 'vBlocksPct' | 'vClockPct' | 'vRtdPct'> = {
      blocks: 'vBlocksPct',
      clock: 'vClockPct',
      rtd: 'vRtdPct',
    };

    startPanelResize(`vSplit_${topId}_${bottomId}`, 'row-resize', e, (_dx, dy) => {
      const nextTopPx = Math.max(minTopPx, Math.min(maxTopPx, baseTopPx + dy));
      const nextBottomPx = combinedPx - nextTopPx;
      const nextTopPct = Math.round((nextTopPx / maxStackBudgetPx) * 100);

      if (visibleHorizontalCardIds.length === 2 && showBlocksCard && showClockCard) {
        return { ...panelSizesRef.current, vBlocksClockPct: Math.max(12, Math.min(88, nextTopPct)) };
      }
      if (visibleHorizontalCardIds.length === 2 && showClockCard && showRtdCard) {
        return { ...panelSizesRef.current, vClockPct: Math.max(12, Math.min(88, nextTopPct)) };
      }

      const next: Option4PanelSizes = { ...panelSizesRef.current };
      let usedPct = 0;
      visibleHorizontalCardIds.forEach((cid, idx) => {
        if (idx === visibleHorizontalCardIds.length - 1) {
          next[pctKey[cid]] = Math.max(1, 100 - usedPct);
        } else {
          const px =
            cid === topId ? nextTopPx : cid === bottomId ? nextBottomPx : stackPanelHeights[cid];
          const pct = Math.max(10, Math.round((px / maxStackBudgetPx) * 100));
          next[pctKey[cid]] = pct;
          usedPct += pct;
        }
      });
      return next;
    });
  };

  const startStackBottomResize = (e: React.PointerEvent) => {
    const startH = effectiveStackOuterPx;
    startPanelResize('stackHeight', 'row-resize', e, (_dx, dy) => ({
      ...panelSizesRef.current,
      stackHeight: clampPanelDim(startH + dy, stackMinOuterPx, gridHeightPx),
    }));
  };

  const getHorizontalFlexPct = (id: HorizontalCardId): number => {
    const raw: Record<HorizontalCardId, number> = {
      blocks: panelSizes.hBlocksPct ?? 34,
      clock: panelSizes.hClockPct ?? 33,
      rtd: panelSizes.hRtdPct ?? 33,
    };
    if (visibleHorizontalCardIds.length === 1) return 100;
    if (visibleHorizontalCardIds.length === 2) {
      if (showBlocksCard && !showRtdCard) {
        const b = panelSizes.hBlocksClockPct ?? 50;
        return id === 'blocks' ? b : 100 - b;
      }
      const total = visibleHorizontalCardIds.reduce((sum, cid) => sum + raw[cid], 0) || 100;
      return Math.round((raw[id] / total) * 1000) / 10;
    }
    const r = Math.max(18, Math.round((100 - raw.blocks - raw.clock) * 10) / 10);
    if (id === 'blocks') return raw.blocks;
    if (id === 'clock') return raw.clock;
    return r;
  };

  const startHorizontalSplitResize = (leftId: HorizontalCardId, rightId: HorizontalCardId) => (e: React.PointerEvent) => {
    const rowW = horizontalRowRef.current?.getBoundingClientRect().width ?? 1000;
    const baseLeft = getHorizontalFlexPct(leftId);
    const baseRight = getHorizontalFlexPct(rightId);
    const combined = baseLeft + baseRight;
    const pctKey: Record<HorizontalCardId, 'hBlocksPct' | 'hClockPct' | 'hRtdPct'> = {
      blocks: 'hBlocksPct',
      clock: 'hClockPct',
      rtd: 'hRtdPct',
    };

    startPanelResize(`hSplit_${leftId}_${rightId}`, 'col-resize', e, (dx) => {
      const deltaPct = (dx / Math.max(rowW, 300)) * 100;
      const minPct = 18;
      const maxLeft = Math.max(minPct, combined - minPct);
      const nextLeft = Math.round(Math.max(minPct, Math.min(maxLeft, baseLeft + deltaPct)));
      const nextRight = Math.round(combined - nextLeft);

      if (visibleHorizontalCardIds.length === 2 && showBlocksCard && !showRtdCard) {
        return { ...panelSizesRef.current, hBlocksClockPct: nextLeft };
      }

      const next: Option4PanelSizes = { ...panelSizesRef.current };
      visibleHorizontalCardIds.forEach((cid) => {
        next[pctKey[cid]] = Math.round(getHorizontalFlexPct(cid));
      });
      next[pctKey[leftId]] = nextLeft;
      next[pctKey[rightId]] = nextRight;
      return next;
    });
  };

  const gridCardEl = (
    <div
      className={`flex flex-col ${
        isHorizontalTelemetry ? 'mx-auto max-w-full' : 'self-start max-w-full min-w-0'
      }`}
      style={customGridWidth !== undefined ? { width: customGridWidth, maxWidth: '100%' } : undefined}
    >
      <div className="flex min-w-0 items-stretch">
        <div
          ref={gridContainerRef}
          tabIndex={0}
          onKeyDown={handleGridKeyDown}
          onCopy={handleGridCopy}
          onPaste={handleGridPaste}
          className={`${
            customGridWidth !== undefined ? 'w-full' : isHorizontalTelemetry ? 'w-fit max-w-full' : 'max-w-full'
          } min-w-0 overflow-x-auto ${cardFrameClass} outline-none focus:ring-2 focus:ring-sky-500/40`}
          style={{
            backgroundColor: cardBg,
            borderColor,
          }}
        >
          <table
            className={`${
              customGridWidth !== undefined ? 'w-full min-w-[420px]' : 'w-auto'
            } table-fixed border-collapse select-none text-center font-grid-nums text-[11px]`}
            style={gridFontPx !== undefined ? { fontSize: gridFontPx } : undefined}
          >
            <colgroup>
              <col className="w-[38px]" style={customGridWidth !== undefined ? { width: '6%' } : undefined} />
              {INTERVAL_HEADERS.map((hdr) => (
                <col
                  key={hdr}
                  className="w-[50px]"
                  style={customGridWidth !== undefined ? { width: `${94 / 12}%` } : undefined}
                />
              ))}
            </colgroup>
            <thead className="sticky top-0 z-10">
              <tr
                className="h-[22px]"
                style={{ backgroundColor: panelBg, color: 'var(--theme-sub)' }}
              >
                <th
                  className="h-[22px] border-b border-r p-0 text-center text-[10px] font-bold"
                  style={{
                    borderColor,
                    fontSize: gridHdrFontPx,
                  }}
                >
                  Hr
                </th>
                {INTERVAL_HEADERS.map((hdr, colIdx) => {
                  const isLiveColHdr = isDaily && colIdx === liveCol;
                  return (
                    <th
                      key={hdr}
                      className="h-[22px] border-b border-r p-0 text-center text-[10px] font-bold transition-colors"
                      style={{
                        borderColor,
                        fontSize: gridHdrFontPx,
                        backgroundColor: isLiveColHdr ? 'rgba(245, 158, 11, 0.28)' : undefined,
                        color: isLiveColHdr ? '#F59E0B' : undefined,
                      }}
                    >
                      :{hdr}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {currentGrid.map((row, h) => {
                const isLiveRowHdr = isDaily && h === liveHour;
                return (
                  <tr key={h} className="h-[20px]">
                    <td
                      className="h-[20px] border-b border-r p-0 text-center text-[10px] font-bold leading-[19px] transition-colors"
                      style={{
                        backgroundColor: isLiveRowHdr ? 'rgba(245, 158, 11, 0.28)' : panelBg,
                        borderColor,
                        fontSize: gridHdrFontPx,
                        color: isLiveRowHdr ? '#F59E0B' : 'var(--theme-sub)',
                      }}
                    >
                      {h + 1}
                    </td>
                    {row.map((val, m) => {
                      const cellIdx = h * 12 + m;
                      const isSelected =
                        cellIdx >= selectionBounds.minIdx && cellIdx <= selectionBounds.maxIdx;
                      const isPrimary = selStart.h === h && selStart.m === m;
                      const isLiveCell = isDaily && h === liveHour && m === liveCol;
                      const isInline = inlineEditing?.h === h && inlineEditing?.m === m;

                      return (
                        <td
                          key={m}
                          onMouseDown={(e) => handleCellMouseDown(h, m, e)}
                          onMouseEnter={() => handleCellMouseEnter(h, m)}
                          onDoubleClick={() => handleCellDoubleClick(h, m)}
                          title={
                            isLiveCell
                              ? `Current Interval: ${liveWindowStart} – ${liveWindowEnd} (Hr ${liveHour + 1} :${INTERVAL_HEADERS[liveCol]})`
                              : undefined
                          }
                          className="h-[20px] cursor-cell overflow-hidden border-b border-r p-0 transition-colors"
                          style={{
                            borderColor: isLiveCell ? '#F59E0B' : borderColor,
                            backgroundColor: isLiveCell
                              ? isSelected
                                ? 'rgba(245, 158, 11, 0.48)'
                                : 'rgba(245, 158, 11, 0.34)'
                              : isSelected
                                ? selectedTint
                                : val > 0
                                  ? gridTint
                                  : 'transparent',
                            outline: isLiveCell
                              ? '2px solid #F59E0B'
                              : isPrimary
                                ? `2px solid ${gridAccent}`
                                : 'none',
                            outlineOffset: '-2px',
                            boxShadow:
                              isLiveCell && isPrimary
                                ? `inset 0 0 0 2px ${gridAccent}`
                                : isLiveCell
                                  ? 'inset 0 0 0 1px rgba(254, 243, 199, 0.65)'
                                  : undefined,
                            fontWeight: isLiveCell ? 700 : undefined,
                          }}
                        >
                          {isInline ? (
                            <input
                              type="text"
                              inputMode="decimal"
                              autoFocus
                              value={inlineEditing.text}
                              onChange={(e) => {
                                const nextVal = e.target.value;
                                if (/^\d*\.?\d*$/.test(nextVal)) {
                                  setInlineEditing({ h, m, text: nextVal });
                                }
                              }}
                              onPaste={(e) => handleInlineCellPaste(h, m, e)}
                              onFocus={(e) => e.currentTarget.select()}
                              onBlur={() => {
                                commitInlineEdit(inlineEditing.text);
                                setInlineEditing(null);
                              }}
                              onKeyDown={(e) => {
                                if (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') || (e.shiftKey && e.key === 'Insert')) {
                                  scheduleClipboardFallbackPaste(h, m);
                                  return;
                                }
                                if (e.key === 'Enter') {
                                  e.preventDefault();
                                  commitInlineEdit(inlineEditing.text);
                                  setInlineEditing(null);
                                  gridContainerRef.current?.focus({ preventScroll: true });
                                } else if (e.key === 'Escape') {
                                  e.preventDefault();
                                  setInlineEditing(null);
                                  gridContainerRef.current?.focus({ preventScroll: true });
                                }
                              }}
                              className="h-[19px] w-full bg-transparent p-0 text-center font-grid-nums text-[11px] font-bold leading-[19px] outline-none"
                              style={{ color: 'var(--theme-text)' }}
                            />
                          ) : (
                            <div className="h-[19px] overflow-hidden whitespace-nowrap p-0 font-semibold leading-[19px]">
                              {isSelected && typingBuffer ? typingBuffer : formatGridCell(val)}
                            </div>
                          )}
                        </td>
                      );
                    })}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
        {isHorizontalTelemetry &&
          renderColResizeHandle(
            'gridWidth',
            'Drag to resize cell grid width',
            startGridWidthResize(false),
            () => resetPanelSizeKeys(['gridWidth']),
            'w-2.5'
          )}
      </div>
    </div>
  );

  const blocksCardEl = showBlocksCard ? (
    <div
      ref={blocksCardRef}
      className={`flex min-w-0 flex-col overflow-hidden ${
        effectiveBlocksHeight !== undefined
          ? 'shrink-0'
          : isHorizontalTelemetry
            ? isMaximized
              ? 'min-h-[175px]'
              : 'min-h-[175px] max-h-[210px]'
            : 'min-h-0 flex-1'
      } ${cardFrameClass}`}
      style={{
        backgroundColor: cardBg,
        borderColor,
        padding:
          effectiveBlocksHeight !== undefined
            ? `${clampPx(12, blocksScale, 6, 18)}px ${clampPx(14, blocksScale, 8, 20)}px ${isHorizontalTelemetry && isMaximized ? 4 : clampPx(12, blocksScale, 6, 18)}px`
            : isHorizontalTelemetry && isMaximized
              ? '14px 14px 4px'
              : '14px',
        minHeight: isMaximized ? BLOCKS_MIN_H : undefined,
        height: effectiveBlocksHeight !== undefined ? effectiveBlocksHeight : undefined,
        flex: isMaximized && isHorizontalTelemetry ? `${getHorizontalFlexPct('blocks')} 1 0%` : undefined,
      }}
    >
      <div
        className="flex shrink-0 items-center justify-between gap-2"
        style={{ marginBottom: effectiveBlocksHeight !== undefined ? clampPx(8, blocksScale, 3, 12) : 8 }}
      >
        <h3
          className="font-display truncate font-extrabold leading-tight"
          style={
            effectiveBlocksHeight !== undefined
              ? { fontSize: clampPx(14, blocksScale, 10.5, 19) }
              : undefined
          }
        >
          {optStyle.isHighContrast ? '01. ' : ''}Compressed Schedule Blocks ({blocks.length})
        </h3>
        <span
          className="shrink-0 font-mono-tabular font-semibold whitespace-nowrap"
          style={{
            color: 'var(--theme-sub)',
            fontSize: effectiveBlocksHeight !== undefined ? clampPx(10.5, blocksScale, 8.5, 13.5) : 10.5,
          }}
        >
          288 intervals
        </span>
      </div>
      <div
        className={`min-h-0 flex-1 overflow-y-auto ${optStyle.subPanelClass}`}
        style={{ borderColor, backgroundColor: panelBg }}
      >
        <table
          className="w-full border-collapse text-left"
          style={{
            fontSize: effectiveBlocksHeight !== undefined ? clampPx(12, blocksScale, 9, 15.5) : 12,
          }}
        >
          <thead className="sticky top-0 z-10">
            <tr style={{ backgroundColor: 'var(--theme-input)', color: 'var(--theme-text)' }}>
              <th
                className="border-b font-bold"
                style={{
                  borderColor,
                  fontSize: effectiveBlocksHeight !== undefined ? clampPx(11, blocksScale, 8.5, 14) : 11,
                  padding:
                    effectiveBlocksHeight !== undefined
                      ? `${clampPx(7, blocksScale, 3, 10)}px ${clampPx(12, blocksScale, 6, 16)}px`
                      : '8px 12px',
                }}
              >
                Block
              </th>
              <th
                className="border-b font-bold"
                style={{
                  borderColor,
                  fontSize: effectiveBlocksHeight !== undefined ? clampPx(11, blocksScale, 8.5, 14) : 11,
                  padding:
                    effectiveBlocksHeight !== undefined
                      ? `${clampPx(7, blocksScale, 3, 10)}px ${clampPx(12, blocksScale, 6, 16)}px`
                      : '8px 12px',
                }}
              >
                Window
              </th>
              <th
                className="border-b text-right font-bold"
                style={{
                  borderColor,
                  fontSize: effectiveBlocksHeight !== undefined ? clampPx(11, blocksScale, 8.5, 14) : 11,
                  padding:
                    effectiveBlocksHeight !== undefined
                      ? `${clampPx(7, blocksScale, 3, 10)}px ${clampPx(12, blocksScale, 6, 16)}px`
                      : '8px 12px',
                }}
              >
                Intv.
              </th>
              <th
                className="border-b text-right font-bold"
                style={{
                  borderColor,
                  fontSize: effectiveBlocksHeight !== undefined ? clampPx(11, blocksScale, 8.5, 14) : 11,
                  padding:
                    effectiveBlocksHeight !== undefined
                      ? `${clampPx(7, blocksScale, 3, 10)}px ${clampPx(12, blocksScale, 6, 16)}px`
                      : '8px 12px',
                }}
              >
                MW
              </th>
            </tr>
          </thead>
          <tbody className="divide-y font-mono-tabular" style={{ borderColor }}>
            {blocks.map((b, i) => {
              const tdPad =
                effectiveBlocksHeight !== undefined
                  ? `${clampPx(6, blocksScale, 2.5, 9)}px ${clampPx(12, blocksScale, 6, 16)}px`
                  : '6px 12px';
              return (
                <tr
                  key={`${b.startIdx}_${i}`}
                  style={{
                    backgroundColor: i % 2 === 0 ? 'transparent' : 'rgba(128, 128, 128, 0.05)',
                  }}
                >
                  <td className="font-semibold" style={{ color: 'var(--theme-sub)', padding: tdPad }}>
                    #{i + 1}
                  </td>
                  <td className="font-bold whitespace-nowrap" style={{ color: 'var(--theme-text)', padding: tdPad }}>
                    {b.startTime} – {b.endTime}
                  </td>
                  <td className="text-right font-semibold" style={{ color: 'var(--theme-text)', padding: tdPad }}>
                    {b.intervalCount}
                  </td>
                  <td
                    className="text-right font-extrabold"
                    style={{
                      color: 'var(--theme-glow)',
                      padding: tdPad,
                      fontSize: effectiveBlocksHeight !== undefined ? clampPx(13, blocksScale, 9.5, 17) : 13,
                    }}
                  >
                    {b.mw.toFixed(2)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      {isHorizontalTelemetry &&
        renderRowResizeHandle(
          'blocksHeight',
          'Drag to stretch or compress Compressed Schedule Blocks',
          startCardHeightResize('blocksHeight', blocksCardRef, BLOCKS_MIN_H, BLOCKS_MAX_H),
          () => resetPanelSizeKeys(['blocksHeight'])
        )}
    </div>
  ) : null;

  const clockCardEl = showClockCard ? (
    <div
      ref={clockCardRef}
      className={`flex min-w-0 shrink-0 flex-col overflow-hidden ${cardFrameClass}`}
      style={{
        backgroundColor: cardBg,
        borderColor,
        padding:
          effectiveClockHeight !== undefined
            ? `${clampPx(12, clockScale, 5, 18)}px ${clampPx(14, clockScale, 8, 22)}px ${isHorizontalTelemetry && isMaximized ? 4 : clampPx(12, clockScale, 5, 18)}px`
            : isHorizontalTelemetry && isMaximized
              ? '14px 14px 4px'
              : '14px',
        gap: effectiveClockHeight !== undefined ? clampPx(10, clockScale, 3, 14) : 10,
        minHeight: isMaximized ? CLOCK_MIN_H : undefined,
        height: effectiveClockHeight !== undefined ? effectiveClockHeight : undefined,
        flex: isMaximized && isHorizontalTelemetry ? `${getHorizontalFlexPct('clock')} 1 0%` : undefined,
      }}
    >
      <div className="flex shrink-0 items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <Clock
            className="text-amber-500 shrink-0"
            style={{
              width: effectiveClockHeight !== undefined ? clampPx(16, clockScale, 11, 22) : 16,
              height: effectiveClockHeight !== undefined ? clampPx(16, clockScale, 11, 22) : 16,
            }}
          />
          <h3
            className="font-display truncate font-bold leading-tight"
            style={{
              fontSize: effectiveClockHeight !== undefined ? clampPx(12, clockScale, 9.5, 17) : 12,
            }}
          >
            {optStyle.isHighContrast ? '02. ' : ''}Real-Time 24-Hr Clock
          </h3>
        </div>
        {isDaily && (
          <span
            className="inline-flex shrink-0 items-center gap-1 font-bold text-amber-500 dark:text-amber-400 whitespace-nowrap"
            style={{
              fontSize: effectiveClockHeight !== undefined ? clampPx(10.5, clockScale, 8, 13.5) : 10.5,
            }}
          >
            <span
              className="rounded-sm border border-amber-500 bg-amber-500/40"
              style={{
                width: effectiveClockHeight !== undefined ? clampPx(10, clockScale, 7, 13) : 10,
                height: effectiveClockHeight !== undefined ? clampPx(10, clockScale, 7, 13) : 10,
              }}
            />
            Active Cell
          </span>
        )}
      </div>

      <div
        className={`flex min-h-0 flex-1 flex-col items-center justify-center overflow-hidden ${optStyle.subPanelClass} text-center`}
        style={{
          backgroundColor: panelBg,
          borderColor,
          padding:
            effectiveClockHeight !== undefined
              ? `${clampPx(12, clockScale, 3, 20)}px ${clampPx(16, clockScale, 6, 24)}px`
              : '12px 16px',
        }}
      >
        <div
          className={`font-mono-tabular ${
            effectiveClockHeight !== undefined
              ? ''
              : isHorizontalTelemetry
                ? 'text-3xl xl:text-[38px]'
                : 'text-4xl sm:text-[42px]'
          } font-extrabold leading-none tracking-wider`}
          style={{
            color: 'var(--theme-text)',
            fontSize:
              effectiveClockHeight !== undefined
                ? clampPx(isHorizontalTelemetry ? 36 : 40, clockScale, 19, 72)
                : undefined,
          }}
        >
          {liveTimeStr}
        </div>
        <div
          className="font-semibold leading-tight"
          style={{
            color: 'var(--theme-sub)',
            fontSize: effectiveClockHeight !== undefined ? clampPx(12, clockScale, 8.5, 19) : 12,
            marginTop: effectiveClockHeight !== undefined ? clampPx(6, clockScale, 2, 10) : 6,
          }}
        >
          {liveDateStr}
        </div>
      </div>

      <div
        className="shrink-0"
        style={{
          display: 'flex',
          flexDirection: 'column',
          gap: effectiveClockHeight !== undefined ? clampPx(4, clockScale, 2, 7) : 4,
        }}
      >
        <div
          className="flex items-center justify-between gap-2 font-semibold leading-tight"
          style={{
            fontSize: effectiveClockHeight !== undefined ? clampPx(10.5, clockScale, 8, 14) : 10.5,
          }}
        >
          <span className="truncate" style={{ color: 'var(--theme-sub)' }}>
            5-Min Interval Progress
          </span>
          <span className="shrink-0 font-mono-tabular text-amber-600 dark:text-amber-400">
            Next cell in {countdownStr}
          </span>
        </div>
        <div
          className="w-full overflow-hidden rounded-full border"
          style={{
            backgroundColor: 'var(--theme-input)',
            borderColor,
            height: effectiveClockHeight !== undefined ? Math.max(4, Math.round(6 * clockScale)) : 6,
          }}
        >
          <div
            className="h-full rounded-full bg-amber-400 transition-all duration-500"
            style={{ width: `${intervalPct}%` }}
          />
        </div>
      </div>
      {isHorizontalTelemetry &&
        renderRowResizeHandle(
          'clockHeight',
          'Drag to stretch or compress Real-Time 24-Hr Clock',
          startCardHeightResize('clockHeight', clockCardRef, CLOCK_MIN_H, CLOCK_MAX_H),
          () => resetPanelSizeKeys(['clockHeight'])
        )}
    </div>
  ) : null;

  const rtdCardEl = showRtdCard ? (
    <div
      ref={rtdCardRef}
      className={`flex min-w-0 shrink-0 flex-col overflow-hidden ${cardFrameClass}`}
      style={{
        backgroundColor: cardBg,
        borderColor,
        padding:
          effectiveRtdHeight !== undefined
            ? `${clampPx(12, rtdScale, 5, 18)}px ${clampPx(14, rtdScale, 8, 22)}px ${isHorizontalTelemetry && isMaximized ? 4 : clampPx(12, rtdScale, 5, 18)}px`
            : isHorizontalTelemetry && isMaximized
              ? '14px 14px 4px'
              : '14px',
        gap: effectiveRtdHeight !== undefined ? clampPx(8, rtdScale, 3, 12) : 8,
        minHeight: isMaximized ? RTD_MIN_H : undefined,
        height: effectiveRtdHeight !== undefined ? effectiveRtdHeight : undefined,
        flex: isMaximized && isHorizontalTelemetry ? `${getHorizontalFlexPct('rtd')} 1 0%` : undefined,
      }}
    >
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <Timer
            className={`shrink-0 ${
              rtdSchedule.nextChange?.action === 'increase'
                ? 'text-emerald-500'
                : rtdSchedule.nextChange?.action === 'decrease'
                  ? 'text-rose-500'
                  : 'text-sky-500'
            }`}
            style={{
              width: effectiveRtdHeight !== undefined ? clampPx(16, rtdScale, 11, 22) : 16,
              height: effectiveRtdHeight !== undefined ? clampPx(16, rtdScale, 11, 22) : 16,
            }}
          />
          <h3
            className="font-display truncate font-bold leading-tight"
            style={{
              fontSize: effectiveRtdHeight !== undefined ? clampPx(12, rtdScale, 9.5, 17) : 12,
            }}
          >
            {optStyle.isHighContrast ? '03. ' : ''}RTD Dispatch Timer
          </h3>
        </div>
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={handleToggleRtdSound}
            aria-pressed={rtdSoundEnabled}
            aria-label={rtdSoundEnabled ? 'Turn RTD notification sound off' : 'Turn RTD notification sound on'}
            title={
              rtdSoundEnabled
                ? 'RTD notification sound is ON (click to mute)'
                : 'RTD notification sound is OFF (click to enable and test chime)'
            }
            className="inline-flex items-center gap-1 rounded-lg border px-2 font-bold transition-colors hover:brightness-110"
            style={{
              height: effectiveRtdHeight !== undefined ? clampPx(24, rtdScale, 18, 28) : 24,
              fontSize: effectiveRtdHeight !== undefined ? clampPx(10, rtdScale, 8, 12) : 10,
              backgroundColor: rtdSoundEnabled ? 'rgba(16, 185, 129, 0.14)' : 'var(--theme-input)',
              borderColor: rtdSoundEnabled ? 'rgba(16, 185, 129, 0.45)' : borderColor,
              color: rtdSoundEnabled ? '#10b981' : 'var(--theme-sub)',
            }}
          >
            {rtdSoundEnabled ? (
              <Volume2 className="h-3.5 w-3.5 shrink-0" />
            ) : (
              <VolumeX className="h-3.5 w-3.5 shrink-0" />
            )}
            <span>{rtdSoundEnabled ? 'Sound On' : 'Muted'}</span>
          </button>
          <button
            type="button"
            onClick={() => playRtdAlertSound('increase', true)}
            aria-label="Test RTD notification sound"
            title="Play a test RTD chime now"
            className="inline-flex items-center justify-center rounded-lg border transition-colors hover:brightness-110"
            style={{
              height: effectiveRtdHeight !== undefined ? clampPx(24, rtdScale, 18, 28) : 24,
              width: effectiveRtdHeight !== undefined ? clampPx(24, rtdScale, 18, 28) : 24,
              backgroundColor: 'var(--theme-input)',
              borderColor,
              color: 'var(--theme-sub)',
            }}
          >
            <Bell className="h-3 w-3 shrink-0" />
          </button>
          <div
            className="inline-flex shrink-0 items-center rounded-lg border p-0.5 font-bold"
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor,
              fontSize: effectiveRtdHeight !== undefined ? clampPx(10, rtdScale, 8, 12) : 10,
            }}
            role="group"
            aria-label="RTD timing mode"
          >
            <button
              type="button"
              onClick={() => handleSetRtdMode('plus3')}
              className={`rounded-md px-2 py-0.5 transition-colors ${
                rtdMode === 'plus3' ? 'text-white shadow-xs' : 'hover:bg-white/10'
              }`}
              style={{
                backgroundColor: rtdMode === 'plus3' ? 'var(--theme-acc1)' : 'transparent',
                color: rtdMode === 'plus3' ? '#ffffff' : 'var(--theme-sub)',
              }}
              title="Alert +3 intervals (+15 min) after grid cell change"
            >
              +3 Intv
            </button>
            <button
              type="button"
              onClick={() => handleSetRtdMode('exact')}
              className={`rounded-md px-2 py-0.5 transition-colors ${
                rtdMode === 'exact' ? 'text-white shadow-xs' : 'hover:bg-white/10'
              }`}
              style={{
                backgroundColor: rtdMode === 'exact' ? 'var(--theme-acc1)' : 'transparent',
                color: rtdMode === 'exact' ? '#ffffff' : 'var(--theme-sub)',
              }}
              title="Alert at the exact grid interval change time"
            >
              Exact
            </button>
          </div>
        </div>
      </div>

      {rtdSchedule.nextChange ? (
        <div
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
          style={{ gap: effectiveRtdHeight !== undefined ? clampPx(8, rtdScale, 3, 12) : 8 }}
        >
          <div
            className={`shrink-0 ${optStyle.subPanelClass}`}
            style={{
              backgroundColor: panelBg,
              borderColor,
              padding:
                effectiveRtdHeight !== undefined
                  ? `${clampPx(10, rtdScale, 4, 15)}px ${clampPx(12, rtdScale, 6, 16)}px`
                  : '10px 12px',
              display: 'flex',
              flexDirection: 'column',
              gap: effectiveRtdHeight !== undefined ? clampPx(7, rtdScale, 3, 11) : 8,
            }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div
                  className="flex items-center gap-1 font-extrabold leading-tight"
                  style={{
                    fontSize: effectiveRtdHeight !== undefined ? clampPx(12, rtdScale, 9, 18) : 12,
                  }}
                >
                  {rtdSchedule.nextChange.action === 'increase' ? (
                    <span className="inline-flex items-center gap-1 truncate text-emerald-600 dark:text-emerald-400">
                      <ArrowUpRight className="h-3.5 w-3.5 shrink-0" />
                      Increase at {rtdSchedule.nextChange.range.start}
                      {rtdSchedule.nextChange.range.nextDay ? ' (+1d)' : ''}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 truncate text-rose-600 dark:text-rose-400">
                      <ArrowDownRight className="h-3.5 w-3.5 shrink-0" />
                      Decrease at {rtdSchedule.nextChange.range.start}
                      {rtdSchedule.nextChange.range.nextDay ? ' (+1d)' : ''}
                    </span>
                  )}
                </div>
                <div
                  className="mt-0.5 truncate font-mono-tabular font-bold leading-tight"
                  style={{
                    color: 'var(--theme-sub)',
                    fontSize: effectiveRtdHeight !== undefined ? clampPx(11, rtdScale, 8.5, 16) : 11,
                  }}
                >
                  {formatGridCell(rtdSchedule.nextChange.fromMw)} → {formatGridCell(rtdSchedule.nextChange.toMw)} MW ({formatDeltaMw(rtdSchedule.nextChange.delta)})
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div
                  className={`font-mono-tabular font-extrabold leading-none ${
                    rtdSchedule.nextChange.action === 'decrease'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                  style={{
                    fontSize: effectiveRtdHeight !== undefined ? clampPx(20, rtdScale, 12.5, 34) : 20,
                  }}
                >
                  {formatTimerCountdown(rtdSchedule.nextChange.secLeft)}
                </div>
                <div
                  className="mt-0.5 font-semibold leading-none"
                  style={{
                    color: 'var(--theme-sub)',
                    fontSize: effectiveRtdHeight !== undefined ? clampPx(9.5, rtdScale, 7.5, 13) : 9.5,
                  }}
                >
                  left
                </div>
              </div>
            </div>

            <div
              className="w-full overflow-hidden rounded-full border"
              style={{
                backgroundColor: 'var(--theme-input)',
                borderColor,
                height: effectiveRtdHeight !== undefined ? Math.max(4, Math.round(6 * rtdScale)) : 6,
              }}
            >
              <div
                className={`h-full rounded-full transition-all duration-500 ${
                  rtdSchedule.nextChange.action === 'decrease' ? 'bg-rose-400' : 'bg-emerald-400'
                }`}
                style={{ width: `${rtdSchedule.nextChangeProgressPct}%` }}
              />
            </div>
          </div>

          {rtdSchedule.upcomingChanges.length > 1 && (
            <div className="flex min-h-0 flex-1 flex-col gap-1 overflow-hidden">
              <div
                className="shrink-0 font-bold leading-tight"
                style={{
                  color: 'var(--theme-sub)',
                  fontSize: effectiveRtdHeight !== undefined ? clampPx(10, rtdScale, 8, 13.5) : 10,
                }}
              >
                Upcoming Changes ({rtdSchedule.upcomingChanges.length - 1})
              </div>
              <div
                className={`${effectiveRtdHeight !== undefined ? 'min-h-0 flex-1' : 'max-h-24'} space-y-1 overflow-y-auto ${optStyle.subPanelClass} p-1.5`}
                style={{ backgroundColor: panelBg, borderColor }}
              >
                {rtdSchedule.upcomingChanges.slice(1).map((ch) => (
                  <div
                    key={ch.idx}
                    className="flex items-center justify-between gap-2 rounded-lg px-2"
                    style={{
                      backgroundColor: cardBg,
                      fontSize: effectiveRtdHeight !== undefined ? clampPx(10.5, rtdScale, 8.5, 14) : 10.5,
                      paddingTop: effectiveRtdHeight !== undefined ? clampPx(4, rtdScale, 2, 7) : 4,
                      paddingBottom: effectiveRtdHeight !== undefined ? clampPx(4, rtdScale, 2, 7) : 4,
                    }}
                  >
                    <div className="flex items-center gap-1.5 min-w-0">
                      {ch.action === 'increase' ? (
                        <ArrowUpRight className="h-3.5 w-3.5 shrink-0 text-emerald-500" />
                      ) : (
                        <ArrowDownRight className="h-3.5 w-3.5 shrink-0 text-rose-500" />
                      )}
                      <span className="font-mono-tabular font-bold whitespace-nowrap">
                        {ch.range.start}
                        {ch.range.nextDay ? '+1d' : ''}
                      </span>
                      <span
                        className={`truncate font-semibold ${
                          ch.action === 'increase'
                            ? 'text-emerald-600 dark:text-emerald-400'
                            : 'text-rose-600 dark:text-rose-400'
                        }`}
                      >
                        {formatGridCell(ch.fromMw)} → {formatGridCell(ch.toMw)} MW
                      </span>
                    </div>
                    <span className="font-mono-tabular shrink-0 font-extrabold text-amber-600 dark:text-amber-400">
                      {formatTimerCountdown(ch.secLeft)}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      ) : (
        <div
          className={`flex min-h-0 flex-1 items-center justify-between gap-2 overflow-hidden ${optStyle.subPanelClass} font-semibold`}
          style={{
            backgroundColor: panelBg,
            borderColor,
            color: 'var(--theme-sub)',
            fontSize: effectiveRtdHeight !== undefined ? clampPx(11, rtdScale, 8.5, 16) : 11,
            padding:
              effectiveRtdHeight !== undefined
                ? `${clampPx(10, rtdScale, 4, 16)}px ${clampPx(12, rtdScale, 6, 16)}px`
                : '10px 12px',
          }}
        >
          <div className="flex items-center gap-2 min-w-0">
            <Minus className="h-4 w-4 shrink-0 text-sky-500" />
            <span className="truncate">No upcoming RTD changes</span>
          </div>
          <span className="font-mono-tabular shrink-0 font-bold" style={{ color: 'var(--theme-text)' }}>
            Hold {formatGridCell(rtdSchedule.currentMw)} MW
          </span>
        </div>
      )}
      {isHorizontalTelemetry &&
        renderRowResizeHandle(
          'rtdHeight',
          'Drag to stretch or compress RTD Dispatch Timer',
          startCardHeightResize('rtdHeight', rtdCardRef, RTD_MIN_H, RTD_MAX_H),
          () => resetPanelSizeKeys(['rtdHeight'])
        )}
    </div>
  ) : null;

  const horizontalCardMap: Record<HorizontalCardId, React.ReactNode> = {
    blocks: blocksCardEl,
    clock: clockCardEl,
    rtd: rtdCardEl,
  };

  const telemetryStackEl =
    visibleHorizontalCardIds.length === 0 ? null : (
      <div
        className="flex min-h-0 min-w-0 flex-col overflow-hidden"
        style={{
          height: effectiveStackOuterPx,
          maxHeight: gridHeightPx,
          gap: isMaximized ? 0 : STACK_GAP_PX,
        }}
      >
        {visibleHorizontalCardIds.map((cid, idx) => (
          <React.Fragment key={cid}>
            {idx > 0 &&
              isMaximized &&
              renderRowResizeHandle(
                `vSplit_${visibleHorizontalCardIds[idx - 1]}_${cid}`,
                'Drag to stretch or compress adjacent panels',
                startVerticalSplitResize(visibleHorizontalCardIds[idx - 1], cid),
                () => resetPanelSizeKeys(['vBlocksPct', 'vClockPct', 'vRtdPct', 'vBlocksClockPct'])
              )}
            {horizontalCardMap[cid]}
          </React.Fragment>
        ))}
        {isMaximized &&
          renderRowResizeHandle(
            'stackHeight',
            'Drag to resize right panel height (up to bottom of Cell grid)',
            startStackBottomResize,
            () => resetPanelSizeKeys(['stackHeight'])
          )}
      </div>
    );

  const horizontalTelemetryRowEl =
    visibleHorizontalCardIds.length === 0 ? null : isMaximized ? (
      <div
        ref={horizontalRowRef}
        className="flex flex-col gap-2.5 lg:flex-row lg:items-stretch lg:gap-0"
      >
        {visibleHorizontalCardIds.map((cid, idx) => (
          <React.Fragment key={cid}>
            {idx > 0 &&
              renderColResizeHandle(
                `hSplit_${visibleHorizontalCardIds[idx - 1]}_${cid}`,
                'Drag to resize panel widths',
                startHorizontalSplitResize(visibleHorizontalCardIds[idx - 1], cid),
                () => resetPanelSizeKeys(['hBlocksPct', 'hClockPct', 'hRtdPct', 'hBlocksClockPct']),
                'w-2.5'
              )}
            {horizontalCardMap[cid]}
          </React.Fragment>
        ))}
      </div>
    ) : (
      <div
        className={`grid gap-2.5 ${
          visibleHorizontalCardIds.length === 3
            ? 'lg:grid-cols-3'
            : visibleHorizontalCardIds.length === 2
              ? 'lg:grid-cols-2'
              : 'lg:grid-cols-1'
        } items-stretch`}
      >
        {visibleHorizontalCardIds.map((cid) => (
          <React.Fragment key={cid}>{horizontalCardMap[cid]}</React.Fragment>
        ))}
      </div>
    );

  return (
    <OptionShell
      layoutId={layoutId}
      accentColor="var(--theme-acc4)"
      title="Nomination Updater"
      moduleTag="NMMS"
      moduleIcon={ModuleIcon}
      windowControls={windowControls}
      onBack={onBack}
      asideMeta={asideMeta}
      preserveWideCanvas
      bodyClassName={`flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto ${
        optStyle.isGlass ? 'rounded-3xl border p-3.5 shadow-xl backdrop-blur-md' : optStyle.isCompact ? 'p-2.5' : 'p-3'
      }`}
    >
      {/* Warning banner when Browser Bridge extension is not loaded */}
      {bridgeChecked && !bridgeStatus.connected && (
        <div
          role="alert"
          className="flex shrink-0 items-center gap-2.5 rounded-2xl border border-amber-500/45 bg-amber-500/12 px-3.5 py-2 text-xs shadow-sm"
        >
          <AlertTriangle className="h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400" />
          <span className="font-semibold leading-snug text-amber-800 dark:text-amber-200">
            {selectedBrowserLabel} extension is not loaded. Open{' '}
            <span className="font-extrabold text-amber-900 dark:text-amber-300">
              Menu → {selectedBrowserLabel} Setup
            </span>{' '}
            to load the bridge extension into {selectedBrowserLabel} before using Compliance Graph, Keep-Alive, Screenshot, or Upload File.
          </span>
        </div>
      )}

      {/* Explorer / Folder Tabbed Control Shell */}
      <div className="shrink-0">
        <div className="flex flex-wrap items-end gap-2">
          {/* Collapsible 3-Line Menu outside tabs, on the left beside Daily Nomination (shown on both tabs) */}
          <div className="relative mb-1.5 shrink-0" ref={toolsMenuRef}>
            <button
              type="button"
              onClick={() => setShowToolsMenu((prev) => !prev)}
              aria-expanded={showToolsMenu}
              aria-haspopup="true"
              className={`${optStyle.btnClass} btn-3d relative inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer`}
              style={{
                backgroundColor: showToolsMenu ? 'var(--theme-acc1)' : 'var(--theme-input)',
                borderColor,
                color: showToolsMenu ? '#ffffff' : 'var(--theme-text)',
              }}
              title={`Menu: Panel View, Compliance Graph, ${selectedBrowserLabel} Setup & Reset Default`}
            >
              <Menu className="h-3.5 w-3.5 shrink-0" />
              <span>Menu</span>
            </button>

            {showToolsMenu &&
              createPortal(
              <div
                ref={toolsMenuDropdownRef}
                className="fixed z-[999] w-72 overflow-y-auto rounded-2xl border p-3 shadow-2xl space-y-2.5"
                style={{
                  left: toolsMenuPos.left,
                  top: toolsMenuPos.top,
                  maxHeight: toolsMenuPos.maxHeight,
                  backgroundColor: 'var(--theme-card)',
                  borderColor: 'var(--theme-border)',
                  color: 'var(--theme-text)',
                  boxShadow: '0 20px 30px -10px rgba(0, 0, 0, 0.7)',
                }}
              >
                <div
                  className="flex items-center justify-between px-1 pb-1 border-b"
                  style={{ borderColor: 'var(--theme-border)' }}
                >
                  <span
                    className="text-[11px] font-bold uppercase tracking-wider"
                    style={{ color: 'var(--theme-sub)' }}
                  >
                    Menu
                  </span>
                  <button
                    type="button"
                    onClick={() => setShowToolsMenu(false)}
                    className="rounded-lg p-1 hover:bg-white/10"
                    aria-label="Close menu"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* 1. Panel View (collapsible group for Schedule Blocks, Real-Time Clock & RTD Dispatch Timer toggles) */}
                <div className="space-y-1.5">
                  <button
                    type="button"
                    aria-expanded={showPanelViewMenu}
                    onClick={() => setShowPanelViewMenu((prev) => !prev)}
                    className="btn-3d w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-left transition-all hover:brightness-110 cursor-pointer"
                    style={{
                      backgroundColor: showPanelViewMenu ? 'rgba(59, 130, 246, 0.14)' : 'var(--theme-panel)',
                      borderColor: showPanelViewMenu ? 'rgba(59, 130, 246, 0.45)' : 'var(--theme-border)',
                    }}
                    title="Show or hide panel toggle switches"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <LayoutGrid
                        className="h-4 w-4 shrink-0"
                        style={{ color: showPanelViewMenu ? 'var(--theme-glow)' : 'var(--theme-sub)' }}
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-bold leading-snug">Panel View</div>
                        <div className="text-[10px] truncate" style={{ color: 'var(--theme-sub)' }}>
                          {blocksPanelEnabled && clockPanelEnabled && rtdTimerEnabled
                            ? 'All 3 panels ON'
                            : [
                                blocksPanelEnabled ? 'Blocks' : null,
                                clockPanelEnabled ? 'Clock' : null,
                                rtdTimerEnabled ? 'RTD Timer' : null,
                              ]
                                .filter(Boolean)
                                .join(' · ') || 'All panels hidden'}
                        </div>
                      </div>
                    </div>
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 transition-transform duration-200 ${
                        showPanelViewMenu ? 'rotate-180' : ''
                      }`}
                      style={{ color: 'var(--theme-sub)' }}
                    />
                  </button>

                  {showPanelViewMenu && (
                    <div
                      className="space-y-2 rounded-xl border p-2"
                      style={{
                        backgroundColor: 'var(--theme-input)',
                        borderColor: 'var(--theme-border)',
                      }}
                    >
                      {/* Compressed Schedule Blocks Toggle Switch (both tabs) */}
                      <div
                        className="flex items-center justify-between gap-3 p-2 rounded-lg border"
                        style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Layers
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: blocksPanelEnabled ? 'var(--theme-glow)' : 'var(--theme-sub)' }}
                          />
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold leading-snug">Schedule Blocks</div>
                            <div
                              className="text-[9.5px] truncate"
                              style={{ color: blocksPanelEnabled ? '#34D399' : 'var(--theme-sub)' }}
                            >
                              {blocksPanelEnabled ? 'Panel ON · Both tabs' : 'Panel OFF'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={blocksPanelEnabled}
                          onClick={() => setBlocksPanelEnabled((prev) => !prev)}
                          className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            blocksPanelEnabled ? 'bg-emerald-500' : 'bg-gray-600'
                          }`}
                          title={
                            blocksPanelEnabled
                              ? 'Click to hide Compressed Schedule Blocks panel'
                              : 'Click to show Compressed Schedule Blocks panel'
                          }
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                              blocksPanelEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      {/* Real-Time 24-Hr Clock Toggle Switch (both tabs) */}
                      <div
                        className="flex items-center justify-between gap-3 p-2 rounded-lg border"
                        style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Clock
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: clockPanelEnabled ? 'var(--theme-glow)' : 'var(--theme-sub)' }}
                          />
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold leading-snug">Real-Time Clock</div>
                            <div
                              className="text-[9.5px] truncate"
                              style={{ color: clockPanelEnabled ? '#34D399' : 'var(--theme-sub)' }}
                            >
                              {clockPanelEnabled ? 'Panel ON · Both tabs' : 'Panel OFF'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={clockPanelEnabled}
                          onClick={() => setClockPanelEnabled((prev) => !prev)}
                          className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            clockPanelEnabled ? 'bg-emerald-500' : 'bg-gray-600'
                          }`}
                          title={
                            clockPanelEnabled
                              ? 'Click to hide Real-Time 24-Hr Clock panel'
                              : 'Click to show Real-Time 24-Hr Clock panel'
                          }
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                              clockPanelEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      {/* RTD Dispatch Timer Toggle Switch (Daily Nomination tab) */}
                      <div
                        className="flex items-center justify-between gap-3 p-2 rounded-lg border"
                        style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <Timer
                            className="h-3.5 w-3.5 shrink-0"
                            style={{ color: rtdTimerEnabled ? 'var(--theme-glow)' : 'var(--theme-sub)' }}
                          />
                          <div className="min-w-0">
                            <div className="text-[11px] font-bold leading-snug">RTD Dispatch Timer</div>
                            <div
                              className="text-[9.5px] truncate"
                              style={{ color: rtdTimerEnabled ? '#34D399' : 'var(--theme-sub)' }}
                            >
                              {rtdTimerEnabled ? 'Timer ON · Daily tab' : 'Timer OFF'}
                            </div>
                          </div>
                        </div>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={rtdTimerEnabled}
                          onClick={() => setRtdTimerEnabled((prev) => !prev)}
                          className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            rtdTimerEnabled ? 'bg-emerald-500' : 'bg-gray-600'
                          }`}
                          title={rtdTimerEnabled ? 'Click to turn RTD Timer OFF' : 'Click to turn RTD Timer ON'}
                        >
                          <span
                            className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                              rtdTimerEnabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    </div>
                  )}
                </div>

                {/* Silent MPI Keep-Alive Toggle Switch (always defaults OFF on startup) */}
                <div
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl border"
                  style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Radio
                      className="h-4 w-4 shrink-0"
                      style={{ color: mpiKeepAliveEnabled ? '#34D399' : 'var(--theme-sub)' }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-snug">MPI Keep-Alive</div>
                      <div
                        className="text-[10px] truncate"
                        style={{ color: mpiKeepAliveEnabled ? '#34D399' : 'var(--theme-sub)' }}
                      >
                        {mpiKeepAliveEnabled ? 'ON · Active every 5 min' : 'OFF'}
                      </div>
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    aria-checked={mpiKeepAliveEnabled}
                    onClick={() => setMpiKeepAliveEnabled((prev) => !prev)}
                    className={`relative inline-flex h-5 w-10 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      mpiKeepAliveEnabled ? 'bg-emerald-500' : 'bg-gray-600'
                    }`}
                    title={
                      mpiKeepAliveEnabled
                        ? 'Turn OFF MPI Keep-Alive'
                        : 'Turn ON MPI Keep-Alive (clicks Refresh Current Display every 5 min)'
                    }
                  >
                    <span
                      className={`pointer-events-none inline-block h-4 w-4 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                        mpiKeepAliveEnabled ? 'translate-x-5' : 'translate-x-0'
                      }`}
                    />
                  </button>
                </div>

                {/* 2. Compliance Graph (available on both tabs) */}
                <button
                  type="button"
                  onClick={() => {
                    setShowToolsMenu(false);
                    void handleFetchCompliance({ loadIfNeeded: true, refreshCompliance: true });
                  }}
                  className="btn-3d w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-left transition-all hover:brightness-110 cursor-pointer"
                  style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Activity className="h-4 w-4 shrink-0" style={{ color: 'var(--theme-glow)' }} />
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-snug">Compliance Graph</div>
                      <div className="text-[10px] truncate" style={{ color: 'var(--theme-sub)' }}>
                        Market DOT vs Actual Output
                      </div>
                    </div>
                  </div>
                  {bridgeStatus.connected && bridgeStatus.mpiTabOpen ? (
                    <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-400 shrink-0">
                      <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                      Live
                    </span>
                  ) : (
                    <span className="text-[10px] shrink-0" style={{ color: 'var(--theme-sub)' }}>
                      Open →
                    </span>
                  )}
                </button>

                {/* Browser Selector (Firefox / Chrome / Edge) */}
                <div
                  className="space-y-1.5 rounded-xl border p-2.5"
                  style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-xs font-bold leading-snug">
                      <Globe className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
                      MPI Browser
                    </span>
                    <span className="text-[10px] font-semibold" style={{ color: 'var(--theme-sub)' }}>
                      {selectedBrowser === 'firefox' ? 'Temp Add-on' : 'Stays Loaded'}
                    </span>
                  </div>
                  <div
                    className="grid grid-cols-3 gap-1 rounded-lg border p-1"
                    style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
                    role="radiogroup"
                    aria-label="MPI browser"
                  >
                    {(['firefox', 'chrome', 'edge'] as const).map((b) => {
                      const active = selectedBrowser === b;
                      return (
                        <button
                          key={b}
                          type="button"
                          role="radio"
                          aria-checked={active}
                          onClick={() => {
                            setSelectedBrowser(b);
                            setExtSetupNotice(null);
                          }}
                          className={`rounded-md py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                            active ? 'text-white shadow-xs' : 'hover:bg-white/10'
                          }`}
                          style={
                            active
                              ? { backgroundColor: 'var(--theme-acc1)' }
                              : { color: 'var(--theme-sub)' }
                          }
                        >
                          {MPI_BROWSER_LABELS[b]}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Browser Bridge Setup (available on both tabs) */}
                <button
                  type="button"
                  onClick={() => {
                    setShowToolsMenu(false);
                    setShowFirefoxSetup(true);
                  }}
                  className="btn-3d w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-left transition-all hover:brightness-110 cursor-pointer"
                  style={{
                    backgroundColor:
                      bridgeStatus.connected && bridgeStatus.mpiTabOpen
                        ? 'rgba(5, 150, 105, 0.16)'
                        : 'var(--theme-panel)',
                    borderColor:
                      bridgeStatus.connected && bridgeStatus.mpiTabOpen
                        ? '#059669'
                        : 'var(--theme-border)',
                  }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Radio
                      className="h-4 w-4 shrink-0"
                      style={{ color: bridgeStatus.connected ? '#34D399' : 'var(--theme-sub)' }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-snug">{selectedBrowserLabel} Setup</div>
                      <div className="text-[10px] truncate" style={{ color: 'var(--theme-sub)' }}>
                        {bridgeStatus.connected && bridgeStatus.mpiTabOpen
                          ? `${connectedBrowserLabel} Connected & Ready`
                          : bridgeStatus.connected
                            ? `${connectedBrowserLabel} loaded (open MPI tab)`
                            : selectedBrowser === 'firefox'
                              ? '1-Click Bridge Setup'
                              : 'Load Unpacked Extension (Once)'}
                      </div>
                    </div>
                  </div>
                  <span
                    className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                      bridgeStatus.connected && bridgeStatus.mpiTabOpen
                        ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.95)]'
                        : bridgeStatus.connected
                          ? 'bg-amber-400'
                          : 'bg-slate-500'
                    }`}
                  />
                </button>

                {/* Reset Option 4 to Default (available on both tabs) */}
                <div className="pt-1 border-t" style={{ borderColor: 'var(--theme-border)' }}>
                  <button
                    type="button"
                    onClick={handleResetOption4Defaults}
                    className="btn-3d w-full flex items-center justify-between gap-2.5 p-2.5 rounded-xl border text-left transition-all hover:brightness-110 cursor-pointer"
                    style={{
                      backgroundColor: 'rgba(220, 38, 38, 0.12)',
                      borderColor: 'rgba(239, 68, 68, 0.4)',
                    }}
                    title="Reset only Option 4 (Nomination Updater) settings and grids to default"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <RotateCcw className="h-4 w-4 shrink-0 text-rose-400" />
                      <div className="min-w-0">
                        <div className="text-xs font-bold leading-snug text-rose-400">Reset Default</div>
                        <div className="text-[10px] truncate" style={{ color: 'var(--theme-sub)' }}>
                          Reset Nomination Updater to default
                        </div>
                      </div>
                    </div>
                  </button>
                </div>
              </div>,
              document.body
            )}
          </div>

          <button
            type="button"
            onClick={() => {
              setShowToolsMenu(false);
              setShowHelpModal(true);
            }}
            className={`${optStyle.btnClass} btn-3d mb-1.5 inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-bold whitespace-nowrap shrink-0 cursor-pointer`}
            style={{
              backgroundColor: showHelpModal ? 'var(--theme-acc1)' : 'var(--theme-input)',
              borderColor,
              color: showHelpModal ? '#ffffff' : 'var(--theme-text)',
            }}
            title="Help: Instructions, screenshots & error fixes"
          >
            <HelpCircle className="h-3.5 w-3.5 shrink-0" />
            <span>Help</span>
          </button>

          <div className="flex flex-wrap items-end gap-1" role="tablist" aria-label="Nomination mode tabs">
            <button
              type="button"
              role="tab"
              aria-selected={isDaily}
              onClick={() => setActiveTab('daily')}
              className={`relative inline-flex items-center gap-2 ${tabCornerClass} border px-4 text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                isDaily ? 'z-10 -mb-px pb-2.5 pt-2 shadow-sm' : 'mt-1 pb-2 pt-1.5 opacity-75 hover:opacity-100'
              }`}
              style={{
                backgroundColor: isDaily ? cardBg : panelBg,
                borderColor,
                borderTopWidth: '3px',
                borderTopColor: isDaily ? '#059669' : borderColor,
                borderBottomColor: isDaily ? cardBg : borderColor,
                color: isDaily ? '#10B981' : 'var(--theme-sub)',
              }}
            >
              {isDaily ? (
                <FolderOpen className="h-4 w-4 shrink-0 text-emerald-500" />
              ) : (
                <Folder className="h-4 w-4 shrink-0" />
              )}
              <span>Daily Nomination (Auto-Saves)</span>
            </button>

            <button
              type="button"
              role="tab"
              aria-selected={!isDaily}
              onClick={() => {
                setActiveTab('dayAhead');
                setShowToolsMenu(false);
              }}
              className={`relative inline-flex items-center gap-2 ${tabCornerClass} border px-4 text-xs font-bold transition-all whitespace-nowrap shrink-0 cursor-pointer ${
                !isDaily ? 'z-10 -mb-px pb-2.5 pt-2 shadow-sm' : 'mt-1 pb-2 pt-1.5 opacity-75 hover:opacity-100'
              }`}
              style={{
                backgroundColor: !isDaily ? cardBg : panelBg,
                borderColor,
                borderTopWidth: '3px',
                borderTopColor: !isDaily ? '#2563EB' : borderColor,
                borderBottomColor: !isDaily ? cardBg : borderColor,
                color: !isDaily ? '#3B82F6' : 'var(--theme-sub)',
              }}
            >
              {!isDaily ? (
                <FolderOpen className="h-4 w-4 shrink-0 text-blue-500" />
              ) : (
                <Folder className="h-4 w-4 shrink-0" />
              )}
              <span>Day Ahead Nomination (Tomorrow · 19.7 MW)</span>
            </button>
          </div>
        </div>

        <div
          className={`space-y-2 ${controlBodyCorner} ${optStyle.isSharp || optStyle.isHighContrast ? 'border-2' : 'border'} px-3 py-2.5 shadow-md`}
          style={{ backgroundColor: cardBg, borderColor }}
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 shrink-0">
              <label
                className="text-[11px] font-bold whitespace-nowrap"
                style={{ color: 'var(--theme-sub)' }}
              >
                Forecast Date
              </label>
              <input
                type="date"
                value={currentDate}
                onChange={(e) => setCurrentDate(e.target.value)}
                className={`${optStyle.inputClass} px-2.5 py-1 text-[11px] outline-none`}
                style={{
                  backgroundColor: 'var(--theme-input)',
                  borderColor,
                  color: 'var(--theme-text)',
                }}
              />
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={handleClearGrid}
                className={`${optStyle.btnClass} inline-flex items-center gap-1 bg-red-600/90 px-2.5 py-1.5 text-[11px] font-bold text-white hover:bg-red-500 whitespace-nowrap shrink-0`}
              >
                <Eraser className="h-3.5 w-3.5" />
                Clear
              </button>

              <button
                type="button"
                onClick={() => {
                  setTypingBuffer('');
                  setCurrentGrid(createFilledGrid(MAX_MW));
                }}
                className={`${optStyle.btnClass} inline-flex items-center gap-1 border px-2.5 py-1.5 text-[11px] font-bold hover:bg-white/5 whitespace-nowrap shrink-0`}
                style={{ backgroundColor: 'var(--theme-input)', borderColor }}
              >
                <RotateCcw className="h-3.5 w-3.5" />
                Reset 19.7
              </button>

              <button
                type="button"
                onClick={() => void handleUploadFile()}
                className={`${optStyle.btnClass} inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white whitespace-nowrap shrink-0`}
                style={{ backgroundColor: 'var(--theme-acc1)' }}
              >
                <Upload className="h-3.5 w-3.5" />
                Upload File
              </button>

              <button
                type="button"
                onClick={() => void handleExportXml()}
                className={`${optStyle.btnClass} inline-flex items-center gap-1.5 px-3 py-1.5 text-[11px] font-bold text-white whitespace-nowrap shrink-0`}
                style={{ backgroundColor: gridAccent }}
              >
                <FileCode2 className="h-3.5 w-3.5" />
                Export XML
              </button>

              {(() => {
                const doneInfo = isDaily ? screenshotDoneByTab.daily : screenshotDoneByTab.dayAhead;
                return (
                  <button
                    type="button"
                    disabled={screenshotBusy}
                    onClick={() => void handleTakeScreenshot()}
                    className={`${optStyle.btnClass} inline-flex items-center gap-1.5 border px-3 py-1.5 text-[11px] font-bold whitespace-nowrap shrink-0 hover:brightness-110 disabled:opacity-60 cursor-pointer ${
                      doneInfo && !screenshotBusy ? 'border-emerald-500/50 text-emerald-500 dark:text-emerald-300' : ''
                    }`}
                    style={{
                      backgroundColor:
                        doneInfo && !screenshotBusy ? 'rgba(16, 185, 129, 0.12)' : 'var(--theme-input)',
                      borderColor: doneInfo && !screenshotBusy ? 'rgba(16, 185, 129, 0.5)' : borderColor,
                      color: doneInfo && !screenshotBusy ? undefined : 'var(--theme-text)',
                    }}
                    title={
                      doneInfo
                        ? `Last screenshot saved: ${doneInfo.savedPath} — Click to capture again`
                        : isDaily
                          ? 'Screenshot screen to SCREENSHOT/CHANGE NOMINATION/MMDDYYYY/HH.MM.png'
                          : 'Screenshot screen to SCREENSHOT/DAYAHEAD NOMINATION/MMDDYYYY/DAYAHEAD NOMINATION.png'
                    }
                  >
                    {doneInfo && !screenshotBusy ? (
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
                    ) : (
                      <Camera className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
                    )}
                    {screenshotBusy
                      ? 'Capturing MPI...'
                      : doneInfo
                        ? `Screenshot Done (${doneInfo.timeStr})`
                        : 'Screenshot'}
                  </button>
                );
              })()}
            </div>
          </div>

          <div
            className={`flex flex-wrap items-center justify-between gap-2 ${optStyle.subPanelClass} px-3 py-1.5 text-[11px] font-bold`}
            style={{ backgroundColor: panelBg, borderColor }}
          >
            <span
              className={`inline-flex items-center gap-2 ${
                bridgeStatus.connected && bridgeStatus.mpiTabOpen
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : bridgeStatus.connected
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-rose-500 dark:text-rose-400'
              }`}
            >
              <span
                className={`h-2.5 w-2.5 rounded-full shrink-0 ${
                  bridgeStatus.connected && bridgeStatus.mpiTabOpen
                    ? 'bg-emerald-400 shadow-[0_0_8px_rgba(52,211,153,0.85)]'
                    : bridgeStatus.connected
                      ? 'bg-amber-400 shadow-[0_0_6px_rgba(251,191,36,0.7)]'
                      : 'bg-rose-400'
                }`}
              />
              {bridgeStatus.connected && bridgeStatus.mpiTabOpen
                ? `${connectedBrowserLabel}: Connected${bridgeStatus.extensionVersion ? ` (v${bridgeStatus.extensionVersion})` : ''} · MPI Tab Open & Ready`
                : bridgeStatus.connected
                  ? `${connectedBrowserLabel}: Connected · Open "- MPI -" tab in ${connectedBrowserLabel}`
                  : `${selectedBrowserLabel}: Not connected — Open Menu → ${selectedBrowserLabel} Setup`}
            </span>
            <span className="inline-flex flex-wrap items-center gap-3">
              {(() => {
                const extOutdated =
                  mpiKeepAliveEnabled &&
                  bridgeStatus.connected &&
                  !isExtVersionAtLeast(bridgeStatus.extensionVersion || '', MPI_KEEP_ALIVE_MIN_EXT_VERSION);
                const needsLogin =
                  mpiKeepAliveEnabled &&
                  bridgeStatus.connected &&
                  Boolean(bridgeStatus.lastKeepAlive?.loginRequired);
                return (
                  <span
                    className={`inline-flex items-center gap-1.5 whitespace-nowrap ${
                      extOutdated || needsLogin
                        ? 'text-amber-600 dark:text-amber-400'
                        : mpiKeepAliveEnabled
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : ''
                    }`}
                    style={!mpiKeepAliveEnabled && !extOutdated && !needsLogin ? { color: 'var(--theme-sub)' } : undefined}
                    title={
                      extOutdated
                        ? `Run Menu → ${selectedBrowserLabel} Setup to update to v${LATEST_FIREFOX_EXT_VERSION_STR} (paused to prevent certificate popup)`
                        : needsLogin
                          ? `MPI session requires login in ${selectedBrowserLabel} — please sign in again`
                          : 'Change MPI Keep-Alive inside Menu'
                    }
                  >
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        extOutdated || needsLogin
                          ? 'bg-amber-400'
                          : mpiKeepAliveEnabled
                            ? 'bg-emerald-400 shadow-[0_0_7px_rgba(52,211,153,0.85)]'
                            : 'bg-slate-400/70'
                      }`}
                    />
                    Keep-Alive:{' '}
                    {!mpiKeepAliveEnabled
                      ? 'OFF'
                      : extOutdated
                        ? 'ON (Update Ext)'
                        : needsLogin
                          ? 'ON (Login MPI)'
                          : 'ON'}
                  </span>
                );
              })()}
              {isDesktop && templateAvailable === false && (
                <span className="text-red-500 dark:text-red-400">
                  Option4TemplateRaw not found in Registry
                </span>
              )}
            </span>
          </div>

          {pasteFeedback && (
            <div className="rounded-lg border border-sky-500/40 bg-sky-500/10 px-3 py-1 text-[11px] font-semibold text-sky-600 dark:text-sky-300">
              {pasteFeedback}
            </div>
          )}
        </div>
      </div>

      {/* Main Content Layout: adapts telemetry & grid placement per theme */}
      {optStyle.isExecutive ? (
        <div ref={mainSplitRef} className="flex flex-col gap-3">
          {horizontalTelemetryRowEl}
          {gridCardEl}
        </div>
      ) : optStyle.isConsole ? (
        <div ref={mainSplitRef} className="flex flex-col gap-3">
          {gridCardEl}
          {horizontalTelemetryRowEl}
        </div>
      ) : visibleHorizontalCardIds.length === 0 ? (
        <div ref={mainSplitRef} className="flex min-h-0 flex-1 justify-center">
          {gridCardEl}
        </div>
      ) : isTelemetryLeft ? (
        <div
          ref={mainSplitRef}
          className={`grid min-h-0 flex-1 ${
            isMaximized ? 'gap-y-3 lg:grid-cols-[minmax(0,1fr)_12px_auto]' : 'gap-3 lg:grid-cols-[minmax(0,1fr)_auto]'
          }`}
        >
          {telemetryStackEl}
          {renderColResizeHandle(
            'gridWidth',
            'Drag to resize cell grid and right panel',
            startGridWidthResize(true),
            () => resetPanelSizeKeys(['gridWidth'])
          )}
          {gridCardEl}
        </div>
      ) : (
        <div
          ref={mainSplitRef}
          className={`grid min-h-0 flex-1 ${
            isMaximized
              ? 'gap-y-3 lg:grid-cols-[auto_12px_minmax(0,1fr)]'
              : `gap-3 lg:grid-cols-[auto_minmax(0,1fr)] ${optStyle.isSplit ? 'lg:divide-x' : ''}`
          }`}
          style={!isMaximized && optStyle.isSplit ? { borderColor } : undefined}
        >
          {gridCardEl}
          {renderColResizeHandle(
            'gridWidth',
            'Drag to resize cell grid and right panel',
            startGridWidthResize(false),
            () => resetPanelSizeKeys(['gridWidth'])
          )}
          <div className={!isMaximized && optStyle.isSplit ? 'lg:pl-3 flex flex-col min-h-0 min-w-0' : 'flex flex-col min-h-0 min-w-0'}>
            {telemetryStackEl}
          </div>
        </div>
      )}

      {/* Animated Progress Overlay during Excel macro export / calibration / attach */}
      <GenerationProgressOverlay
        isOpen={Boolean(busyState)}
        title={busyState?.title || ''}
        stage={busyState?.stage || ''}
        accentColor={gridAccent}
      />

      {/* Firefox Companion Extension Setup Modal (Mouse-Proof Upload) */}
      {showFirefoxSetup && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
          <div
            className="flex w-[540px] max-w-[95vw] flex-col overflow-hidden rounded-3xl border shadow-2xl animate-fade-in"
            style={{
              backgroundColor: 'var(--theme-card)',
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-5 py-3.5"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
            >
              <div className="flex items-center gap-2.5 min-w-0">
                {bridgeStatus.connected ? (
                  <CheckCircle2 className="h-5 w-5 shrink-0 text-emerald-400" />
                ) : (
                  <PlugZap className="h-5 w-5 shrink-0" style={{ color: 'var(--theme-acc3)' }} />
                )}
                <h3 className="font-display text-sm font-extrabold truncate">
                  {selectedBrowserLabel} MPI Bridge Setup
                </h3>
                <span
                  className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] font-extrabold ${
                    bridgeStatus.connected
                      ? 'border-emerald-500/40 bg-emerald-500/15 text-emerald-400'
                      : 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                  }`}
                >
                  <span
                    className={`h-1.5 w-1.5 rounded-full ${
                      bridgeStatus.connected ? 'bg-emerald-400' : 'bg-rose-400'
                    }`}
                  />
                  {bridgeStatus.connected ? 'Connected' : 'Not Connected'}
                </span>
              </div>
              <button
                type="button"
                onClick={() => setShowFirefoxSetup(false)}
                className="rounded-xl p-1.5 hover:bg-white/10"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5 text-xs">
              <div
                className="grid grid-cols-2 gap-2.5 rounded-2xl border p-3"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <div>
                  <div className="text-[10px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                    Extension Status
                  </div>
                  <div
                    className={`mt-0.5 inline-flex items-center gap-1.5 text-xs font-extrabold ${
                      bridgeStatus.connected ? 'text-emerald-400' : 'text-rose-400'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        bridgeStatus.connected
                          ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                          : 'bg-rose-400'
                      }`}
                    />
                    {bridgeStatus.connected
                      ? `Connected${bridgeStatus.extensionVersion ? ` (v${bridgeStatus.extensionVersion})` : ''}`
                      : 'Not Connected'}
                  </div>
                </div>
                <div>
                  <div className="text-[10px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                    MPI Tab (- MPI -)
                  </div>
                  <div
                    className={`mt-0.5 inline-flex items-center gap-1.5 text-xs font-extrabold ${
                      bridgeStatus.mpiTabOpen ? 'text-emerald-400' : 'text-amber-400'
                    }`}
                  >
                    <span
                      className={`h-2 w-2 rounded-full shrink-0 ${
                        bridgeStatus.mpiTabOpen
                          ? 'bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.85)]'
                          : 'bg-amber-400'
                      }`}
                    />
                    {bridgeStatus.mpiTabOpen ? 'Open & Ready' : 'Not Open'}
                  </div>
                </div>
              </div>

              <p className="leading-relaxed" style={{ color: 'var(--theme-sub)' }}>
                Automatically connects your open <strong style={{ color: 'var(--theme-text)' }}>- MPI -</strong> window to the app—switching to <strong style={{ color: 'var(--theme-text)' }}>Bid/Offer</strong> or <strong style={{ color: 'var(--theme-text)' }}>Compliance</strong> and attaching XML with <strong style={{ color: 'var(--theme-text)' }}>no mouse movement or focus stealing</strong>, stopping safely before Submit.
              </p>

              {/* Clean Setup Progress Bar */}
              <div
                className="space-y-2 rounded-2xl border p-3.5"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <div className="flex items-center justify-between gap-2 text-[11px] font-bold">
                  <span
                    className={
                      extSetupProgress.state === 'done'
                        ? 'text-emerald-400'
                        : extSetupProgress.state === 'error'
                          ? 'text-rose-400'
                          : extSetupProgress.state === 'fallback'
                            ? 'text-amber-300'
                            : ''
                    }
                    style={extSetupProgress.state === 'idle' || extSetupProgress.state === 'running' ? { color: 'var(--theme-text)' } : undefined}
                  >
                    {extSetupProgress.label}
                  </span>
                  <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                    {Math.round(bridgeStatus.connected ? 100 : extSetupProgress.percent)}%
                  </span>
                </div>
                <div
                  className="h-2.5 w-full overflow-hidden rounded-full border"
                  style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
                >
                  <div
                    className={`h-full rounded-full transition-all duration-500 ease-out ${
                      bridgeStatus.connected || extSetupProgress.state === 'done'
                        ? 'bg-emerald-500'
                        : extSetupProgress.state === 'error'
                          ? 'bg-rose-500'
                          : extSetupProgress.state === 'fallback'
                            ? 'bg-amber-400'
                            : extSetupBusy
                              ? 'animate-pulse bg-sky-400'
                              : 'bg-sky-500/70'
                    }`}
                    style={{
                      width: `${Math.max(
                        extSetupBusy ? 8 : 0,
                        Math.min(100, bridgeStatus.connected ? 100 : extSetupProgress.percent)
                      )}%`,
                    }}
                  />
                </div>
              </div>

              {extSetupNotice && (
                <div
                  className="rounded-xl border px-3 py-2 text-[11px] leading-relaxed"
                  style={{
                    backgroundColor:
                      extSetupNotice.variant === 'error'
                        ? 'rgba(239, 68, 68, 0.1)'
                        : extSetupNotice.variant === 'success'
                          ? 'rgba(16, 185, 129, 0.1)'
                          : 'rgba(14, 165, 233, 0.1)',
                    borderColor:
                      extSetupNotice.variant === 'error'
                        ? 'rgba(239, 68, 68, 0.35)'
                        : extSetupNotice.variant === 'success'
                          ? 'rgba(16, 185, 129, 0.35)'
                          : 'rgba(56, 189, 248, 0.35)',
                    color: 'var(--theme-text)',
                  }}
                >
                  {extSetupNotice.message}
                </div>
              )}

              <div
                className="flex items-center justify-between gap-2 rounded-2xl border p-2.5"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <span className="inline-flex items-center gap-1.5 text-[11px] font-bold">
                  <Globe className="h-3.5 w-3.5" style={{ color: 'var(--theme-glow)' }} />
                  Browser
                </span>
                <div
                  className="grid grid-cols-3 gap-1 rounded-lg border p-0.5"
                  style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
                >
                  {(['firefox', 'chrome', 'edge'] as const).map((b) => {
                    const active = selectedBrowser === b;
                    return (
                      <button
                        key={b}
                        type="button"
                        onClick={() => {
                          setSelectedBrowser(b);
                          setExtSetupNotice(null);
                          setExtSetupProgress((prev) =>
                            prev.state === 'running'
                              ? prev
                              : { percent: 0, label: `Ready to connect ${MPI_BROWSER_LABELS[b]}`, state: 'idle' }
                          );
                        }}
                        className={`rounded-md px-3 py-1 text-[11px] font-bold transition-colors cursor-pointer ${
                          active ? 'text-white' : 'hover:bg-white/10'
                        }`}
                        style={
                          active
                            ? { backgroundColor: 'var(--theme-acc1)' }
                            : { color: 'var(--theme-sub)' }
                        }
                      >
                        {MPI_BROWSER_LABELS[b]}
                      </button>
                    );
                  })}
                </div>
              </div>

              <p
                className="rounded-xl border px-3 py-2 text-[11px] leading-relaxed"
                style={{
                  backgroundColor: 'rgba(14, 165, 233, 0.08)',
                  borderColor: 'rgba(56, 189, 248, 0.3)',
                  color: 'var(--theme-sub)',
                }}
              >
                {selectedBrowser === 'firefox' ? (
                  <>
                    <strong className="text-sky-300">Tip (No repeated certificate popups):</strong> In Firefox{' '}
                    <em>Settings → Privacy &amp; Security → Certificates</em>, choose{' '}
                    <strong style={{ color: 'var(--theme-text)' }}>Select one automatically</strong> (or check{' '}
                    <strong style={{ color: 'var(--theme-text)' }}>Remember this decision</strong> on the prompt).
                  </>
                ) : (
                  <>
                    <strong className="text-sky-300">One-time setup (stays loaded on restart):</strong> Open{' '}
                    <strong style={{ color: 'var(--theme-text)' }}>
                      {selectedBrowser === 'edge' ? 'edge://extensions' : 'chrome://extensions'}
                    </strong>
                    , enable <strong style={{ color: 'var(--theme-text)' }}>Developer Mode</strong>, click{' '}
                    <strong style={{ color: 'var(--theme-text)' }}>Load unpacked</strong>, and select the extension folder.
                  </>
                )}
              </p>

              <div className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--theme-border)' }}>
                {(() => {
                  const extNeedsUpdate =
                    bridgeStatus.connected &&
                    !isExtVersionAtLeast(
                      bridgeStatus.extensionVersion || '',
                      LATEST_FIREFOX_EXT_VERSION
                    );
                  const isReadyCurrent = bridgeStatus.connected && !extNeedsUpdate;
                  return (
                    <button
                      type="button"
                      disabled={extSetupBusy}
                      onClick={() => void handleQuickFirefoxSetup()}
                      className="btn-3d flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-extrabold text-white shadow-lg disabled:opacity-60"
                      style={{
                        backgroundColor: isReadyCurrent
                          ? '#059669'
                          : extNeedsUpdate
                            ? '#D97706'
                            : 'var(--theme-acc1)',
                      }}
                    >
                      {isReadyCurrent ? (
                        <CheckCircle2 className="h-4 w-4" />
                      ) : isDesktop ? (
                        <PlugZap className="h-4 w-4" />
                      ) : (
                        <Download className="h-4 w-4" />
                      )}
                      {extSetupBusy
                        ? isReadyCurrent
                          ? 'Checking connection...'
                          : extNeedsUpdate
                            ? `Updating ${selectedBrowserLabel} extension...`
                            : `Setting up ${selectedBrowserLabel}...`
                        : isReadyCurrent
                          ? 'Connected — Refresh Status'
                          : extNeedsUpdate
                            ? selectedBrowser === 'firefox'
                              ? isDesktop
                                ? `Update Extension to v${LATEST_FIREFOX_EXT_VERSION_STR}`
                                : `Download Extension v${LATEST_FIREFOX_EXT_VERSION_STR}`
                              : isDesktop
                                ? `Update ${selectedBrowserLabel} Extension to v${LATEST_FIREFOX_EXT_VERSION_STR}`
                                : `Download ${selectedBrowserLabel} Bridge`
                            : isDesktop
                              ? `1-Click ${selectedBrowserLabel} Setup`
                              : `Download ${selectedBrowserLabel} Bridge`}
                    </button>
                  );
                })()}

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-2">
                    {isDesktop && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowFirefoxSetup(false);
                          void handleCalibrate();
                        }}
                        className="btn-3d inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold"
                        style={{
                          backgroundColor: 'var(--theme-input)',
                          borderColor: 'var(--theme-border)',
                          color: 'var(--theme-sub)',
                        }}
                        title={
                          calibration
                            ? `Legacy Win32 anchor saved (+${calibration.IconOffX}, +${calibration.IconOffY})`
                            : 'Legacy Win32 1-click mouse calibration'
                        }
                      >
                        <Crosshair className="h-3.5 w-3.5" />
                        Legacy Calibrate
                      </button>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      void refreshBridgeStatus();
                      setExtSetupNotice(null);
                      setShowFirefoxSetup(false);
                    }}
                    className="btn-3d rounded-xl border px-3.5 py-1.5 text-[11px] font-bold"
                    style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
                  >
                    Done
                  </button>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Focused Single-Purpose Popup Dialog (Firefox Not Open / Calibrate Required / Export Complete) */}
      {noticeDialog && (
        <div className="fixed inset-0 z-[65] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
          <div
            className="flex w-[440px] max-w-[95vw] flex-col overflow-hidden rounded-3xl border shadow-2xl animate-fade-in"
            style={{
              backgroundColor: 'var(--theme-card)',
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-5 py-3.5"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
            >
              <div className="flex items-center gap-2.5">
                {noticeDialog.variant === 'error' && (
                  <XCircle className="h-5 w-5 text-red-400 shrink-0" />
                )}
                {noticeDialog.variant === 'warn' && (
                  <AlertTriangle className="h-5 w-5 text-amber-400 shrink-0" />
                )}
                {noticeDialog.variant === 'success' && (
                  <CheckCircle2 className="h-5 w-5 text-emerald-400 shrink-0" />
                )}
                {noticeDialog.variant === 'info' && (
                  <Info className="h-5 w-5 text-sky-400 shrink-0" />
                )}
                <h3 className="font-display text-sm font-extrabold">{noticeDialog.title}</h3>
              </div>
              <button
                type="button"
                onClick={() => setNoticeDialog(null)}
                className="rounded-xl p-1.5 hover:bg-white/10"
                aria-label="Close"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-5 p-5">
              <p className="whitespace-pre-line text-xs leading-relaxed" style={{ color: 'var(--theme-text)' }}>
                {noticeDialog.message}
              </p>
              <div className="flex items-center justify-end gap-2">
                {isDesktop && noticeDialog.folderPath && window.desktopAPI?.openFolder && (
                  <button
                    type="button"
                    onClick={() => void window.desktopAPI?.openFolder?.(noticeDialog.folderPath!)}
                    className="btn-3d inline-flex items-center gap-1.5 rounded-2xl border px-4 py-2 text-xs font-bold cursor-pointer hover:brightness-110"
                    style={{
                      backgroundColor: 'var(--theme-input)',
                      borderColor: 'var(--theme-border)',
                      color: 'var(--theme-text)',
                    }}
                  >
                    <FolderOpen className="h-3.5 w-3.5" style={{ color: 'var(--theme-glow)' }} />
                    Open Folder
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setNoticeDialog(null)}
                  className="btn-3d rounded-2xl px-6 py-2 text-xs font-bold text-white"
                  style={{
                    backgroundColor:
                      noticeDialog.variant === 'error'
                        ? '#DC2626'
                        : noticeDialog.variant === 'warn'
                          ? '#D97706'
                          : noticeDialog.variant === 'success'
                            ? '#059669'
                            : 'var(--theme-acc1)',
                  }}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Real-Time Dispatch (RTD) Export Change Popup */}
      {rtdWarning && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs animate-fade-in">
          <div
            className="flex w-[400px] max-w-[95vw] flex-col overflow-hidden rounded-3xl border-2 shadow-2xl animate-fade-in"
            style={{
              backgroundColor: 'var(--theme-card)',
              borderColor: rtdWarning.action === 'increase' ? '#10B981' : '#F43F5E',
              color: 'var(--theme-text)',
            }}
          >
            <div
              className="flex items-center justify-between border-b px-5 py-3.5"
              style={{
                borderColor: 'var(--theme-border)',
                backgroundColor:
                  rtdWarning.action === 'increase'
                    ? 'rgba(16, 185, 129, 0.16)'
                    : 'rgba(244, 63, 94, 0.16)',
              }}
            >
              <div className="flex items-center gap-2.5">
                {rtdWarning.action === 'increase' ? (
                  <ArrowUpRight className="h-5 w-5 text-emerald-400 shrink-0" />
                ) : (
                  <ArrowDownRight className="h-5 w-5 text-rose-400 shrink-0" />
                )}
                <h3 className="font-display text-sm font-extrabold">
                  {rtdWarning.action === 'increase'
                    ? 'Increase Export Now'
                    : 'Decrease Export Now'}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setRtdWarning(null)}
                className="rounded-xl p-1.5 hover:bg-white/10"
                aria-label="Close popup"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <div className="space-y-4 p-5">
              <div
                className="flex items-center justify-between rounded-2xl border px-4 py-3.5"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <div>
                  <div className="text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                    At {rtdWarning.atTime} ({rtdWarning.modeLabel})
                  </div>
                  <div className="mt-1 font-mono-tabular text-xl font-extrabold">
                    {formatGridCell(rtdWarning.fromMw)} → {formatGridCell(rtdWarning.toMw)} MW
                  </div>
                </div>
                <div
                  className={`font-mono-tabular text-base font-extrabold ${
                    rtdWarning.action === 'increase' ? 'text-emerald-400' : 'text-rose-400'
                  }`}
                >
                  {formatDeltaMw(rtdWarning.delta)}
                </div>
              </div>

              <p className="text-xs font-medium leading-relaxed" style={{ color: 'var(--theme-sub)' }}>
                Please{' '}
                <strong
                  className={rtdWarning.action === 'increase' ? 'text-emerald-400' : 'text-rose-400'}
                >
                  {rtdWarning.action === 'increase' ? 'increase' : 'decrease'} export
                </strong>{' '}
                to <strong style={{ color: 'var(--theme-text)' }}>{formatGridCell(rtdWarning.toMw)} MW</strong> at <strong style={{ color: 'var(--theme-text)' }}>{rtdWarning.atTime}</strong>.
              </p>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => setRtdWarning(null)}
                  className="btn-3d rounded-2xl px-6 py-2 text-xs font-bold text-white"
                  style={{
                    backgroundColor: rtdWarning.action === 'increase' ? '#059669' : '#E11D48',
                  }}
                >
                  OK
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
      {/* MPI Compliance Real-Time Graph Modal (Interval End, Market DOT, Actual Output — Updates Every 1 Min) */}
      {showComplianceGraph && (() => {
        const rawPoints = complianceData?.compliancePoints || [];
        const sortedPoints = [...rawPoints]
          .map((pt, idx) => ({ pt, key: parseComplianceSortKey(pt.intervalEnd, idx), idx }))
          .sort((a, b) => (a.key !== b.key ? a.key - b.key : a.idx - b.idx))
          .map((item) => item.pt);

        const visiblePoints =
          complianceRange === '12'
            ? sortedPoints.slice(-12)
            : complianceRange === '36'
              ? sortedPoints.slice(-36)
              : sortedPoints;

        const targetTimeMinutes =
          complianceFilterMode === 'custom' ? parseIntervalMinutes(complianceTargetTime) : null;
        const matchedTargetVisibleIdx =
          targetTimeMinutes !== null
            ? visiblePoints.findIndex((p) => parseIntervalMinutes(p.intervalEnd) === targetTimeMinutes)
            : -1;
        const matchedTargetSortedIdx =
          targetTimeMinutes !== null
            ? sortedPoints.findIndex((p) => parseIntervalMinutes(p.intervalEnd) === targetTimeMinutes)
            : -1;

        const latestPoint =
          matchedTargetSortedIdx >= 0
            ? sortedPoints[matchedTargetSortedIdx]
            : sortedPoints.length > 0
              ? sortedPoints[sortedPoints.length - 1]
              : null;
        const inspectedPoint =
          hoveredComplianceIdx !== null && visiblePoints[hoveredComplianceIdx]
            ? visiblePoints[hoveredComplianceIdx]
            : latestPoint;

        const latestDiff =
          inspectedPoint &&
          inspectedPoint.actualOutput !== null &&
          inspectedPoint.marketDot !== null
            ? inspectedPoint.actualOutput - inspectedPoint.marketDot
            : null;

        const formatProbableBreachFlag = (raw?: string): 'Y' | 'N' | '--' => {
          const t = String(raw || '').trim();
          if (!t) return '--';
          const parts = t
            .split(/\s*\/\s*|\s*,\s*/)
            .map((p) => p.trim())
            .filter(Boolean);
          if (parts.length === 0) return '--';
          const isActive = parts.some(
            (p) => !/^(-|--|n\/?a|no|n|false|0(?:\.0+)?|none|normal|clear|compliant|ok)$/i.test(p)
          );
          return isActive ? 'Y' : 'N';
        };
        const inspectedBreachFlag = formatProbableBreachFlag(inspectedPoint?.probableBreach);
        const visibleBreachCount = visiblePoints.filter(
          (p) => formatProbableBreachFlag(p.probableBreach) === 'Y'
        ).length;

        // Chart geometry
        const chartW = 860;
        const chartH = 316;
        const padL = 56;
        const padR = 24;
        const padT = 28;
        const padB = 38;
        const plotW = chartW - padL - padR;
        const plotH = chartH - padT - padB;

        const numericVals: number[] = [];
        for (const p of visiblePoints) {
          if (p.marketDot !== null) numericVals.push(p.marketDot);
          if (p.actualOutput !== null) numericVals.push(p.actualOutput);
        }
        const rawMin = numericVals.length > 0 ? Math.min(...numericVals) : 0;
        const rawMax = numericVals.length > 0 ? Math.max(...numericVals) : 20;

        // Proportional Power Scale (Nominal Plant Capacity = 19.7 MW / ~20 MW)
        let yMin: number;
        let yMax: number;

        if (complianceAutoFit) {
          // When Auto Fit is explicitly ON, zoom in around the data,
          // but maintain a proportional minimum span of at least 6 MW
          // so small 0.1-0.2 MW variations do NOT produce jarring vertical jumps.
          const rawSpan = rawMax - rawMin;
          const targetSpan = Math.max(6, rawSpan * 1.35);
          const mid = (rawMax + rawMin) / 2;
          yMin = Math.floor((mid - targetSpan / 2) * 2) / 2;
          yMax = Math.ceil((mid + targetSpan / 2) * 2) / 2;
          if (yMin > -1 && yMin < 1) yMin = 0;
        } else {
          // Default Proportional View (Auto Fit OFF):
          // Scaled to the plant's true operating capacity (0 MW to MAX_MW = 19.7 MW + clean headroom).
          // Minor variations of 0.1-0.5 MW are realistically proportionate to the plant's full capacity.
          const hasNeg = rawMin < 0;
          yMin = hasNeg ? Math.floor(rawMin - 1) : 0;
          yMax = Math.max(22, Math.ceil(Math.max(MAX_MW, rawMax) + 2));
        }

        const yRange = Math.max(1, yMax - yMin);

        const xFor = (i: number) =>
          visiblePoints.length <= 1
            ? padL + plotW / 2
            : padL + (i / (visiblePoints.length - 1)) * plotW;
        const yFor = (val: number) => padT + plotH - ((val - yMin) / yRange) * plotH;
        const zeroYClamped = Math.min(padT + plotH, Math.max(padT, yFor(0)));

        // Overshoot-free monotone cubic Hermite spline (Fritsch-Carlson)
        // Keeps curves silky smooth while passing through every exact MW point
        // and never bowing past flat plateaus or below 0 MW.
        const buildSmoothSegmentCommands = (coords: Array<{ x: number; y: number }>, includeMove: boolean) => {
          const n = coords.length;
          if (n === 0) return '';
          let d = includeMove ? `M ${coords[0].x.toFixed(1)} ${coords[0].y.toFixed(1)} ` : '';
          if (n === 1) return d;
          if (n === 2) {
            return `${d}L ${coords[1].x.toFixed(1)} ${coords[1].y.toFixed(1)} `;
          }

          const dx: number[] = new Array(n - 1);
          const m: number[] = new Array(n - 1);
          for (let i = 0; i < n - 1; i++) {
            dx[i] = Math.max(0.001, coords[i + 1].x - coords[i].x);
            m[i] = (coords[i + 1].y - coords[i].y) / dx[i];
          }

          const t: number[] = new Array(n);
          t[0] = m[0];
          t[n - 1] = m[n - 2];
          for (let i = 1; i < n - 1; i++) {
            if (m[i - 1] * m[i] <= 0) {
              t[i] = 0;
            } else {
              t[i] = (m[i - 1] + m[i]) / 2;
            }
          }

          for (let i = 0; i < n - 1; i++) {
            if (Math.abs(m[i]) < 1e-6) {
              t[i] = 0;
              t[i + 1] = 0;
            } else {
              const a = t[i] / m[i];
              const b = t[i + 1] / m[i];
              const s = a * a + b * b;
              if (s > 9) {
                const tau = 3 / Math.sqrt(s);
                t[i] = tau * a * m[i];
                t[i + 1] = tau * b * m[i];
              }
            }
          }

          for (let i = 0; i < n - 1; i++) {
            const p0 = coords[i];
            const p1 = coords[i + 1];
            const h = dx[i] / 3;
            const cx1 = p0.x + h;
            const cy1 = p0.y + t[i] * h;
            const cx2 = p1.x - h;
            const cy2 = p1.y - t[i + 1] * h;
            d += `C ${cx1.toFixed(1)} ${cy1.toFixed(1)}, ${cx2.toFixed(1)} ${cy2.toFixed(1)}, ${p1.x.toFixed(1)} ${p1.y.toFixed(1)} `;
          }
          return d;
        };

        const collectContiguousRuns = (getter: (p: ComplianceDataPoint) => number | null) => {
          const runs: Array<Array<{ x: number; y: number }>> = [];
          let current: Array<{ x: number; y: number }> = [];
          visiblePoints.forEach((p, idx) => {
            const v = getter(p);
            if (v === null) {
              if (current.length > 0) {
                runs.push(current);
                current = [];
              }
              return;
            }
            current.push({ x: xFor(idx), y: yFor(v) });
          });
          if (current.length > 0) runs.push(current);
          return runs;
        };

        const buildPath = (getter: (p: ComplianceDataPoint) => number | null) => {
          return collectContiguousRuns(getter)
            .map((run) => buildSmoothSegmentCommands(run, true))
            .join('')
            .trim();
        };

        const dotPath = buildPath((p) => p.marketDot);
        const actualPath = buildPath((p) => p.actualOutput);

        const buildAreaPath = (getter: (p: ComplianceDataPoint) => number | null) => {
          const baseLineY = zeroYClamped.toFixed(1);
          return collectContiguousRuns(getter)
            .filter((run) => run.length >= 2)
            .map((run) => {
              const first = run[0];
              const last = run[run.length - 1];
              const curve = buildSmoothSegmentCommands(run, false);
              return `M ${first.x.toFixed(1)} ${baseLineY} L ${first.x.toFixed(1)} ${first.y.toFixed(1)} ${curve}L ${last.x.toFixed(1)} ${baseLineY} Z `;
            })
            .join('')
            .trim();
        };
        const actualArea = buildAreaPath((p) => p.actualOutput);

        // Clean round ticks for proportional display (e.g. 0, 5, 10, 15, 20 MW)
        const tickStep = yRange <= 6 ? 1 : yRange <= 12 ? 2 : yRange <= 25 ? 5 : 10;
        const firstTick = Math.ceil(yMin / tickStep) * tickStep;
        const ticksList: number[] = [];
        for (let t = firstTick; t <= yMax + 0.001; t += tickStep) {
          ticksList.push(Math.round(t * 10) / 10);
        }
        if (!ticksList.includes(0) && yMin <= 0 && yMax >= 0) {
          ticksList.push(0);
          ticksList.sort((a, b) => a - b);
        }
        const yTicks = (
          ticksList.length >= 3
            ? ticksList
            : [0, 0.25, 0.5, 0.75, 1].map((r) => Math.round((yMin + yRange * r) * 10) / 10)
        ).map((val) => ({
          val,
          y: yFor(val),
        }));

        const maxXLabels = 8;
        const xStep = Math.max(1, Math.ceil(visiblePoints.length / maxXLabels));
        const activeIdxForMarker =
          hoveredComplianceIdx !== null && visiblePoints[hoveredComplianceIdx]
            ? hoveredComplianceIdx
            : matchedTargetVisibleIdx >= 0
              ? matchedTargetVisibleIdx
              : visiblePoints.length - 1;

        return (
          <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
            <div
              className="flex h-[88vh] w-[960px] max-w-[96vw] flex-col overflow-hidden rounded-3xl border shadow-2xl animate-fade-in"
              style={{
                backgroundColor: 'var(--theme-card)',
                borderColor: 'var(--theme-border)',
                color: 'var(--theme-text)',
              }}
            >
              {/* Header */}
              <div
                className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3.5"
                style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
              >
                <div className="flex items-center gap-2.5">
                  <Activity className="h-5 w-5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
                  <div>
                    <h3 className="font-display text-sm font-extrabold">
                      MPI Compliance — Market DOT vs Actual Output
                    </h3>
                    <div className="flex flex-wrap items-center gap-2 text-[11px] font-semibold" style={{ color: 'var(--theme-sub)' }}>
                      <span>
                        {complianceData?.capturedAt
                          ? `Last read ${new Date(complianceData.capturedAt).toLocaleTimeString()}`
                          : 'Waiting for Compliance tab'}
                      </span>
                      {(complianceData?.appliedDate || complianceData?.appliedMarketEndTime) && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-sky-500/15 px-1.5 py-0.5 font-mono-tabular text-[10px] font-bold text-sky-300">
                          {[
                            complianceData.appliedDate ? `Date: ${complianceData.appliedDate}` : '',
                            complianceData.appliedMarketEndTime
                              ? `Market End: ${complianceData.appliedMarketEndTime}`
                              : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                      {complianceAutoRefresh && (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-bold text-emerald-400">
                          <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
                          Next update in {String(complianceCountdownSec).padStart(2, '0')}s
                        </span>
                      )}
                    </div>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setComplianceAutoRefresh((prev) => {
                        const next = !prev;
                        if (next) {
                          setComplianceFilterMode('live');
                          const today = getLocalTodayIso();
                          const liveT = getLiveMarketEndTimeStr();
                          setComplianceTargetDate(today);
                          setComplianceTargetTime(liveT);
                          void handleFetchCompliance({
                            loadIfNeeded: true,
                            refreshCompliance: true,
                            forceLive: true,
                          });
                        }
                        return next;
                      });
                    }}
                    className="rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition"
                    style={{
                      backgroundColor: complianceAutoRefresh
                        ? 'rgba(16, 185, 129, 0.16)'
                        : 'var(--theme-input)',
                      borderColor: complianceAutoRefresh
                        ? 'rgba(16, 185, 129, 0.5)'
                        : 'var(--theme-border)',
                      color: complianceAutoRefresh ? '#34D399' : 'var(--theme-sub)',
                    }}
                  >
                    Auto 1m: {complianceAutoRefresh ? 'ON' : 'OFF'}
                  </button>

                  <button
                    type="button"
                    disabled={complianceLoading}
                    onClick={() =>
                      void handleFetchCompliance({
                        loadIfNeeded: true,
                        refreshCompliance: true,
                      })
                    }
                    className="btn-3d inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                    style={{ backgroundColor: 'var(--theme-acc1)' }}
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${complianceLoading ? 'animate-spin' : ''}`} />
                    {complianceLoading ? 'Updating...' : 'Refresh Now'}
                  </button>

                  <button
                    type="button"
                    onClick={() => setShowComplianceGraph(false)}
                    className="rounded-xl p-1.5 hover:bg-white/10"
                    aria-label="Close"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>

              {/* Body */}
              <div className="flex-1 space-y-4 overflow-y-auto p-5 text-xs">
                {complianceError && (
                  <div
                    className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border p-3.5"
                    style={{
                      backgroundColor: 'rgba(220, 38, 38, 0.12)',
                      borderColor: 'rgba(239, 68, 68, 0.45)',
                    }}
                  >
                    <div className="flex items-center gap-2.5">
                      <AlertTriangle className="h-4 w-4 shrink-0 text-amber-400" />
                      <span className="font-semibold">{complianceError}</span>
                    </div>
                    {!bridgeStatus.connected && (
                      <button
                        type="button"
                        onClick={() => {
                          setShowComplianceGraph(false);
                          setShowFirefoxSetup(true);
                        }}
                        className="btn-3d rounded-xl px-3 py-1.5 text-xs font-bold text-white"
                        style={{ backgroundColor: 'var(--theme-acc3)' }}
                      >
                        Open {selectedBrowserLabel} Setup
                      </button>
                    )}
                  </div>
                )}

                {/* Date & Market End Time Interval Picker */}
                <div
                  className="flex flex-wrap items-end justify-between gap-3 rounded-2xl border px-4 py-3"
                  style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                >
                  <div className="flex flex-wrap items-end gap-3">
                    <div>
                      <label
                        className="mb-1 block text-[10px] font-bold uppercase tracking-wider"
                        style={{ color: 'var(--theme-sub)' }}
                      >
                        Date
                      </label>
                      <input
                        type="date"
                        value={complianceTargetDate}
                        onChange={(e) => {
                          setComplianceTargetDate(e.target.value || getLocalTodayIso());
                          setComplianceFilterMode('custom');
                          setComplianceAutoRefresh(false);
                        }}
                        className="rounded-xl border px-2.5 py-1.5 font-mono-tabular text-xs font-bold outline-none"
                        style={{
                          backgroundColor: 'var(--theme-input)',
                          borderColor: 'var(--theme-border)',
                          color: 'var(--theme-text)',
                        }}
                      />
                    </div>

                    <div>
                      <label
                        className="mb-1 block text-[10px] font-bold uppercase tracking-wider"
                        style={{ color: 'var(--theme-sub)' }}
                      >
                        Market End Time
                      </label>
                      <select
                        value={complianceTargetTime}
                        onChange={(e) => {
                          setComplianceTargetTime(e.target.value);
                          setComplianceFilterMode('custom');
                          setComplianceAutoRefresh(false);
                        }}
                        className="rounded-xl border px-2.5 py-1.5 font-mono-tabular text-xs font-bold outline-none"
                        style={{
                          backgroundColor: 'var(--theme-input)',
                          borderColor: 'var(--theme-border)',
                          color: 'var(--theme-text)',
                        }}
                      >
                        {COMPLIANCE_INTERVAL_TIME_OPTIONS.map((opt) => (
                          <option key={opt.value} value={opt.value}>
                            {opt.label}
                          </option>
                        ))}
                      </select>
                    </div>

                    <button
                      type="button"
                      disabled={complianceLoading}
                      onClick={() => {
                        setComplianceFilterMode('custom');
                        setComplianceAutoRefresh(false);
                        setHoveredComplianceIdx(null);
                        void handleFetchCompliance({
                          loadIfNeeded: true,
                          refreshCompliance: true,
                          targetDate: complianceTargetDate,
                          targetTime: complianceTargetTime,
                        });
                      }}
                      className="btn-3d rounded-xl px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                      style={{ backgroundColor: 'var(--theme-acc1)' }}
                    >
                      View Interval
                    </button>

                    <button
                      type="button"
                      disabled={complianceLoading}
                      onClick={() => {
                        setComplianceFilterMode('live');
                        setComplianceAutoRefresh(true);
                        setHoveredComplianceIdx(null);
                        const today = getLocalTodayIso();
                        const liveT = getLiveMarketEndTimeStr();
                        setComplianceTargetDate(today);
                        setComplianceTargetTime(liveT);
                        void handleFetchCompliance({
                          loadIfNeeded: true,
                          refreshCompliance: true,
                          forceLive: true,
                        });
                      }}
                      className="rounded-xl border px-3 py-1.5 text-xs font-bold transition disabled:opacity-60"
                      style={{
                        backgroundColor:
                          complianceFilterMode === 'live'
                            ? 'rgba(16, 185, 129, 0.16)'
                            : 'var(--theme-input)',
                        borderColor:
                          complianceFilterMode === 'live'
                            ? 'rgba(16, 185, 129, 0.45)'
                            : 'var(--theme-border)',
                        color: complianceFilterMode === 'live' ? '#34D399' : 'var(--theme-text)',
                      }}
                    >
                      Live (Now)
                    </button>
                  </div>

                  <div className="text-[11px] font-semibold" style={{ color: 'var(--theme-sub)' }}>
                    {complianceFilterMode === 'custom'
                      ? `Viewing ${complianceTargetDate} · ${complianceTargetTime}`
                      : 'Tracking today’s latest 5-min interval'}
                  </div>
                </div>

                {/* 3 KPI Summary Cards */}
                <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                  <div
                    className="rounded-2xl border px-4 py-3"
                    style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--theme-sub)' }}>
                        {hoveredComplianceIdx !== null
                          ? 'Hovered Interval End'
                          : complianceFilterMode === 'custom'
                            ? 'Selected Interval End'
                            : 'Latest Interval End'}
                      </span>
                      {inspectedPoint && (
                        <span
                          className={`font-mono-tabular shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold ${
                            inspectedBreachFlag === 'Y'
                              ? 'bg-rose-500/20 text-rose-300'
                              : inspectedBreachFlag === 'N'
                                ? 'bg-emerald-500/15 text-emerald-300'
                                : 'bg-white/10 text-slate-300'
                          }`}
                          title="Probable Breach Flag"
                        >
                          Breach: {inspectedBreachFlag}
                        </span>
                      )}
                    </div>
                    <div className="mt-1 font-mono-tabular text-lg font-extrabold">
                      {inspectedPoint ? inspectedPoint.intervalEnd : '--'}
                    </div>
                  </div>

                  <div
                    className="rounded-2xl border px-4 py-3"
                    style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'rgba(56, 189, 248, 0.35)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400">
                        Market DOT
                      </span>
                      <span className="h-2 w-4 rounded-full bg-sky-400" />
                    </div>
                    <div className="mt-1 font-mono-tabular text-xl font-extrabold text-sky-300">
                      {inspectedPoint && inspectedPoint.marketDot !== null
                        ? `${inspectedPoint.marketDot.toFixed(2)} MW`
                        : '--'}
                    </div>
                  </div>

                  <div
                    className="rounded-2xl border px-4 py-3"
                    style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'rgba(16, 185, 129, 0.35)' }}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-emerald-400">
                        Actual Output
                      </span>
                      {latestDiff !== null && (
                        <span
                          className={`font-mono-tabular text-[11px] font-extrabold ${
                            latestDiff >= 0 ? 'text-emerald-400' : 'text-rose-400'
                          }`}
                        >
                          {latestDiff >= 0 ? `+${latestDiff.toFixed(2)}` : latestDiff.toFixed(2)} MW vs DOT
                        </span>
                      )}
                    </div>
                    <div
                      className={`mt-1 font-mono-tabular text-xl font-extrabold ${
                        inspectedPoint &&
                        inspectedPoint.actualOutput !== null &&
                        inspectedPoint.actualOutput < 0
                          ? 'text-rose-400'
                          : 'text-emerald-300'
                      }`}
                    >
                      {inspectedPoint && inspectedPoint.actualOutput !== null
                        ? `${inspectedPoint.actualOutput.toFixed(2)} MW`
                        : '--'}
                    </div>
                  </div>
                </div>

                {/* Live Line Graph Card */}
                <div
                  className="rounded-2xl border p-4"
                  style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                >
                  <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-4 text-[11px] font-bold">
                      <span className="inline-flex items-center gap-1.5 text-sky-300">
                        <span className="inline-block h-0.5 w-5 border-t-2 border-dashed border-sky-400" />
                        Market DOT (MW)
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-emerald-300">
                        <span className="inline-block h-0.5 w-5 bg-emerald-400" />
                        Actual Output (MW)
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-rose-300">
                        <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-rose-500/25 text-[8px] font-black text-rose-300">
                          Y
                        </span>
                        Probable Breach{visibleBreachCount > 0 ? ` (${visibleBreachCount})` : ''}
                      </span>
                      <span className="inline-flex items-center gap-1.5 text-emerald-300/80">
                        <span className="inline-flex h-3.5 w-3.5 items-center justify-center rounded-full bg-emerald-500/20 text-[8px] font-black text-emerald-300">
                          N
                        </span>
                        No Breach
                      </span>
                      {yMin < 0 && yMax > 0 && (
                        <span className="inline-flex items-center gap-1.5 text-amber-300">
                          <span className="inline-block h-0.5 w-5 border-t border-dashed border-amber-400" />
                          0.0 MW Line
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          const next = !complianceAutoFit;
                          setComplianceAutoFit(next);
                          try {
                            localStorage.setItem(COMPLIANCE_AUTOFIT_STORAGE_KEY, next ? 'on' : 'off');
                          } catch {
                            // ignore
                          }
                        }}
                        className="rounded-lg border px-2.5 py-1 text-[10px] font-bold transition-all hover:brightness-110"
                        style={{
                          backgroundColor: complianceAutoFit
                            ? 'rgba(56, 189, 248, 0.16)'
                            : 'var(--theme-input)',
                          borderColor: complianceAutoFit
                            ? 'rgba(56, 189, 248, 0.45)'
                            : 'var(--theme-border)',
                          color: complianceAutoFit ? 'var(--theme-glow)' : 'var(--theme-sub)',
                        }}
                        title={
                          complianceAutoFit
                            ? 'Auto Fit is ON (Y-axis scaled tightly to min/max MW). Click for Zoom Out.'
                            : 'Auto Fit is OFF (Y-axis zoomed out with 0 MW baseline). Click to Auto Fit.'
                        }
                      >
                        {complianceAutoFit ? 'Auto Fit: ON' : 'Auto Fit: OFF'}
                      </button>

                      {(
                        [
                          { id: '12', label: '1h (12)' },
                          { id: '36', label: '3h (36)' },
                          { id: 'all', label: `All (${sortedPoints.length})` },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => {
                            setHoveredComplianceIdx(null);
                            setComplianceRange(opt.id);
                          }}
                          className="rounded-lg border px-2 py-1 text-[10px] font-bold"
                          style={{
                            backgroundColor:
                              complianceRange === opt.id ? 'var(--theme-acc1)' : 'var(--theme-input)',
                            borderColor:
                              complianceRange === opt.id ? 'var(--theme-acc1)' : 'var(--theme-border)',
                            color: complianceRange === opt.id ? '#FFFFFF' : 'var(--theme-sub)',
                          }}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {visiblePoints.length === 0 ? (
                    <div className="flex h-[260px] flex-col items-center justify-center gap-2 text-center opacity-75">
                      {complianceLoading ? (
                        <>
                          <RefreshCw className="h-6 w-6 animate-spin" style={{ color: 'var(--theme-glow)' }} />
                          <div className="text-xs font-bold">Reading Compliance tab from {selectedBrowserLabel}...</div>
                        </>
                      ) : (
                        <>
                          <Activity className="h-6 w-6" style={{ color: 'var(--theme-sub)' }} />
                          <div className="text-xs font-semibold" style={{ color: 'var(--theme-sub)' }}>
                            No Compliance intervals captured yet. Click <strong>Refresh Now</strong> once MPI is open.
                          </div>
                        </>
                      )}
                    </div>
                  ) : (
                    <div className="w-full overflow-hidden">
                      <svg
                        viewBox={`0 0 ${chartW} ${chartH}`}
                        className="h-auto w-full select-none"
                        onMouseLeave={() => setHoveredComplianceIdx(null)}
                        onMouseMove={(e) => {
                          if (visiblePoints.length === 0) return;
                          const rect = e.currentTarget.getBoundingClientRect();
                          const relX = ((e.clientX - rect.left) / rect.width) * chartW;
                          const clamped = Math.max(padL, Math.min(chartW - padR, relX));
                          const idx =
                            visiblePoints.length === 1
                              ? 0
                              : Math.round(((clamped - padL) / plotW) * (visiblePoints.length - 1));
                          setHoveredComplianceIdx(
                            Math.max(0, Math.min(visiblePoints.length - 1, idx))
                          );
                        }}
                      >
                        <defs>
                          <linearGradient id="actualAreaGrad" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#10B981" stopOpacity="0.28" />
                            <stop offset="65%" stopColor="#10B981" stopOpacity="0.08" />
                            <stop offset="100%" stopColor="#10B981" stopOpacity="0.0" />
                          </linearGradient>
                          <clipPath id="compliancePlotClip">
                            <rect x={padL - 4} y={padT - 8} width={plotW + 8} height={plotH + 16} />
                          </clipPath>
                        </defs>

                        {/* Horizontal Y gridlines & labels */}
                        {yTicks.map((t, i) => (
                          <g key={i}>
                            <line
                              x1={padL}
                              y1={t.y}
                              x2={chartW - padR}
                              y2={t.y}
                              stroke="currentColor"
                              strokeOpacity="0.12"
                              strokeDasharray="3 4"
                            />
                            <text
                              x={padL - 8}
                              y={t.y + 3.5}
                              textAnchor="end"
                              fontSize="10"
                              fill={t.val < 0 ? '#FB7185' : 'currentColor'}
                              fillOpacity={t.val < 0 ? '0.9' : '0.65'}
                              fontFamily="monospace"
                            >
                              {t.val.toFixed(1)}
                            </text>
                          </g>
                        ))}

                        {/* Explicit 0.0 MW Zero Baseline when zoomed into negative range */}
                        {yMin < 0 && yMax > 0 && (
                          <g>
                            <line
                              x1={padL}
                              y1={yFor(0)}
                              x2={chartW - padR}
                              y2={yFor(0)}
                              stroke="#F59E0B"
                              strokeOpacity="0.55"
                              strokeWidth="1.25"
                              strokeDasharray="5 3"
                            />
                            <text
                              x={padL - 8}
                              y={yFor(0) + 3.5}
                              textAnchor="end"
                              fontSize="9.5"
                              fontWeight="bold"
                              fill="#FBBF24"
                              fontFamily="monospace"
                            >
                              0.0
                            </text>
                          </g>
                        )}

                        {/* X-axis Interval End labels */}
                        {visiblePoints.map((pt, idx) => {
                          const isEdge = idx === 0 || idx === visiblePoints.length - 1;
                          if (!isEdge && idx % xStep !== 0) return null;
                          if (isEdge && idx !== 0 && idx % xStep !== 0 && visiblePoints.length > 6 && idx - Math.floor((idx - 1) / xStep) * xStep < 2) {
                            return null;
                          }
                          return (
                            <text
                              key={`x_${idx}`}
                              x={xFor(idx)}
                              y={chartH - 12}
                              textAnchor="middle"
                              fontSize="10"
                              fill="currentColor"
                              fillOpacity="0.68"
                              fontFamily="monospace"
                            >
                              {formatIntervalShortLabel(pt.intervalEnd)}
                            </text>
                          );
                        })}

                        {/* Vertical crosshair on hover/selected/latest */}
                        {visiblePoints[activeIdxForMarker] && (
                          <line
                            x1={xFor(activeIdxForMarker)}
                            y1={padT}
                            x2={xFor(activeIdxForMarker)}
                            y2={padT + plotH}
                            stroke="#F8FAFC"
                            strokeOpacity={
                              hoveredComplianceIdx !== null || matchedTargetVisibleIdx >= 0
                                ? '0.4'
                                : '0.12'
                            }
                            strokeDasharray="4 4"
                          />
                        )}

                        {/* Probable Breach Flag continuous span highlight (prev point -> current point) */}
                        {visiblePoints.map((p, idx) => {
                          const flag = formatProbableBreachFlag(p.probableBreach);
                          if (flag === '--') return null;
                          const isFocused = idx === activeIdxForMarker;
                          const cx = xFor(idx);
                          const spanX1 =
                            visiblePoints.length <= 1 ? padL : idx === 0 ? cx : xFor(idx - 1);
                          const spanX2 = visiblePoints.length <= 1 ? padL + plotW : cx;
                          const spanW = Math.max(0, spanX2 - spanX1);
                          const showTopLabel =
                            flag === 'Y' || isFocused || visiblePoints.length <= 24;
                          return (
                            <g key={`pb_${idx}`}>
                              {spanW > 0 && (
                                <rect
                                  x={spanX1}
                                  y={padT}
                                  width={spanW}
                                  height={plotH}
                                  shapeRendering="crispEdges"
                                  fill={flag === 'Y' ? '#F43F5E' : '#10B981'}
                                  fillOpacity={
                                    flag === 'Y'
                                      ? isFocused
                                        ? '0.26'
                                        : '0.16'
                                      : isFocused
                                        ? '0.18'
                                        : '0.09'
                                  }
                                />
                              )}
                              {showTopLabel && (
                                <g transform={`translate(${cx}, ${padT - 13})`}>
                                  <circle
                                    r={isFocused ? 8 : 6.5}
                                    fill={flag === 'Y' ? '#E11D48' : '#065F46'}
                                    fillOpacity={flag === 'Y' ? '0.92' : isFocused ? '0.9' : '0.6'}
                                    stroke={flag === 'Y' ? '#FDA4AF' : '#6EE7B7'}
                                    strokeWidth={isFocused ? '1.2' : '0.7'}
                                  />
                                  <text
                                    y="3"
                                    textAnchor="middle"
                                    fontSize="8.5"
                                    fontWeight="bold"
                                    fill="#FFFFFF"
                                    fontFamily="monospace"
                                  >
                                    {flag}
                                  </text>
                                </g>
                              )}
                            </g>
                          );
                        })}

                        {/* Actual Output Smooth Area + Solid Curve */}
                        <g clipPath="url(#compliancePlotClip)">
                          {actualArea && (
                            <path
                              d={actualArea}
                              fill="url(#actualAreaGrad)"
                              style={{ transition: 'd 220ms ease-out' }}
                            />
                          )}
                          {actualPath && (
                            <path
                              d={actualPath}
                              fill="none"
                              stroke="#10B981"
                              strokeWidth="2.75"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              style={{ transition: 'd 220ms ease-out' }}
                            />
                          )}

                          {/* Market DOT Smooth Dashed Curve */}
                          {dotPath && (
                            <path
                              d={dotPath}
                              fill="none"
                              stroke="#38BDF8"
                              strokeWidth="2.2"
                              strokeDasharray="7 5"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                              style={{ transition: 'd 220ms ease-out' }}
                            />
                          )}
                        </g>

                        {/* Point Dots with soft focus halo */}
                        {visiblePoints.map((p, idx) => {
                          const isFocused = idx === activeIdxForMarker;
                          const hasNegative =
                            (p.actualOutput !== null && p.actualOutput < 0) ||
                            (p.marketDot !== null && p.marketDot < 0);
                          const cx = xFor(idx);
                          if (!isFocused && !hasNegative && visiblePoints.length > 48) return null;
                          return (
                            <g key={`dots_${idx}`}>
                              {p.marketDot !== null && (
                                <>
                                  {isFocused && (
                                    <circle
                                      cx={cx}
                                      cy={yFor(p.marketDot)}
                                      r={9}
                                      fill={p.marketDot < 0 ? '#FB7185' : '#38BDF8'}
                                      fillOpacity="0.2"
                                    />
                                  )}
                                  <circle
                                    cx={cx}
                                    cy={yFor(p.marketDot)}
                                    r={isFocused ? 5 : 2.25}
                                    fill={p.marketDot < 0 ? '#FB7185' : '#38BDF8'}
                                    stroke="#090D16"
                                    strokeWidth={isFocused ? 1.5 : 0.75}
                                    style={{ transition: 'r 140ms ease-out, cx 140ms ease-out, cy 140ms ease-out' }}
                                  />
                                </>
                              )}
                              {p.actualOutput !== null && (
                                <>
                                  {isFocused && (
                                    <circle
                                      cx={cx}
                                      cy={yFor(p.actualOutput)}
                                      r={10}
                                      fill={p.actualOutput < 0 ? '#FB7185' : '#10B981'}
                                      fillOpacity="0.22"
                                    />
                                  )}
                                  <circle
                                    cx={cx}
                                    cy={yFor(p.actualOutput)}
                                    r={isFocused ? 5.5 : hasNegative ? 3.5 : 2.25}
                                    fill={p.actualOutput < 0 ? '#FB7185' : '#10B981'}
                                    stroke="#090D16"
                                    strokeWidth={isFocused ? 1.5 : 0.75}
                                    style={{ transition: 'r 140ms ease-out, cx 140ms ease-out, cy 140ms ease-out' }}
                                  />
                                </>
                              )}
                            </g>
                          );
                        })}

                        {/* Hover Readout Box */}
                        {hoveredComplianceIdx !== null && visiblePoints[hoveredComplianceIdx] && (() => {
                          const hp = visiblePoints[hoveredComplianceIdx];
                          const hpBreach = formatProbableBreachFlag(hp.probableBreach);
                          const boxW = 192;
                          const boxH = 84;
                          const anchorX = xFor(hoveredComplianceIdx);
                          const boxX =
                            anchorX + boxW + 16 > chartW - padR
                              ? anchorX - boxW - 12
                              : anchorX + 12;
                          return (
                            <g transform={`translate(${boxX}, ${padT + 4})`}>
                              <rect
                                width={boxW}
                                height={boxH}
                                rx="10"
                                fill="rgba(9, 13, 22, 0.92)"
                                stroke={
                                  hpBreach === 'Y'
                                    ? 'rgba(251, 113, 133, 0.65)'
                                    : 'rgba(148, 163, 184, 0.35)'
                                }
                              />
                              <text x="10" y="18" fontSize="10.5" fontWeight="bold" fill="#F8FAFC" fontFamily="monospace">
                                Interval: {hp.intervalEnd}
                              </text>
                              <text x="10" y="37" fontSize="10.5" fontWeight="bold" fill="#38BDF8" fontFamily="monospace">
                                Market DOT: {hp.marketDot !== null ? `${hp.marketDot.toFixed(2)} MW` : '--'}
                              </text>
                              <text x="10" y="55" fontSize="10.5" fontWeight="bold" fill="#34D399" fontFamily="monospace">
                                Actual Out: {hp.actualOutput !== null ? `${hp.actualOutput.toFixed(2)} MW` : '--'}
                              </text>
                              <text
                                x="10"
                                y="73"
                                fontSize="10.5"
                                fontWeight="bold"
                                fill={
                                  hpBreach === 'Y'
                                    ? '#FB7185'
                                    : hpBreach === 'N'
                                      ? '#34D399'
                                      : '#94A3B8'
                                }
                                fontFamily="monospace"
                              >
                                Breach Flag: {hpBreach}
                              </text>
                            </g>
                          );
                        })()}
                      </svg>
                    </div>
                  )}
                </div>

                {/* Compliance Intervals Pop-Up Trigger Button */}
                {sortedPoints.length > 0 && (
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={openComplianceIntervalsPopup}
                      className="btn-3d inline-flex items-center gap-2 rounded-xl border px-3.5 py-2 text-xs font-extrabold transition-all hover:brightness-110 cursor-pointer"
                      style={{
                        backgroundColor: showComplianceIntervalsPopup
                          ? 'rgba(59, 130, 246, 0.2)'
                          : 'var(--theme-panel)',
                        borderColor: showComplianceIntervalsPopup
                          ? 'rgba(59, 130, 246, 0.55)'
                          : 'var(--theme-border)',
                        color: 'var(--theme-text)',
                      }}
                    >
                      <Table2
                        className="h-4 w-4 shrink-0"
                        style={{ color: showComplianceIntervalsPopup ? '#60A5FA' : 'var(--theme-glow)' }}
                      />
                      <span>Compliance Intervals ({sortedPoints.length})</span>
                      <span
                        className="text-[10px] font-semibold"
                        style={{ color: 'var(--theme-sub)' }}
                      >
                        {showComplianceIntervalsPopup
                          ? '· Close Window'
                          : isDesktop
                            ? '· Open Separate Movable Window'
                            : '· Open Movable Table'}
                      </span>
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Web fallback: Movable Floating Pop-Up Window for Compliance Intervals (Desktop uses detached OS BrowserWindow so it drags outside the app) */}
            {!isDesktop &&
              showComplianceIntervalsPopup &&
              sortedPoints.length > 0 &&
              createPortal(
                <div
                  ref={compliancePopupRef}
                  role="dialog"
                  aria-label="Compliance Intervals Table"
                  className="fixed z-[999] flex w-[840px] max-w-[96vw] max-h-[82vh] flex-col overflow-hidden rounded-2xl border shadow-2xl animate-fade-in"
                  style={{
                    left: compliancePopupPos ? compliancePopupPos.x : 24,
                    top: compliancePopupPos ? compliancePopupPos.y : 64,
                    backgroundColor: 'var(--theme-card)',
                    borderColor: 'var(--theme-border)',
                    color: 'var(--theme-text)',
                    boxShadow: '0 24px 48px -12px rgba(0, 0, 0, 0.78)',
                  }}
                  onClick={(e) => e.stopPropagation()}
                >
                  <div
                    onPointerDown={startCompliancePopupDrag}
                    className="flex shrink-0 cursor-move select-none items-center justify-between gap-3 border-b px-4 py-2.5"
                    style={{
                      backgroundColor: 'var(--theme-panel)',
                      borderColor: 'var(--theme-border)',
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <Move className="h-4 w-4 shrink-0" style={{ color: 'var(--theme-glow)' }} />
                      <div className="min-w-0">
                        <div className="truncate text-xs font-extrabold leading-tight">
                          Compliance Intervals ({sortedPoints.length})
                        </div>
                        <div className="truncate text-[10px]" style={{ color: 'var(--theme-sub)' }}>
                          Drag header to move · Newest first
                        </div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={() => setShowComplianceIntervalsPopup(false)}
                      className="rounded-lg border p-1.5 hover:bg-white/10 cursor-pointer"
                      style={{ borderColor: 'var(--theme-border)' }}
                      aria-label="Close Compliance Intervals window"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </div>

                  <div className="min-h-0 flex-1 overflow-auto">
                    <ComplianceIntervalsTable
                      points={sortedPoints}
                      intervalHeader={complianceData?.complianceColumns?.intervalHeader || 'Interval End'}
                      probableBreachHeader={
                        complianceData?.complianceColumns?.probableBreachHeader ||
                        'Probable Breach Flag'
                      }
                      targetTimeMinutes={targetTimeMinutes}
                    />
                  </div>
                </div>,
                document.body
              )}
          </div>
        );
      })()}

      <Option4HelpModal
        isOpen={showHelpModal}
        onClose={() => setShowHelpModal(false)}
        onLog={onLog}
      />

    </OptionShell>
  );
};
