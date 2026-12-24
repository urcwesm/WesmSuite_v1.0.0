import React, { useEffect, useMemo, useRef, useState } from 'react';
import { CalendarDays, Check, Clock, FolderOpen } from 'lucide-react';
import {
  addDaysIso,
  computeWerWeekNumber,
  getTuesdayForWeekIso,
  getWeekdayName,
  parseLocalIsoDate,
  toIsoDate,
} from '../utils/dateHelpers';

const CHECKLIST_STORAGE_KEY = 'urc_wesm_report_checklist_v1';

interface ChecklistState {
  dayKey: string;
  weekKey: string;
  dayAheadNomination: boolean;
  dcsOccSubmission: boolean;
  weeklyEventReport: boolean;
}

const SHORT_MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatShortMonthDay(iso: string): string {
  const dt = parseLocalIsoDate(iso);
  return `${String(dt.getMonth() + 1).padStart(2, '0')}/${String(dt.getDate()).padStart(2, '0')}`;
}

function loadChecklist(dayKey: string, weekKey: string): ChecklistState {
  const fallback: ChecklistState = {
    dayKey,
    weekKey,
    dayAheadNomination: false,
    dcsOccSubmission: false,
    weeklyEventReport: false,
  };
  try {
    const raw = localStorage.getItem(CHECKLIST_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<ChecklistState>;
    const sameDay = parsed.dayKey === dayKey;
    const sameWeek = parsed.weekKey === weekKey;
    return {
      dayKey,
      weekKey,
      dayAheadNomination: sameDay ? Boolean(parsed.dayAheadNomination) : false,
      dcsOccSubmission: sameDay ? Boolean(parsed.dcsOccSubmission) : false,
      weeklyEventReport: sameWeek ? Boolean(parsed.weeklyEventReport) : false,
    };
  } catch {
    return fallback;
  }
}

export const LiveClockWerCard: React.FC = () => {
  const [now, setNow] = useState<Date>(() => new Date());

  useEffect(() => {
    const id = window.setInterval(() => {
      setNow(new Date());
    }, 1000);
    return () => window.clearInterval(id);
  }, []);

  const info = useMemo(() => {
    const hh = String(now.getHours()).padStart(2, '0');
    const mm = String(now.getMinutes()).padStart(2, '0');
    const ss = String(now.getSeconds()).padStart(2, '0');
    const dayName = getWeekdayName(now).slice(0, 3);
    const dateLine = `${dayName}, ${SHORT_MONTHS[now.getMonth()]} ${String(now.getDate()).padStart(2, '0')}, ${now.getFullYear()}`;
    const todayIso = toIsoDate(now);
    const tueIso = getTuesdayForWeekIso(todayIso);
    const monIso = addDaysIso(tueIso, 6);
    const weekNo = computeWerWeekNumber(tueIso);
    return {
      timeStr: `${hh}:${mm}:${ss}`,
      dateLine,
      weekNo: String(weekNo).padStart(2, '0'),
      rangeLabel: `${formatShortMonthDay(tueIso)}–${formatShortMonthDay(monIso)}`,
    };
  }, [now]);

  return (
    <div
      className="rounded-2xl border px-3.5 py-2.5 shadow-inner space-y-2"
      style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 text-[11px] font-medium" style={{ color: 'var(--theme-sub)' }}>
          <Clock className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
          <span>24-Hr Clock</span>
        </div>
        <span className="text-[10px] font-semibold" style={{ color: 'var(--theme-sub)' }}>
          {info.dateLine}
        </span>
      </div>
      <div
        className="font-mono-tabular text-xl font-extrabold leading-none tracking-tight"
        style={{ color: 'var(--theme-text)' }}
      >
        {info.timeStr}
      </div>
      <div
        className="flex items-center justify-between border-t pt-1.5 text-[11px]"
        style={{ borderColor: 'var(--theme-border)' }}
      >
        <span className="inline-flex items-center gap-1 font-semibold" style={{ color: 'var(--theme-glow)' }}>
          <CalendarDays className="h-3 w-3 shrink-0" />
          WER Week {info.weekNo}
        </span>
        <span className="font-mono-tabular text-[10px]" style={{ color: 'var(--theme-sub)' }}>
          {info.rangeLabel}
        </span>
      </div>
    </div>
  );
};

interface ReportChecklistCardProps {
  resetNonce?: number;
}

type ChecklistItemKey = 'dayAheadNomination' | 'dcsOccSubmission' | 'weeklyEventReport';

export const ReportChecklistCard: React.FC<ReportChecklistCardProps> = ({ resetNonce = 0 }) => {
  const [dateTick, setDateTick] = useState<string>(() => toIsoDate(new Date()));

  useEffect(() => {
    const id = window.setInterval(() => {
      const nextIso = toIsoDate(new Date());
      setDateTick((prev) => (prev === nextIso ? prev : nextIso));
    }, 60_000);
    return () => window.clearInterval(id);
  }, []);

  const isTuesday = useMemo(() => parseLocalIsoDate(dateTick).getDay() === 2, [dateTick]);
  const weekKey = useMemo(() => getTuesdayForWeekIso(dateTick), [dateTick]);

  const [state, setState] = useState<ChecklistState>(() => loadChecklist(dateTick, weekKey));
  const latestStateRef = useRef<ChecklistState>(state);

  useEffect(() => {
    const loaded = loadChecklist(dateTick, weekKey);
    latestStateRef.current = loaded;
    setState(loaded);
  }, [dateTick, weekKey, resetNonce]);

  useEffect(() => {
    const persistNow = () => {
      try {
        localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(latestStateRef.current));
      } catch {
        // ignore storage quota errors
      }
    };
    window.addEventListener('beforeunload', persistNow);
    return () => window.removeEventListener('beforeunload', persistNow);
  }, []);

  const toggleItem = (key: ChecklistItemKey) => {
    const prev = latestStateRef.current;
    const next: ChecklistState = {
      ...prev,
      dayKey: dateTick,
      weekKey,
      [key]: !prev[key],
    };
    latestStateRef.current = next;
    try {
      localStorage.setItem(CHECKLIST_STORAGE_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
    setState(next);
  };

  const items: {
    key: ChecklistItemKey;
    label: string;
    cycle: 'Daily' | 'Weekly';
  }[] = useMemo(() => {
    const list: { key: ChecklistItemKey; label: string; cycle: 'Daily' | 'Weekly' }[] = [
      { key: 'dayAheadNomination', label: 'Dayahead Nomination', cycle: 'Daily' },
      { key: 'dcsOccSubmission', label: 'DCS/OCC Submission', cycle: 'Daily' },
    ];
    if (isTuesday) {
      list.push({ key: 'weeklyEventReport', label: 'Weekly Event Report', cycle: 'Weekly' });
    }
    return list;
  }, [isTuesday]);

  const doneCount = items.filter((item) => state[item.key]).length;

  return (
    <div
      className="rounded-2xl border px-3 py-2.5 shadow-inner space-y-2"
      style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
    >
      <div className="flex items-center justify-between gap-2 px-0.5">
        <span className="text-[11px] font-bold" style={{ color: 'var(--theme-sub)' }}>
          Checklist
        </span>
        <span
          className="font-mono-tabular text-[11px] font-bold"
          style={{ color: doneCount === items.length ? '#34D399' : 'var(--theme-glow)' }}
        >
          {doneCount}/{items.length}
        </span>
      </div>
      <div className="space-y-1.5">
        {items.map((item) => {
          const checked = state[item.key];
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => toggleItem(item.key)}
              className="flex w-full items-center justify-between gap-2 rounded-xl border px-2.5 py-1.5 text-left text-[11px] transition-colors hover:bg-white/5"
              style={{
                borderColor: checked ? 'rgba(52, 211, 153, 0.35)' : 'var(--theme-border)',
                backgroundColor: checked ? 'rgba(16, 185, 129, 0.10)' : 'var(--theme-panel)',
              }}
            >
              <span className="flex min-w-0 items-center gap-2">
                <span
                  className="flex h-4 w-4 shrink-0 items-center justify-center rounded border transition-colors"
                  style={{
                    borderColor: checked ? '#34D399' : 'var(--theme-sub)',
                    backgroundColor: checked ? '#10B981' : 'transparent',
                  }}
                >
                  {checked && <Check className="h-3 w-3 text-white" strokeWidth={3} />}
                </span>
                <span
                  className={`truncate font-medium ${checked ? 'line-through opacity-75' : ''}`}
                  style={{ color: checked ? 'var(--theme-sub)' : 'var(--theme-text)' }}
                >
                  {item.label}
                </span>
              </span>
              {item.cycle === 'Weekly' && (
                <span
                  className="shrink-0 text-[9px] font-semibold uppercase tracking-wider opacity-75"
                  style={{ color: 'var(--theme-glow)' }}
                >
                  Tue
                </span>
              )}
            </button>
          );
        })}
      </div>
    </div>
  );
};

interface ActiveOutputFolderDisplayProps {
  folderPath: string;
  isDesktop: boolean;
  onOpen?: () => void;
}

export const ActiveOutputFolderDisplay: React.FC<ActiveOutputFolderDisplayProps> = ({
  folderPath,
  isDesktop,
  onOpen,
}) => {
  const display = folderPath.trim() || 'Browser Downloads';
  const clickable = isDesktop && Boolean(onOpen);

  if (clickable) {
    return (
      <button
        type="button"
        onClick={onOpen}
        title={`Open Output Folder: ${display}`}
        className="flex w-full items-center gap-2 rounded-xl border px-3 py-2 text-left transition-colors hover:bg-white/5"
        style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
      >
        <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
        <span
          className="font-mono-tabular min-w-0 flex-1 truncate text-[10px] font-semibold"
          style={{ color: 'var(--theme-text)' }}
        >
          {display}
        </span>
      </button>
    );
  }

  return (
    <div
      title={display}
      className="flex w-full items-center gap-2 rounded-xl border px-3 py-2"
      style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
    >
      <FolderOpen className="h-3.5 w-3.5 shrink-0" style={{ color: 'var(--theme-glow)' }} />
      <span
        className="font-mono-tabular min-w-0 flex-1 truncate text-[10px] font-semibold"
        style={{ color: 'var(--theme-text)' }}
      >
        {display}
      </span>
    </div>
  );
};
