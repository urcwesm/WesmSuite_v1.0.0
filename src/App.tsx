import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  ArrowUpCircle,
  BarChart3,
  Download,
  FileSpreadsheet,
  Minus,
  RotateCcw,
  Settings,
  Trash2,
  UploadCloud,
  X,
} from 'lucide-react';

declare global {
  interface Window {
    desktopAPI?: {
      isDesktop: boolean;
      minimize: () => void;
      close: () => void;
      getDefaultOutputFolder?: () => Promise<string>;
      selectOutputFolder?: () => Promise<{ path?: string; cancelled?: boolean }>;
      openFolder?: (folderPath: string) => Promise<{ ok: boolean; error?: string }>;
      saveFilesToFolder?: (payload: {
        baseDir: string;
        subfolderSegments: string[];
        files: { fileName: string; base64: string }[];
      }) => Promise<{ ok: boolean; savedDir?: string; fileCount?: number; error?: string }>;
    };
  }
}
import { APP_DEFAULT_VERSION, DEFAULT_APP_SETTINGS, THEME_BANK } from './constants/themes';
import {
  AppSettings,
  GeneratedReportRecord,
  GitHubRelease,
  SessionLogEntry,
} from './types/wesm';
import { base64ToBlob, triggerBlobDownload } from './utils/wesmGenerators';
import {
  fetchLatestGitHubRelease,
  isNewerVersion,
  loadOtaConfig,
  saveOtaConfig,
} from './utils/githubOta';
import { Option1Logsheet } from './components/Option1Logsheet';
import { Option2SER } from './components/Option2SER';
import { Option3WER } from './components/Option3WER';
import { Option4Nomination } from './components/Option4Nomination';
import { SettingsModal } from './components/SettingsModal';

const SETTINGS_STORAGE_KEY = 'urc_wesm_app_settings_v1';
const HISTORY_STORAGE_KEY = 'urc_wesm_generated_history_v1';

function loadAppSettings(): AppSettings {
  try {
    const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_APP_SETTINGS };
    return { ...DEFAULT_APP_SETTINGS, ...JSON.parse(raw) };
  } catch {
    return { ...DEFAULT_APP_SETTINGS };
  }
}

function loadGeneratedHistory(): GeneratedReportRecord[] {
  try {
    const raw = localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'logsheet' | 'ser' | 'wer' | 'nomination'>('dashboard');
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());
  const [history, setHistory] = useState<GeneratedReportRecord[]>(() => loadGeneratedHistory());
  const [sessionLogs, setSessionLogs] = useState<SessionLogEntry[]>(() => [
    {
      id: 'init',
      time: new Date().toLocaleTimeString([], { hour12: false }),
      message: 'URC-WESM Standalone Suite initialized',
      level: 'info',
    },
  ]);

  const [showSettings, setShowSettings] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<GitHubRelease | null>(null);
  const [showUpdatePopup, setShowUpdatePopup] = useState(false);
  const [isMinimizedPreview, setIsMinimizedPreview] = useState(false);
  const isDesktop = typeof window !== 'undefined' && Boolean(window.desktopAPI?.isDesktop);

  useEffect(() => {
    if (isDesktop) {
      document.documentElement.classList.add('desktop-shell');
    } else {
      document.documentElement.classList.remove('desktop-shell');
    }
    return () => {
      document.documentElement.classList.remove('desktop-shell');
    };
  }, [isDesktop]);

  const addLog = useCallback(
    (message: string, level: SessionLogEntry['level'] = 'info') => {
      const entry: SessionLogEntry = {
        id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        time: new Date().toLocaleTimeString([], { hour12: false }),
        message,
        level,
      };
      setSessionLogs((prev) => [...prev.slice(-80), entry]);
    },
    []
  );

  // Apply selected theme CSS variables and html.dark class
  const activeTheme = useMemo(
    () => THEME_BANK[settings.themeName] || THEME_BANK['Cyber Studio (Dark)'],
    [settings.themeName]
  );

  useEffect(() => {
    const root = document.documentElement;
    if (activeTheme.isLight) {
      root.classList.remove('dark');
    } else {
      root.classList.add('dark');
    }
    root.style.setProperty('--theme-bg', activeTheme.bg);
    root.style.setProperty('--theme-card', activeTheme.card);
    root.style.setProperty('--theme-panel', activeTheme.panel);
    root.style.setProperty('--theme-input', activeTheme.input);
    root.style.setProperty('--theme-border', activeTheme.border);
    root.style.setProperty('--theme-text', activeTheme.text);
    root.style.setProperty('--theme-sub', activeTheme.sub);
    root.style.setProperty('--theme-acc1', activeTheme.acc1);
    root.style.setProperty('--theme-acc2', activeTheme.acc2);
    root.style.setProperty('--theme-acc3', activeTheme.acc3);
    root.style.setProperty('--theme-acc4', activeTheme.acc4);
    root.style.setProperty('--theme-glow', activeTheme.glow);
  }, [activeTheme]);

  const updateSettings = useCallback((partial: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...partial };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore quota errors
      }
      return next;
    });
  }, []);

  useEffect(() => {
    if (!isDesktop || !window.desktopAPI?.getDefaultOutputFolder) return;
    if (settings.outputDirectory && settings.outputDirectory.trim()) return;
    window.desktopAPI.getDefaultOutputFolder().then((defaultDir) => {
      if (defaultDir) {
        updateSettings({ outputDirectory: defaultDir });
      }
    }).catch(() => {});
  }, [isDesktop, settings.outputDirectory, updateSettings]);

  // Silently check GitHub Releases for urcwesm/wesm-suite on startup (ignores offline/404)
  useEffect(() => {
    let cancelled = false;
    const cfg = loadOtaConfig();
    const owner = cfg.owner === 'urcwesm' ? cfg.owner : 'urcwesm';
    const repo = cfg.repo && cfg.repo !== 'URC-WESM-Suite' ? cfg.repo : 'wesm-suite';
    fetchLatestGitHubRelease(owner, repo, cfg.token)
      .then((release) => {
        if (cancelled) return;
        saveOtaConfig({
          ...cfg,
          owner,
          repo,
          lastCheckedAt: new Date().toISOString(),
        });
        if (isNewerVersion(release.tag_name, APP_DEFAULT_VERSION)) {
          setAvailableUpdate(release);
          addLog(
            `New release available: ${release.tag_name} (current v${APP_DEFAULT_VERSION})`,
            'warn'
          );
          if (cfg.autoCheckEnabled && cfg.dismissedTag !== release.tag_name) {
            setShowUpdatePopup(true);
          }
        } else {
          setAvailableUpdate(null);
        }
      })
      .catch(() => {
        // Offline or no published release yet — fail silently
      });
    return () => {
      cancelled = true;
    };
  }, [addLog]);

  const handleDismissUpdate = () => {
    if (availableUpdate) {
      const cfg = loadOtaConfig();
      saveOtaConfig({ ...cfg, dismissedTag: availableUpdate.tag_name });
    }
    setShowUpdatePopup(false);
  };

  const handleAllowUpdate = useCallback(
    async (release: GitHubRelease) => {
      const cfg = loadOtaConfig();
      saveOtaConfig({
        ...cfg,
        autoCheckEnabled: true,
        dismissedTag: null,
      });
      setShowUpdatePopup(false);
      addLog(`Update to ${release.tag_name} allowed by user`, 'success');

      if (isDesktop) {
        window.open(release.html_url, '_blank', 'noopener,noreferrer');
        return;
      }

      if (typeof caches !== 'undefined') {
        try {
          const keys = await caches.keys();
          await Promise.all(keys.map((k) => caches.delete(k)));
        } catch {
          // ignore cache storage errors
        }
      }
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('v', release.tag_name);
      window.location.replace(nextUrl.toString());
    },
    [addLog, isDesktop]
  );

  const recordGenerated = useCallback((rec: GeneratedReportRecord) => {
    setHistory((prev) => {
      const next = [rec, ...prev].slice(0, 30);
      try {
        localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(next));
      } catch {
        const stripped = next.map((item, idx) =>
          idx > 6 ? { ...item, dataBase64: undefined } : item
        );
        try {
          localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(stripped));
        } catch {
          // ignore
        }
      }
      return next;
    });
  }, []);

  const todayStr = new Date().toISOString().slice(0, 10);
  const rawTodayCount = useMemo(
    () => history.filter((h) => h.timestamp.slice(0, 10) === todayStr).length,
    [history, todayStr]
  );
  const effectiveOffset = settings.todayResetDate === todayStr ? settings.todayResetOffset : 0;
  const todayCount = Math.max(0, rawTodayCount - effectiveOffset);

  const handleFactoryReset = () => {
    localStorage.removeItem(SETTINGS_STORAGE_KEY);
    localStorage.removeItem(HISTORY_STORAGE_KEY);
    localStorage.removeItem('urc_wesm_opt4_daily_v1');
    setSettings({ ...DEFAULT_APP_SETTINGS });
    setHistory([]);
    addLog('Reset application settings and history to factory defaults', 'warn');
  };

  const handleDownloadHistoryItem = (item: GeneratedReportRecord) => {
    if (!item.dataBase64) {
      addLog(`File data for '${item.fileName}' expired from browser cache — regenerate from module`, 'warn');
      return;
    }
    const mimeMap: Record<GeneratedReportRecord['fileType'], string> = {
      xlsx: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      pdf: 'application/pdf',
      xml: 'application/xml',
      zip: 'application/zip',
    };
    const blob = base64ToBlob(item.dataBase64, mimeMap[item.fileType]);
    triggerBlobDownload(blob, item.fileName);
  };

  const optionCards = [
    {
      id: 'logsheet' as const,
      num: '01',
      title: 'WESM Daily Logsheet',
      desc: 'Multi-sheet Excel workbook with daily 24-hour generation tabs formatted as MMMM dd, yyyy.',
      accent: 'var(--theme-acc1)',
      icon: <FileSpreadsheet className="h-7 w-7" />,
    },
    {
      id: 'ser' as const,
      num: '02',
      title: 'Significant Event Report (SER)',
      desc: 'Annex C-2, SER, Resumption Excel files & official PDF with transparent e-Signature & Outlook Web auto-fill.',
      accent: 'var(--theme-acc2)',
      icon: <AlertTriangle className="h-7 w-7" />,
    },
    {
      id: 'wer' as const,
      num: '03',
      title: 'Weekly Event Report (WER)',
      desc: 'PowerExport parser, SER scanner, 7-day generation table, Excel & PDF compilation.',
      accent: 'var(--theme-acc3)',
      icon: <BarChart3 className="h-7 w-7" />,
    },
    {
      id: 'nomination' as const,
      num: '04',
      title: 'NMMS Nomination Uploader',
      desc: 'Daily & Day-Ahead 24x12 interval grids, Excel Ctrl+V paste support, block compression & NMMS XML export.',
      accent: 'var(--theme-acc4)',
      icon: <UploadCloud className="h-7 w-7" />,
    },
  ];

  // Dynamic Layout Design adjustments matching PS1 10 Layout Designs
  const layoutId = settings.layoutDesignId || 'layout_1';

  // Layout 3, 7, 10 use top-nav header framing; layout 1, 2, 5, 6, 8, 9 use sidebar framing; layout 4 uses compact grid framing
  const isTopNavLayout = ['layout_3', 'layout_7', 'layout_10'].includes(layoutId);
  const isCompactGrid = layoutId === 'layout_4';
  const isGlassmorphic = layoutId === 'layout_9';
  const isIndustrial = layoutId === 'layout_2';

  const handleWindowMinimize = () => {
    if (window.desktopAPI?.minimize) {
      window.desktopAPI.minimize();
    } else {
      setIsMinimizedPreview(true);
    }
  };

  const handleWindowClose = () => {
    if (window.desktopAPI?.close) {
      window.desktopAPI.close();
    } else {
      addLog('Close button exits the standalone desktop application (.exe)', 'info');
    }
  };

  if (isMinimizedPreview && !isDesktop) {
    return (
      <div
        className="flex min-h-screen items-end justify-center p-6"
        style={{ backgroundColor: activeTheme.isLight ? '#cbd5e1' : '#030712' }}
      >
        <button
          type="button"
          onClick={() => setIsMinimizedPreview(false)}
          className="btn-3d flex items-center gap-3 rounded-2xl border px-5 py-3 text-xs font-bold shadow-2xl"
          style={{
            backgroundColor: 'var(--theme-card)',
            borderColor: 'var(--theme-border)',
            color: 'var(--theme-text)',
          }}
        >
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: 'var(--theme-glow)' }} />
          <span>URC-WESM Suite v{APP_DEFAULT_VERSION} — Click to Restore Window</span>
        </button>
      </div>
    );
  }

  const windowControls = (
    <div className="app-no-drag flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={handleWindowMinimize}
        className="flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:bg-white/10 active:scale-95"
        style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
        title="Minimize"
        aria-label="Minimize window"
      >
        <Minus className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={handleWindowClose}
        className="flex h-8 w-8 items-center justify-center rounded-lg border border-transparent transition-colors hover:bg-red-600 hover:text-white active:scale-95"
        style={{ color: 'var(--theme-sub)' }}
        title="Close"
        aria-label="Close application"
      >
        <X className="h-4 w-4" />
      </button>
    </div>
  );

  return (
    <div
      className={
        isDesktop
          ? 'h-screen w-screen overflow-hidden'
          : 'flex min-h-screen items-center justify-center p-3 sm:p-5'
      }
      style={{
        backgroundColor: isDesktop
          ? 'var(--theme-bg)'
          : activeTheme.isLight
            ? '#cbd5e1'
            : '#030712',
      }}
    >
      <div
        className={`flex flex-col overflow-hidden border ${
          isDesktop
            ? 'h-screen w-screen rounded-none shadow-none'
            : 'w-[1140px] max-w-[96vw] h-[780px] max-h-[94vh] rounded-3xl shadow-2xl'
        } ${activeTab === 'dashboard' && !isTopNavLayout ? 'lg:flex-row' : ''} animate-fade-in`}
        style={{
          backgroundColor: 'var(--theme-bg)',
          color: 'var(--theme-text)',
          borderColor: isIndustrial ? 'var(--theme-acc1)' : 'var(--theme-border)',
          borderWidth: isIndustrial ? '3px' : '1px',
        }}
      >
        {activeTab === 'dashboard' ? (
          <>
            {/* Sidebar Navigation (Hidden for Top Nav Layouts 3, 7, 10) */}
            {!isTopNavLayout && (
              <aside
                className={`flex w-full shrink-0 flex-col justify-between border-b p-5 lg:w-60 lg:border-b-0 lg:border-r shadow-xl ${isGlassmorphic ? 'backdrop-blur-md bg-opacity-75' : ''}`}
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <div className="space-y-5">
                  <div className="app-drag-region -mx-2 -mt-2 px-2 pt-2 pb-1">
                    <div
                      onClick={() => setActiveTab('dashboard')}
                      className="app-no-drag flex items-center gap-2.5 cursor-pointer select-none"
                    >
                      <img
                        src="/app-icon.png"
                        alt="URC-WESM Suite"
                        referrerPolicy="no-referrer"
                        className="h-9 w-9 shrink-0 rounded-xl shadow-md"
                      />
                      <div className="font-display text-base font-extrabold tracking-tight">
                        URC-WESM Suite
                      </div>
                    </div>
                  </div>

                  <div
                    className="flex items-center justify-between rounded-2xl border px-3.5 py-2.5 text-xs shadow-inner"
                    style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
                  >
                    <div>
                      <div className="text-[11px] font-medium" style={{ color: 'var(--theme-sub)' }}>
                        Reports Today
                      </div>
                      <div className="font-mono-tabular text-base font-bold" style={{ color: 'var(--theme-glow)' }}>
                        {todayCount}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        updateSettings({
                          todayResetOffset: rawTodayCount,
                          todayResetDate: todayStr,
                        })
                      }
                      className="btn-3d inline-flex items-center gap-1 rounded-xl border px-2.5 py-1 text-[11px] font-medium"
                      style={{ borderColor: 'var(--theme-border)' }}
                      title="Reset today's count"
                    >
                      <RotateCcw className="h-3 w-3" />
                      Reset
                    </button>
                  </div>
                </div>

                <div className="mt-6 space-y-3 border-t pt-4" style={{ borderColor: 'var(--theme-border)' }}>
                  <button
                    type="button"
                    onClick={() => setShowSettings(true)}
                    className="btn-3d relative flex w-full items-center justify-center gap-2 rounded-2xl px-4 py-3 text-xs font-bold text-white shadow-xl"
                    style={{ backgroundColor: 'var(--theme-acc1)' }}
                    title={availableUpdate ? `Update available: ${availableUpdate.tag_name}` : 'Settings'}
                  >
                    <Settings className="h-4 w-4" />
                    Settings
                    {availableUpdate && (
                      <span
                        className="absolute -top-1 -right-1 flex h-3.5 w-3.5"
                        aria-label="Update available"
                      >
                        <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                        <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-white bg-red-500" />
                      </span>
                    )}
                  </button>
                </div>
              </aside>
            )}

            {/* Main Dashboard Content Area */}
            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
              {/* Top Header Contract (Draggable Title Bar + Attached Window Controls) */}
              <header
                className="app-drag-region flex shrink-0 items-center justify-between gap-4 border-b pl-6 pr-3 py-3 shadow-sm select-none"
                style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
              >
                <div className="flex items-center gap-2.5 whitespace-nowrap shrink-0">
                  {isTopNavLayout && (
                    <img
                      src="/app-icon.png"
                      alt="URC-WESM Suite"
                      referrerPolicy="no-referrer"
                      className="h-7 w-7 shrink-0 rounded-lg shadow-sm"
                    />
                  )}
                  <span className="font-display text-lg sm:text-xl font-bold" style={{ color: 'var(--theme-sub)' }}>
                    URC-WESM
                  </span>
                  <span className="text-lg sm:text-xl" style={{ color: 'var(--theme-sub)' }}>/</span>
                  <span className="font-display text-xl sm:text-2xl font-extrabold tracking-tight">
                    Dashboard
                  </span>
                </div>

                <div className="app-no-drag flex items-center gap-2 shrink-0">
                  {isTopNavLayout && (
                    <>
                      <button
                        type="button"
                        onClick={() => setShowSettings(true)}
                        className="btn-3d relative inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white whitespace-nowrap shrink-0"
                        style={{ backgroundColor: 'var(--theme-acc1)' }}
                        title={availableUpdate ? `Update available: ${availableUpdate.tag_name}` : 'Settings'}
                      >
                        <Settings className="h-3.5 w-3.5" />
                        Settings
                        {availableUpdate && (
                          <span
                            className="absolute -top-1 -right-1 flex h-3 w-3"
                            aria-label="Update available"
                          >
                            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                            <span className="relative inline-flex h-3 w-3 rounded-full border-2 border-white bg-red-500" />
                          </span>
                        )}
                      </button>
                      <div
                        className="mx-1 h-5 w-px shrink-0"
                        style={{ backgroundColor: 'var(--theme-border)' }}
                      />
                    </>
                  )}

                  {windowControls}
                </div>
              </header>

              {/* Main Dashboard Viewport */}
              <main className={`mx-auto w-full ${isCompactGrid ? 'max-w-full' : 'max-w-6xl'} flex-1 overflow-y-auto space-y-5 p-5 animate-fade-in`}>
                {/* 4 3D Bulging Generator Option Cards */}
                <div className={`grid gap-4 ${isCompactGrid ? 'md:grid-cols-4' : 'md:grid-cols-2'}`}>
                  {optionCards.map((card) => (
                    <button
                      key={card.id}
                      type="button"
                      onClick={() => setActiveTab(card.id)}
                      className="btn-3d group flex flex-col justify-between gap-4 rounded-3xl border p-6 text-left shadow-xl transition-all transform hover:scale-[1.01]"
                      style={{
                        backgroundColor: 'var(--theme-card)',
                        borderColor: 'var(--theme-border)',
                      }}
                    >
                      <div className="space-y-3">
                        <div className="flex items-center gap-3">
                          <span
                            className="flex h-14 w-14 items-center justify-center rounded-2xl text-white shadow-lg border-b-2 border-black/30"
                            style={{ backgroundColor: card.accent }}
                          >
                            {card.icon}
                          </span>
                          <div>
                            <div className="font-mono-tabular text-xs font-extrabold tracking-wider" style={{ color: card.accent }}>
                              OPTION {card.num}
                            </div>
                            <h3 className="font-display text-lg font-bold">{card.title}</h3>
                          </div>
                        </div>
                        <p className="text-xs leading-relaxed" style={{ color: 'var(--theme-sub)' }}>
                          {card.desc}
                        </p>
                      </div>
                      <div className="flex items-center gap-1 text-xs font-bold transition-transform group-hover:translate-x-1" style={{ color: card.accent }}>
                        <span>Launch Generator</span>
                        <ArrowRight className="h-4 w-4" />
                      </div>
                    </button>
                  ))}
                </div>

                {/* Recent Generated Reports Display & Session Activity Log */}
                <div className="grid gap-6 lg:grid-cols-12 animate-fade-in">
                  <div
                    className="rounded-3xl border p-5 lg:col-span-7 shadow-xl"
                    style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
                  >
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <h2 className="font-display text-sm font-bold">
                        Recent Generated Reports Display ({history.length})
                      </h2>
                      {history.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setHistory([]);
                            localStorage.removeItem(HISTORY_STORAGE_KEY);
                            addLog('Cleared Recent Generated Reports list', 'info');
                          }}
                          className="inline-flex items-center gap-1 text-xs hover:underline font-semibold"
                          style={{ color: 'var(--theme-sub)' }}
                        >
                          <Trash2 className="h-3 w-3" />
                          Clear
                        </button>
                      )}
                    </div>

                    {history.length === 0 ? (
                      <div
                        className="rounded-3xl border border-dashed py-10 text-center text-xs"
                        style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
                      >
                        No generated reports yet. Select any report module above to generate Excel, PDF, or XML files.
                      </div>
                    ) : (
                      <div
                        className="max-h-52 divide-y overflow-y-auto rounded-3xl border shadow-inner"
                        style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
                      >
                        {history.map((item) => (
                          <div
                            key={item.id}
                            className="flex items-center justify-between gap-3 px-4 py-3 text-xs"
                          >
                            <div className="min-w-0">
                              <div className="truncate font-bold">{item.fileName}</div>
                              <div className="font-mono-tabular text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                                {item.module} · {new Date(item.timestamp).toLocaleTimeString()} · {item.sizeLabel}
                              </div>
                            </div>
                            {item.dataBase64 && (
                              <button
                                type="button"
                                onClick={() => handleDownloadHistoryItem(item)}
                                className="btn-3d px-3 py-1.5 text-xs font-bold text-white rounded-2xl shrink-0"
                                style={{ backgroundColor: 'var(--theme-acc2)' }}
                              >
                                <Download className="inline h-3.5 w-3.5 mr-1" />
                                Save
                              </button>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  <div
                    className="rounded-3xl border p-5 lg:col-span-5 shadow-xl"
                    style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
                  >
                    <div className="mb-3 flex items-center gap-2">
                      <Activity className="h-4 w-4" style={{ color: 'var(--theme-glow)' }} />
                      <h2 className="font-display text-sm font-bold">Session Activity Log</h2>
                    </div>
                    <div
                      className="font-mono-tabular h-52 space-y-1.5 overflow-y-auto rounded-3xl border p-3 text-[11px] shadow-inner"
                      style={{
                        backgroundColor: 'var(--theme-input)',
                        borderColor: 'var(--theme-border)',
                      }}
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
                </div>
              </main>
            </div>
          </>
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden animate-fade-in">
            {activeTab === 'logsheet' && (
              <Option1Logsheet
                existingNames={history.map((h) => h.fileName)}
                outputDirectory={settings.outputDirectory}
                onBack={() => setActiveTab('dashboard')}
                windowControls={windowControls}
                onRecordGenerated={recordGenerated}
                onLog={addLog}
              />
            )}

            {activeTab === 'ser' && (
              <Option2SER
                settings={settings}
                onBack={() => setActiveTab('dashboard')}
                windowControls={windowControls}
                onUpdateSettings={updateSettings}
                onRecordGenerated={recordGenerated}
                onLog={addLog}
              />
            )}

            {activeTab === 'wer' && (
              <Option3WER
                settings={settings}
                onBack={() => setActiveTab('dashboard')}
                windowControls={windowControls}
                onUpdateSettings={updateSettings}
                onRecordGenerated={recordGenerated}
                onLog={addLog}
              />
            )}

            {activeTab === 'nomination' && (
              <Option4Nomination
                outputDirectory={settings.outputDirectory}
                onBack={() => setActiveTab('dashboard')}
                windowControls={windowControls}
                onRecordGenerated={recordGenerated}
                onLog={addLog}
              />
            )}
          </div>
        )}

        <SettingsModal
          isOpen={showSettings}
          settings={settings}
          installedVersion={APP_DEFAULT_VERSION}
          availableUpdate={availableUpdate}
          onUpdateDetected={setAvailableUpdate}
          onAllowUpdate={handleAllowUpdate}
          onUpdateSettings={updateSettings}
          onFactoryReset={handleFactoryReset}
          onLog={addLog}
          onClose={() => setShowSettings(false)}
        />

        {showUpdatePopup && availableUpdate && (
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
                  <span
                    className="flex h-9 w-9 items-center justify-center rounded-2xl text-white"
                    style={{ backgroundColor: 'var(--theme-acc2)' }}
                  >
                    <ArrowUpCircle className="h-5 w-5" />
                  </span>
                  <div>
                    <h3 className="font-display text-sm font-bold">Update Available</h3>
                    <p className="font-mono-tabular text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                      v{APP_DEFAULT_VERSION} → {availableUpdate.tag_name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={handleDismissUpdate}
                  className="rounded-xl p-1.5 hover:bg-white/10"
                  aria-label="Dismiss update popup"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-3 p-5 text-xs">
                <div className="font-semibold">
                  {availableUpdate.name || availableUpdate.tag_name}
                </div>
                {availableUpdate.body && (
                  <div
                    className="max-h-36 overflow-y-auto whitespace-pre-wrap rounded-2xl border p-3 text-[11px] leading-relaxed"
                    style={{
                      backgroundColor: 'var(--theme-panel)',
                      borderColor: 'var(--theme-border)',
                      color: 'var(--theme-sub)',
                    }}
                  >
                    {availableUpdate.body}
                  </div>
                )}
                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={handleDismissUpdate}
                    className="btn-3d rounded-2xl border px-4 py-2 text-xs font-bold"
                    style={{ borderColor: 'var(--theme-border)' }}
                  >
                    Later
                  </button>
                  <button
                    type="button"
                    onClick={() => handleAllowUpdate(availableUpdate)}
                    className="btn-3d inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold text-white"
                    style={{ backgroundColor: 'var(--theme-acc2)' }}
                  >
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                    Allow Update
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
