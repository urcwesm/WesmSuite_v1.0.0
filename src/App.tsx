import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpCircle,
  Bell,
  Maximize2,
  Minimize2,
  Minus,
  X,
} from 'lucide-react';

declare global {
  interface Window {
    desktopAPI?: {
      isDesktop: boolean;
      minimize: () => void;
      toggleMaximize?: () => Promise<{ isMaximized: boolean; isFullScreen: boolean }>;
      getWindowState?: () => Promise<{ isMaximized: boolean; isFullScreen: boolean }>;
      onWindowStateChange?: (
        callback: (state: { isMaximized: boolean; isFullScreen: boolean }) => void
      ) => () => void;
      startWindowDrag?: () => void;
      endWindowDrag?: () => void;
      startDragResize?: (payload?: { edge?: 'right' | 'bottom' | 'corner' }) => void;
      moveDragResize?: () => void;
      endDragResize?: () => void;
      close: () => void;
      getDefaultOutputFolder?: () => Promise<string>;
      selectOutputFolder?: (payload?: { initialPath?: string }) => Promise<{ path?: string; cancelled?: boolean }>;
      openFolder?: (folderPath: string) => Promise<{ ok: boolean; error?: string }>;
      checkExistingFiles?: (payload: {
        baseDir: string;
        subfolderSegments: string[];
        fileNames: string[];
      }) => Promise<{ ok: boolean; targetDir?: string; existingFiles?: string[]; allFiles?: string[]; siblingDirs?: string[]; error?: string }>;
      saveFilesToFolder?: (payload: {
        baseDir: string;
        subfolderSegments: string[];
        files: { fileName: string; base64: string }[];
        renameDuplicates?: boolean;
      }) => Promise<{ ok: boolean; savedDir?: string; fileCount?: number; savedPaths?: string[]; savedFileNames?: string[]; error?: string }>;
      captureScreen?: (payload?: { point?: { x: number; y: number }; ensureMpiAndClockVisible?: boolean; preferredBrowser?: 'firefox' | 'chrome' | 'edge' }) => Promise<{ ok: boolean; base64?: string; width?: number; height?: number; error?: string }>;
      readClipboard?: () => Promise<{ ok: boolean; text?: string; html?: string; error?: string }>;
      openComplianceWindow?: (payload: ComplianceIntervalsWindowPayload) => Promise<{ ok: boolean; error?: string }>;
      updateComplianceWindow?: (payload: ComplianceIntervalsWindowPayload) => Promise<{ ok: boolean }>;
      closeComplianceWindow?: () => Promise<{ ok: boolean }>;
      getComplianceWindowData?: () => Promise<ComplianceIntervalsWindowPayload | null>;
      onComplianceWindowData?: (callback: (data: ComplianceIntervalsWindowPayload) => void) => () => void;
      onComplianceWindowClosed?: (callback: () => void) => () => void;
      minimizeComplianceWindow?: () => void;
      toggleMaximizeComplianceWindow?: () => Promise<{ isMaximized: boolean }>;
      closeComplianceWindowSelf?: () => void;
      selectFile?: (payload?: {
        title?: string;
        initialPath?: string;
        filters?: { name: string; extensions: string[] }[];
        asDataUrl?: boolean;
      }) => Promise<{
        cancelled?: boolean;
        filePath?: string;
        fileName?: string;
        base64?: string;
        dataUrl?: string;
        error?: string;
      }>;
      readFile?: (payload: { filePath: string }) => Promise<{
        ok: boolean;
        filePath?: string;
        fileName?: string;
        base64?: string;
        error?: string;
      }>;
      selectSerFolder?: (payload?: {
        initialPath?: string;
        reqMonth?: string;
        reqDateLabel?: string;
      }) => Promise<{ cancelled?: boolean; folderPath?: string; folderName?: string; childDirNames?: string[]; error?: string }>;
      scanSerFolder?: (payload: {
        folderPath: string;
        compactDates: string[];
        daySpecs?: {
          monthFull: string;
          monthShort: string;
          dateTokens: string[];
        }[];
      }) => Promise<{
        ok: boolean;
        folderPath?: string;
        folderName?: string;
        files?: { name: string; relativePath: string; base64: string }[];
        error?: string;
      }>;
      getExecutableInfo?: () => Promise<DesktopExecutableInfo>;
      applyUpdate?: (payload: {
        owner: string;
        repo: string;
        tagName: string;
        downloadUrl?: string;
        assetName?: string;
        deferRestart?: boolean;
      }) => Promise<{ ok: boolean; staged?: boolean; relaunching?: boolean; error?: string }>;
      installStagedUpdate?: () => Promise<{ ok: boolean; relaunching?: boolean; error?: string }>;
      opt4GetStatus?: () => Promise<{
        ok: boolean;
        isWindows: boolean;
        calibration: {
          IconOffX: number;
          IconOffY: number;
          BrowseOffX: number;
          BrowseOffY: number;
          CenterOffX: number;
          CenterOffY: number;
          HasCenter?: boolean;
          filePath?: string;
        } | null;
        templateAvailable: boolean;
        templateSource: 'file' | 'registry' | 'none';
        firefoxOpen: boolean;
        error?: string;
      }>;
      opt4CheckReady?: () => Promise<{
        ok: boolean;
        code?: string;
        title?: string;
        message?: string;
      }>;
      prepareFirefoxExtension?: (payload?: { reveal?: boolean }) => Promise<{
        ok: boolean;
        folderPath?: string;
        manifestPath?: string;
        fileCount?: number;
        version?: string;
        error?: string;
      }>;
      prepareChromiumExtension?: (payload?: { browser?: 'chrome' | 'edge'; reveal?: boolean; openBrowser?: boolean }) => Promise<{
        ok: boolean;
        folderPath?: string;
        manifestPath?: string;
        fileCount?: number;
        version?: string;
        browser?: 'chrome' | 'edge';
        browserLaunched?: boolean;
        extensionsUrl?: string;
        error?: string;
      }>;
      quickSetupChromiumExtension?: (payload?: { browser?: 'chrome' | 'edge' }) => Promise<{
        ok: boolean;
        folderPath?: string;
        manifestPath?: string;
        fileCount?: number;
        version?: string;
        browser?: 'chrome' | 'edge';
        browserLaunched?: boolean;
        autoLoadStatus?: string;
        extensionsUrl?: string;
        error?: string;
      }>;
      openFirefoxDebugging?: () => Promise<{
        ok: boolean;
        launched?: boolean;
        debugUrl?: string;
      }>;
      quickSetupFirefoxExtension?: () => Promise<{
        ok: boolean;
        folderPath?: string;
        manifestPath?: string;
        fileCount?: number;
        version?: string;
        firefoxLaunched?: boolean;
        autoLoadStatus?: string;
        debugUrl?: string;
        error?: string;
      }>;
      onFirefoxSetupProgress?: (
        callback: (data: { percent: number; label: string }) => void
      ) => () => void;
      opt4Calibrate?: () => Promise<{
        ok: boolean;
        cancelled?: boolean;
        code?: string;
        title?: string;
        message?: string;
        calibration?: {
          IconOffX: number;
          IconOffY: number;
          BrowseOffX: number;
          BrowseOffY: number;
          CenterOffX: number;
          CenterOffY: number;
          HasCenter?: boolean;
          filePath?: string;
        };
      }>;
      opt4ExportXml?: (payload: {
        targetDate: string;
        grid: number[][];
      }) => Promise<{
        ok: boolean;
        code?: string;
        title?: string;
        message?: string;
        fileName?: string;
        base64?: string;
        xmlText?: string;
      }>;
      opt4AttachXml?: (payload: {
        xmlPath: string;
      }) => Promise<{
        ok: boolean;
        attached?: boolean;
        code?: string;
        title?: string;
        message?: string;
      }>;
      onUpdateProgress?: (callback: (data: UpdateProgressState) => void) => () => void;
    };
  }
}
import { APP_DEFAULT_VERSION, DEFAULT_APP_SETTINGS, THEME_BANK } from './constants/themes';
import {
  AppSettings,
  DesktopExecutableInfo,
  GeneratedReportRecord,
  GitHubRelease,
  SessionLogEntry,
  UpdateProgressState,
} from './types/wesm';
import {
  fetchLatestGitHubRelease,
  isReleaseUpdateAvailable,
  loadOtaConfig,
  saveOtaConfig,
} from './utils/githubOta';
import { Option1Logsheet } from './components/Option1Logsheet';
import { Option2SER } from './components/Option2SER';
import { Option3WER } from './components/Option3WER';
import { Option4Nomination } from './components/Option4Nomination';
import { SettingsModal } from './components/SettingsModal';
import { LeftPanelProvider } from './components/LeftPanelContext';
import { DuplicateFileModal } from './components/DuplicateFileModal';
import {
  DuplicateConflictRequest,
  DuplicateConflictResolution,
  registerDuplicateConflictResolver,
} from './utils/outputDirectory';
import { DashboardLayouts, getLayoutProfile } from './components/DashboardLayouts';
import {
  ComplianceIntervalsDesktopApp,
  ComplianceIntervalsWindowPayload,
} from './components/ComplianceIntervalsWindow';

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
  const isComplianceIntervalsPopup =
    typeof window !== 'undefined' &&
    new URLSearchParams(window.location.search).get('popup') === 'compliance-intervals';
  if (isComplianceIntervalsPopup) {
    return <ComplianceIntervalsDesktopApp />;
  }
  return <MainAppWorkspace />;
}

function MainAppWorkspace() {
  const [activeTab, setActiveTab] = useState<'dashboard' | 'logsheet' | 'ser' | 'wer' | 'nomination'>('dashboard');
  const [settings, setSettings] = useState<AppSettings>(() => loadAppSettings());
  const [history, setHistory] = useState<GeneratedReportRecord[]>(() => loadGeneratedHistory());
  const [checklistResetNonce, setChecklistResetNonce] = useState(0);
  const [sessionLogs, setSessionLogs] = useState<SessionLogEntry[]>(() => [
    {
      id: 'init',
      time: new Date().toLocaleTimeString([], { hour12: false }),
      message: 'URC-WESM Standalone Suite initialized',
      level: 'info',
    },
  ]);

  const [showSettings, setShowSettings] = useState(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'updates' | null>(null);
  const [availableUpdate, setAvailableUpdate] = useState<GitHubRelease | null>(null);
  const [showUpdatePopup, setShowUpdatePopup] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<UpdateProgressState | null>(null);
  const [bgUpdateBannerHidden, setBgUpdateBannerHidden] = useState(false);
  const [executableInfo, setExecutableInfo] = useState<DesktopExecutableInfo | null>(null);
  const [isMinimizedPreview, setIsMinimizedPreview] = useState(false);
  const [isMaximized, setIsMaximized] = useState(false);
  const [webWinSize, setWebWinSize] = useState<{ width: number; height: number }>({
    width: 1140,
    height: 780,
  });
  const [webWinOffset, setWebWinOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [viewportSize, setViewportSize] = useState<{ width: number; height: number }>(() => ({
    width: typeof window !== 'undefined' ? window.innerWidth : 1280,
    height: typeof window !== 'undefined' ? window.innerHeight : 860,
  }));
  const dragResizeRef = useRef<{
    active: boolean;
    edge: 'right' | 'bottom' | 'corner';
    startX: number;
    startY: number;
    startW: number;
    startH: number;
  } | null>(null);
  const dragMoveRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    originX: number;
    originY: number;
  } | null>(null);
  const [dupRequest, setDupRequest] = useState<DuplicateConflictRequest | null>(null);
  const dupResolverRef = useRef<((res: DuplicateConflictResolution) => void) | null>(null);
  const isDesktop = typeof window !== 'undefined' && Boolean(window.desktopAPI?.isDesktop);
  const activeVersionLabel = (executableInfo?.installedTag || APP_DEFAULT_VERSION).replace(/^v?/i, 'v');

  useEffect(() => {
    if (!isDesktop) {
      const onResize = () => {
        setViewportSize({ width: window.innerWidth, height: window.innerHeight });
      };
      window.addEventListener('resize', onResize);
      return () => window.removeEventListener('resize', onResize);
    }

    let cancelled = false;
    window.desktopAPI
      ?.getWindowState?.()
      .then((st) => {
        if (!cancelled && st) setIsMaximized(Boolean(st.isMaximized));
      })
      .catch(() => {});

    const unsub = window.desktopAPI?.onWindowStateChange?.((st) => {
      setIsMaximized(Boolean(st?.isMaximized));
    });
    return () => {
      cancelled = true;
      unsub?.();
    };
  }, [isDesktop]);

  useEffect(() => {
    registerDuplicateConflictResolver(
      (request) =>
        new Promise<DuplicateConflictResolution>((resolve) => {
          if (dupResolverRef.current) {
            dupResolverRef.current({ action: 'cancel' });
          }
          dupResolverRef.current = resolve;
          setDupRequest(request);
        })
    );
    return () => {
      registerDuplicateConflictResolver(null);
      if (dupResolverRef.current) {
        dupResolverRef.current({ action: 'cancel' });
        dupResolverRef.current = null;
      }
    };
  }, []);

  const handleResolveDuplicate = useCallback((resolution: DuplicateConflictResolution) => {
    setDupRequest(null);
    const resolve = dupResolverRef.current;
    dupResolverRef.current = null;
    if (resolve) resolve(resolution);
  }, []);

  useEffect(() => {
    if (!isDesktop || !window.desktopAPI?.onUpdateProgress) return;
    const unsubscribe = window.desktopAPI.onUpdateProgress((progress) => {
      setUpdateProgress(progress);
      if (progress.stage === 'starting' || progress.stage === 'ready' || progress.stage === 'error') {
        setBgUpdateBannerHidden(false);
      }
    });
    return unsubscribe;
  }, [isDesktop]);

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
    const cur = (settings.outputDirectory || '').trim();
    const isLegacyDefault =
      !cur ||
      cur === 'Desktop\\GENERATED FILES' ||
      cur === 'C:\\Users\\Public\\Documents\\URC-WESM Reports v4.4_test' ||
      /\\Documents\\URC-WESM Reports$/i.test(cur);
    if (!isLegacyDefault) return;
    window.desktopAPI.getDefaultOutputFolder().then((defaultDir) => {
      if (defaultDir && defaultDir !== cur) {
        updateSettings({ outputDirectory: defaultDir });
      }
    }).catch(() => {});
  }, [isDesktop, settings.outputDirectory, updateSettings]);

  // Silently check GitHub Releases for urcwesm/WesmSuite_v1.0.0 on startup (ignores offline/404)
  useEffect(() => {
    let cancelled = false;
    const cfg = loadOtaConfig();
    const owner = cfg.owner === 'urcwesm' ? cfg.owner : 'urcwesm';
    const repo =
      cfg.repo && cfg.repo !== 'URC-WESM-Suite' && cfg.repo !== 'wesm-suite'
        ? cfg.repo
        : 'WesmSuite_v1.0.0';

    const exeInfoPromise: Promise<DesktopExecutableInfo | null> =
      isDesktop && window.desktopAPI?.getExecutableInfo
        ? window.desktopAPI.getExecutableInfo().catch(() => null)
        : Promise.resolve(null);

    Promise.all([fetchLatestGitHubRelease(owner, repo, cfg.token), exeInfoPromise])
      .then(([release, exeInfo]) => {
        if (cancelled) return;
        if (exeInfo) setExecutableInfo(exeInfo);
        saveOtaConfig({
          ...cfg,
          owner,
          repo,
          lastCheckedAt: new Date().toISOString(),
        });
        if (isReleaseUpdateAvailable(release, APP_DEFAULT_VERSION, exeInfo)) {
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
  }, [addLog, isDesktop]);

  const handleDismissUpdate = () => {
    if (availableUpdate) {
      const cfg = loadOtaConfig();
      saveOtaConfig({ ...cfg, dismissedTag: availableUpdate.tag_name });
    }
    setShowUpdatePopup(false);
  };

  const handleInstallStagedUpdate = useCallback(async () => {
    if (!isDesktop || !window.desktopAPI?.installStagedUpdate) return;
    setBgUpdateBannerHidden(false);
    try {
      const res = await window.desktopAPI.installStagedUpdate();
      if (!res.ok) {
        const errMsg = res.error || 'Could not install downloaded update.';
        setUpdateProgress((prev) => ({
          active: false,
          tagName: prev?.tagName || availableUpdate?.tag_name || 'latest',
          stage: 'error',
          percent: 0,
          downloadedBytes: 0,
          totalBytes: 0,
          message: errMsg,
        }));
        addLog(`Update error: ${errMsg}`, 'error');
      } else {
        addLog('Installing update and restarting...', 'success');
      }
    } catch (err) {
      const errMsg = err instanceof Error ? err.message : 'Could not install downloaded update.';
      setUpdateProgress((prev) => ({
        active: false,
        tagName: prev?.tagName || availableUpdate?.tag_name || 'latest',
        stage: 'error',
        percent: 0,
        downloadedBytes: 0,
        totalBytes: 0,
        message: errMsg,
      }));
      addLog(`Update error: ${errMsg}`, 'error');
    }
  }, [addLog, availableUpdate?.tag_name, isDesktop]);

  const handleAllowUpdate = useCallback(
    async (release: GitHubRelease) => {
      if (updateProgress?.active) return;
      if (updateProgress?.stage === 'ready') {
        await handleInstallStagedUpdate();
        return;
      }

      const cfg = loadOtaConfig();
      const owner = cfg.owner === 'urcwesm' ? cfg.owner : 'urcwesm';
      const repo =
        cfg.repo && cfg.repo !== 'URC-WESM-Suite' && cfg.repo !== 'wesm-suite'
          ? cfg.repo
          : 'WesmSuite_v1.0.0';

      saveOtaConfig({
        ...cfg,
        owner,
        repo,
        autoCheckEnabled: true,
        dismissedTag: null,
      });

      if (isDesktop && window.desktopAPI?.applyUpdate) {
        const exeAsset =
          release.assets?.find((a) => /URC-WESM-Suite\.exe/i.test(a.name)) ||
          release.assets?.find((a) => /\.exe$/i.test(a.name));

        setBgUpdateBannerHidden(false);
        setShowUpdatePopup(false);
        setUpdateProgress({
          active: true,
          tagName: release.tag_name,
          stage: 'starting',
          percent: 0,
          downloadedBytes: 0,
          totalBytes: exeAsset?.size || 0,
          message: `Downloading ${release.tag_name} in the background...`,
        });
        addLog(`Downloading update ${release.tag_name} in the background...`, 'info');

        try {
          const res = await window.desktopAPI.applyUpdate({
            owner,
            repo,
            tagName: release.tag_name,
            downloadUrl: exeAsset?.browser_download_url,
            assetName: exeAsset?.name,
            deferRestart: true,
          });
          if (!res.ok) {
            const errMsg = res.error || 'Automatic update failed.';
            setUpdateProgress({
              active: false,
              tagName: release.tag_name,
              stage: 'error',
              percent: 0,
              downloadedBytes: 0,
              totalBytes: 0,
              message: errMsg,
            });
            addLog(`Update error: ${errMsg}`, 'error');
          } else if (res.staged) {
            addLog(`Update ${release.tag_name} downloaded and ready to install.`, 'success');
          } else {
            addLog(`Installing ${release.tag_name} and restarting...`, 'success');
          }
        } catch (err) {
          const errMsg = err instanceof Error ? err.message : 'Automatic update failed.';
          setUpdateProgress({
            active: false,
            tagName: release.tag_name,
            stage: 'error',
            percent: 0,
            downloadedBytes: 0,
            totalBytes: 0,
            message: errMsg,
          });
          addLog(`Update error: ${errMsg}`, 'error');
        }
        return;
      }

      // Browser / web mode: refresh to latest web bundle directly without opening GitHub
      setUpdateProgress({
        active: true,
        tagName: release.tag_name,
        stage: 'installing',
        percent: 100,
        downloadedBytes: 0,
        totalBytes: 0,
        message: `Applying web update ${release.tag_name} and reloading...`,
      });
      saveOtaConfig({
        ...cfg,
        owner,
        repo,
        autoCheckEnabled: true,
        dismissedTag: release.tag_name,
      });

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
    [addLog, handleInstallStagedUpdate, isDesktop, updateProgress?.active, updateProgress?.stage]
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
    localStorage.removeItem('urc_wesm_opt3_last_days_v1');
    localStorage.removeItem('urc_wesm_report_checklist_v1');
    setSettings({ ...DEFAULT_APP_SETTINGS });
    setHistory([]);
    setChecklistResetNonce((n) => n + 1);
    addLog('Reset application settings and history to factory defaults', 'warn');
  };

  const layoutId = settings.layoutDesignId || 'layout_1';
  const activeLayoutProfile = useMemo(() => getLayoutProfile(layoutId), [layoutId]);
  const isIndustrial = layoutId === 'layout_2';
  const isAuditMasthead = layoutId === 'layout_10';
  const isRowShell = ['left-sidebar', 'right-sidebar', 'icon-rail', 'plant-asymmetric', 'floating-glass'].includes(
    activeLayoutProfile.shell
  );

  const handleWindowMinimize = () => {
    if (window.desktopAPI?.minimize) {
      window.desktopAPI.minimize();
    } else {
      setIsMinimizedPreview(true);
    }
  };

  const handleWindowMaximize = async () => {
    if (window.desktopAPI?.toggleMaximize) {
      const next = await window.desktopAPI.toggleMaximize();
      setIsMaximized(Boolean(next?.isMaximized));
      return;
    }
    const nextMax = !isMaximized;
    setIsMaximized(nextMax);
    if (nextMax && document.documentElement.requestFullscreen) {
      document.documentElement.requestFullscreen().catch(() => {});
    } else if (!nextMax && document.fullscreenElement && document.exitFullscreen) {
      document.exitFullscreen().catch(() => {});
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

  const webOuterW = isMaximized
    ? viewportSize.width
    : Math.min(webWinSize.width, Math.max(820, viewportSize.width - 24));
  const webOuterH = isMaximized
    ? viewportSize.height
    : Math.min(webWinSize.height, Math.max(560, viewportSize.height - 24));
  const webScale = isDesktop
    ? 1
    : Math.max(0.72, Math.min(2.5, Math.min(webOuterW / 1140, webOuterH / 780)));

  useEffect(() => {
    const endAllWindowDrags = () => {
      if (dragMoveRef.current?.active) {
        dragMoveRef.current = null;
        if (isDesktop) window.desktopAPI?.endWindowDrag?.();
      }
      if (dragResizeRef.current?.active) {
        dragResizeRef.current = null;
        if (isDesktop) window.desktopAPI?.endDragResize?.();
      }
    };

    const handleGlobalMove = (ev: PointerEvent | MouseEvent) => {
      if (isDesktop) return;
      if (dragMoveRef.current?.active && !isMaximized) {
        const dx = ev.clientX - dragMoveRef.current.startX;
        const dy = ev.clientY - dragMoveRef.current.startY;
        setWebWinOffset({
          x: Math.round(dragMoveRef.current.originX + dx),
          y: Math.round(dragMoveRef.current.originY + dy),
        });
      }
      if (dragResizeRef.current?.active && !isMaximized) {
        const edge = dragResizeRef.current.edge;
        const dx = edge === 'bottom' ? 0 : ev.clientX - dragResizeRef.current.startX;
        const dy = edge === 'right' ? 0 : ev.clientY - dragResizeRef.current.startY;
        setWebWinSize({
          width: Math.max(820, Math.min(viewportSize.width - 16, Math.round(dragResizeRef.current.startW + dx))),
          height: Math.max(560, Math.min(viewportSize.height - 16, Math.round(dragResizeRef.current.startH + dy))),
        });
      }
    };

    window.addEventListener('pointermove', handleGlobalMove);
    window.addEventListener('pointerup', endAllWindowDrags);
    window.addEventListener('pointercancel', endAllWindowDrags);
    window.addEventListener('mouseup', endAllWindowDrags);
    window.addEventListener('blur', endAllWindowDrags);
    return () => {
      window.removeEventListener('pointermove', handleGlobalMove);
      window.removeEventListener('pointerup', endAllWindowDrags);
      window.removeEventListener('pointercancel', endAllWindowDrags);
      window.removeEventListener('mouseup', endAllWindowDrags);
      window.removeEventListener('blur', endAllWindowDrags);
    };
  }, [isDesktop, isMaximized, viewportSize.height, viewportSize.width]);

  const handleShellPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isMaximized) return;
    const target = e.target as HTMLElement | null;
    if (!target) return;
    const dragRegion = target.closest('.app-drag-region');
    if (!dragRegion) return;
    if (target.closest('button, a, input, select, textarea, label, [role="button"], .app-no-drag')) {
      return;
    }
    e.preventDefault();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    if (isDesktop) {
      dragMoveRef.current = {
        active: true,
        startX: e.screenX,
        startY: e.screenY,
        originX: 0,
        originY: 0,
      };
      window.desktopAPI?.startWindowDrag?.();
    } else {
      dragMoveRef.current = {
        active: true,
        startX: e.clientX,
        startY: e.clientY,
        originX: webWinOffset.x,
        originY: webWinOffset.y,
      };
    }
  };

  const handleShellDoubleClick = (e: React.MouseEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    if (!target || !target.closest('.app-drag-region')) return;
    if (target.closest('button, a, input, select, textarea, label, [role="button"], .app-no-drag')) {
      return;
    }
    void handleWindowMaximize();
  };

  const startEdgeResize = (edge: 'right' | 'bottom' | 'corner', e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || isMaximized) return;
    e.preventDefault();
    e.stopPropagation();
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
    dragResizeRef.current = {
      active: true,
      edge,
      startX: e.clientX,
      startY: e.clientY,
      startW: webOuterW,
      startH: webOuterH,
    };
    if (isDesktop) {
      window.desktopAPI?.startDragResize?.({ edge });
    }
  };

  const handleResizePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragResizeRef.current?.active || isMaximized) return;
    if (isDesktop) {
      window.desktopAPI?.moveDragResize?.();
      return;
    }
    const edge = dragResizeRef.current.edge;
    const dx = edge === 'bottom' ? 0 : e.clientX - dragResizeRef.current.startX;
    const dy = edge === 'right' ? 0 : e.clientY - dragResizeRef.current.startY;
    setWebWinSize({
      width: Math.max(820, Math.min(viewportSize.width - 16, Math.round(dragResizeRef.current.startW + dx))),
      height: Math.max(560, Math.min(viewportSize.height - 16, Math.round(dragResizeRef.current.startH + dy))),
    });
  };

  const handleResizePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragResizeRef.current?.active) return;
    dragResizeRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {}
    if (isDesktop) {
      window.desktopAPI?.endDragResize?.();
    }
  };

  const windowControls = (
    <div className="app-no-drag flex items-center gap-1.5 shrink-0">
      <button
        type="button"
        onClick={() => {
          setSettingsInitialSection('updates');
          setShowSettings(true);
        }}
        className="relative flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:bg-white/10"
        style={{
          backgroundColor: 'var(--theme-input)',
          borderColor: 'var(--theme-border)',
          color: availableUpdate ? 'var(--theme-glow)' : 'var(--theme-sub)',
        }}
        title={availableUpdate ? `Update available: ${availableUpdate.tag_name}` : 'Updates & Notifications'}
        aria-label={availableUpdate ? `Update available: ${availableUpdate.tag_name}` : 'Open updates'}
      >
        <Bell className="h-4 w-4" />
        {availableUpdate && (
          <span
            className="absolute -top-0.5 -right-0.5 flex h-2.5 w-2.5"
            aria-label="Update available"
          >
            <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
            <span className="relative inline-flex h-2.5 w-2.5 rounded-full border border-white bg-red-500" />
          </span>
        )}
      </button>
      <button
        type="button"
        onClick={handleWindowMinimize}
        className="flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:bg-white/10"
        style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
        title="Minimize"
        aria-label="Minimize window"
      >
        <Minus className="h-4 w-4" />
      </button>
      <button
        type="button"
        onClick={() => {
          void handleWindowMaximize();
        }}
        className="flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:bg-white/10"
        style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
        title={isMaximized ? 'Restore Window Size' : 'Maximize & Stretch Fullscreen'}
        aria-label={isMaximized ? 'Restore window size' : 'Maximize window'}
      >
        {isMaximized ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
      </button>
      <button
        type="button"
        onClick={handleWindowClose}
        className="flex h-8 w-8 items-center justify-center rounded-lg border transition-colors hover:bg-red-600 hover:text-white"
        style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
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
        isDesktop || isMaximized
          ? 'h-screen w-screen overflow-hidden'
          : 'flex min-h-screen items-center justify-center p-3'
      }
      style={{
        backgroundColor: isDesktop || isMaximized
          ? 'var(--theme-bg)'
          : activeTheme.isLight
            ? '#cbd5e1'
            : '#030712',
      }}
    >
      <div
        onPointerDown={handleShellPointerDown}
        onDoubleClick={handleShellDoubleClick}
        className={`relative overflow-hidden border ${
          isDesktop || isMaximized
            ? 'h-screen w-screen rounded-none shadow-none'
            : 'rounded-3xl shadow-2xl'
        } animate-fade-in`}
        style={{
          backgroundColor: 'var(--theme-bg)',
          color: 'var(--theme-text)',
          ...(isDesktop || isMaximized
            ? {}
            : {
                width: `${webOuterW}px`,
                height: `${webOuterH}px`,
                transform: `translate3d(${webWinOffset.x}px, ${webWinOffset.y}px, 0)`,
              }),
          borderColor: isIndustrial
            ? 'var(--theme-acc1)'
            : isAuditMasthead
              ? 'var(--theme-text)'
              : 'var(--theme-border)',
          borderWidth: isMaximized ? '0px' : isIndustrial ? '3px' : isAuditMasthead ? '2px' : '1px',
        }}
      >
        <div
          className={`flex flex-col overflow-hidden ${
            activeTab === 'dashboard' && isRowShell ? 'lg:flex-row' : ''
          }`}
          style={
            isDesktop
              ? { width: '100%', height: '100%' }
              : {
                  width: `${Math.round(webOuterW / webScale)}px`,
                  height: `${Math.round(webOuterH / webScale)}px`,
                  zoom: webScale,
                }
          }
        >
        <LeftPanelProvider>
        {activeTab === 'dashboard' ? (
          <DashboardLayouts
            profile={activeLayoutProfile}
            activeVersionLabel={activeVersionLabel}
            todayCount={todayCount}
            outputDirectory={settings.outputDirectory}
            isDesktop={isDesktop}
            checklistResetNonce={checklistResetNonce}
            showChecklistPanel={settings.showChecklistPanel !== false}
            showClockPanel={settings.showClockPanel !== false}
            showHistoryPanel={settings.showHistoryPanel !== false}
            showActivityPanel={settings.showActivityPanel !== false}
            history={history}
            sessionLogs={sessionLogs}
            windowControls={windowControls}
            onOpenModule={(id) => setActiveTab(id)}
            onOpenSettings={() => {
              setSettingsInitialSection(null);
              setShowSettings(true);
            }}
            onCloseApp={() => {
              if (window.desktopAPI?.close) {
                window.desktopAPI.close();
              } else {
                window.close();
              }
            }}
            onResetTodayCount={() =>
              updateSettings({
                todayResetOffset: rawTodayCount,
                todayResetDate: todayStr,
              })
            }
            onOpenOutputFolder={() => {
              if (!window.desktopAPI?.openFolder) return;
              window.desktopAPI
                .openFolder(settings.outputDirectory)
                .then((res) => {
                  if (!res.ok && res.error) addLog(res.error, 'warn');
                })
                .catch(() => {});
            }}
            onClearHistory={() => {
              setHistory([]);
              localStorage.removeItem(HISTORY_STORAGE_KEY);
              addLog('Cleared Recent Generated Reports list', 'info');
            }}
          />
        ) : (
          <div className="flex min-h-0 flex-1 flex-col overflow-hidden animate-fade-in">
            {activeTab === 'logsheet' && (
              <Option1Logsheet
                layoutId={layoutId}
                outputDirectory={settings.outputDirectory}
                onBack={() => setActiveTab('dashboard')}
                windowControls={windowControls}
                onRecordGenerated={recordGenerated}
                onLog={addLog}
              />
            )}

            {activeTab === 'ser' && (
              <Option2SER
                layoutId={layoutId}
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
                layoutId={layoutId}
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
                layoutId={layoutId}
                outputDirectory={settings.outputDirectory}
                isMaximized={isMaximized}
                onBack={() => setActiveTab('dashboard')}
                windowControls={windowControls}
                onRecordGenerated={recordGenerated}
                onLog={addLog}
              />
            )}
          </div>
        )}
        </LeftPanelProvider>

        <SettingsModal
          isOpen={showSettings}
          initialSection={settingsInitialSection}
          settings={settings}
          installedVersion={APP_DEFAULT_VERSION}
          executableInfo={executableInfo}
          availableUpdate={availableUpdate}
          updateProgress={updateProgress}
          onUpdateDetected={setAvailableUpdate}
          onAllowUpdate={handleAllowUpdate}
          onInstallStagedUpdate={() => {
            void handleInstallStagedUpdate();
          }}
          onUpdateSettings={updateSettings}
          onFactoryReset={handleFactoryReset}
          onLog={addLog}
          onClose={() => {
            setShowSettings(false);
            setSettingsInitialSection(null);
          }}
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
                    <h3 className="font-display text-sm font-bold">
                      {updateProgress?.active
                        ? 'Updating in Background...'
                        : updateProgress?.stage === 'ready'
                          ? 'Update Ready'
                          : 'Update Available'}
                    </h3>
                    <p className="font-mono-tabular text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                      v{APP_DEFAULT_VERSION} → {availableUpdate.tag_name}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    if (updateProgress?.active || updateProgress?.stage === 'ready') {
                      setShowUpdatePopup(false);
                    } else {
                      handleDismissUpdate();
                    }
                  }}
                  className="rounded-xl border p-1.5 hover:bg-white/10"
                  style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
                  aria-label="Close update popup"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
              <div className="space-y-3 p-5 text-xs">
                <div className="font-semibold">
                  {availableUpdate.name || availableUpdate.tag_name}
                </div>

                {updateProgress &&
                  (updateProgress.active ||
                    updateProgress.stage === 'ready' ||
                    updateProgress.stage === 'error') && (
                    <div
                      className={`space-y-2 rounded-2xl border p-3 text-[11px] ${
                        updateProgress.stage === 'error'
                          ? 'border-red-500/40 bg-red-500/10 text-red-300'
                          : 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300'
                      }`}
                    >
                      <div className="flex items-center justify-between gap-2 font-semibold">
                        <span className="truncate">{updateProgress.message}</span>
                        {updateProgress.active && (
                          <span className="font-mono-tabular shrink-0">{updateProgress.percent}%</span>
                        )}
                      </div>
                      {updateProgress.active && (
                        <div className="h-2 w-full overflow-hidden rounded-full bg-black/30">
                          <div
                            className="h-full rounded-full transition-all duration-200"
                            style={{
                              width: `${Math.max(4, updateProgress.percent)}%`,
                              backgroundColor: 'var(--theme-acc2)',
                            }}
                          />
                        </div>
                      )}
                    </div>
                  )}

                <div className="flex items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => {
                      if (updateProgress?.active || updateProgress?.stage === 'ready') {
                        setShowUpdatePopup(false);
                      } else {
                        handleDismissUpdate();
                      }
                    }}
                    className="btn-3d rounded-2xl border px-4 py-2 text-xs font-bold"
                    style={{ borderColor: 'var(--theme-border)' }}
                  >
                    {updateProgress?.active ? 'Run in Background' : 'Later'}
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(updateProgress?.active)}
                    onClick={() => {
                      void handleAllowUpdate(availableUpdate);
                    }}
                    className="btn-3d inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold text-white disabled:opacity-60"
                    style={{ backgroundColor: 'var(--theme-acc2)' }}
                  >
                    <ArrowUpCircle className={`h-3.5 w-3.5 ${updateProgress?.active ? 'animate-pulse' : ''}`} />
                    {updateProgress?.active
                      ? 'Updating...'
                      : updateProgress?.stage === 'ready'
                        ? 'Restart & Install'
                        : updateProgress?.stage === 'error'
                          ? 'Retry Update'
                          : 'Allow Update'}
                  </button>
                </div>
              </div>
            </div>
          </div>
        )}

        {!showSettings &&
          !showUpdatePopup &&
          !bgUpdateBannerHidden &&
          updateProgress &&
          (updateProgress.active ||
            updateProgress.stage === 'ready' ||
            updateProgress.stage === 'error') && (
            <div
              className="fixed right-4 bottom-4 z-40 w-80 max-w-[calc(100vw-2rem)] rounded-2xl border p-3.5 shadow-2xl backdrop-blur-md animate-fade-in"
              style={{
                backgroundColor: 'var(--theme-card)',
                borderColor:
                  updateProgress.stage === 'error'
                    ? 'rgba(239, 68, 68, 0.5)'
                    : updateProgress.stage === 'ready'
                      ? 'rgba(16, 185, 129, 0.5)'
                      : 'var(--theme-acc2)',
                color: 'var(--theme-text)',
              }}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="flex min-w-0 items-center gap-2">
                  <ArrowUpCircle
                    className={`h-4 w-4 shrink-0 ${
                      updateProgress.stage === 'error'
                        ? 'text-red-400'
                        : 'text-emerald-400'
                    } ${updateProgress.active ? 'animate-pulse' : ''}`}
                  />
                  <div className="min-w-0">
                    <div className="truncate text-xs font-bold">
                      {updateProgress.stage === 'ready'
                        ? `Update ${updateProgress.tagName} Ready`
                        : updateProgress.stage === 'error'
                          ? 'Background Update Failed'
                          : updateProgress.stage === 'installing'
                            ? `Installing ${updateProgress.tagName}...`
                            : `Updating ${updateProgress.tagName}`}
                    </div>
                    <div
                      className="truncate text-[11px]"
                      style={{ color: 'var(--theme-sub)' }}
                    >
                      {updateProgress.message}
                    </div>
                  </div>
                </div>
                {updateProgress.stage !== 'installing' && (
                  <button
                    type="button"
                    onClick={() => setBgUpdateBannerHidden(true)}
                    className="rounded-lg p-1 hover:bg-white/10"
                    aria-label="Hide update progress"
                    title="Hide (continues in background)"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>

              {updateProgress.active && (
                <div className="mt-2.5 flex items-center gap-2">
                  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/30">
                    <div
                      className="h-full rounded-full transition-all duration-200"
                      style={{
                        width: `${Math.max(4, updateProgress.percent)}%`,
                        backgroundColor: 'var(--theme-acc2)',
                      }}
                    />
                  </div>
                  <span className="font-mono-tabular shrink-0 text-[10px] font-semibold" style={{ color: 'var(--theme-sub)' }}>
                    {updateProgress.percent}%
                  </span>
                </div>
              )}

              {updateProgress.stage === 'ready' && (
                <div className="mt-2.5 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setBgUpdateBannerHidden(true)}
                    className="rounded-xl border px-2.5 py-1 text-[11px] font-semibold hover:bg-white/5"
                    style={{ borderColor: 'var(--theme-border)' }}
                  >
                    Later
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      void handleInstallStagedUpdate();
                    }}
                    className="btn-3d rounded-xl px-3 py-1 text-[11px] font-bold text-white"
                    style={{ backgroundColor: 'var(--theme-acc2)' }}
                  >
                    Restart &amp; Install
                  </button>
                </div>
              )}

              {updateProgress.stage === 'error' && availableUpdate && (
                <div className="mt-2.5 flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      void handleAllowUpdate(availableUpdate);
                    }}
                    className="btn-3d rounded-xl px-3 py-1 text-[11px] font-bold text-white"
                    style={{ backgroundColor: 'var(--theme-acc2)' }}
                  >
                    Retry
                  </button>
                </div>
              )}
            </div>
          )}
        <DuplicateFileModal request={dupRequest} onResolve={handleResolveDuplicate} />
        </div>

        {!isMaximized && (
          <>
            <div
              role="presentation"
              onPointerDown={(e) => startEdgeResize('right', e)}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
              className="app-no-drag absolute top-12 right-0 bottom-5 z-[79] w-1.5 cursor-ew-resize"
              title="Drag right edge to resize"
              aria-hidden="true"
            />
            <div
              role="presentation"
              onPointerDown={(e) => startEdgeResize('bottom', e)}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
              className="app-no-drag absolute right-5 bottom-0 left-0 z-[79] h-1.5 cursor-ns-resize"
              title="Drag bottom edge to resize"
              aria-hidden="true"
            />
            <div
              role="presentation"
              onPointerDown={(e) => startEdgeResize('corner', e)}
              onPointerMove={handleResizePointerMove}
              onPointerUp={handleResizePointerUp}
              onPointerCancel={handleResizePointerUp}
              className="app-no-drag fixed-corner-resize group absolute right-0 bottom-0 z-[80] flex h-5 w-5 cursor-nwse-resize items-end justify-end p-1 select-none opacity-60 transition-opacity hover:opacity-100"
              title="Click and drag to resize window"
              aria-label="Resize window"
            >
              <svg width="11" height="11" viewBox="0 0 11 11" fill="none" aria-hidden="true">
                <path
                  d="M9.5 2L2 9.5M9.5 5.5L5.5 9.5M9.5 9L9 9.5"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  style={{ color: 'var(--theme-sub)' }}
                />
              </svg>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
