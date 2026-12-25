import React, { useEffect, useState } from 'react';
import { Maximize2, Minimize2, Minus, Move, Table2, X } from 'lucide-react';

export interface ComplianceIntervalPointPayload {
  intervalEnd: string;
  marketDot: number | null;
  actualOutput: number | null;
  probableBreach?: string;
  nonCompliance?: string;
  probation?: string;
}

export interface ComplianceIntervalsWindowPayload {
  points: ComplianceIntervalPointPayload[];
  intervalHeader?: string;
  probableBreachHeader?: string;
  targetTimeMinutes: number | null;
  appliedDate?: string;
  themeVars?: {
    bg?: string;
    card?: string;
    panel?: string;
    input?: string;
    border?: string;
    text?: string;
    sub?: string;
    glow?: string;
    acc1?: string;
  };
}

function parseIntervalMinutesLocal(raw?: string): number | null {
  const m = String(raw || '')
    .trim()
    .match(/(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?/i);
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

function isComplianceFlagActiveLocal(raw?: string): boolean {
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

function splitComplianceFlagCounterLocal(raw?: string): { flag: string; counter: string } {
  const t = String(raw || '').trim();
  if (!t) return { flag: '', counter: '' };
  const cleanPart = (v: string) => {
    const s = v.trim();
    return s === '-' || s === '--' ? '' : s;
  };
  if (t.includes('/')) {
    const [a = '', b = ''] = t.split('/');
    return { flag: cleanPart(a), counter: cleanPart(b) };
  }
  if (t.includes('|')) {
    const [a = '', b = ''] = t.split('|');
    return { flag: cleanPart(a), counter: cleanPart(b) };
  }
  const tokens = t.split(/\s+/).filter(Boolean);
  if (tokens.length >= 2) {
    return { flag: cleanPart(tokens[0]), counter: cleanPart(tokens[1]) };
  }
  if (/^\d+(?:\.\d+)?$/.test(t)) {
    return { flag: '', counter: t };
  }
  return { flag: cleanPart(t), counter: '' };
}

export const ComplianceIntervalsTable: React.FC<{
  points: ComplianceIntervalPointPayload[];
  intervalHeader?: string;
  probableBreachHeader?: string;
  targetTimeMinutes: number | null;
}> = ({
  points,
  intervalHeader = 'Interval End',
  probableBreachHeader = 'Probable Breach Flag',
  targetTimeMinutes,
}) => {
  return (
    <table className="w-full min-w-[720px] border-collapse text-left text-[11px]">
      <thead className="sticky top-0 z-10" style={{ backgroundColor: 'var(--theme-input)' }}>
        <tr>
          <th
            rowSpan={2}
            className="border-b border-r px-3 py-2 font-extrabold align-middle"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            {intervalHeader}
          </th>
          <th
            rowSpan={2}
            className="border-b border-r px-3 py-2 font-extrabold text-sky-300 align-middle"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Market DOT (MW)
          </th>
          <th
            rowSpan={2}
            className="border-b border-r px-3 py-2 font-extrabold text-emerald-300 align-middle"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Actual Output (MW)
          </th>
          <th
            rowSpan={2}
            className="border-b border-r px-3 py-2 font-extrabold text-amber-300 align-middle"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            {probableBreachHeader}
          </th>
          <th
            colSpan={2}
            className="border-b border-r px-3 py-1.5 text-center font-extrabold text-rose-300"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Compliance Counter
          </th>
          <th
            colSpan={2}
            className="border-b px-3 py-1.5 text-center font-extrabold text-violet-300"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Probation
          </th>
        </tr>
        <tr>
          <th
            className="border-b border-r px-2.5 py-1.5 text-center text-[10px] font-extrabold text-rose-200"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Flag
          </th>
          <th
            className="border-b border-r px-2.5 py-1.5 text-center text-[10px] font-extrabold text-rose-200"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Counter
          </th>
          <th
            className="border-b border-r px-2.5 py-1.5 text-center text-[10px] font-extrabold text-violet-200"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Flag
          </th>
          <th
            className="border-b px-2.5 py-1.5 text-center text-[10px] font-extrabold text-violet-200"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Counter
          </th>
        </tr>
      </thead>
      <tbody>
        {[...points].reverse().map((pt, idx) => {
          const pbText = String(pt.probableBreach || '').trim();
          const pbActive = isComplianceFlagActiveLocal(pbText);
          const nc = splitComplianceFlagCounterLocal(pt.nonCompliance);
          const ncFlagActive = isComplianceFlagActiveLocal(nc.flag);
          const ncCounterActive = isComplianceFlagActiveLocal(nc.counter);
          const prob = splitComplianceFlagCounterLocal(pt.probation);
          const probFlagActive = isComplianceFlagActiveLocal(prob.flag);
          const probCounterActive = isComplianceFlagActiveLocal(prob.counter);
          const isPickedRow =
            targetTimeMinutes !== null &&
            parseIntervalMinutesLocal(pt.intervalEnd) === targetTimeMinutes;
          return (
            <tr
              key={`${pt.intervalEnd}_${idx}`}
              className={isPickedRow ? 'bg-sky-500/15' : 'hover:bg-white/5'}
              style={{ borderBottom: '1px solid var(--theme-border)' }}
            >
              <td
                className="border-r px-3 py-1.5 font-mono-tabular font-bold"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                {pt.intervalEnd}
                {isPickedRow && (
                  <span className="ml-1.5 rounded bg-sky-500/25 px-1 py-0.5 text-[9px] font-extrabold text-sky-300">
                    PICKED
                  </span>
                )}
              </td>
              <td
                className="border-r px-3 py-1.5 font-mono-tabular text-sky-300"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                {pt.marketDot !== null ? pt.marketDot.toFixed(2) : '--'}
              </td>
              <td
                className="border-r px-3 py-1.5 font-mono-tabular text-emerald-300"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                {pt.actualOutput !== null ? pt.actualOutput.toFixed(2) : '--'}
              </td>
              <td
                className="border-r px-3 py-1.5 font-mono-tabular text-center"
                style={{ borderColor: 'var(--theme-border)' }}
              >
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
              <td
                className="border-r px-2.5 py-1.5 font-mono-tabular text-center"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                {nc.flag ? (
                  <span
                    className={
                      ncFlagActive ? 'font-extrabold text-rose-300' : 'font-semibold opacity-75'
                    }
                  >
                    {nc.flag}
                  </span>
                ) : (
                  <span style={{ color: 'var(--theme-sub)' }}>--</span>
                )}
              </td>
              <td
                className="border-r px-2.5 py-1.5 font-mono-tabular text-center"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                {nc.counter ? (
                  <span
                    className={
                      ncCounterActive ? 'font-extrabold text-rose-300' : 'font-semibold opacity-75'
                    }
                  >
                    {nc.counter}
                  </span>
                ) : (
                  <span style={{ color: 'var(--theme-sub)' }}>--</span>
                )}
              </td>
              <td
                className="border-r px-2.5 py-1.5 font-mono-tabular text-center"
                style={{ borderColor: 'var(--theme-border)' }}
              >
                {prob.flag ? (
                  <span
                    className={
                      probFlagActive
                        ? 'font-extrabold text-violet-300'
                        : 'font-semibold opacity-75'
                    }
                  >
                    {prob.flag}
                  </span>
                ) : (
                  <span style={{ color: 'var(--theme-sub)' }}>--</span>
                )}
              </td>
              <td className="px-2.5 py-1.5 font-mono-tabular text-center">
                {prob.counter ? (
                  <span
                    className={
                      probCounterActive
                        ? 'font-extrabold text-violet-300'
                        : 'font-semibold opacity-75'
                    }
                  >
                    {prob.counter}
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
  );
};

export const ComplianceIntervalsDesktopApp: React.FC = () => {
  const [payload, setPayload] = useState<ComplianceIntervalsWindowPayload>({
    points: [],
    intervalHeader: 'Interval End',
    probableBreachHeader: 'Probable Breach Flag',
    targetTimeMinutes: null,
  });
  const [isMaximized, setIsMaximized] = useState<boolean>(false);

  useEffect(() => {
    const api = window.desktopAPI;
    let unsub = () => {};
    if (api?.getComplianceWindowData) {
      void api.getComplianceWindowData().then((data) => {
        if (data) setPayload(data);
      });
    }
    if (api?.onComplianceWindowData) {
      unsub = api.onComplianceWindowData((data) => {
        if (data) setPayload(data);
      });
    }
    return () => unsub();
  }, []);

  useEffect(() => {
    const vars = payload.themeVars;
    if (!vars) return;
    const root = document.documentElement;
    if (vars.bg) root.style.setProperty('--theme-bg', vars.bg);
    if (vars.card) root.style.setProperty('--theme-card', vars.card);
    if (vars.panel) root.style.setProperty('--theme-panel', vars.panel);
    if (vars.input) root.style.setProperty('--theme-input', vars.input);
    if (vars.border) root.style.setProperty('--theme-border', vars.border);
    if (vars.text) root.style.setProperty('--theme-text', vars.text);
    if (vars.sub) root.style.setProperty('--theme-sub', vars.sub);
    if (vars.glow) root.style.setProperty('--theme-glow', vars.glow);
    if (vars.acc1) root.style.setProperty('--theme-acc1', vars.acc1);
  }, [payload.themeVars]);

  return (
    <div
      className="flex h-screen w-screen flex-col overflow-hidden border select-none"
      style={{
        backgroundColor: 'var(--theme-card, #0f172a)',
        borderColor: 'var(--theme-border, rgba(148,163,184,0.28))',
        color: 'var(--theme-text, #f8fafc)',
      }}
    >
      {/* Native OS Draggable Title Bar (can be dragged outside main app & across dual monitors) */}
      <div
        className="flex shrink-0 cursor-move items-center justify-between gap-3 border-b px-4 py-2.5"
        style={{
          backgroundColor: 'var(--theme-panel, #111827)',
          borderColor: 'var(--theme-border, rgba(148,163,184,0.28))',
          WebkitAppRegion: 'drag',
        } as React.CSSProperties}
      >
        <div className="flex items-center gap-2 min-w-0">
          <Move className="h-4 w-4 shrink-0" style={{ color: 'var(--theme-glow, #38bdf8)' }} />
          <div className="min-w-0">
            <div className="truncate text-xs font-extrabold leading-tight">
              Compliance Intervals ({payload.points.length})
              {payload.appliedDate ? ` · ${payload.appliedDate}` : ''}
            </div>
            <div className="truncate text-[10px]" style={{ color: 'var(--theme-sub, #94a3b8)' }}>
              Drag header anywhere on screen (including outside the app) · Newest first
            </div>
          </div>
        </div>

        <div
          className="flex items-center gap-1"
          style={{ WebkitAppRegion: 'no-drag' } as React.CSSProperties}
        >
          <button
            type="button"
            onClick={() => window.desktopAPI?.minimizeComplianceWindow?.()}
            className="rounded-lg border p-1.5 hover:bg-white/10 cursor-pointer"
            style={{ borderColor: 'var(--theme-border, rgba(148,163,184,0.28))' }}
            aria-label="Minimize Compliance Intervals window"
            title="Minimize"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={async () => {
              const res = await window.desktopAPI?.toggleMaximizeComplianceWindow?.();
              if (res && typeof res.isMaximized === 'boolean') {
                setIsMaximized(res.isMaximized);
              }
            }}
            className="rounded-lg border p-1.5 hover:bg-white/10 cursor-pointer"
            style={{ borderColor: 'var(--theme-border, rgba(148,163,184,0.28))' }}
            aria-label={isMaximized ? 'Restore window' : 'Maximize window'}
            title={isMaximized ? 'Restore' : 'Maximize'}
          >
            {isMaximized ? <Minimize2 className="h-3.5 w-3.5" /> : <Maximize2 className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={() => window.desktopAPI?.closeComplianceWindowSelf?.()}
            className="rounded-lg border p-1.5 hover:bg-rose-500/20 hover:text-rose-300 cursor-pointer"
            style={{ borderColor: 'var(--theme-border, rgba(148,163,184,0.28))' }}
            aria-label="Close Compliance Intervals window"
            title="Close"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* Scrollable Table Body */}
      <div className="min-h-0 flex-1 overflow-auto">
        {payload.points.length === 0 ? (
          <div className="flex h-full flex-col items-center justify-center gap-2 opacity-75">
            <Table2 className="h-6 w-6" style={{ color: 'var(--theme-sub, #94a3b8)' }} />
            <div className="text-xs font-semibold" style={{ color: 'var(--theme-sub, #94a3b8)' }}>
              Waiting for Compliance intervals...
            </div>
          </div>
        ) : (
          <ComplianceIntervalsTable
            points={payload.points}
            intervalHeader={payload.intervalHeader}
            probableBreachHeader={payload.probableBreachHeader}
            targetTimeMinutes={payload.targetTimeMinutes}
          />
        )}
      </div>
    </div>
  );
};
