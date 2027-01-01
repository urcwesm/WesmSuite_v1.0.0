import React, { useEffect, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  CheckSquare,
  ChevronDown,
  ChevronRight,
  Clock,
  FolderOpen,
  History,
  LayoutGrid,
  Palette,
  RefreshCw,
  RotateCcw,
  ScrollText,
  X,
  CheckCircle2,
  AlertTriangle,
  ExternalLink,
  Link2Off,
} from 'lucide-react';
import { LAYOUT_DESIGNS, RELEASE_HISTORY, THEME_BANK } from '../constants/themes';
import { AppSettings, DesktopExecutableInfo, GitHubRelease, UpdateProgressState } from '../types/wesm';
import { fetchLatestGitHubRelease, isReleaseUpdateAvailable } from '../utils/githubOta';
import {
  clearOutputDirectoryHandle,
  isDirectoryPickerSupported,
  loadOutputDirectoryHandle,
  pickAndStoreOutputDirectory,
} from '../utils/outputDirectory';

type SettingsSection = 'themes' | 'panels' | 'output' | 'updates' | 'about';

interface SettingsModalProps {
  isOpen: boolean;
  initialSection?: SettingsSection | null;
  settings: AppSettings;
  installedVersion: string;
  executableInfo: DesktopExecutableInfo | null;
  availableUpdate: GitHubRelease | null;
  updateProgress: UpdateProgressState | null;
  onUpdateDetected: (release: GitHubRelease | null) => void;
  onAllowUpdate: (release: GitHubRelease) => void;
  onInstallStagedUpdate?: () => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onFactoryReset: () => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  initialSection = null,
  settings,
  installedVersion,
  executableInfo,
  availableUpdate,
  updateProgress,
  onUpdateDetected,
  onAllowUpdate,
  onInstallStagedUpdate,
  onUpdateSettings,
  onFactoryReset,
  onLog,
  onClose,
}) => {
  const [activeSection, setActiveSection] = useState<SettingsSection | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [showLayoutsList, setShowLayoutsList] = useState(false);
  const [showColorsList, setShowColorsList] = useState(false);

  // Update check state inside settings
  const [checking, setChecking] = useState(false);
  const [latestRelease, setLatestRelease] = useState<GitHubRelease | null>(availableUpdate);
  const [checkError, setCheckError] = useState('');

  // Linked disk directory handle state
  const [linkedFolderName, setLinkedFolderName] = useState<string>('');
  const [folderPickerError, setFolderPickerError] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    setActiveSection(initialSection ?? null);
    setConfirmReset(false);
    setShowLayoutsList(false);
    setShowColorsList(false);
    if (availableUpdate) setLatestRelease(availableUpdate);
    loadOutputDirectoryHandle().then((h) => {
      setLinkedFolderName(h ? h.name : '');
    });
  }, [isOpen, initialSection, availableUpdate]);

  if (!isOpen) return null;

  const isDesktop = typeof window !== 'undefined' && Boolean(window.desktopAPI?.isDesktop);

  const handleChooseOutputFolder = async () => {
    setFolderPickerError('');
    if (isDesktop && window.desktopAPI?.selectOutputFolder) {
      const res = await window.desktopAPI.selectOutputFolder({
        initialPath: settings.outputDirectory,
      });
      if (res.cancelled) return;
      if (res.path) {
        setLinkedFolderName(res.path);
        onUpdateSettings({ outputDirectory: res.path });
        onLog(`Set Output Folder to '${res.path}'`, 'success');
      }
      return;
    }

    const res = await pickAndStoreOutputDirectory();
    if (res.cancelled) return;
    if (res.error) {
      setFolderPickerError(res.error);
      onLog(res.error, 'warn');
      return;
    }
    if (res.name) {
      setLinkedFolderName(res.name);
      onUpdateSettings({ outputDirectory: res.name });
      onLog(`Linked Output Folder '${res.name}' for direct file exports`, 'success');
    }
  };

  const handleOpenOutputFolder = async () => {
    if (!window.desktopAPI?.openFolder) return;
    const res = await window.desktopAPI.openFolder(settings.outputDirectory);
    if (!res.ok && res.error) {
      setFolderPickerError(res.error);
      onLog(res.error, 'warn');
    }
  };

  const handleUnlinkOutputFolder = async () => {
    await clearOutputDirectoryHandle();
    setLinkedFolderName('');
    setFolderPickerError('');
    onLog('Unlinked local Output Folder handle (exports will use browser Downloads)', 'info');
  };

  const handleSearchUpdates = async () => {
    setChecking(true);
    setCheckError('');
    try {
      const [latest, freshExeInfo] = await Promise.all([
        fetchLatestGitHubRelease('urcwesm', 'WesmSuite_v1.0.0', undefined, true),
        isDesktop && window.desktopAPI?.getExecutableInfo
          ? window.desktopAPI.getExecutableInfo().catch(() => executableInfo)
          : Promise.resolve(executableInfo),
      ]);
      setLatestRelease(latest);
      if (isReleaseUpdateAvailable(latest, installedVersion, freshExeInfo)) {
        onUpdateDetected(latest);
        onLog(`Update available: ${latest.tag_name} (current v${installedVersion})`, 'warn');
      } else {
        onUpdateDetected(null);
        onLog(`Checked GitHub Releases: up to date (${latest.tag_name} matches installed app)`, 'success');
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Failed to search for updates';
      setCheckError(msg);
      onLog(msg, 'error');
    } finally {
      setChecking(false);
    }
  };

  const hasNewer =
    latestRelease && isReleaseUpdateAvailable(latestRelease, installedVersion, executableInfo);

  const settingsOptions: {
    id: SettingsSection;
    title: string;
    accent: string;
    icon: React.ReactNode;
    badge?: boolean;
  }[] = [
    {
      id: 'themes',
      title: 'Layouts & Themes',
      accent: 'var(--theme-acc1)',
      icon: <Palette className="h-6 w-6" />,
    },
    {
      id: 'panels',
      title: 'Dashboard Panels',
      accent: '#059669',
      icon: <LayoutGrid className="h-6 w-6" />,
    },
    {
      id: 'output',
      title: 'Output Folder',
      accent: 'var(--theme-acc2)',
      icon: <FolderOpen className="h-6 w-6" />,
    },
    {
      id: 'updates',
      title: 'Updates',
      accent: 'var(--theme-acc3)',
      icon: <RefreshCw className="h-6 w-6" />,
      badge: Boolean(availableUpdate || hasNewer),
    },
    {
      id: 'about',
      title: 'Release History',
      accent: 'var(--theme-acc4)',
      icon: <History className="h-6 w-6" />,
    },
  ];

  const activeTitle =
    settingsOptions.find((opt) => opt.id === activeSection)?.title || 'Application Settings';

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
      <div
        className={`flex max-h-[88vh] max-w-[94vw] flex-col overflow-hidden rounded-3xl border shadow-2xl animate-fade-in ${
          activeSection === null ? 'w-fit min-w-[340px]' : 'w-[680px]'
        }`}
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        {/* Header */}
        <div
          className="flex shrink-0 items-center justify-between gap-6 border-b px-5 py-3"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div className="flex items-center gap-3">
            {activeSection && (
              <button
                type="button"
                onClick={() => {
                  setActiveSection(null);
                  setConfirmReset(false);
                }}
                className="btn-3d inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold text-white"
                style={{ backgroundColor: 'var(--theme-acc1)' }}
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                Back
              </button>
            )}
            <h3 className="font-display whitespace-nowrap text-sm font-bold">
              {activeSection ? `Settings / ${activeTitle}` : 'Application Settings'}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl border p-1.5 transition-all hover:bg-white/10"
            style={{ backgroundColor: 'var(--theme-input)', borderColor: 'var(--theme-border)' }}
            aria-label="Close settings"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Content Body */}
        <div
          className={`min-h-0 overflow-y-auto animate-fade-in ${
            activeSection === null ? 'px-8 py-6' : 'p-5'
          }`}
        >
          {activeSection === null && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 animate-fade-in w-full min-w-[320px] sm:min-w-[480px]">
              {settingsOptions.map((opt) => (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setActiveSection(opt.id)}
                  aria-label={opt.title}
                  className={`btn-3d group relative flex items-center justify-between gap-4 rounded-2xl border p-4 text-left shadow-xl cursor-pointer ${
                    opt.id === 'about' ? 'sm:col-span-2' : ''
                  }`}
                  style={{
                    backgroundColor: 'var(--theme-card)',
                    borderColor: 'var(--theme-border)',
                  }}
                >
                  <div className="flex items-center gap-3.5 min-w-0 flex-1">
                    <span
                      className="relative flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl border-b-2 border-black/30 text-white shadow-lg transition-transform group-hover:scale-105"
                      style={{ backgroundColor: opt.accent }}
                    >
                      {opt.badge && (
                        <span
                          className="absolute -top-1 -right-1 flex h-3.5 w-3.5"
                          aria-label="Update available"
                        >
                          <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-400 opacity-75" />
                          <span className="relative inline-flex h-3.5 w-3.5 rounded-full border-2 border-white bg-red-500 shadow-md" />
                        </span>
                      )}
                      {opt.icon}
                    </span>
                    <div className="min-w-0 flex-1">
                      <h4
                        className="font-display text-sm font-bold tracking-tight leading-snug"
                        style={{ color: 'var(--theme-text)' }}
                      >
                        {opt.title}
                      </h4>
                      <p className="text-[11px] mt-0.5 line-clamp-1" style={{ color: 'var(--theme-sub)' }}>
                        Configure {opt.title.toLowerCase()} settings
                      </p>
                    </div>
                  </div>
                  <ChevronRight
                    className="h-4 w-4 shrink-0 transition-transform group-hover:translate-x-1"
                    style={{ color: opt.accent }}
                  />
                </button>
              ))}
            </div>
          )}

          {activeSection === 'themes' && (
            <div className="space-y-4 animate-fade-in">
              {/* 10 Layout Designs Collapsible Section */}
              <div
                className="rounded-3xl border shadow-xl overflow-hidden"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <button
                  type="button"
                  onClick={() => setShowLayoutsList((prev) => !prev)}
                  aria-expanded={showLayoutsList}
                  className="no-btn-3d flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/5 cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                      style={{ backgroundColor: 'var(--theme-acc1)' }}
                    >
                      <LayoutGrid className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <h4 className="font-display text-xs font-bold" style={{ color: 'var(--theme-text)' }}>
                        Layout Design (10 Unique Layouts)
                      </h4>
                      <p className="truncate text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                        Active:{' '}
                        <span className="font-semibold" style={{ color: 'var(--theme-glow)' }}>
                          {LAYOUT_DESIGNS.find((l) => l.id === (settings.layoutDesignId || 'layout_1'))?.name || 'Classic Desktop Suite'}
                        </span>
                      </p>
                    </div>
                  </div>
                  <ChevronDown
                    className={`h-4 w-4 shrink-0 transition-transform ${showLayoutsList ? 'rotate-180' : ''}`}
                    style={{ color: 'var(--theme-sub)' }}
                  />
                </button>
                {showLayoutsList && (
                <div className="grid gap-2.5 border-t p-4 sm:grid-cols-2 animate-fade-in" style={{ borderColor: 'var(--theme-border)' }}>
                  {LAYOUT_DESIGNS.map((lay) => {
                    const active = (settings.layoutDesignId || 'layout_1') === lay.id;
                    const accent = active ? 'var(--theme-glow)' : 'var(--theme-border)';
                    return (
                      <button
                        key={lay.id}
                        type="button"
                        onClick={() => {
                          onUpdateSettings({ layoutDesignId: lay.id });
                          onLog(`Switched layout design to ${lay.name}`, 'info');
                        }}
                        className="btn-3d flex items-start gap-3 rounded-2xl border p-3 text-left transition-all hover:brightness-110 active:scale-[0.98]"
                        style={{
                          backgroundColor: active ? 'var(--theme-input)' : 'var(--theme-card)',
                          borderColor: accent,
                          outline: active ? '1.5px solid var(--theme-glow)' : 'none',
                        }}
                      >
                        {/* Mini wireframe preview */}
                        <div
                          className="flex h-11 w-14 shrink-0 flex-col gap-0.5 overflow-hidden rounded-md border p-1"
                          style={{ backgroundColor: 'var(--theme-bg)', borderColor: 'var(--theme-border)' }}
                          aria-hidden="true"
                        >
                          {lay.id === 'layout_1' && (
                            <div className="flex h-full gap-0.5">
                              <div className="h-full w-3 rounded-[2px]" style={{ backgroundColor: 'var(--theme-acc1)' }} />
                              <div className="grid flex-1 grid-cols-2 gap-0.5">
                                <div className="rounded-[2px] bg-white/20" />
                                <div className="rounded-[2px] bg-white/20" />
                                <div className="col-span-2 rounded-[2px] bg-white/10" />
                              </div>
                            </div>
                          )}
                          {lay.id === 'layout_2' && (
                            <div className="flex h-full gap-0.5">
                              <div className="flex flex-1 flex-col gap-0.5">
                                <div className="h-1.5 rounded-[1px] bg-white/25" />
                                <div className="h-1.5 rounded-[1px] bg-white/25" />
                                <div className="flex-1 rounded-[1px] bg-white/10" />
                              </div>
                              <div className="h-full w-3 rounded-[1px]" style={{ backgroundColor: 'var(--theme-acc4)' }} />
                            </div>
                          )}
                          {lay.id === 'layout_3' && (
                            <div className="flex h-full flex-col gap-0.5">
                              <div className="h-2 w-full rounded-[1px]" style={{ backgroundColor: 'var(--theme-acc2)' }} />
                              <div className="grid flex-1 grid-cols-2 gap-0.5">
                                <div className="rounded-[1px] bg-white/20" />
                                <div className="rounded-[1px] bg-white/20" />
                              </div>
                              <div className="h-2 rounded-[1px] bg-white/10" />
                            </div>
                          )}
                          {lay.id === 'layout_4' && (
                            <div className="flex h-full gap-0.5">
                              <div className="h-full w-1.5 bg-white/30" />
                              <div className="flex flex-1 flex-col gap-0.5">
                                <div className="h-1.5 bg-white/25" />
                                <div className="h-1.5 bg-white/15" />
                                <div className="h-1.5 bg-white/25" />
                                <div className="flex-1 bg-white/10" />
                              </div>
                            </div>
                          )}
                          {lay.id === 'layout_5' && (
                            <div className="flex h-full gap-0.5">
                              <div className="h-full w-3 rounded-[2px]" style={{ backgroundColor: 'var(--theme-acc2)' }} />
                              <div className="grid flex-1 grid-cols-2 gap-0.5">
                                <div className="rounded-[2px]" style={{ backgroundColor: 'var(--theme-acc4)' }} />
                                <div className="flex flex-col gap-0.5">
                                  <div className="flex-1 rounded-[1px] bg-white/25" />
                                  <div className="flex-1 rounded-[1px] bg-white/20" />
                                </div>
                                <div className="col-span-2 h-2 rounded-[1px] bg-white/10" />
                              </div>
                            </div>
                          )}
                          {lay.id === 'layout_6' && (
                            <div className="grid h-full grid-cols-2 gap-0.5">
                              <div className="flex flex-col gap-0.5">
                                <div className="h-1.5 rounded-[1px] bg-white/25" />
                                <div className="h-1.5 rounded-[1px] bg-white/25" />
                                <div className="flex-1 rounded-[1px] bg-white/20" />
                              </div>
                              <div className="flex flex-col gap-0.5">
                                <div className="h-2.5 rounded-[1px]" style={{ backgroundColor: 'var(--theme-acc3)' }} />
                                <div className="flex-1 rounded-[1px] bg-white/10" />
                              </div>
                            </div>
                          )}
                          {lay.id === 'layout_7' && (
                            <div className="flex h-full flex-col gap-0.5">
                              <div className="h-2 rounded-[1px]" style={{ backgroundColor: 'var(--theme-acc1)' }} />
                              <div className="grid h-3 grid-cols-4 gap-0.5">
                                <div className="rounded-[1px] bg-white/25" />
                                <div className="rounded-[1px] bg-white/25" />
                                <div className="rounded-[1px] bg-white/25" />
                                <div className="rounded-[1px] bg-white/25" />
                              </div>
                              <div className="flex-1 rounded-[1px] bg-white/10" />
                            </div>
                          )}
                          {lay.id === 'layout_8' && (
                            <div className="flex h-full flex-col gap-0.5">
                              <div className="grid h-3 grid-cols-4 gap-0.5">
                                <div className="rounded-[1px] bg-white/25" />
                                <div className="rounded-[1px] bg-white/25" />
                                <div className="rounded-[1px] bg-white/25" />
                                <div className="rounded-[1px] bg-white/25" />
                              </div>
                              <div className="flex-1 rounded-[1px] bg-white/10" />
                              <div className="h-2 rounded-[1px]" style={{ backgroundColor: 'var(--theme-acc4)' }} />
                            </div>
                          )}
                          {lay.id === 'layout_9' && (
                            <div className="flex h-full gap-1 p-0.5">
                              <div className="h-full w-3 rounded-[3px]" style={{ backgroundColor: 'var(--theme-acc3)' }} />
                              <div className="flex flex-1 flex-col gap-0.5 rounded-[3px] bg-white/15 p-0.5">
                                <div className="grid flex-1 grid-cols-2 gap-0.5">
                                  <div className="rounded-[2px] bg-white/25" />
                                  <div className="rounded-[2px] bg-white/25" />
                                </div>
                              </div>
                            </div>
                          )}
                          {lay.id === 'layout_10' && (
                            <div className="flex h-full flex-col gap-0.5">
                              <div className="h-2 rounded-[1px] border border-white/60 bg-white/20" />
                              <div className="grid flex-1 grid-cols-2 gap-0.5">
                                <div className="rounded-[1px] border border-white/50 bg-white/10" />
                                <div className="rounded-[1px] border border-white/50 bg-white/10" />
                              </div>
                            </div>
                          )}
                        </div>

                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-display text-xs font-bold leading-snug" style={{ color: 'var(--theme-text)' }}>
                              {lay.name}
                            </span>
                            {active && (
                              <span className="shrink-0 text-[10px] font-bold" style={{ color: 'var(--theme-glow)' }}>
                                Active
                              </span>
                            )}
                          </div>
                          <p className="mt-0.5 text-[11px] leading-snug" style={{ color: 'var(--theme-sub)' }}>
                            {lay.desc}
                          </p>
                        </div>
                      </button>
                    );
                  })}
                </div>
                )}
              </div>

              {/* 8 Color Themes Collapsible Section */}
              <div
                className="rounded-3xl border shadow-xl overflow-hidden"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <button
                  type="button"
                  onClick={() => setShowColorsList((prev) => !prev)}
                  aria-expanded={showColorsList}
                  className="no-btn-3d flex w-full items-center justify-between gap-3 px-4 py-3.5 text-left transition-colors hover:bg-white/5 cursor-pointer"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span
                      className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white"
                      style={{ backgroundColor: 'var(--theme-acc2)' }}
                    >
                      <Palette className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <h4 className="font-display text-xs font-bold" style={{ color: 'var(--theme-text)' }}>
                        Color Theme (8 Options)
                      </h4>
                      <p className="truncate text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                        Active:{' '}
                        <span className="font-semibold" style={{ color: 'var(--theme-glow)' }}>
                          {settings.themeName}
                        </span>
                      </p>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2.5">
                    {THEME_BANK[settings.themeName] && (
                      <div className="hidden items-center gap-1 sm:flex" aria-hidden="true">
                        {[
                          THEME_BANK[settings.themeName].acc1,
                          THEME_BANK[settings.themeName].acc2,
                          THEME_BANK[settings.themeName].glow,
                        ].map((col, idx) => (
                          <span
                            key={idx}
                            className="h-3.5 w-3.5 rounded-full border border-black/20"
                            style={{ backgroundColor: col }}
                          />
                        ))}
                      </div>
                    )}
                    <ChevronDown
                      className={`h-4 w-4 shrink-0 transition-transform ${showColorsList ? 'rotate-180' : ''}`}
                      style={{ color: 'var(--theme-sub)' }}
                    />
                  </div>
                </button>
                {showColorsList && (
                <div className="grid gap-3 border-t p-4 sm:grid-cols-2 animate-fade-in" style={{ borderColor: 'var(--theme-border)' }}>
                  {Object.values(THEME_BANK).map((th) => {
                    const active = settings.themeName === th.name;
                    return (
                      <button
                        key={th.name}
                        type="button"
                        onClick={() => {
                          onUpdateSettings({ themeName: th.name });
                          onLog(`Switched color theme to ${th.name}`, 'info');
                        }}
                        className="btn-3d flex flex-col gap-2.5 rounded-3xl border p-4 text-left shadow-lg transition-all"
                        style={{
                          backgroundColor: th.panel,
                          color: th.text,
                          borderColor: active ? th.glow : th.border,
                          outline: active ? `2px solid ${th.glow}` : 'none',
                        }}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-bold">{th.name}</span>
                          {active && (
                            <span className="text-[11px] font-semibold" style={{ color: th.glow }}>
                              Active
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {[th.bg, th.card, th.acc1, th.acc2, th.acc3, th.glow].map((col, idx) => (
                            <span
                              key={idx}
                              className="h-4 w-7 rounded-lg border border-black/20 shadow-xs"
                              style={{ backgroundColor: col }}
                            />
                          ))}
                        </div>
                      </button>
                    );
                  })}
                </div>
                )}
              </div>

              <div
                className="flex flex-wrap items-center justify-between gap-4 rounded-3xl border p-5 shadow-xl"
                style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
              >
                <div>
                  <div className="text-xs font-bold text-red-400">Reset to Factory Defaults</div>
                  <div className="text-xs" style={{ color: 'var(--theme-sub)' }}>
                    Clears saved themes, layout choice, output path, e-signatures, and history.
                  </div>
                </div>
                {!confirmReset ? (
                  <button
                    type="button"
                    onClick={() => setConfirmReset(true)}
                    className="btn-3d rounded-2xl bg-red-700 px-4 py-2.5 text-xs font-bold text-white"
                  >
                    <RotateCcw className="inline h-3.5 w-3.5 mr-1" />
                    Reset Defaults
                  </button>
                ) : (
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onFactoryReset();
                        setConfirmReset(false);
                        onClose();
                      }}
                      className="btn-3d rounded-2xl bg-red-600 px-4 py-2.5 text-xs font-bold text-white"
                    >
                      Confirm Wipe
                    </button>
                    <button
                      type="button"
                      onClick={() => setConfirmReset(false)}
                      className="btn-3d rounded-2xl border px-4 py-2.5 text-xs font-bold"
                      style={{ borderColor: 'var(--theme-border)' }}
                    >
                      Cancel
                    </button>
                  </div>
                )}
              </div>
            </div>
          )}

          {activeSection === 'output' && (
            <div className="space-y-4 animate-fade-in">
              <div
                className="rounded-3xl border p-6 space-y-4 shadow-2xl"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h4 className="font-display text-sm font-bold">Generated Exports Output Directory</h4>
                    <p className="mt-1 text-xs" style={{ color: 'var(--theme-sub)' }}>
                      Link a local folder so generated Excel, PDF, and XML files export straight into their module subfolders.
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={handleChooseOutputFolder}
                      className="btn-3d inline-flex items-center gap-1.5 rounded-2xl px-4 py-2 text-xs font-bold text-white"
                      style={{ backgroundColor: 'var(--theme-acc2)' }}
                    >
                      <FolderOpen className="h-3.5 w-3.5" />
                      {isDesktop ? 'Browse Folder' : linkedFolderName ? 'Change Local Folder' : 'Browse & Link Folder'}
                    </button>
                    {isDesktop && (
                      <button
                        type="button"
                        onClick={handleOpenOutputFolder}
                        className="btn-3d inline-flex items-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-bold hover:bg-white/5"
                        style={{ borderColor: 'var(--theme-border)' }}
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        Open Folder
                      </button>
                    )}
                    {!isDesktop && linkedFolderName && (
                      <button
                        type="button"
                        onClick={handleUnlinkOutputFolder}
                        className="btn-3d inline-flex items-center gap-1.5 rounded-2xl border px-3 py-2 text-xs font-bold hover:bg-white/5"
                        style={{ borderColor: 'var(--theme-border)' }}
                      >
                        <Link2Off className="h-3.5 w-3.5" />
                        Unlink
                      </button>
                    )}
                  </div>
                </div>

                {isDesktop ? (
                  <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      Direct disk export active: <strong className="font-mono-tabular">{settings.outputDirectory || 'Desktop\\GENERATED FILES'}</strong> (reuses folder if it already exists)
                    </span>
                  </div>
                ) : linkedFolderName ? (
                  <div className="flex items-center gap-2 rounded-2xl border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-xs text-emerald-300">
                    <CheckCircle2 className="h-4 w-4 shrink-0" />
                    <span>
                      Direct disk export active: <strong className="font-mono-tabular">{linkedFolderName}</strong> (auto-creates Logsheet / SER / WER / NMMS subfolders)
                    </span>
                  </div>
                ) : (
                  <div
                    className="rounded-2xl border px-4 py-3 text-xs"
                    style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)', backgroundColor: 'var(--theme-card)' }}
                  >
                    {isDirectoryPickerSupported()
                      ? 'No local folder linked yet. Click "Browse & Link Folder" above to export directly into your chosen folder instead of browser Downloads.'
                      : 'Direct folder linking requires Chrome or Edge. Files will export via browser Downloads.'}
                  </div>
                )}

                {folderPickerError && (
                  <div className="flex items-center gap-2 rounded-2xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    <span>{folderPickerError}</span>
                  </div>
                )}

                <div>
                  <label className="mb-1 block text-xs font-semibold" style={{ color: 'var(--theme-sub)' }}>
                    Output Folder Path
                  </label>
                  <input
                    type="text"
                    value={settings.outputDirectory}
                    onChange={(e) => onUpdateSettings({ outputDirectory: e.target.value })}
                    className="font-mono-tabular w-full rounded-2xl border px-4 py-3 text-xs outline-none shadow-inner transition-all focus:ring-2 focus:ring-sky-400"
                    style={{
                      backgroundColor: 'var(--theme-input)',
                      borderColor: 'var(--theme-border)',
                      color: 'var(--theme-text)',
                    }}
                  />
                </div>

                <div className="text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                  Default folder: <code className="font-mono-tabular">Desktop\GENERATED FILES</code> (reuses the folder automatically if it already exists)
                </div>


              </div>
            </div>
          )}

          {activeSection === 'updates' && (
            <div className="space-y-4 animate-fade-in">
              <div
                className="rounded-3xl border p-6 space-y-5 shadow-2xl text-center"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <div>
                  <h4 className="font-display text-base font-bold">Search for Updates</h4>
                  <p className="mt-1 text-xs" style={{ color: 'var(--theme-sub)' }}>
                    Currently Installed Standalone Version:{' '}
                    <strong className="font-mono-tabular" style={{ color: 'var(--theme-glow)' }}>
                      {executableInfo?.installedTag || `v${installedVersion}`}
                    </strong>
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-center gap-3">
                  <button
                    type="button"
                    onClick={handleSearchUpdates}
                    disabled={checking}
                    className="btn-3d inline-flex items-center gap-2.5 rounded-3xl px-8 py-4 text-sm font-bold text-white disabled:opacity-50"
                    style={{ backgroundColor: 'var(--theme-acc1)' }}
                  >
                    <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
                    {checking ? 'Searching Releases...' : 'Search for Updates'}
                  </button>
                </div>

                {checkError && (
                  <div className="flex items-center justify-center gap-2 rounded-2xl border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-300">
                    <AlertTriangle className="h-4 w-4 shrink-0" />
                    {checkError}
                  </div>
                )}

                {latestRelease && (
                  <div
                    className="rounded-3xl border p-5 text-left shadow-xl space-y-3 animate-fade-in"
                    style={{
                      backgroundColor: 'var(--theme-card)',
                      borderColor: hasNewer ? 'var(--theme-acc2)' : 'var(--theme-border)',
                    }}
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs font-semibold">
                      {hasNewer ? (
                        <span className="inline-flex items-center gap-1.5 text-emerald-400 font-bold">
                          <CheckCircle2 className="h-4 w-4" />
                          Update Available: {latestRelease.tag_name}
                        </span>
                      ) : (
                        <span className="inline-flex items-center gap-1.5 text-sky-400">
                          <CheckCircle2 className="h-4 w-4" />
                          You are running the latest version!
                        </span>
                      )}
                      {hasNewer && (
                        <button
                          type="button"
                          disabled={Boolean(updateProgress?.active)}
                          onClick={() => {
                            if (updateProgress?.stage === 'ready' && onInstallStagedUpdate) {
                              onInstallStagedUpdate();
                            } else {
                              onAllowUpdate(latestRelease);
                            }
                          }}
                          className="btn-3d inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white disabled:opacity-60"
                          style={{ backgroundColor: 'var(--theme-acc2)' }}
                        >
                          {updateProgress?.active
                            ? updateProgress.stage === 'installing'
                              ? 'Installing...'
                              : `Updating (${updateProgress.percent}%)...`
                            : updateProgress?.stage === 'ready'
                              ? 'Restart & Install'
                              : updateProgress?.stage === 'error'
                                ? 'Retry Update'
                                : 'Allow Update'}
                        </button>
                      )}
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
                            <>
                              <div className="h-2 w-full overflow-hidden rounded-full bg-black/30">
                                <div
                                  className="h-full rounded-full transition-all duration-200"
                                  style={{
                                    width: `${Math.max(4, updateProgress.percent)}%`,
                                    backgroundColor: 'var(--theme-acc2)',
                                  }}
                                />
                              </div>
                              {updateProgress.stage !== 'installing' && (
                                <p className="text-[10px] opacity-80">
                                  Downloading in the background — you can close Settings and keep working.
                                </p>
                              )}
                            </>
                          )}
                        </div>
                      )}
                  </div>
                )}
              </div>
            </div>
          )}



          {activeSection === 'panels' && (
            <div className="space-y-4 animate-fade-in">
              <div
                className="rounded-3xl border p-4 space-y-3 shadow-xl"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <div>
                  <h4 className="font-display text-xs font-bold" style={{ color: 'var(--theme-text)' }}>
                    Show or Hide Dashboard Panels
                  </h4>
                  <p className="mt-0.5 text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                    Toggle which panels appear on the main Dashboard. Changes save automatically.
                  </p>
                </div>

                <div className="space-y-2.5">
                  {[
                    {
                      key: 'showChecklistPanel' as const,
                      title: 'Report Checklist',
                      desc: 'Show the daily and weekly report checklist panel',
                      icon: <CheckSquare className="h-4 w-4 shrink-0" />,
                      accent: '#10B981',
                    },
                    {
                      key: 'showClockPanel' as const,
                      title: 'Live Clock & WER Week',
                      desc: 'Show the 24-hour live clock and current WER week panel',
                      icon: <Clock className="h-4 w-4 shrink-0" />,
                      accent: 'var(--theme-glow)',
                    },
                    {
                      key: 'showHistoryPanel' as const,
                      title: 'Recent Generated Reports',
                      desc: 'Show the generated Excel, PDF, and XML report history panel',
                      icon: <ScrollText className="h-4 w-4 shrink-0" />,
                      accent: 'var(--theme-acc1)',
                    },
                    {
                      key: 'showActivityPanel' as const,
                      title: 'Session Activity Log',
                      desc: 'Show the live session activity log panel on the Dashboard',
                      icon: <Activity className="h-4 w-4 shrink-0" />,
                      accent: 'var(--theme-acc4)',
                    },
                  ].map((item) => {
                    const enabled = settings[item.key] !== false;
                    return (
                      <div
                        key={item.key}
                        className="flex items-center justify-between gap-4 rounded-2xl border px-4 py-3 shadow-sm"
                        style={{
                          backgroundColor: 'var(--theme-card)',
                          borderColor: 'var(--theme-border)',
                        }}
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <span
                            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
                            style={{
                              backgroundColor: 'var(--theme-input)',
                              borderColor: 'var(--theme-border)',
                              color: enabled ? item.accent : 'var(--theme-sub)',
                            }}
                          >
                            {item.icon}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-bold leading-snug" style={{ color: 'var(--theme-text)' }}>
                              {item.title}
                            </div>
                            <div className="text-[11px] leading-snug" style={{ color: 'var(--theme-sub)' }}>
                              {item.desc}
                            </div>
                          </div>
                        </div>

                        <button
                          type="button"
                          role="switch"
                          aria-checked={enabled}
                          aria-label={`Toggle ${item.title}`}
                          onClick={() => onUpdateSettings({ [item.key]: !enabled })}
                          className={`relative inline-flex h-6 w-11 shrink-0 cursor-pointer rounded-full border-2 border-transparent transition-colors duration-200 ease-in-out focus:outline-none ${
                            enabled ? 'bg-emerald-500' : 'bg-gray-600'
                          }`}
                          title={enabled ? `Hide ${item.title}` : `Show ${item.title}`}
                        >
                          <span
                            className={`pointer-events-none inline-block h-5 w-5 transform rounded-full bg-white shadow-md ring-0 transition duration-200 ease-in-out ${
                              enabled ? 'translate-x-5' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {activeSection === 'about' && (() => {
            const activeVer = (executableInfo?.installedTag || installedVersion).replace(/^v?/i, 'v').toLowerCase();
            const activeDisplay = (executableInfo?.installedTag || installedVersion).replace(/^v?/i, 'v');
            return (
              <div className="space-y-2 animate-fade-in">
                <div
                  className="flex items-center justify-between rounded-2xl border px-4 py-2.5 text-xs shadow-sm"
                  style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
                >
                  <span className="font-semibold" style={{ color: 'var(--theme-sub)' }}>
                    Active Version
                  </span>
                  <span
                    className="rounded-lg border px-2 py-0.5 font-mono-tabular text-[11px] font-bold"
                    style={{
                      backgroundColor: 'var(--theme-input)',
                      borderColor: 'var(--theme-border)',
                      color: 'var(--theme-glow)',
                    }}
                  >
                    {activeDisplay}
                  </span>
                </div>

                {RELEASE_HISTORY.map((rel) => {
                  const isActiveRel = rel.version.trim().toLowerCase() === activeVer;
                  return (
                    <div
                      key={rel.version}
                      className="rounded-2xl border px-3.5 py-2.5 shadow-sm"
                      style={{
                        borderColor: isActiveRel ? 'var(--theme-glow)' : 'var(--theme-border)',
                        backgroundColor: 'var(--theme-panel)',
                      }}
                    >
                      <div className="flex items-center justify-between gap-2">
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-display truncate text-xs font-bold" style={{ color: 'var(--theme-glow)' }}>
                            {rel.version} · {rel.title}
                          </span>
                          {isActiveRel && (
                            <span
                              className="shrink-0 rounded-md px-1.5 py-0.5 text-[10px] font-extrabold uppercase tracking-wider text-white"
                              style={{ backgroundColor: 'var(--theme-acc2)' }}
                            >
                              Active
                            </span>
                          )}
                        </div>
                        {!rel.entries && (
                          <span className="shrink-0 font-mono-tabular text-[10px]" style={{ color: 'var(--theme-sub)' }}>
                            {rel.date}
                          </span>
                        )}
                      </div>
                      {rel.entries ? (
                        <div className="mt-2 space-y-2">
                          {rel.entries.map((entry, idx) => (
                            <div
                              key={entry.date}
                              className={idx > 0 ? 'border-t pt-1.5' : ''}
                              style={{ borderColor: 'var(--theme-border)' }}
                            >
                              <div className="font-mono-tabular text-[10px] font-semibold" style={{ color: 'var(--theme-text)' }}>
                                {entry.date}
                              </div>
                              <ul className="mt-0.5 list-disc space-y-0.5 pl-4 text-[11px] leading-snug" style={{ color: 'var(--theme-sub)' }}>
                                {entry.notes.map((n, i) => (
                                  <li key={i}>{n}</li>
                                ))}
                              </ul>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <ul className="mt-1 list-disc space-y-0.5 pl-4 text-[11px] leading-snug" style={{ color: 'var(--theme-sub)' }}>
                          {(rel.notes || []).map((n, i) => (
                            <li key={i}>{n}</li>
                          ))}
                        </ul>
                      )}
                    </div>
                  );
                })}
              </div>
            );
          })()}
        </div>

        {/* Footer — shown only on main Settings panel */}
        {activeSection === null && (
          <div
            className="flex shrink-0 justify-end border-t px-5 py-3"
            style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
          >
            <button
              type="button"
              onClick={onClose}
              className="btn-3d rounded-xl border px-4 py-1.5 text-xs font-bold"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              Close Settings
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
