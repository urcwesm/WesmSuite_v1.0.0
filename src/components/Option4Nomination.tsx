import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowDownRight,
  ArrowUpRight,
  Bell,
  CheckCircle2,
  Clock,
  Crosshair,
  Download,
  Eraser,
  FileCode2,
  Folder,
  FolderOpen,
  Info,
  Menu,
  Minus,
  PlugZap,
  Radio,
  RefreshCw,
  RotateCcw,
  Timer,
  Upload,
  Volume2,
  VolumeX,
  X,
  XCircle,
} from 'lucide-react';
import { GeneratedReportRecord } from '../types/wesm';
import { getTodayIso, getTomorrowIso } from '../utils/dateHelpers';
import {
  compressNominationGrid,
  intervalIndexToLabel,
} from '../utils/wesmGenerators';
import { exportFilesToOutputFolder } from '../utils/outputDirectory';
import { getOptionLayoutStyle } from '../utils/optionLayoutStyle';
import { getLayoutProfile } from './DashboardLayouts';
import { GenerationProgressOverlay } from './GenerationProgressOverlay';
import { OptionShell } from './OptionShell';

interface Option4NominationProps {
  layoutId?: string;
  outputDirectory?: string;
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

function isComplianceFlagActive(raw?: string): boolean {
  const t = String(raw || '').trim();
  if (!t) return false;
  const parts = t
    .split(/\s*\/\s*|\s*,\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length === 0) return false;
  return parts.some(
    (p) => !/^(-|--|n\/?a|no|n|false|0(?:\.0+)?|none|normal|clear|compliant|ok)$/i.test(p)
  );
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
const RTD_MODE_STORAGE_KEY = 'urc_wesm_opt4_rtd_mode_v1';
const RTD_SOUND_STORAGE_KEY = 'urc_wesm_opt4_rtd_sound_v1';
const COMPLIANCE_AUTOFIT_STORAGE_KEY = 'urc_wesm_opt4_compliance_autofit_v1';
const COMPLIANCE_RANGE_STORAGE_KEY = 'urc_wesm_opt4_compliance_range_v1';
const COMPLIANCE_AUTOREFRESH_STORAGE_KEY = 'urc_wesm_opt4_compliance_autorefresh_v1';
const COMPLIANCE_FILTER_MODE_STORAGE_KEY = 'urc_wesm_opt4_compliance_filter_mode_v1';
const INTERVAL_HEADERS = ['05', '10', '15', '20', '25', '30', '35', '40', '45', '50', '55', '00'];
const MAX_MW = 19.7;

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

function clampMw(raw: number): number {
  return Math.max(0, Math.min(MAX_MW, Math.round(raw * 10000) / 10000));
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
        date: parsed.date || fallback.date,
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
        date: parsed.date || fallback.date,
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
  const [liveNow, setLiveNow] = useState<Date>(() => new Date());

  // Real PS1 Desktop status (calibration + registry template)
  const [calibration, setCalibration] = useState<SavedCalibration | null>(null);
  const [templateAvailable, setTemplateAvailable] = useState<boolean | null>(null);
  const [bridgeStatus, setBridgeStatus] = useState<{
    connected: boolean;
    mpiTabOpen: boolean;
    tabTitle: string;
    extensionVersion: string;
    bridgePort: number;
  }>({
    connected: false,
    mpiTabOpen: false,
    tabTitle: '',
    extensionVersion: '',
    bridgePort: 47821,
  });
  const [showFirefoxSetup, setShowFirefoxSetup] = useState<boolean>(false);
  const [showComplianceGraph, setShowComplianceGraph] = useState<boolean>(false);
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
  const [noticeDialog, setNoticeDialog] = useState<NoticeDialogState | null>(null);
  const [rtdTimerEnabled, setRtdTimerEnabled] = useState<boolean>(() => loadSavedRtdTimerEnabled());
  const [showToolsMenu, setShowToolsMenu] = useState<boolean>(false);
  const toolsMenuRef = useRef<HTMLDivElement>(null);
  const [rtdMode, setRtdMode] = useState<RtdTimingMode>(() => loadSavedRtdMode());
  const [rtdSoundEnabled, setRtdSoundEnabled] = useState<boolean>(() => loadSavedRtdSound());
  const [extSetupBusy, setExtSetupBusy] = useState<boolean>(false);
  const [extSetupProgress, setExtSetupProgress] = useState<{
    percent: number;
    label: string;
    state: 'idle' | 'running' | 'done' | 'fallback' | 'error';
  }>({ percent: 0, label: 'Ready to connect Firefox', state: 'idle' });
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
  const lastSeenActiveIdxRef = useRef<number | null>(null);
  const alertedRtdKeysRef = useRef<Set<string>>(new Set());
  const complianceLoadingRef = useRef<boolean>(false);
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

  // Snap progress bar to 100% green the moment Firefox connects
  useEffect(() => {
    if (bridgeStatus.connected && showFirefoxSetup) {
      setExtSetupProgress({
        percent: 100,
        label: `Connected${bridgeStatus.extensionVersion ? ` (v${bridgeStatus.extensionVersion})` : ''} & ready!`,
        state: 'done',
      });
      setExtSetupNotice(null);
    }
  }, [bridgeStatus.connected, bridgeStatus.extensionVersion, showFirefoxSetup]);

  const handleQuickFirefoxSetup = async () => {
    setExtSetupBusy(true);
    setExtSetupNotice(null);

    // If already connected, silently verify live status without reopening Firefox
    if (bridgeStatus.connected) {
      setExtSetupProgress({ percent: 30, label: 'Checking Firefox connection...', state: 'running' });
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

  const refreshBridgeStatus = async () => {
    try {
      const res = await fetch('/api/mpi-bridge/status', { cache: 'no-store' });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.ok) {
        setBridgeStatus({
          connected: Boolean(data.connected),
          mpiTabOpen: Boolean(data.mpiTabOpen),
          tabTitle: typeof data.tabTitle === 'string' ? data.tabTitle : '',
          extensionVersion: typeof data.extensionVersion === 'string' ? data.extensionVersion : '',
          bridgePort: Number(data.bridgePort) || 47821,
        });
      }
    } catch {
      // ignore transient network failures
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
    const handleClickOutside = (e: MouseEvent) => {
      if (toolsMenuRef.current && !toolsMenuRef.current.contains(e.target as Node)) {
        setShowToolsMenu(false);
      }
    };
    window.addEventListener('mousedown', handleClickOutside);
    return () => window.removeEventListener('mousedown', handleClickOutside);
  }, []);

  // Global mouseup listener to cleanly end drag selection even outside table
  useEffect(() => {
    const handleUp = () => setIsDragging(false);
    window.addEventListener('mouseup', handleUp);
    return () => window.removeEventListener('mouseup', handleUp);
  }, []);

  // Real-time 24-hour clock ticker (updates every second)
  useEffect(() => {
    const timer = window.setInterval(() => {
      setLiveNow(new Date());
    }, 1000);
    return () => window.clearInterval(timer);
  }, []);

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

  const commitTypingBuffer = () => {
    if (!typingBuffer) return;
    const num = parseFloat(typingBuffer);
    if (Number.isFinite(num)) {
      const { count, clamped } = applyValueToSelection(num);
      const cappedNote = num > MAX_MW ? ` (capped at ${MAX_MW} MW)` : '';
      setPasteFeedback(`Applied ${clamped} MW to ${count} cell(s)${cappedNote}.`);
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

    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') return;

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
    let invalidCount = 0;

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
          if (!cleaned) continue;
          const num = parseFloat(cleaned);
          if (Number.isFinite(num) && num >= 0 && num <= MAX_MW) {
            next[targetH][targetM] = clampMw(num);
            pastedCount++;
          } else {
            invalidCount++;
          }
        }
      }
      return next;
    });

    if (pastedCount > 0) {
      const skipNote = invalidCount > 0 ? ` (${invalidCount} out-of-range skipped)` : '';
      setPasteFeedback(
        `Pasted ${pastedCount} cell(s) starting at ${startH + 1}:${INTERVAL_HEADERS[startM]}${skipNote}`
      );
      onLog(`Pasted ${pastedCount} Excel MW value(s) into Option 4 grid`, 'success');
      setTimeout(() => setPasteFeedback(''), 3500);
    } else {
      setPasteFeedback(`No valid MW values (0–${MAX_MW}) found in clipboard.`);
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

    // Reset RTD Dispatch Timer defaults (Enabled ON, Exact mode, Sound ON)
    setRtdTimerEnabled(true);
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

    // Persist Option 4 defaults immediately (leaves all other options & app settings untouched)
    try {
      localStorage.setItem(DAILY_STORAGE_KEY, JSON.stringify({ date: todayIso, grid: defaultGrid }));
      localStorage.setItem(DAP_STORAGE_KEY, JSON.stringify({ date: tomorrowIso, grid: createFilledGrid(MAX_MW) }));
      localStorage.setItem(ACTIVE_TAB_STORAGE_KEY, 'daily');
      localStorage.setItem(RTD_TIMER_ENABLED_STORAGE_KEY, 'on');
      localStorage.setItem(RTD_MODE_STORAGE_KEY, 'exact');
      localStorage.setItem(RTD_SOUND_STORAGE_KEY, 'on');
      localStorage.setItem(COMPLIANCE_AUTOFIT_STORAGE_KEY, 'off');
      localStorage.setItem(COMPLIANCE_RANGE_STORAGE_KEY, 'all');
      localStorage.setItem(COMPLIANCE_AUTOREFRESH_STORAGE_KEY, 'on');
      localStorage.setItem(COMPLIANCE_FILTER_MODE_STORAGE_KEY, 'live');
    } catch {
      // ignore storage errors
    }

    onLog('Reset Option 4 (Nomination Updater) settings and grids to default.', 'info');
    setNoticeDialog({
      title: 'Option 4 Reset to Default',
      message:
        'All Nomination Updater settings and grids have been reset to default (19.7 MW grids, RTD Timer ON · Exact · Sound ON, Compliance Graph Auto Fit OFF). Other app modules and settings were not changed.',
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
          '1-Click Firefox calibration looks for your open Working - MPI - window and only runs inside the Windows Desktop (.exe) app.',
        variant: 'info',
      });
      return;
    }

    setBusyState({
      title: 'Silent 1-Click Calibration',
      stage: 'Check the Windows prompt, then click once on the Upload Bid icon in Firefox.',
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
        message: res?.message || 'Unable to save Firefox button calibration.',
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
        const statusRes = await fetch('/api/mpi-bridge/status', { cache: 'no-store' });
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
              bridgePort: Number(statusData.bridgePort) || 47821,
            });
          }
        }
      } catch {
        // use cached status
      }

      if (!latestConnected) {
        setComplianceError(
          'Firefox MPI Bridge extension is not connected. Open "Firefox Setup" to load or reload v1.9.11 in Firefox.'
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
              setComplianceError(result.message || 'No open MPI URL tabs found in Firefox.');
              return;
            }
            setComplianceData(result);
            if (isLiveRequest) {
              setComplianceTargetDate(getLocalTodayIso());
              setComplianceTargetTime(getLiveMarketEndTimeStr());
            }
            if ((result.compliancePoints?.length || 0) === 0) {
              const dbg = result.switchDebug;
              const outdatedNote =
                latestExtVer && latestExtVer !== '1.9.11'
                  ? ` (Firefox is still running v${latestExtVer} — update via Firefox Setup and refresh your MPI tab)`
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
        'Timed out waiting for Firefox extension (make sure you reloaded v1.9.11 in Firefox).'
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
          void handleFetchCompliance({
            loadIfNeeded: true,
            refreshCompliance: true,
            silent: true,
          });
          return 60;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showComplianceGraph, complianceAutoRefresh]);

  const handleUploadFile = async () => {
    // 1. Check live Firefox Companion Extension status
    let latestBridge = bridgeStatus;
    try {
      const statusRes = await fetch('/api/mpi-bridge/status', { cache: 'no-store' });
      if (statusRes.ok) {
        const statusData = await statusRes.json();
        if (statusData?.ok) {
          latestBridge = {
            connected: Boolean(statusData.connected),
            mpiTabOpen: Boolean(statusData.mpiTabOpen),
            tabTitle: typeof statusData.tabTitle === 'string' ? statusData.tabTitle : '',
            extensionVersion:
              typeof statusData.extensionVersion === 'string' ? statusData.extensionVersion : '',
            bridgePort: Number(statusData.bridgePort) || 47821,
          };
          setBridgeStatus(latestBridge);
        }
      }
    } catch {
      // keep last known status
    }

    if (!latestBridge.connected) {
      setShowFirefoxSetup(true);
      onLog('Firefox MPI Bridge extension is not connected yet — opened Firefox Setup.', 'warn');
      return;
    }

    if (!latestBridge.mpiTabOpen) {
      setNoticeDialog({
        title: 'MPI Window Not Found',
        message:
          'No open Firefox window with - MPI - in the title was found. Please open it in Firefox first.',
        variant: 'error',
      });
      onLog('No open - MPI - window found in Firefox.', 'warn');
      return;
    }

    if (!isDesktop || !window.desktopAPI?.opt4ExportXml) {
      setNoticeDialog({
        title: 'Windows Desktop App Required',
        message:
          'Firefox Bridge is connected and ready, but exporting the real NMMS XML runs your embedded Excel macro (Option4TemplateRaw) inside the Windows Desktop (.exe) app.',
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
      title: 'Attaching XML in Firefox',
      stage: `Sending ${exported.fileName} to Bid/Offer in Firefox (safe to move or click your mouse)...`,
    });

    try {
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
          message: enqData?.message || 'Failed to queue XML for Firefox attachment.',
          variant: 'error',
        });
        if (enqData?.message) onLog(enqData.message, 'error');
        return;
      }

      const deadline = Date.now() + 26000;
      let finalResult: { ok: boolean; code?: string; message?: string } | null = null;
      while (Date.now() < deadline) {
        await new Promise((r) => setTimeout(r, 300));
        const pollRes = await fetch(`/api/mpi-bridge/result/${encodeURIComponent(enqData.jobId)}`, {
          cache: 'no-store',
        });
        if (!pollRes.ok) continue;
        const pollData = await pollRes.json();
        if (pollData?.ok && pollData.pending === false && pollData.result) {
          finalResult = pollData.result;
          break;
        }
      }

      setBusyState(null);
      if (!finalResult) {
        setNoticeDialog({
          title: 'Firefox Extension Timed Out',
          message:
            'Did not receive a reply from Firefox. Make sure the - MPI - tab is open and refreshed after loading the extension.',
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
        `Attached ${exported.fileName} in Firefox! Stopped safely before Submit.`;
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
      onLog(`Firefox bridge error: ${msg}`, 'error');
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

  const gridCardEl = (
    <div
      ref={gridContainerRef}
      tabIndex={0}
      onKeyDown={handleGridKeyDown}
      onCopy={handleGridCopy}
      onPaste={handleGridPaste}
      className={`${
        isHorizontalTelemetry ? 'mx-auto w-fit max-w-full' : 'self-start max-w-full'
      } overflow-x-auto ${cardFrameClass} outline-none focus:ring-2 focus:ring-sky-500/40`}
      style={{ backgroundColor: cardBg, borderColor }}
    >
      <table className="w-auto table-fixed border-collapse select-none text-center font-grid-nums text-[11px]">
        <colgroup>
          <col className="w-[38px]" />
          {INTERVAL_HEADERS.map((hdr) => (
            <col key={hdr} className="w-[50px]" />
          ))}
        </colgroup>
        <thead>
          <tr
            className="h-[22px]"
            style={{ backgroundColor: panelBg, color: 'var(--theme-sub)' }}
          >
            <th
              className="h-[22px] border-b border-r p-0 text-center text-[10px] font-bold"
              style={{ borderColor }}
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
                          autoFocus
                          value={inlineEditing.text}
                          onChange={(e) => setInlineEditing({ h, m, text: e.target.value })}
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
  );

  const blocksCardEl = (
    <div
      className={`flex ${isHorizontalTelemetry ? 'min-h-[175px] max-h-[210px]' : 'min-h-[210px] flex-1'} flex-col ${cardFrameClass} p-3.5`}
      style={{ backgroundColor: cardBg, borderColor }}
    >
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
        <h3 className="font-display text-sm font-extrabold">
          {optStyle.isHighContrast ? '01. ' : ''}Compressed Schedule Blocks ({blocks.length})
        </h3>
        <span className="font-mono-tabular text-[10.5px] font-semibold" style={{ color: 'var(--theme-sub)' }}>
          288 intervals
        </span>
      </div>
      <div
        className={`min-h-[130px] flex-1 overflow-y-auto ${optStyle.subPanelClass}`}
        style={{ borderColor, backgroundColor: panelBg }}
      >
        <table className="w-full border-collapse text-left text-xs">
          <thead className="sticky top-0 z-10">
            <tr style={{ backgroundColor: 'var(--theme-input)', color: 'var(--theme-text)' }}>
              <th className="border-b px-3 py-2 text-[11px] font-bold" style={{ borderColor }}>
                Block
              </th>
              <th className="border-b px-3 py-2 text-[11px] font-bold" style={{ borderColor }}>
                Window
              </th>
              <th className="border-b px-3 py-2 text-right text-[11px] font-bold" style={{ borderColor }}>
                Intv.
              </th>
              <th className="border-b px-3 py-2 text-right text-[11px] font-bold" style={{ borderColor }}>
                MW
              </th>
            </tr>
          </thead>
          <tbody className="divide-y font-mono-tabular" style={{ borderColor }}>
            {blocks.map((b, i) => (
              <tr
                key={`${b.startIdx}_${i}`}
                style={{
                  backgroundColor: i % 2 === 0 ? 'transparent' : 'rgba(128, 128, 128, 0.05)',
                }}
              >
                <td className="px-3 py-1.5 font-semibold" style={{ color: 'var(--theme-sub)' }}>
                  #{i + 1}
                </td>
                <td className="px-3 py-1.5 font-bold whitespace-nowrap" style={{ color: 'var(--theme-text)' }}>
                  {b.startTime} – {b.endTime}
                </td>
                <td className="px-3 py-1.5 text-right font-semibold" style={{ color: 'var(--theme-text)' }}>
                  {b.intervalCount}
                </td>
                <td className="px-3 py-1.5 text-right text-[13px] font-extrabold" style={{ color: 'var(--theme-glow)' }}>
                  {b.mw.toFixed(2)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );

  const clockCardEl = (
    <div
      className={`flex shrink-0 flex-col gap-2.5 ${cardFrameClass} p-3.5`}
      style={{ backgroundColor: cardBg, borderColor }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <Clock className="h-4 w-4 text-amber-500 shrink-0" />
          <h3 className="font-display text-xs font-bold">
            {optStyle.isHighContrast ? '02. ' : ''}Real-Time 24-Hr Clock
          </h3>
        </div>
        {isDaily && (
          <span className="inline-flex items-center gap-1.5 text-[10.5px] font-bold text-amber-500 dark:text-amber-400 whitespace-nowrap">
            <span className="h-2.5 w-2.5 rounded-sm border border-amber-500 bg-amber-500/40" />
            Active Cell
          </span>
        )}
      </div>

      <div
        className={`flex flex-1 flex-col items-center justify-center ${optStyle.subPanelClass} px-4 py-3 text-center`}
        style={{ backgroundColor: panelBg, borderColor }}
      >
        <div
          className={`font-mono-tabular ${isHorizontalTelemetry ? 'text-3xl xl:text-[38px]' : 'text-4xl sm:text-[42px]'} font-extrabold leading-none tracking-wider`}
          style={{ color: 'var(--theme-text)' }}
        >
          {liveTimeStr}
        </div>
        <div className="mt-1.5 text-xs font-semibold" style={{ color: 'var(--theme-sub)' }}>
          {liveDateStr}
        </div>
      </div>

      <div className="space-y-1">
        <div className="flex items-center justify-between text-[10.5px] font-semibold">
          <span style={{ color: 'var(--theme-sub)' }}>5-Min Interval Progress</span>
          <span className="font-mono-tabular text-amber-600 dark:text-amber-400">
            Next cell in {countdownStr}
          </span>
        </div>
        <div
          className="h-1.5 w-full overflow-hidden rounded-full border"
          style={{ backgroundColor: 'var(--theme-input)', borderColor }}
        >
          <div
            className="h-full rounded-full bg-amber-400 transition-all duration-500"
            style={{ width: `${intervalPct}%` }}
          />
        </div>
      </div>
    </div>
  );

  const rtdCardEl = isDaily && rtdTimerEnabled ? (
    <div
      className={`flex shrink-0 flex-col gap-2 ${cardFrameClass} p-3.5`}
      style={{ backgroundColor: cardBg, borderColor }}
    >
      <div className="flex flex-wrap items-center justify-between gap-1.5">
        <div className="flex items-center gap-1.5 min-w-0">
          <Timer
            className={`h-4 w-4 shrink-0 ${
              rtdSchedule.nextChange?.action === 'increase'
                ? 'text-emerald-500'
                : rtdSchedule.nextChange?.action === 'decrease'
                  ? 'text-rose-500'
                  : 'text-sky-500'
            }`}
          />
          <h3 className="font-display truncate text-xs font-bold">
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
            className="inline-flex h-[24px] items-center gap-1 rounded-lg border px-2 text-[10px] font-bold transition-colors hover:brightness-110"
            style={{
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
            className="inline-flex h-[24px] w-[24px] items-center justify-center rounded-lg border transition-colors hover:brightness-110"
            style={{
              backgroundColor: 'var(--theme-input)',
              borderColor,
              color: 'var(--theme-sub)',
            }}
          >
            <Bell className="h-3 w-3 shrink-0" />
          </button>
          <div
            className="inline-flex shrink-0 items-center rounded-lg border p-0.5 text-[10px] font-bold"
            style={{ backgroundColor: 'var(--theme-input)', borderColor }}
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
        <>
          <div
            className={`${optStyle.subPanelClass} px-3 py-2.5 space-y-2`}
            style={{ backgroundColor: panelBg, borderColor }}
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <div className="flex items-center gap-1 text-xs font-extrabold">
                  {rtdSchedule.nextChange.action === 'increase' ? (
                    <span className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400">
                      <ArrowUpRight className="h-4 w-4 shrink-0" />
                      Increase at {rtdSchedule.nextChange.range.start}
                      {rtdSchedule.nextChange.range.nextDay ? ' (+1d)' : ''}
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 text-rose-600 dark:text-rose-400">
                      <ArrowDownRight className="h-4 w-4 shrink-0" />
                      Decrease at {rtdSchedule.nextChange.range.start}
                      {rtdSchedule.nextChange.range.nextDay ? ' (+1d)' : ''}
                    </span>
                  )}
                </div>
                <div className="mt-0.5 font-mono-tabular text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                  {formatGridCell(rtdSchedule.nextChange.fromMw)} → {formatGridCell(rtdSchedule.nextChange.toMw)} MW ({formatDeltaMw(rtdSchedule.nextChange.delta)})
                </div>
              </div>
              <div className="shrink-0 text-right">
                <div
                  className={`font-mono-tabular text-xl font-extrabold leading-none ${
                    rtdSchedule.nextChange.action === 'decrease'
                      ? 'text-rose-600 dark:text-rose-400'
                      : 'text-emerald-600 dark:text-emerald-400'
                  }`}
                >
                  {formatTimerCountdown(rtdSchedule.nextChange.secLeft)}
                </div>
                <div className="mt-0.5 text-[9.5px] font-semibold" style={{ color: 'var(--theme-sub)' }}>
                  left
                </div>
              </div>
            </div>

            <div
              className="h-1.5 w-full overflow-hidden rounded-full border"
              style={{ backgroundColor: 'var(--theme-input)', borderColor }}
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
            <div className="space-y-1">
              <div className="text-[10px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Upcoming Changes ({rtdSchedule.upcomingChanges.length - 1})
              </div>
              <div
                className={`max-h-24 space-y-1 overflow-y-auto ${optStyle.subPanelClass} p-1.5`}
                style={{ backgroundColor: panelBg, borderColor }}
              >
                {rtdSchedule.upcomingChanges.slice(1).map((ch) => (
                  <div
                    key={ch.idx}
                    className="flex items-center justify-between gap-2 rounded-lg px-2 py-1 text-[10.5px]"
                    style={{ backgroundColor: cardBg }}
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
        </>
      ) : (
        <div
          className={`flex items-center justify-between gap-2 ${optStyle.subPanelClass} px-3 py-2.5 text-[11px] font-semibold`}
          style={{ backgroundColor: panelBg, borderColor, color: 'var(--theme-sub)' }}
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
    </div>
  ) : null;

  const telemetryStackEl = (
    <div className="flex min-h-0 min-w-0 flex-col gap-2.5">
      {blocksCardEl}
      {clockCardEl}
      {rtdCardEl}
    </div>
  );

  const horizontalTelemetryRowEl = (
    <div className={`grid gap-2.5 ${isDaily && rtdTimerEnabled ? 'lg:grid-cols-3' : 'lg:grid-cols-2'} items-stretch`}>
      {blocksCardEl}
      {clockCardEl}
      {rtdCardEl}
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
              title="Menu: RTD Dispatch Timer toggle, Compliance Graph, Firefox Setup & Reset Default"
            >
              <Menu className="h-3.5 w-3.5 shrink-0" />
              <span>Menu</span>
              {bridgeStatus.connected && bridgeStatus.mpiTabOpen && (
                <span className="h-2 w-2 rounded-full bg-emerald-400 shadow-[0_0_6px_rgba(52,211,153,0.95)]" />
              )}
            </button>

            {showToolsMenu && (
              <div
                className="absolute left-0 top-full z-40 mt-2 w-72 rounded-2xl border p-3 shadow-2xl space-y-2.5 animate-fade-in"
                style={{
                  backgroundColor: 'var(--theme-card)',
                  borderColor: 'var(--theme-border)',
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

                {/* 1. RTD Dispatch Timer Toggle Switch (panel shows on Daily Nomination only) */}
                <div
                  className="flex items-center justify-between gap-3 p-2.5 rounded-xl border shadow-xs"
                  style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <Clock
                      className="h-4 w-4 shrink-0"
                      style={{ color: rtdTimerEnabled ? 'var(--theme-glow)' : 'var(--theme-sub)' }}
                    />
                    <div className="min-w-0">
                      <div className="text-xs font-bold leading-snug">RTD Dispatch Timer</div>
                      <div
                        className="text-[10px] truncate"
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
                    className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                      rtdTimerEnabled ? 'bg-emerald-500' : 'bg-gray-600'
                    }`}
                    title={rtdTimerEnabled ? 'Click to turn RTD Timer OFF' : 'Click to turn RTD Timer ON'}
                  >
                    <span
                      className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                        rtdTimerEnabled ? 'translate-x-5' : 'translate-x-0'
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

                {/* Firefox Setup (available on both tabs) */}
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
                      <div className="text-xs font-bold leading-snug">Firefox Setup</div>
                      <div className="text-[10px] truncate" style={{ color: 'var(--theme-sub)' }}>
                        {bridgeStatus.connected && bridgeStatus.mpiTabOpen
                          ? 'Firefox Connected & Ready'
                          : bridgeStatus.connected
                            ? 'Extension loaded (open MPI tab)'
                            : '1-Click Bridge Setup'}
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
                          Reset Option 4 only to defaults
                        </div>
                      </div>
                    </div>
                  </button>
                </div>
              </div>
            )}
          </div>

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
                ? `Firefox: Connected${bridgeStatus.extensionVersion ? ` (v${bridgeStatus.extensionVersion})` : ''} · MPI Tab Open & Ready`
                : bridgeStatus.connected
                  ? 'Firefox: Connected · Open "- MPI -" tab in Firefox'
                  : 'Firefox: Not connected — Click "Firefox Setup" to connect'}
            </span>
            {isDesktop && templateAvailable === false && (
              <span className="text-red-500 dark:text-red-400">
                Option4TemplateRaw not found in Registry
              </span>
            )}
          </div>

          <div
            className={`flex items-center gap-3 ${optStyle.subPanelClass} px-3 py-1.5`}
            style={{ backgroundColor: panelBg, borderColor }}
          >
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
              className="h-2 flex-1 cursor-pointer"
              style={{ accentColor: gridAccent }}
            />
            <span className="font-mono-tabular text-[11px] font-bold whitespace-nowrap" style={{ color: 'var(--theme-glow)' }}>
              {intervalIndexToLabel(selectionBounds.minIdx)} → {intervalIndexToLabel(currentTimeIdx)} ({selectionBounds.count})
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
        <div className="flex flex-col gap-3">
          {horizontalTelemetryRowEl}
          {gridCardEl}
        </div>
      ) : optStyle.isConsole ? (
        <div className="flex flex-col gap-3">
          {gridCardEl}
          {horizontalTelemetryRowEl}
        </div>
      ) : isTelemetryLeft ? (
        <div className="grid min-h-0 flex-1 gap-3 lg:grid-cols-[minmax(0,1fr)_auto]">
          {telemetryStackEl}
          {gridCardEl}
        </div>
      ) : (
        <div
          className={`grid min-h-0 flex-1 gap-3 lg:grid-cols-[auto_minmax(0,1fr)] ${
            optStyle.isSplit ? 'lg:divide-x' : ''
          }`}
          style={optStyle.isSplit ? { borderColor } : undefined}
        >
          {gridCardEl}
          <div className={optStyle.isSplit ? 'lg:pl-3 flex flex-col min-h-0 min-w-0' : 'flex flex-col min-h-0 min-w-0'}>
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
                  Firefox MPI Bridge Setup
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

              <p
                className="rounded-xl border px-3 py-2 text-[11px] leading-relaxed"
                style={{
                  backgroundColor: 'rgba(14, 165, 233, 0.08)',
                  borderColor: 'rgba(56, 189, 248, 0.3)',
                  color: 'var(--theme-sub)',
                }}
              >
                <strong className="text-sky-300">Tip (No repeated certificate popups):</strong> In Firefox{' '}
                <em>Settings → Privacy &amp; Security → Certificates</em>, choose{' '}
                <strong style={{ color: 'var(--theme-text)' }}>Select one automatically</strong> (or check{' '}
                <strong style={{ color: 'var(--theme-text)' }}>Remember this decision</strong> on the prompt).
              </p>

              <div className="space-y-3 border-t pt-4" style={{ borderColor: 'var(--theme-border)' }}>
                <button
                  type="button"
                  disabled={extSetupBusy}
                  onClick={() => void handleQuickFirefoxSetup()}
                  className="btn-3d flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-sm font-extrabold text-white shadow-lg disabled:opacity-60"
                  style={{ backgroundColor: bridgeStatus.connected ? '#059669' : 'var(--theme-acc1)' }}
                >
                  {bridgeStatus.connected ? (
                    <CheckCircle2 className="h-4 w-4" />
                  ) : isDesktop ? (
                    <PlugZap className="h-4 w-4" />
                  ) : (
                    <Download className="h-4 w-4" />
                  )}
                  {extSetupBusy
                    ? bridgeStatus.connected
                      ? 'Checking connection...'
                      : 'Setting up Firefox...'
                    : bridgeStatus.connected
                      ? 'Connected — Refresh Status'
                      : isDesktop
                        ? '1-Click Firefox Setup'
                        : 'Download Firefox Bridge'}
                </button>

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
              <div className="flex justify-end">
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

        // Chart geometry
        const chartW = 860;
        const chartH = 310;
        const padL = 56;
        const padR = 24;
        const padT = 22;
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

        const buildPath = (getter: (p: ComplianceDataPoint) => number | null) => {
          let d = '';
          let penDown = false;
          visiblePoints.forEach((p, idx) => {
            const v = getter(p);
            if (v === null) {
              penDown = false;
              return;
            }
            const x = xFor(idx).toFixed(1);
            const y = yFor(v).toFixed(1);
            d += `${penDown ? 'L' : 'M'} ${x} ${y} `;
            penDown = true;
          });
          return d.trim();
        };

        const dotPath = buildPath((p) => p.marketDot);
        const actualPath = buildPath((p) => p.actualOutput);

        const buildAreaPath = (getter: (p: ComplianceDataPoint) => number | null) => {
          const coords: Array<{ x: number; y: number }> = [];
          visiblePoints.forEach((p, idx) => {
            const v = getter(p);
            if (v !== null) coords.push({ x: xFor(idx), y: yFor(v) });
          });
          if (coords.length < 2) return '';
          const baseLineY = zeroYClamped.toFixed(1);
          const lineSegs = coords.map((c) => `L ${c.x.toFixed(1)} ${c.y.toFixed(1)}`).join(' ');
          return `M ${coords[0].x.toFixed(1)} ${baseLineY} ${lineSegs} L ${coords[coords.length - 1].x.toFixed(1)} ${baseLineY} Z`;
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
                        Open Firefox Setup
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
                    <div className="text-[10px] font-bold uppercase tracking-wider" style={{ color: 'var(--theme-sub)' }}>
                      {hoveredComplianceIdx !== null
                        ? 'Hovered Interval End'
                        : complianceFilterMode === 'custom'
                          ? 'Selected Interval End'
                          : 'Latest Interval End'}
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
                          <div className="text-xs font-bold">Reading Compliance tab from Firefox...</div>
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
                            <stop offset="0%" stopColor="#10B981" stopOpacity="0.24" />
                            <stop offset="100%" stopColor="#10B981" stopOpacity="0.01" />
                          </linearGradient>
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

                        {/* Actual Output Area + Solid Line */}
                        {actualArea && <path d={actualArea} fill="url(#actualAreaGrad)" />}
                        {actualPath && (
                          <path
                            d={actualPath}
                            fill="none"
                            stroke="#10B981"
                            strokeWidth="2.75"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}

                        {/* Market DOT Crisp Dashed Line */}
                        {dotPath && (
                          <path
                            d={dotPath}
                            fill="none"
                            stroke="#38BDF8"
                            strokeWidth="2.25"
                            strokeDasharray="6 4"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        )}

                        {/* Point Dots (subtle when many points, clear on hover/latest/negative) */}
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
                                <circle
                                  cx={cx}
                                  cy={yFor(p.marketDot)}
                                  r={isFocused ? 5 : 2.5}
                                  fill={p.marketDot < 0 ? '#FB7185' : '#38BDF8'}
                                  stroke="#090D16"
                                  strokeWidth={isFocused ? 1.5 : 0.75}
                                />
                              )}
                              {p.actualOutput !== null && (
                                <circle
                                  cx={cx}
                                  cy={yFor(p.actualOutput)}
                                  r={isFocused ? 5.5 : hasNegative ? 3.5 : 2.5}
                                  fill={p.actualOutput < 0 ? '#FB7185' : '#10B981'}
                                  stroke="#090D16"
                                  strokeWidth={isFocused ? 1.5 : 0.75}
                                />
                              )}
                            </g>
                          );
                        })}

                        {/* Hover Readout Box */}
                        {hoveredComplianceIdx !== null && visiblePoints[hoveredComplianceIdx] && (() => {
                          const hp = visiblePoints[hoveredComplianceIdx];
                          const boxW = 186;
                          const boxH = 66;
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
                                stroke="rgba(148, 163, 184, 0.35)"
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
                            </g>
                          );
                        })()}
                      </svg>
                    </div>
                  )}
                </div>

                {/* Compliance Intervals Table (Newest First — Includes Probable Breach Flag) */}
                {sortedPoints.length > 0 && (
                  <div
                    className="overflow-hidden rounded-2xl border"
                    style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
                  >
                    <div
                      className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-[11px] font-bold"
                      style={{ borderColor: 'var(--theme-border)' }}
                    >
                      <span>Compliance Intervals ({sortedPoints.length})</span>
                      <span style={{ color: 'var(--theme-sub)' }}>
                        Showing Interval End, Market DOT, Actual Output &amp; Probable Breach Flag
                      </span>
                    </div>
                    <div className="max-h-[190px] overflow-auto">
                      <table className="w-full min-w-[460px] border-collapse text-left text-[11px]">
                        <thead className="sticky top-0 z-10" style={{ backgroundColor: 'var(--theme-input)' }}>
                          <tr>
                            <th className="border-b px-4 py-2 font-extrabold" style={{ borderColor: 'var(--theme-border)' }}>
                              {complianceData?.complianceColumns?.intervalHeader || 'Interval End'}
                            </th>
                            <th className="border-b px-4 py-2 font-extrabold text-sky-300" style={{ borderColor: 'var(--theme-border)' }}>
                              Market DOT (MW)
                            </th>
                            <th className="border-b px-4 py-2 font-extrabold text-emerald-300" style={{ borderColor: 'var(--theme-border)' }}>
                              Actual Output (MW)
                            </th>
                            <th className="border-b px-4 py-2 font-extrabold text-amber-300" style={{ borderColor: 'var(--theme-border)' }}>
                              {complianceData?.complianceColumns?.probableBreachHeader || 'Probable Breach Flag'}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {[...sortedPoints].reverse().map((pt, idx) => {
                            const pbText = String(pt.probableBreach || '').trim();
                            const pbActive = isComplianceFlagActive(pbText);
                            const isPickedRow =
                              targetTimeMinutes !== null &&
                              parseIntervalMinutes(pt.intervalEnd) === targetTimeMinutes;
                            return (
                              <tr
                                key={`${pt.intervalEnd}_${idx}`}
                                className={isPickedRow ? 'bg-sky-500/15' : 'hover:bg-white/5'}
                                style={{ borderBottom: '1px solid var(--theme-border)' }}
                              >
                                <td className="px-4 py-1.5 font-mono-tabular font-bold">
                                  {pt.intervalEnd}
                                  {isPickedRow && (
                                    <span className="ml-1.5 rounded bg-sky-500/25 px-1 py-0.5 text-[9px] font-extrabold text-sky-300">
                                      PICKED
                                    </span>
                                  )}
                                </td>
                                <td className="px-4 py-1.5 font-mono-tabular text-sky-300">
                                  {pt.marketDot !== null ? pt.marketDot.toFixed(2) : '--'}
                                </td>
                                <td className="px-4 py-1.5 font-mono-tabular text-emerald-300">
                                  {pt.actualOutput !== null ? pt.actualOutput.toFixed(2) : '--'}
                                </td>
                                <td className="px-4 py-1.5 font-mono-tabular">
                                  {pbText ? (
                                    <span
                                      className={
                                        pbActive
                                          ? 'inline-block rounded-md border border-amber-500/40 bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-extrabold text-amber-300'
                                          : 'font-semibold opacity-75'
                                      }
                                    >
                                      {pbText}
                                    </span>
                                  ) : (
                                    <span style={{ color: 'var(--theme-sub)' }}>--</span>
                                  )}
                                </td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </div>
            </div>
          </div>
        );
      })()}

    </OptionShell>
  );
};
