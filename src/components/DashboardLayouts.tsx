import React, { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  AreaChart,
  ArrowRight,
  ArrowUpFromLine,
  BarChart3,
  BarChartHorizontal,
  BellRing,
  BookOpen,
  CalendarClock,
  CalendarDays,
  CalendarRange,
  CheckSquare,
  ChevronRight,
  ClipboardList,
  Clock,
  CloudUpload,
  DatabaseBackup,
  FileBarChart2,
  FileCheck2,
  FileCode2,
  FileSpreadsheet,
  FileWarning,
  Flame,
  FolderOpen,
  Gauge,
  HardDrive,
  History,
  Layers,
  LineChart,
  Menu,
  NotebookPen,
  OctagonAlert,
  PieChart,
  Power,
  Radar,
  Radio,
  RotateCcw,
  Scale,
  ScrollText,
  Send,
  Settings,
  ShieldAlert,
  ShieldCheck,
  Siren,
  SlidersHorizontal,
  Table2,
  Terminal,
  Trash2,
  TrendingUp,
  UploadCloud,
  Workflow,
  ZapOff,
} from 'lucide-react';
import { GeneratedReportRecord, SessionLogEntry } from '../types/wesm';
import {
  computeWerWeekNumber,
  getTuesdayForWeekIso,
  getWeekdayName,
  toIsoDate,
} from '../utils/dateHelpers';
import {
  ActiveOutputFolderDisplay,
  LiveClockWerCard,
  ReportChecklistCard,
} from './DashboardSidebarWidgets';
import { useLeftPanel } from './LeftPanelContext';

export type DashboardModuleId = 'logsheet' | 'ser' | 'wer' | 'nomination';

export interface ModuleConfig {
  id: DashboardModuleId;
  title: string;
  shortTag: string;
  formatLabel: string;
  desc: string;
  accent: string;
  icon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
}

export interface LayoutProfile {
  id: string;
  brandTitle: string;
  pageTitle: string;
  ctaLabel: string;
  historyTitle: string;
  activityTitle: string;
  shell:
    | 'left-sidebar'
    | 'right-sidebar'
    | 'top-executive'
    | 'icon-rail'
    | 'plant-asymmetric'
    | 'split-screen'
    | 'top-console'
    | 'bottom-dock'
    | 'floating-glass'
    | 'audit-masthead';
  buttonStyle: string;
  historyIcon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  activityIcon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  modules: ModuleConfig[];
}

const ORIGINAL_TEXT = {
  brandTitle: 'URC-WESM Suite',
  pageTitle: 'Dashboard',
  ctaLabel: 'Launch Generator',
  historyTitle: 'Recent Generated Reports Display',
  activityTitle: 'Session Activity Log',
  logsheet: {
    title: 'WESM Daily Logsheet',
    shortTag: 'Daily',
    formatLabel: 'Excel',
    desc: 'Multi-sheet Excel workbook with daily 24-hour generation tabs formatted as MMMM dd, yyyy.',
  },
  ser: {
    title: 'Significant Event Report (SER)',
    shortTag: 'SER',
    formatLabel: 'Excel & PDF',
    desc: 'Annex C-2, SER, Resumption Excel files & official PDF with transparent e-Signature & Outlook Web auto-fill.',
  },
  wer: {
    title: 'Weekly Event Report (WER)',
    shortTag: 'WER',
    formatLabel: 'Excel & PDF',
    desc: 'PowerExport parser, SER scanner, 7-day generation table, Excel & PDF compilation.',
  },
  nomination: {
    title: 'Nomination Updater',
    shortTag: 'NMMS',
    formatLabel: 'XML',
    desc: 'Daily & Day-Ahead 24x12 interval grids, Excel Ctrl+V paste support, block compression & NMMS XML export.',
  },
};

export const LAYOUT_PROFILES: Record<string, LayoutProfile> = {
  layout_1: {
    id: 'layout_1',
    brandTitle: ORIGINAL_TEXT.brandTitle,
    pageTitle: ORIGINAL_TEXT.pageTitle,
    ctaLabel: ORIGINAL_TEXT.ctaLabel,
    historyTitle: ORIGINAL_TEXT.historyTitle,
    activityTitle: ORIGINAL_TEXT.activityTitle,
    shell: 'left-sidebar',
    buttonStyle: 'btn-3d rounded-2xl border',
    historyIcon: History,
    activityIcon: Activity,
    modules: [
      { id: 'logsheet', ...ORIGINAL_TEXT.logsheet, accent: 'var(--theme-acc1)', icon: FileSpreadsheet },
      { id: 'ser', ...ORIGINAL_TEXT.ser, accent: 'var(--theme-acc2)', icon: AlertTriangle },
      { id: 'wer', ...ORIGINAL_TEXT.wer, accent: 'var(--theme-acc3)', icon: BarChart3 },
      { id: 'nomination', ...ORIGINAL_TEXT.nomination, accent: 'var(--theme-acc4)', icon: UploadCloud },
    ],
  },

  layout_2: {
    id: 'layout_2',
    brandTitle: ORIGINAL_TEXT.brandTitle,
    pageTitle: ORIGINAL_TEXT.pageTitle,
    ctaLabel: ORIGINAL_TEXT.ctaLabel,
    historyTitle: ORIGINAL_TEXT.historyTitle,
    activityTitle: ORIGINAL_TEXT.activityTitle,
    shell: 'right-sidebar',
    buttonStyle:
      'rounded-sm border-2 border-b-4 transition-all hover:brightness-110 active:translate-y-0.5 active:border-b-2',
    historyIcon: DatabaseBackup,
    activityIcon: Terminal,
    modules: [
      { id: 'logsheet', ...ORIGINAL_TEXT.logsheet, accent: 'var(--theme-acc1)', icon: Gauge },
      { id: 'ser', ...ORIGINAL_TEXT.ser, accent: 'var(--theme-acc2)', icon: Siren },
      { id: 'wer', ...ORIGINAL_TEXT.wer, accent: 'var(--theme-acc3)', icon: Activity },
      { id: 'nomination', ...ORIGINAL_TEXT.nomination, accent: 'var(--theme-acc4)', icon: Radio },
    ],
  },

  layout_3: {
    id: 'layout_3',
    brandTitle: ORIGINAL_TEXT.brandTitle,
    pageTitle: ORIGINAL_TEXT.pageTitle,
    ctaLabel: ORIGINAL_TEXT.ctaLabel,
    historyTitle: ORIGINAL_TEXT.historyTitle,
    activityTitle: ORIGINAL_TEXT.activityTitle,
    shell: 'top-executive',
    buttonStyle: 'rounded-lg border transition-colors hover:bg-white/5 active:scale-[0.99]',
    historyIcon: BookOpen,
    activityIcon: TrendingUp,
    modules: [
      { id: 'logsheet', ...ORIGINAL_TEXT.logsheet, accent: 'var(--theme-acc1)', icon: BookOpen },
      { id: 'ser', ...ORIGINAL_TEXT.ser, accent: 'var(--theme-acc2)', icon: ShieldAlert },
      { id: 'wer', ...ORIGINAL_TEXT.wer, accent: 'var(--theme-acc3)', icon: TrendingUp },
      { id: 'nomination', ...ORIGINAL_TEXT.nomination, accent: 'var(--theme-acc4)', icon: Send },
    ],
  },

  layout_4: {
    id: 'layout_4',
    brandTitle: ORIGINAL_TEXT.brandTitle,
    pageTitle: ORIGINAL_TEXT.pageTitle,
    ctaLabel: ORIGINAL_TEXT.ctaLabel,
    historyTitle: ORIGINAL_TEXT.historyTitle,
    activityTitle: ORIGINAL_TEXT.activityTitle,
    shell: 'icon-rail',
    buttonStyle: 'rounded-none border transition-colors hover:brightness-110 active:opacity-90',
    historyIcon: Table2,
    activityIcon: LineChart,
    modules: [
      { id: 'logsheet', ...ORIGINAL_TEXT.logsheet, accent: 'var(--theme-acc1)', icon: Table2 },
      { id: 'ser', ...ORIGINAL_TEXT.ser, accent: 'var(--theme-acc2)', icon: FileWarning },
      { id: 'wer', ...ORIGINAL_TEXT.wer, accent: 'var(--theme-acc3)', icon: LineChart },
      { id: 'nomination', ...ORIGINAL_TEXT.nomination, accent: 'var(--theme-acc4)', icon: CalendarClock },
    ],
  },

  layout_5: {
    id: 'layout_5',
    brandTitle: ORIGINAL_TEXT.brandTitle,
    pageTitle: ORIGINAL_TEXT.pageTitle,
    ctaLabel: ORIGINAL_TEXT.ctaLabel,
    historyTitle: ORIGINAL_TEXT.historyTitle,
    activityTitle: ORIGINAL_TEXT.activityTitle,
    shell: 'plant-asymmetric',
    buttonStyle:
      'rounded-xl border border-b-[3px] shadow-md transition-transform hover:-translate-y-0.5 active:translate-y-0.5',
    historyIcon: Layers,
    activityIcon: Flame,
    modules: [
      { id: 'nomination', ...ORIGINAL_TEXT.nomination, accent: 'var(--theme-acc4)', icon: SlidersHorizontal },
      { id: 'logsheet', ...ORIGINAL_TEXT.logsheet, accent: 'var(--theme-acc1)', icon: Flame },
      { id: 'ser', ...ORIGINAL_TEXT.ser, accent: 'var(--theme-acc2)', icon: ZapOff },
      { id: 'wer', ...ORIGINAL_TEXT.wer, accent: 'var(--theme-acc3)', icon: Layers },
    ],
  },

  layout_6: {
    id: 'layout_6',
    brandTitle: ORIGINAL_TEXT.brandTitle,
    pageTitle: ORIGINAL_TEXT.pageTitle,
    ctaLabel: ORIGINAL_TEXT.ctaLabel,
    historyTitle: ORIGINAL_TEXT.historyTitle,
    activityTitle: ORIGINAL_TEXT.activityTitle,
    shell: 'split-screen',
    buttonStyle:
      'rounded-xl border shadow-sm transition-all hover:brightness-105 active:scale-[0.99]',
    historyIcon: ClipboardList,
    activityIcon: PieChart,
    modules: [
      { id: 'logsheet', ...ORIGINAL_TEXT.logsheet, accent: 'var(--theme-acc1)', icon: ClipboardList },
      { id: 'ser', ...ORIGINAL_TEXT.ser, accent: 'var(--theme-acc2)', icon: OctagonAlert },
      { id: 'wer', ...ORIGINAL_TEXT.wer, accent: 'var(--theme-acc3)', icon: PieChart },
      { id: 'nomination', ...ORIGINAL_TEXT.nomination, accent: 'var(--theme-acc4)', icon: ArrowUpFromLine },
    ],
  },

  layout_7: {
    id: 'layout_7',
    brandTitle: ORIGINAL_TEXT.brandTitle,
    pageTitle: ORIGINAL_TEXT.pageTitle,
    ctaLabel: ORIGINAL_TEXT.ctaLabel,
    historyTitle: ORIGINAL_TEXT.historyTitle,
    activityTitle: ORIGINAL_TEXT.activityTitle,
    shell: 'top-console',
    buttonStyle:
      'rounded-xl border shadow-md transition-all hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0',
    historyIcon: HardDrive,
    activityIcon: Radar,
    modules: [
      { id: 'logsheet', ...ORIGINAL_TEXT.logsheet, accent: 'var(--theme-acc1)', icon: HardDrive },
      { id: 'ser', ...ORIGINAL_TEXT.ser, accent: 'var(--theme-acc2)', icon: Radar },
      { id: 'wer', ...ORIGINAL_TEXT.wer, accent: 'var(--theme-acc3)', icon: BarChartHorizontal },
      { id: 'nomination', ...ORIGINAL_TEXT.nomination, accent: 'var(--theme-acc4)', icon: CloudUpload },
    ],
  },

  layout_8: {
    id: 'layout_8',
    brandTitle: ORIGINAL_TEXT.brandTitle,
    pageTitle: ORIGINAL_TEXT.pageTitle,
    ctaLabel: ORIGINAL_TEXT.ctaLabel,
    historyTitle: ORIGINAL_TEXT.historyTitle,
    activityTitle: ORIGINAL_TEXT.activityTitle,
    shell: 'bottom-dock',
    buttonStyle:
      'rounded-md border border-b-2 shadow-xs transition-all hover:brightness-110 active:translate-y-px',
    historyIcon: ScrollText,
    activityIcon: BellRing,
    modules: [
      { id: 'logsheet', ...ORIGINAL_TEXT.logsheet, accent: 'var(--theme-acc1)', icon: ScrollText },
      { id: 'ser', ...ORIGINAL_TEXT.ser, accent: 'var(--theme-acc2)', icon: BellRing },
      { id: 'wer', ...ORIGINAL_TEXT.wer, accent: 'var(--theme-acc3)', icon: FileBarChart2 },
      { id: 'nomination', ...ORIGINAL_TEXT.nomination, accent: 'var(--theme-acc4)', icon: DatabaseBackup },
    ],
  },

  layout_9: {
    id: 'layout_9',
    brandTitle: ORIGINAL_TEXT.brandTitle,
    pageTitle: ORIGINAL_TEXT.pageTitle,
    ctaLabel: ORIGINAL_TEXT.ctaLabel,
    historyTitle: ORIGINAL_TEXT.historyTitle,
    activityTitle: ORIGINAL_TEXT.activityTitle,
    shell: 'floating-glass',
    buttonStyle:
      'rounded-2xl border backdrop-blur-md shadow-lg transition-all hover:scale-[1.01] hover:brightness-110 active:scale-[0.99]',
    historyIcon: NotebookPen,
    activityIcon: Workflow,
    modules: [
      { id: 'logsheet', ...ORIGINAL_TEXT.logsheet, accent: 'var(--theme-acc1)', icon: NotebookPen },
      { id: 'ser', ...ORIGINAL_TEXT.ser, accent: 'var(--theme-acc2)', icon: ShieldCheck },
      { id: 'wer', ...ORIGINAL_TEXT.wer, accent: 'var(--theme-acc3)', icon: AreaChart },
      { id: 'nomination', ...ORIGINAL_TEXT.nomination, accent: 'var(--theme-acc4)', icon: Workflow },
    ],
  },

  layout_10: {
    id: 'layout_10',
    brandTitle: ORIGINAL_TEXT.brandTitle,
    pageTitle: ORIGINAL_TEXT.pageTitle,
    ctaLabel: ORIGINAL_TEXT.ctaLabel,
    historyTitle: ORIGINAL_TEXT.historyTitle,
    activityTitle: ORIGINAL_TEXT.activityTitle,
    shell: 'audit-masthead',
    buttonStyle: 'rounded-lg border-2 transition-colors hover:brightness-110 active:scale-[0.99]',
    historyIcon: FileCheck2,
    activityIcon: Scale,
    modules: [
      { id: 'logsheet', ...ORIGINAL_TEXT.logsheet, accent: 'var(--theme-acc1)', icon: FileCheck2 },
      { id: 'ser', ...ORIGINAL_TEXT.ser, accent: 'var(--theme-acc2)', icon: Scale },
      { id: 'wer', ...ORIGINAL_TEXT.wer, accent: 'var(--theme-acc3)', icon: CalendarRange },
      { id: 'nomination', ...ORIGINAL_TEXT.nomination, accent: 'var(--theme-acc4)', icon: FileCode2 },
    ],
  },
};

export function getLayoutProfile(layoutId?: string): LayoutProfile {
  return LAYOUT_PROFILES[layoutId || 'layout_1'] || LAYOUT_PROFILES.layout_1;
}

interface DashboardLayoutsProps {
  profile: LayoutProfile;
  activeVersionLabel: string;
  todayCount: number;
  outputDirectory: string;
  isDesktop: boolean;
  checklistResetNonce: number;
  showChecklistPanel?: boolean;
  showClockPanel?: boolean;
  showHistoryPanel?: boolean;
  showActivityPanel?: boolean;
  history: GeneratedReportRecord[];
  sessionLogs: SessionLogEntry[];
  windowControls: React.ReactNode;
  onOpenModule: (id: DashboardModuleId) => void;
  onOpenSettings: () => void;
  onCloseApp: () => void;
  onResetTodayCount: () => void;
  onOpenOutputFolder: () => void;
  onClearHistory: () => void;
}

const CompactClockInline: React.FC = () => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => setNow(new Date()), 1000);
    return () => window.clearInterval(id);
  }, []);

  const info = useMemo(() => {
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const dayName = getWeekdayName(now).slice(0, 3);
    const todayIso = toIsoDate(now);
    const tueIso = getTuesdayForWeekIso(todayIso);
    const weekNo = String(computeWerWeekNumber(tueIso)).padStart(2, '0');
    return {
      timeStr: `${hh}:${mm}:${ss}`,
      dayStr: `${dayName} ${now.getMonth() + 1}/${now.getDate()}`,
      weekNo,
    };
  }, [now]);

  return (
    <div className="flex items-center gap-2.5 whitespace-nowrap">
      <Clock className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
      <span className="font-mono-tabular text-sm font-extrabold" style={{ color: 'var(--theme-text)' }}>
        {info.timeStr}
      </span>
      <span className="text-[11px] font-medium" style={{ color: 'var(--theme-sub)' }}>
        {info.dayStr}
      </span>
      <span aria-hidden="true" style={{ color: 'var(--theme-border)' }}>·</span>
      <span className="inline-flex items-center gap-1 text-[11px] font-bold" style={{ color: 'var(--theme-glow)' }}>
        <CalendarDays className="h-3 w-3 shrink-0" />
        WER Wk {info.weekNo}
      </span>
    </div>
  );
};

export const DashboardLayouts: React.FC<DashboardLayoutsProps> = ({
  profile,
  activeVersionLabel,
  todayCount,
  outputDirectory,
  isDesktop,
  checklistResetNonce,
  showChecklistPanel = true,
  showClockPanel = true,
  showHistoryPanel = true,
  showActivityPanel = true,
  history,
  sessionLogs,
  windowControls,
  onOpenModule,
  onOpenSettings,
  onCloseApp,
  onResetTodayCount,
  onOpenOutputFolder,
  onClearHistory,
}) => {
  const [checklistOpen, setChecklistOpen] = useState(false);
  const { leftPanelOpen, setLeftPanelOpen: updateLeftPanelOpen } = useLeftPanel();

  useEffect(() => {
    if (!leftPanelOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') updateLeftPanelOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [leftPanelOpen]);

  const HistoryIcon = profile.historyIcon;
  const ActivityIcon = profile.activityIcon;

  const renderHistoryPanel = (opts?: { className?: string; radiusClass?: string; borderClass?: string; compact?: boolean }) => {
    if (!showHistoryPanel) return null;
    const cls = !showActivityPanel && opts?.className
      ? opts.className.replace('lg:col-span-7', 'lg:col-span-12')
      : opts?.className || '';
    return (
    <div
      className={`flex min-h-0 flex-col border ${opts?.radiusClass || 'rounded-2xl'} ${opts?.borderClass || ''} ${opts?.compact ? 'p-3' : 'p-4'} ${cls}`}
      style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
    >
      <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
        <div className="flex min-w-0 items-center gap-2">
          <HistoryIcon className="h-4 w-4 shrink-0" style={{ color: 'var(--theme-glow)' }} />
          <h2 className="font-display text-sm font-bold leading-tight">
            {profile.historyTitle}{' '}
            <span className="font-mono-tabular font-semibold" style={{ color: 'var(--theme-sub)' }}>
              ({history.length})
            </span>
          </h2>
        </div>
        {history.length > 0 && (
          <button
            type="button"
            onClick={onClearHistory}
            className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold hover:underline whitespace-nowrap"
            style={{ color: 'var(--theme-sub)' }}
          >
            <Trash2 className="h-3 w-3" />
            Clear
          </button>
        )}
      </div>

      {history.length === 0 ? (
        <div
          className={`flex min-h-[72px] flex-1 items-center justify-center border border-dashed px-4 text-center text-xs ${opts?.radiusClass || 'rounded-xl'}`}
          style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
        >
          No generated reports yet. Select any report module above to generate Excel, PDF, or XML files.
        </div>
      ) : (
        <div
          className={`min-h-0 flex-1 divide-y overflow-y-auto border ${opts?.radiusClass || 'rounded-xl'}`}
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          {history.map((item) => (
            <div key={item.id} className="px-3.5 py-2 text-xs">
              <div className="break-words font-bold leading-snug" style={{ color: 'var(--theme-text)' }}>
                {item.fileName}
              </div>
              <div className="mt-0.5 font-mono-tabular text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                {item.module} · {new Date(item.timestamp).toLocaleTimeString()} · {item.sizeLabel}
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
    );
  };

  const renderActivityPanel = (opts?: { className?: string; radiusClass?: string; borderClass?: string; compact?: boolean }) => {
    if (!showActivityPanel) return null;
    const cls = !showHistoryPanel && opts?.className
      ? opts.className.replace('lg:col-span-5', 'lg:col-span-12')
      : opts?.className || '';
    return (
    <div
      className={`flex min-h-0 flex-col border ${opts?.radiusClass || 'rounded-2xl'} ${opts?.borderClass || ''} ${opts?.compact ? 'p-3' : 'p-4'} ${cls}`}
      style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
    >
      <div className="mb-2 flex shrink-0 items-center gap-2">
        <ActivityIcon className="h-4 w-4 shrink-0" style={{ color: 'var(--theme-glow)' }} />
        <h2 className="font-display text-sm font-bold leading-tight">{profile.activityTitle}</h2>
      </div>
      <div
        className={`font-mono-tabular min-h-0 flex-1 space-y-1.5 overflow-y-auto border p-3 text-[11px] ${opts?.radiusClass || 'rounded-xl'}`}
        style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
      >
        {sessionLogs.map((log) => (
          <div
            key={log.id}
            style={{
              color:
                log.level === 'error'
                  ? '#F87171'
                  : log.level === 'warn'
                    ? '#FBBF24'
                    : log.level === 'success'
                      ? '#34D399'
                      : 'var(--theme-sub)',
            }}
          >
            <span className="opacity-70">[{log.time}]</span> {log.message}
          </div>
        ))}
      </div>
    </div>
    );
  };

  const renderReportsTodayBox = (compact = false) => (
    <div
      className={`flex items-center justify-between gap-3 border ${compact ? 'rounded-xl px-3 py-1.5' : 'rounded-2xl px-3.5 py-2'} text-xs`}
      style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
    >
      <div className={compact ? 'flex items-center gap-2' : ''}>
        <div className="text-[11px] font-medium whitespace-nowrap" style={{ color: 'var(--theme-sub)' }}>
          Reports Today
        </div>
        <div className={`font-mono-tabular font-bold ${compact ? 'text-sm' : 'text-base'}`} style={{ color: 'var(--theme-glow)' }}>
          {todayCount}
        </div>
      </div>
      <button
        type="button"
        onClick={onResetTodayCount}
        className="inline-flex shrink-0 items-center gap-1 rounded-lg border px-2 py-1 text-[11px] font-semibold transition-colors hover:bg-white/10 whitespace-nowrap"
        style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
        title="Reset today's count"
      >
        <RotateCcw className="h-3 w-3" />
        Reset
      </button>
    </div>
  );

  const renderHeaderBar = (
    extraLeft?: React.ReactNode,
    extraRight?: React.ReactNode,
    opts?: { borderBottomWidth?: string; flat?: boolean; collapsibleToggle?: boolean }
  ) => (
    <header
      className={`app-drag-region flex shrink-0 items-center justify-between gap-4 border-b px-5 py-2.5 select-none ${opts?.flat ? '' : 'shadow-sm'}`}
      style={{
        backgroundColor: 'var(--theme-card)',
        borderColor: 'var(--theme-border)',
        borderBottomWidth: opts?.borderBottomWidth,
      }}
    >
      <div className="flex min-w-0 flex-1 items-center gap-2.5">
        {opts?.collapsibleToggle && (
          <button
            type="button"
            onClick={() => updateLeftPanelOpen((prev) => !prev)}
            aria-expanded={leftPanelOpen}
            aria-label={leftPanelOpen ? 'Collapse left panel' : 'Expand left panel'}
            title={leftPanelOpen ? 'Collapse left panel' : 'Open left panel'}
            className="app-no-drag flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border shadow-xs transition-colors hover:ring-2 hover:ring-[var(--theme-glow)] active:scale-95 cursor-pointer"
            style={{
              backgroundColor: 'var(--theme-panel)',
              borderColor: 'var(--theme-border)',
              color: 'var(--theme-text)',
            }}
          >
            <Menu className="h-5 w-5" />
          </button>
        )}
        {extraLeft}
        <span className="font-display whitespace-nowrap text-base sm:text-lg font-bold shrink-0" style={{ color: 'var(--theme-sub)' }}>
          {profile.brandTitle}
        </span>
        <span className="text-base shrink-0" style={{ color: 'var(--theme-sub)' }}>/</span>
        <span className="font-display truncate text-base sm:text-lg font-extrabold tracking-tight">
          {profile.pageTitle}
        </span>
        <span
          className="shrink-0 font-mono-tabular text-[11px] font-bold"
          style={{ color: 'var(--theme-glow)' }}
        >
          {activeVersionLabel}
        </span>
      </div>

      <div className="app-no-drag flex shrink-0 items-center gap-2">
        {extraRight}
        {windowControls}
      </div>
    </header>
  );

  const checklistPopover = showChecklistPanel && checklistOpen && (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4 backdrop-blur-xs" onClick={() => setChecklistOpen(false)}>
      <div
        className="w-full max-w-xs rounded-2xl border p-4 shadow-2xl space-y-3"
        style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between">
          <h3 className="font-display text-sm font-bold">Report Checklist</h3>
          <button
            type="button"
            onClick={() => setChecklistOpen(false)}
            className="rounded-lg border px-2.5 py-1 text-[11px] font-semibold hover:bg-white/10"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Done
          </button>
        </div>
        <ReportChecklistCard resetNonce={checklistResetNonce} />
      </div>
    </div>
  );

  const renderBrandLockup = (showSubtitle = false) => (
    <div className="app-drag-region -mx-1 -mt-1 px-1 pt-1 pb-1">
      <div className="flex items-center gap-2.5 select-none">
        <img
          src="/app-icon.png"
          alt={profile.brandTitle}
          referrerPolicy="no-referrer"
          className="h-9 w-9 shrink-0 rounded-xl shadow-md"
        />
        <div className="min-w-0">
          <div className="font-display text-sm font-extrabold leading-tight tracking-tight">
            {profile.brandTitle}
          </div>
          {showSubtitle && (
            <div className="text-[11px] leading-tight" style={{ color: 'var(--theme-sub)' }}>
              {profile.pageTitle}
            </div>
          )}
        </div>
      </div>
    </div>
  );

  // =========================================================================
  // 01. CLASSIC DESKTOP SUITE — Collapsible Left Sidebar + 2x2 3D Card Grid
  // =========================================================================
  if (profile.shell === 'left-sidebar') {
    return (
      <>
        <div
          className={`shrink-0 overflow-hidden transition-[width,height,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
            leftPanelOpen ? 'w-full lg:w-64 opacity-100' : 'h-0 w-0 lg:h-auto opacity-0 pointer-events-none'
          }`}
          aria-hidden={!leftPanelOpen}
        >
          <aside
            className={`flex h-full w-full flex-col justify-between overflow-y-auto border-b p-4 lg:w-64 lg:border-b-0 lg:border-r shadow-xl transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
              leftPanelOpen ? 'translate-x-0' : '-translate-x-full'
            }`}
            style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
          >
            <div className="space-y-3">
              {renderBrandLockup(false)}
              {renderReportsTodayBox()}
              {showClockPanel && <LiveClockWerCard />}
              {showChecklistPanel && <ReportChecklistCard resetNonce={checklistResetNonce} />}
            </div>
            <div className="mt-3 space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--theme-border)' }}>
              <ActiveOutputFolderDisplay folderPath={outputDirectory} isDesktop={isDesktop} onOpen={onOpenOutputFolder} />
              <button
                type="button"
                onClick={onCloseApp}
                className="btn-3d flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold text-white shadow-md hover:brightness-110 cursor-pointer"
                style={{ backgroundColor: '#DC2626' }}
              >
                <Power className="h-4 w-4" />
                Close Application
              </button>
              <button
                type="button"
                onClick={onOpenSettings}
                className="btn-3d flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold text-white cursor-pointer"
                style={{ backgroundColor: 'var(--theme-acc1)' }}
              >
                <Settings className="h-4 w-4" />
                Settings
              </button>
            </div>
          </aside>
        </div>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {renderHeaderBar(undefined, undefined, { collapsibleToggle: true })}
          <main className="flex min-h-0 w-full flex-1 flex-col gap-3.5 overflow-y-auto p-4 animate-fade-in">
            <div className="grid shrink-0 gap-3.5 sm:grid-cols-2">
              {profile.modules.map((mod) => {
                const Icon = mod.icon;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => onOpenModule(mod.id)}
                    className={`${profile.buttonStyle} group flex min-h-[126px] flex-col justify-between gap-2.5 p-4 text-left shadow-xl`}
                    style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
                  >
                    <div className="space-y-2">
                      <div className="flex items-start gap-3">
                        <span
                          className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-b-2 border-black/30 text-white shadow-lg"
                          style={{ backgroundColor: mod.accent }}
                        >
                          <Icon className="h-6 w-6" />
                        </span>
                        <div className="min-w-0 flex-1">
                          <h3 className="font-display text-base font-bold leading-snug">{mod.title}</h3>
                          <div className="text-[11px] font-medium" style={{ color: 'var(--theme-sub)' }}>
                            {mod.shortTag} · {mod.formatLabel}
                          </div>
                        </div>
                      </div>
                      <p className="text-xs leading-relaxed" style={{ color: 'var(--theme-sub)' }}>
                        {mod.desc}
                      </p>
                    </div>
                    <div className="flex items-center gap-1 text-xs font-bold whitespace-nowrap transition-transform group-hover:translate-x-1" style={{ color: mod.accent }}>
                      <span>{profile.ctaLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </div>
                  </button>
                );
              })}
            </div>

            {(showHistoryPanel || showActivityPanel) && (
              <div className={`grid min-h-[200px] flex-1 gap-3.5 ${showHistoryPanel && showActivityPanel ? 'sm:grid-cols-2' : 'grid-cols-1'}`}>
                {renderHistoryPanel({ radiusClass: 'rounded-2xl' })}
                {renderActivityPanel({ radiusClass: 'rounded-2xl' })}
              </div>
            )}
          </main>
        </div>
      </>
    );
  }

  // =========================================================================
  // 02. INDUSTRIAL CONTROL ROOM — Right Telemetry Panel + Sharp Stacked Rows
  // =========================================================================
  if (profile.shell === 'right-sidebar') {
    return (
      <>
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {renderHeaderBar(
            <img src="/app-icon.png" alt={profile.brandTitle} referrerPolicy="no-referrer" className="h-7 w-7 shrink-0 rounded-sm" />,
            undefined,
            { borderBottomWidth: '2px', flat: true }
          )}
          <main className="flex min-h-0 w-full flex-1 flex-col gap-3 overflow-y-auto p-4 animate-fade-in">
            <div className="space-y-2 shrink-0">
              {profile.modules.map((mod, idx) => {
                const Icon = mod.icon;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => onOpenModule(mod.id)}
                    className={`${profile.buttonStyle} group flex w-full flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-3 text-left`}
                    style={{
                      backgroundColor: 'var(--theme-card)',
                      borderColor: 'var(--theme-border)',
                      borderBottomColor: mod.accent,
                    }}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <span
                        className="flex h-11 w-11 shrink-0 items-center justify-center rounded-sm text-white"
                        style={{ backgroundColor: mod.accent }}
                      >
                        <Icon className="h-6 w-6" />
                      </span>
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5">
                          <span className="font-mono-tabular text-xs font-bold" style={{ color: mod.accent }}>
                            0{idx + 1}.
                          </span>
                          <h3 className="font-display text-sm font-extrabold leading-tight">{mod.title}</h3>
                          <span className="text-[11px] font-medium" style={{ color: 'var(--theme-sub)' }}>
                            {mod.shortTag} · {mod.formatLabel}
                          </span>
                        </div>
                        <p className="mt-0.5 text-xs leading-snug" style={{ color: 'var(--theme-sub)' }}>
                          {mod.desc}
                        </p>
                      </div>
                    </div>
                    <span
                      className="inline-flex shrink-0 items-center gap-1.5 rounded-sm border px-3 py-1.5 font-mono-tabular text-[11px] font-bold whitespace-nowrap transition-transform group-hover:translate-x-0.5"
                      style={{ borderColor: mod.accent, color: mod.accent }}
                    >
                      {profile.ctaLabel}
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </button>
                );
              })}
            </div>

            {(showHistoryPanel || showActivityPanel) && (
              <div className={`grid min-h-[190px] flex-1 gap-3 ${showHistoryPanel && showActivityPanel ? 'lg:grid-cols-2' : 'grid-cols-1'}`}>
                {renderHistoryPanel({ radiusClass: 'rounded-sm', compact: true })}
                {renderActivityPanel({ radiusClass: 'rounded-sm', compact: true })}
              </div>
            )}
          </main>
        </div>

        <aside
          className="flex w-full shrink-0 flex-col justify-between border-t p-4 lg:w-64 lg:border-t-0 lg:border-l-2"
          style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
        >
          <div className="space-y-3">
            <div className="text-xs font-bold" style={{ color: 'var(--theme-glow)' }}>
              {profile.brandTitle}
            </div>
            {showClockPanel && <LiveClockWerCard />}
            {renderReportsTodayBox()}
            {showChecklistPanel && <ReportChecklistCard resetNonce={checklistResetNonce} />}
          </div>
          <div className="mt-3 space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--theme-border)' }}>
            <ActiveOutputFolderDisplay folderPath={outputDirectory} isDesktop={isDesktop} onOpen={onOpenOutputFolder} />
            <button
              type="button"
              onClick={onCloseApp}
              className="flex w-full items-center justify-center gap-2 rounded-sm border-2 border-b-4 px-4 py-2.5 text-xs font-bold text-white transition-all hover:brightness-110 active:translate-y-0.5"
              style={{ backgroundColor: '#DC2626', borderColor: 'rgba(0,0,0,0.4)' }}
            >
              <Power className="h-4 w-4" />
              Close Application
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="flex w-full items-center justify-center gap-2 rounded-sm border-2 border-b-4 px-4 py-2.5 text-xs font-bold text-white transition-all hover:brightness-110 active:translate-y-0.5"
              style={{ backgroundColor: 'var(--theme-acc1)', borderColor: 'rgba(0,0,0,0.4)' }}
            >
              <Settings className="h-4 w-4" />
              Settings
            </button>
          </div>
        </aside>
      </>
    );
  }

  // =========================================================================
  // 03. EXECUTIVE MANAGEMENT DECK — Top Header + KPI Strip + Minimalist Cards
  // =========================================================================
  if (profile.shell === 'top-executive') {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {renderHeaderBar(
          <img src="/app-icon.png" alt={profile.brandTitle} referrerPolicy="no-referrer" className="h-7 w-7 shrink-0 rounded-md" />,
          <div className="flex items-center gap-2">
            {showChecklistPanel && (
              <button
                type="button"
                onClick={() => setChecklistOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap hover:bg-white/5"
                style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
              >
                <CheckSquare className="h-3.5 w-3.5" style={{ color: 'var(--theme-glow)' }} />
                Checklist
              </button>
            )}
            <button
              type="button"
              onClick={onCloseApp}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap hover:bg-red-500/10 text-red-400"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <Power className="h-3.5 w-3.5" />
              Close App
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-semibold whitespace-nowrap hover:bg-white/5"
              style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>,
          { flat: true }
        )}

        <main className="flex min-h-0 w-full flex-1 flex-col gap-4 overflow-y-auto px-6 py-4 animate-fade-in">
          {/* Editorial utility row */}
          <div
            className="flex flex-wrap items-center justify-between gap-4 border-b pb-3"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            {showClockPanel && <CompactClockInline />}
            <div className="flex flex-wrap items-center gap-4">
              <div className="flex items-center gap-2 text-xs">
                <span style={{ color: 'var(--theme-sub)' }}>Reports Today:</span>
                <span className="font-mono-tabular font-extrabold" style={{ color: 'var(--theme-glow)' }}>
                  {todayCount}
                </span>
                <button
                  type="button"
                  onClick={onResetTodayCount}
                  className="ml-1 inline-flex items-center gap-1 text-[11px] font-semibold hover:underline whitespace-nowrap"
                  style={{ color: 'var(--theme-sub)' }}
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
              <button
                type="button"
                onClick={onOpenOutputFolder}
                className="inline-flex max-w-[240px] items-center gap-1.5 text-[11px] font-medium hover:underline"
                style={{ color: 'var(--theme-sub)' }}
                title={outputDirectory || 'Browser Downloads'}
              >
                <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
                <span className="truncate font-mono-tabular">{outputDirectory || 'Browser Downloads'}</span>
              </button>
            </div>
          </div>

          <div className="grid shrink-0 gap-4 sm:grid-cols-2">
            {profile.modules.map((mod) => {
              const Icon = mod.icon;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onOpenModule(mod.id)}
                  className={`${profile.buttonStyle} group flex min-h-[124px] flex-col justify-between p-5 text-left`}
                  style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[11px] font-semibold" style={{ color: mod.accent }}>
                        {mod.shortTag} · {mod.formatLabel}
                      </span>
                      <Icon className="h-6 w-6 shrink-0" style={{ color: mod.accent }} />
                    </div>
                    <h3 className="font-display mt-2 text-lg font-bold leading-snug">{mod.title}</h3>
                    <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--theme-sub)' }}>
                      {mod.desc}
                    </p>
                  </div>
                  <div
                    className="mt-3 flex items-center justify-between border-t pt-2.5 text-xs font-semibold"
                    style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
                  >
                    <span>{profile.ctaLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" style={{ color: mod.accent }} />
                  </div>
                </button>
              );
            })}
          </div>

          {(showHistoryPanel || showActivityPanel) && (
            <div className={`grid min-h-[190px] flex-1 gap-4 ${showHistoryPanel && showActivityPanel ? 'lg:grid-cols-2' : 'grid-cols-1'}`}>
              {renderHistoryPanel({ radiusClass: 'rounded-lg' })}
              {renderActivityPanel({ radiusClass: 'rounded-lg' })}
            </div>
          )}
        </main>
        {checklistPopover}
      </div>
    );
  }

  // =========================================================================
  // 04. MINIMALIST DATA GRID — Slim Icon Rail + Full-Width Module Data Table
  // =========================================================================
  if (profile.shell === 'icon-rail') {
    return (
      <>
        <aside
          className="flex w-full shrink-0 flex-row items-center justify-between gap-2 border-b px-3 py-2 lg:w-16 lg:flex-col lg:border-b-0 lg:border-r lg:py-3"
          style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
        >
          <div className="flex flex-row items-center gap-2 lg:flex-col">
            <img src="/app-icon.png" alt={profile.brandTitle} referrerPolicy="no-referrer" className="h-9 w-9 shrink-0 rounded-none border" style={{ borderColor: 'var(--theme-border)' }} />
            <div className="hidden h-px w-8 lg:block" style={{ backgroundColor: 'var(--theme-border)' }} />
            {profile.modules.map((mod) => {
              const Icon = mod.icon;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onOpenModule(mod.id)}
                  title={mod.title}
                  aria-label={mod.title}
                  className="flex h-10 w-10 items-center justify-center rounded-none border transition-colors hover:brightness-125"
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    borderColor: 'var(--theme-border)',
                    color: mod.accent,
                  }}
                >
                  <Icon className="h-5 w-5" />
                </button>
              );
            })}
          </div>
          <div className="flex flex-row items-center gap-2 lg:flex-col">
            {showChecklistPanel && (
              <button
                type="button"
                onClick={() => setChecklistOpen(true)}
                title="Checklist"
                aria-label="Open checklist"
                className="flex h-10 w-10 items-center justify-center rounded-none border hover:bg-white/10"
                style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-glow)' }}
              >
                <CheckSquare className="h-4 w-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onOpenOutputFolder}
              title={outputDirectory || 'Output Folder'}
              aria-label="Open output folder"
              className="flex h-10 w-10 items-center justify-center rounded-none border hover:bg-white/10"
              style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
            >
              <FolderOpen className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onCloseApp}
              title="Close Application"
              aria-label="Close Application"
              className="flex h-10 w-10 items-center justify-center rounded-none border text-white hover:bg-red-600"
              style={{ backgroundColor: '#DC2626', borderColor: 'var(--theme-border)' }}
            >
              <Power className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              title="Settings"
              aria-label="Open settings"
              className="flex h-10 w-10 items-center justify-center rounded-none border text-white"
              style={{ backgroundColor: 'var(--theme-acc1)', borderColor: 'var(--theme-border)' }}
            >
              <Settings className="h-4 w-4" />
            </button>
          </div>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {renderHeaderBar(undefined, showClockPanel ? <CompactClockInline /> : undefined, { flat: true })}
          <main className="flex min-h-0 w-full flex-1 flex-col gap-3 overflow-y-auto p-4 animate-fade-in">
            {/* Compact inline toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border px-4 py-2" style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}>
              <div className="flex items-center gap-3 text-xs">
                <span style={{ color: 'var(--theme-sub)' }}>Reports Today:</span>
                <span className="font-mono-tabular font-bold" style={{ color: 'var(--theme-glow)' }}>{todayCount}</span>
                <button
                  type="button"
                  onClick={onResetTodayCount}
                  className="inline-flex items-center gap-1 border px-2 py-0.5 text-[11px] font-semibold hover:bg-white/10 whitespace-nowrap"
                  style={{ borderColor: 'var(--theme-border)' }}
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
              <span className="max-w-[320px] truncate font-mono-tabular text-[11px]" style={{ color: 'var(--theme-sub)' }} title={outputDirectory || 'Browser Downloads'}>
                Output: {outputDirectory || 'Browser Downloads'}
              </span>
            </div>

            {/* Structured Table Launcher (zero clipped labels!) */}
            <div className="shrink-0 overflow-x-auto border" style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}>
              <table className="w-full border-collapse text-left text-xs">
                <thead>
                  <tr className="border-b" style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}>
                    <th className="px-4 py-2 font-bold">Module</th>
                    <th className="px-3 py-2 font-bold whitespace-nowrap">Format</th>
                    <th className="hidden md:table-cell px-3 py-2 font-bold">Description</th>
                    <th className="px-4 py-2 text-right font-bold whitespace-nowrap">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y" style={{ borderColor: 'var(--theme-border)' }}>
                  {profile.modules.map((mod) => {
                    const Icon = mod.icon;
                    return (
                      <tr key={mod.id} className="transition-colors hover:bg-white/[0.03]">
                        <td className="px-4 py-2.5">
                          <div className="flex items-center gap-2.5">
                            <Icon className="h-5 w-5 shrink-0" style={{ color: mod.accent }} />
                            <div className="min-w-0">
                              <div className="font-display font-bold leading-snug">{mod.title}</div>
                              <div className="text-[11px]" style={{ color: 'var(--theme-sub)' }}>{mod.shortTag}</div>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-mono-tabular text-[11px] font-semibold whitespace-nowrap" style={{ color: mod.accent }}>
                          {mod.formatLabel}
                        </td>
                        <td className="hidden md:table-cell px-3 py-2.5 text-xs" style={{ color: 'var(--theme-sub)' }}>
                          {mod.desc}
                        </td>
                        <td className="px-4 py-2.5 text-right whitespace-nowrap">
                          <button
                            type="button"
                            onClick={() => onOpenModule(mod.id)}
                            className={`${profile.buttonStyle} inline-flex items-center gap-1.5 px-3.5 py-1.5 text-xs font-bold text-white whitespace-nowrap`}
                            style={{ backgroundColor: mod.accent, borderColor: 'rgba(0,0,0,0.25)' }}
                          >
                            {profile.ctaLabel}
                            <ArrowRight className="h-3.5 w-3.5" />
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            {(showHistoryPanel || showActivityPanel) && (
              <div className={`grid min-h-[190px] flex-1 gap-3 ${showHistoryPanel && showActivityPanel ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
                {renderHistoryPanel({ className: 'lg:col-span-7', radiusClass: 'rounded-none', compact: true })}
                {renderActivityPanel({ className: 'lg:col-span-5', radiusClass: 'rounded-none', compact: true })}
              </div>
            )}
          </main>
        </div>
        {checklistPopover}
      </>
    );
  }

  // =========================================================================
  // 05. BIOMASS PLANT OPERATOR — Left Status Sidebar + 1+3 Asymmetric Bento
  // =========================================================================
  if (profile.shell === 'plant-asymmetric') {
    const [heroMod, ...otherMods] = profile.modules;
    const HeroIcon = heroMod.icon;
    return (
      <>
        <aside
          className="flex w-full shrink-0 flex-col justify-between border-b p-4 lg:w-64 lg:border-b-0 lg:border-r"
          style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
        >
          <div className="space-y-3">
            {renderBrandLockup(true)}
            {showClockPanel && <LiveClockWerCard />}
            {renderReportsTodayBox()}
            {showChecklistPanel && <ReportChecklistCard resetNonce={checklistResetNonce} />}
          </div>
          <div className="mt-3 space-y-2 border-t pt-3" style={{ borderColor: 'var(--theme-border)' }}>
            <ActiveOutputFolderDisplay folderPath={outputDirectory} isDesktop={isDesktop} onOpen={onOpenOutputFolder} />
            <button
              type="button"
              onClick={onCloseApp}
              className="btn-3d flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white shadow-md transition-all hover:brightness-110 cursor-pointer"
              style={{ backgroundColor: '#DC2626' }}
            >
              <Power className="h-4 w-4" />
              Close Application
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-3d flex w-full items-center justify-center gap-2 rounded-xl px-4 py-2.5 text-xs font-bold text-white transition-all hover:brightness-110 cursor-pointer"
              style={{ backgroundColor: 'var(--theme-acc2)' }}
            >
              <Settings className="h-4 w-4" />
              Settings
            </button>
          </div>
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
          {renderHeaderBar()}
          <main className="flex min-h-0 w-full flex-1 flex-col gap-3.5 overflow-y-auto p-4 animate-fade-in">
            {/* 1+3 Asymmetric Plant Grid */}
            <div className="grid shrink-0 gap-3.5 lg:grid-cols-12">
              <button
                type="button"
                onClick={() => onOpenModule(heroMod.id)}
                className={`${profile.buttonStyle} group flex min-h-[210px] flex-col justify-between p-5 text-left lg:col-span-5`}
                style={{
                  backgroundColor: 'var(--theme-card)',
                  borderColor: 'var(--theme-border)',
                  borderBottomColor: heroMod.accent,
                }}
              >
                <div className="space-y-3">
                  <span
                    className="flex h-14 w-14 items-center justify-center rounded-xl text-white shadow-md"
                    style={{ backgroundColor: heroMod.accent }}
                  >
                    <HeroIcon className="h-7 w-7" />
                  </span>
                  <div>
                    <div className="text-[11px] font-bold" style={{ color: heroMod.accent }}>
                      {heroMod.shortTag} · {heroMod.formatLabel}
                    </div>
                    <h3 className="font-display mt-1 text-xl font-extrabold leading-tight">
                      {heroMod.title}
                    </h3>
                    <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--theme-sub)' }}>
                      {heroMod.desc}
                    </p>
                  </div>
                </div>
                <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-extrabold whitespace-nowrap" style={{ color: heroMod.accent }}>
                  <span>{profile.ctaLabel}</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" />
                </div>
              </button>

              <div className="flex flex-col gap-2.5 lg:col-span-7">
                {otherMods.map((mod) => {
                  const Icon = mod.icon;
                  return (
                    <button
                      key={mod.id}
                      type="button"
                      onClick={() => onOpenModule(mod.id)}
                      className={`${profile.buttonStyle} group flex flex-1 items-center justify-between gap-3 px-4 py-3 text-left`}
                      style={{
                        backgroundColor: 'var(--theme-card)',
                        borderColor: 'var(--theme-border)',
                        borderBottomColor: mod.accent,
                      }}
                    >
                      <div className="flex min-w-0 flex-1 items-center gap-3">
                        <span
                          className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-white"
                          style={{ backgroundColor: mod.accent }}
                        >
                          <Icon className="h-6 w-6" />
                        </span>
                        <div className="min-w-0">
                          <h3 className="font-display text-sm font-bold leading-snug">{mod.title}</h3>
                          <p className="mt-0.5 text-xs leading-snug" style={{ color: 'var(--theme-sub)' }}>
                            {mod.desc}
                          </p>
                        </div>
                      </div>
                      <span className="shrink-0 text-[11px] font-bold whitespace-nowrap" style={{ color: mod.accent }}>
                        {mod.formatLabel} →
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {(showHistoryPanel || showActivityPanel) && (
              <div className={`grid min-h-[190px] flex-1 gap-3.5 ${showHistoryPanel && showActivityPanel ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
                {renderHistoryPanel({ className: 'lg:col-span-7', radiusClass: 'rounded-xl' })}
                {renderActivityPanel({ className: 'lg:col-span-5', radiusClass: 'rounded-xl' })}
              </div>
            )}
          </main>
        </div>
      </>
    );
  }

  // =========================================================================
  // 06. DUAL-COLUMN SPLIT WORKSPACE — 50% Launcher + 50% Live Monitor
  // =========================================================================
  if (profile.shell === 'split-screen') {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {renderHeaderBar(
          <img src="/app-icon.png" alt={profile.brandTitle} referrerPolicy="no-referrer" className="h-7 w-7 shrink-0 rounded-lg" />,
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onCloseApp}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold text-red-400 whitespace-nowrap hover:bg-red-500/10"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <Power className="h-3.5 w-3.5" />
              Close App
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold whitespace-nowrap hover:bg-white/10"
              style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>
        )}

        <main className="grid min-h-0 flex-1 gap-4 overflow-y-auto p-4 lg:grid-cols-2 animate-fade-in">
          {/* Left Half: Vertical Report Launcher + Clock & Today Count */}
          <div className="flex min-h-0 flex-col gap-3">
            <div className="grid shrink-0 gap-2.5 sm:grid-cols-2">
              {showClockPanel && <LiveClockWerCard />}
              <div className="flex flex-col justify-between gap-2.5">
                {renderReportsTodayBox()}
                <ActiveOutputFolderDisplay folderPath={outputDirectory} isDesktop={isDesktop} onOpen={onOpenOutputFolder} />
              </div>
            </div>

            <div className="flex flex-1 flex-col gap-2.5">
              {profile.modules.map((mod) => {
                const Icon = mod.icon;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => onOpenModule(mod.id)}
                    className={`${profile.buttonStyle} group flex flex-1 flex-wrap sm:flex-nowrap items-center justify-between gap-3 px-4 py-3 text-left`}
                    style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-3.5">
                      <span
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl text-white"
                        style={{ backgroundColor: mod.accent }}
                      >
                        <Icon className="h-6 w-6" />
                      </span>
                      <div className="min-w-0">
                        <h3 className="font-display text-sm font-bold leading-snug">{mod.title}</h3>
                        <p className="mt-0.5 text-xs leading-snug" style={{ color: 'var(--theme-sub)' }}>
                          {mod.desc}
                        </p>
                      </div>
                    </div>
                    <span
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-bold text-white whitespace-nowrap"
                      style={{ backgroundColor: mod.accent }}
                    >
                      {profile.ctaLabel}
                      <ChevronRight className="h-3.5 w-3.5" />
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Right Half: Checklist + Recent Files + Live Activity */}
          <div className="flex min-h-0 flex-col gap-3">
            {showChecklistPanel && <ReportChecklistCard resetNonce={checklistResetNonce} />}
            {renderHistoryPanel({ className: 'flex-1 min-h-[140px]', radiusClass: 'rounded-xl', compact: true })}
            {renderActivityPanel({ className: 'h-40 shrink-0', radiusClass: 'rounded-xl', compact: true })}
          </div>
        </main>
      </div>
    );
  }

  // =========================================================================
  // 07. EXPANDED CONSOLE HUB — Top Quick-Jump Tabs + 3-Up Strip + 4-Up Clean Row
  // =========================================================================
  if (profile.shell === 'top-console') {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {renderHeaderBar(
          <img src="/app-icon.png" alt={profile.brandTitle} referrerPolicy="no-referrer" className="h-7 w-7 shrink-0 rounded-lg" />,
          <div className="flex items-center gap-1.5">
            {showChecklistPanel && (
              <button
                type="button"
                onClick={() => setChecklistOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold whitespace-nowrap hover:bg-white/10"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                <CheckSquare className="h-3.5 w-3.5" style={{ color: 'var(--theme-glow)' }} />
                Checklist
              </button>
            )}
            <button
              type="button"
              onClick={onCloseApp}
              className="inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold text-red-400 whitespace-nowrap hover:bg-red-500/10"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <Power className="h-3.5 w-3.5" />
              Close App
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white whitespace-nowrap"
              style={{ backgroundColor: 'var(--theme-acc1)' }}
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>
        )}

        <main className="flex min-h-0 w-full flex-1 flex-col gap-3.5 overflow-y-auto p-4 animate-fade-in">
          {/* 3-Up Console Utility Row */}
          <div className="grid shrink-0 gap-3 md:grid-cols-3">
            {showClockPanel && <LiveClockWerCard />}
            <div
              className="flex flex-col justify-between rounded-2xl border p-3"
              style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
            >
              <div className="text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Reports Today
              </div>
              <div className="mt-1 flex items-end justify-between">
                <span className="font-mono-tabular text-3xl font-extrabold leading-none" style={{ color: 'var(--theme-glow)' }}>
                  {todayCount}
                </span>
                <button
                  type="button"
                  onClick={onResetTodayCount}
                  className="inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 text-[11px] font-semibold hover:bg-white/10 whitespace-nowrap"
                  style={{ borderColor: 'var(--theme-border)' }}
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              </div>
            </div>
            <div
              className="flex flex-col justify-between rounded-2xl border p-3"
              style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
            >
              <div className="text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Active Output Folder
              </div>
              <div className="mt-2">
                <ActiveOutputFolderDisplay folderPath={outputDirectory} isDesktop={isDesktop} onOpen={onOpenOutputFolder} />
              </div>
            </div>
          </div>

          {/* 4-Up Clean Vertical Cards (short labels + wrapping so ZERO clipping!) */}
          <div className="grid shrink-0 gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {profile.modules.map((mod) => {
              const Icon = mod.icon;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onOpenModule(mod.id)}
                  className={`${profile.buttonStyle} group flex min-h-[168px] flex-col justify-between p-4 text-left`}
                  style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
                >
                  <div>
                    <div className="flex items-center justify-between gap-2">
                      <span
                        className="flex h-11 w-11 items-center justify-center rounded-xl text-white"
                        style={{ backgroundColor: mod.accent }}
                      >
                        <Icon className="h-6 w-6" />
                      </span>
                      <span className="text-[10.5px] font-semibold" style={{ color: 'var(--theme-sub)' }}>
                        {mod.formatLabel}
                      </span>
                    </div>
                    <h3 className="font-display mt-3 text-[15px] font-bold leading-snug">{mod.title}</h3>
                    <p className="mt-1.5 text-xs leading-relaxed" style={{ color: 'var(--theme-sub)' }}>
                      {mod.desc}
                    </p>
                  </div>
                  <div className="mt-3 flex items-center gap-1 text-xs font-bold whitespace-nowrap" style={{ color: mod.accent }}>
                    <span>{profile.ctaLabel}</span>
                    <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                  </div>
                </button>
              );
            })}
          </div>

          {(showHistoryPanel || showActivityPanel) && (
            <div className={`grid min-h-[190px] flex-1 gap-3.5 ${showHistoryPanel && showActivityPanel ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
              {renderActivityPanel({ className: 'lg:col-span-5', radiusClass: 'rounded-xl' })}
              {renderHistoryPanel({ className: 'lg:col-span-7', radiusClass: 'rounded-xl' })}
            </div>
          )}
        </main>
        {checklistPopover}
      </div>
    );
  }

  // =========================================================================
  // 08. COMPACT OPERATIONS TRAY — Top Bar + Main Grid + Bottom Action Dock
  // =========================================================================
  if (profile.shell === 'bottom-dock') {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        {renderHeaderBar(
          <img src="/app-icon.png" alt={profile.brandTitle} referrerPolicy="no-referrer" className="h-6 w-6 shrink-0 rounded-md" />,
          showChecklistPanel ? (
            <button
              type="button"
              onClick={() => setChecklistOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-bold whitespace-nowrap hover:bg-white/10"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <CheckSquare className="h-3.5 w-3.5" style={{ color: 'var(--theme-glow)' }} />
              Checklist
            </button>
          ) : undefined
        )}

        <main className="flex min-h-0 w-full flex-1 flex-col gap-3 overflow-y-auto p-3.5 animate-fade-in">
          <div className="grid shrink-0 gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
            {profile.modules.map((mod) => {
              const Icon = mod.icon;
              return (
                <button
                  key={mod.id}
                  type="button"
                  onClick={() => onOpenModule(mod.id)}
                  className={`${profile.buttonStyle} group flex min-h-[124px] flex-col justify-between gap-2 p-3 text-left`}
                  style={{
                    backgroundColor: 'var(--theme-card)',
                    borderColor: 'var(--theme-border)',
                    borderBottomColor: mod.accent,
                  }}
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start gap-2.5">
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-white"
                        style={{ backgroundColor: mod.accent }}
                      >
                        <Icon className="h-5 w-5" />
                      </span>
                      <div className="min-w-0 flex-1">
                        <h3 className="font-display text-sm font-extrabold leading-tight">{mod.title}</h3>
                        <div className="text-[10.5px] font-medium" style={{ color: 'var(--theme-sub)' }}>
                          {mod.shortTag}
                        </div>
                      </div>
                    </div>
                    <p className="text-[11px] leading-snug" style={{ color: 'var(--theme-sub)' }}>
                      {mod.desc}
                    </p>
                  </div>
                  <div
                    className="flex items-center justify-between gap-2 border-t pt-2"
                    style={{ borderColor: 'var(--theme-border)' }}
                  >
                    <span className="font-mono-tabular text-[10.5px] font-semibold" style={{ color: 'var(--theme-sub)' }}>
                      {mod.formatLabel}
                    </span>
                    <span
                      className="shrink-0 rounded px-2 py-0.5 text-[10.5px] font-bold text-white whitespace-nowrap"
                      style={{ backgroundColor: mod.accent }}
                    >
                      {profile.ctaLabel}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>

          {(showHistoryPanel || showActivityPanel) && (
            <div className={`grid min-h-[220px] flex-1 gap-3 ${showHistoryPanel && showActivityPanel ? 'lg:grid-cols-2' : 'grid-cols-1'}`}>
              {renderHistoryPanel({ radiusClass: 'rounded-md', compact: true })}
              {renderActivityPanel({ radiusClass: 'rounded-md', compact: true })}
            </div>
          )}
        </main>

        {/* Bottom Docked Operations Tray */}
        <footer
          className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-t px-4 py-2"
          style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
        >
          {showClockPanel && <CompactClockInline />}
          <div className="flex flex-wrap items-center gap-3">
            <div className="flex items-center gap-2 text-xs">
              <span style={{ color: 'var(--theme-sub)' }}>Today:</span>
              <span className="font-mono-tabular font-bold" style={{ color: 'var(--theme-glow)' }}>{todayCount}</span>
              <button
                type="button"
                onClick={onResetTodayCount}
                className="rounded border px-1.5 py-0.5 text-[10px] font-semibold hover:bg-white/10"
                style={{ borderColor: 'var(--theme-border)' }}
                title="Reset count"
              >
                Reset
              </button>
            </div>
            <button
              type="button"
              onClick={onOpenOutputFolder}
              className="inline-flex max-w-[210px] items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium hover:bg-white/10"
              style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
              title={outputDirectory || 'Browser Downloads'}
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
              <span className="truncate font-mono-tabular">{outputDirectory || 'Downloads'}</span>
            </button>
            <button
              type="button"
              onClick={onCloseApp}
              className="inline-flex items-center gap-1.5 rounded-md border px-3 py-1.5 text-xs font-bold text-red-400 whitespace-nowrap hover:bg-red-500/10"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <Power className="h-3.5 w-3.5" />
              Close App
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-bold text-white whitespace-nowrap"
              style={{ backgroundColor: 'var(--theme-acc1)' }}
            >
              <Settings className="h-3.5 w-3.5" />
              Settings
            </button>
          </div>
        </footer>
        {checklistPopover}
      </div>
    );
  }

  // =========================================================================
  // 09. MODERN GLASSMORPHIC SUITE — Detached Floating Islands + Soft Glow
  // =========================================================================
  if (profile.shell === 'floating-glass') {
    return (
      <div
        className="flex min-h-0 flex-1 flex-col gap-3 p-3 lg:flex-row"
        style={{
          backgroundImage:
            'radial-gradient(circle at 12% 10%, color-mix(in srgb, var(--theme-glow) 14%, transparent), transparent 42%), radial-gradient(circle at 88% 90%, color-mix(in srgb, var(--theme-acc3) 14%, transparent), transparent 42%)',
        }}
      >
        {/* Floating Detached Sidebar Island */}
        <aside
          className="flex w-full shrink-0 flex-col justify-between rounded-3xl border p-4 shadow-2xl backdrop-blur-md lg:w-60"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--theme-panel) 84%, transparent)',
            borderColor: 'var(--theme-border)',
          }}
        >
          <div className="space-y-3">
            {renderBrandLockup(true)}
            {renderReportsTodayBox()}
            {showClockPanel && <LiveClockWerCard />}
            {showChecklistPanel && <ReportChecklistCard resetNonce={checklistResetNonce} />}
          </div>
          <div className="mt-3 space-y-2.5 border-t pt-3" style={{ borderColor: 'var(--theme-border)' }}>
            <ActiveOutputFolderDisplay folderPath={outputDirectory} isDesktop={isDesktop} onOpen={onOpenOutputFolder} />
            <button
              type="button"
              onClick={onCloseApp}
              className="btn-3d flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold text-white shadow-lg transition-all hover:brightness-110 cursor-pointer"
              style={{ backgroundColor: '#DC2626' }}
            >
              <Power className="h-4 w-4" />
              Close Application
            </button>
            <button
              type="button"
              onClick={onOpenSettings}
              className="btn-3d flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-2.5 text-xs font-bold text-white shadow-lg transition-all hover:brightness-110 cursor-pointer"
              style={{ backgroundColor: 'var(--theme-acc3)' }}
            >
              <Settings className="h-4 w-4" />
              Settings
            </button>
          </div>
        </aside>

        {/* Floating Main Content Island */}
        <div
          className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-3xl border shadow-2xl backdrop-blur-md"
          style={{
            backgroundColor: 'color-mix(in srgb, var(--theme-card) 82%, transparent)',
            borderColor: 'var(--theme-border)',
          }}
        >
          {renderHeaderBar(undefined, undefined, { flat: true })}
          <main className="flex min-h-0 w-full flex-1 flex-col gap-3.5 overflow-y-auto p-4 animate-fade-in">
            <div className="grid shrink-0 gap-3.5 sm:grid-cols-2">
              {profile.modules.map((mod) => {
                const Icon = mod.icon;
                return (
                  <button
                    key={mod.id}
                    type="button"
                    onClick={() => onOpenModule(mod.id)}
                    className={`${profile.buttonStyle} group flex min-h-[132px] flex-col justify-between p-4 text-left`}
                    style={{
                      backgroundImage: `linear-gradient(135deg, color-mix(in srgb, ${mod.accent} 18%, transparent), color-mix(in srgb, var(--theme-panel) 88%, transparent))`,
                      borderColor: `color-mix(in srgb, ${mod.accent} 40%, var(--theme-border))`,
                    }}
                  >
                    <div>
                      <div className="flex items-start justify-between gap-2">
                        <span
                          className="flex h-11 w-11 items-center justify-center rounded-2xl text-white shadow-md"
                          style={{ backgroundColor: mod.accent }}
                        >
                          <Icon className="h-6 w-6" />
                        </span>
                        <span className="text-[11px] font-semibold" style={{ color: 'var(--theme-sub)' }}>
                          {mod.shortTag} · {mod.formatLabel}
                        </span>
                      </div>
                      <h3 className="font-display mt-3 text-base font-extrabold leading-snug">{mod.title}</h3>
                      <p className="mt-1 text-xs leading-relaxed" style={{ color: 'var(--theme-sub)' }}>
                        {mod.desc}
                      </p>
                    </div>
                    <div className="mt-3 flex items-center gap-1 text-xs font-bold whitespace-nowrap" style={{ color: mod.accent }}>
                      <span>{profile.ctaLabel}</span>
                      <ArrowRight className="h-3.5 w-3.5 transition-transform group-hover:translate-x-1" />
                    </div>
                  </button>
                );
              })}
            </div>

            {(showHistoryPanel || showActivityPanel) && (
              <div className={`grid min-h-[190px] flex-1 gap-3.5 ${showHistoryPanel && showActivityPanel ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
                {renderHistoryPanel({ className: 'lg:col-span-7', radiusClass: 'rounded-2xl' })}
                {renderActivityPanel({ className: 'lg:col-span-5', radiusClass: 'rounded-2xl' })}
              </div>
            )}
          </main>
        </div>
      </div>
    );
  }

  // =========================================================================
  // 10. HIGH-CONTRAST AUDITOR — Bold Masthead + Numbered Compliance Ledger
  // =========================================================================
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {renderHeaderBar(
        <img src="/app-icon.png" alt={profile.brandTitle} referrerPolicy="no-referrer" className="h-7 w-7 shrink-0 rounded-md border" style={{ borderColor: 'var(--theme-border)' }} />,
        <div className="flex items-center gap-2">
          {showChecklistPanel && (
            <button
              type="button"
              onClick={() => setChecklistOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border-2 px-3 py-1 text-xs font-extrabold whitespace-nowrap hover:bg-white/10"
              style={{ borderColor: 'var(--theme-glow)', color: 'var(--theme-glow)' }}
            >
              <CheckSquare className="h-3.5 w-3.5" />
              Checklist
            </button>
          )}
          <button
            type="button"
            onClick={onCloseApp}
            className="inline-flex items-center gap-1.5 rounded-lg border-2 px-3 py-1 text-xs font-extrabold text-red-400 whitespace-nowrap hover:bg-red-500/10"
            style={{ borderColor: 'red', color: '#F87171' }}
          >
            <Power className="h-3.5 w-3.5" />
            Close App
          </button>
          <button
            type="button"
            onClick={onOpenSettings}
            className="inline-flex items-center gap-1.5 rounded-lg border-2 px-3 py-1 text-xs font-extrabold whitespace-nowrap hover:bg-white/10"
            style={{ borderColor: 'var(--theme-text)', color: 'var(--theme-text)' }}
          >
            <Settings className="h-3.5 w-3.5" />
            Settings
          </button>
        </div>,
        { borderBottomWidth: '2px', flat: true }
      )}

      <main className="flex min-h-0 w-full flex-1 flex-col gap-3.5 overflow-y-auto p-4 animate-fade-in">
        {/* Bold High-Contrast Audit Summary Bar */}
        <div
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border-2 px-4 py-2.5"
          style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
        >
          {showClockPanel && <CompactClockInline />}
          <div className="flex flex-wrap items-center gap-4 text-xs font-bold">
            <span className="inline-flex items-center gap-2">
              <span style={{ color: 'var(--theme-sub)' }}>Reports Today:</span>
              <span className="font-mono-tabular text-sm" style={{ color: 'var(--theme-glow)' }}>{todayCount}</span>
              <button
                type="button"
                onClick={onResetTodayCount}
                className="rounded border px-2 py-0.5 text-[10.5px] font-bold hover:bg-white/10"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                Reset
              </button>
            </span>
            <button
              type="button"
              onClick={onOpenOutputFolder}
              className="inline-flex max-w-[240px] items-center gap-1.5 hover:underline"
              style={{ color: 'var(--theme-text)' }}
            >
              <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
              <span className="truncate font-mono-tabular text-[11px]">{outputDirectory || 'Browser Downloads'}</span>
            </button>
          </div>
        </div>

        {/* Numbered 2x2 High-Contrast Ledger */}
        <div className="grid shrink-0 gap-3 sm:grid-cols-2">
          {profile.modules.map((mod) => {
            const Icon = mod.icon;
            return (
              <button
                key={mod.id}
                type="button"
                onClick={() => onOpenModule(mod.id)}
                className={`${profile.buttonStyle} group flex min-h-[126px] flex-col justify-between p-4 text-left`}
                style={{
                  backgroundColor: 'var(--theme-card)',
                  borderColor: 'var(--theme-border)',
                }}
              >
                <div className="flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <h3 className="font-display text-base font-extrabold leading-snug" style={{ color: 'var(--theme-text)' }}>
                      {mod.title}
                    </h3>
                    <div className="mt-0.5 text-[11px] font-bold" style={{ color: mod.accent }}>
                      {mod.shortTag} · {mod.formatLabel}
                    </div>
                  </div>
                  <span
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-lg border-2"
                    style={{ borderColor: mod.accent, color: mod.accent }}
                  >
                    <Icon className="h-6 w-6" />
                  </span>
                </div>
                <p className="mt-2 text-xs leading-relaxed" style={{ color: 'var(--theme-sub)' }}>
                  {mod.desc}
                </p>
                <div
                  className="mt-3 flex items-center justify-between border-t-2 pt-2 text-xs font-extrabold"
                  style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-text)' }}
                >
                  <span>{profile.ctaLabel}</span>
                  <ArrowRight className="h-4 w-4 transition-transform group-hover:translate-x-1" style={{ color: mod.accent }} />
                </div>
              </button>
            );
          })}
        </div>

        {(showHistoryPanel || showActivityPanel) && (
          <div className={`grid min-h-[190px] flex-1 gap-3.5 ${showHistoryPanel && showActivityPanel ? 'lg:grid-cols-12' : 'grid-cols-1'}`}>
            {renderHistoryPanel({ className: 'lg:col-span-7', radiusClass: 'rounded-lg', borderClass: 'border-2' })}
            {renderActivityPanel({ className: 'lg:col-span-5', radiusClass: 'rounded-lg', borderClass: 'border-2' })}
          </div>
        )}
      </main>
      {checklistPopover}
    </div>
  );
};
