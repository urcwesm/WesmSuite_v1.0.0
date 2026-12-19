import React, { useEffect, useState } from 'react';
import { FolderOpen, History, Palette, RefreshCw, RotateCcw, X, CheckCircle2, AlertTriangle, ExternalLink, Link2Off } from 'lucide-react';
import { LAYOUT_DESIGNS, RELEASE_HISTORY, THEME_BANK } from '../constants/themes';
import { AppSettings, GitHubRelease } from '../types/wesm';
import { fetchLatestGitHubRelease, isNewerVersion, loadOtaConfig, saveOtaConfig } from '../utils/githubOta';
import {
  clearOutputDirectoryHandle,
  isDirectoryPickerSupported,
  loadOutputDirectoryHandle,
  pickAndStoreOutputDirectory,
} from '../utils/outputDirectory';

interface SettingsModalProps {
  isOpen: boolean;
  settings: AppSettings;
  installedVersion: string;
  availableUpdate: GitHubRelease | null;
  onUpdateDetected: (release: GitHubRelease | null) => void;
  onAllowUpdate: (release: GitHubRelease) => void;
  onUpdateSettings: (partial: Partial<AppSettings>) => void;
  onFactoryReset: () => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
  onClose: () => void;
}

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  settings,
  installedVersion,
  availableUpdate,
  onUpdateDetected,
  onAllowUpdate,
  onUpdateSettings,
  onFactoryReset,
  onLog,
  onClose,
}) => {
  const [tab, setTab] = useState<'themes' | 'output' | 'updates' | 'about'>('themes');
  const [confirmReset, setConfirmReset] = useState(false);

  // Update check state inside settings
  const [checking, setChecking] = useState(false);
  const [latestRelease, setLatestRelease] = useState<GitHubRelease | null>(availableUpdate);
  const [checkError, setCheckError] = useState('');
  const [updatesAllowed, setUpdatesAllowed] = useState<boolean>(() => loadOtaConfig().autoCheckEnabled);

  // Linked disk directory handle state
  const [linkedFolderName, setLinkedFolderName] = useState<string>('');
  const [folderPickerError, setFolderPickerError] = useState<string>('');

  useEffect(() => {
    if (!isOpen) return;
    if (availableUpdate) setLatestRelease(availableUpdate);
    setUpdatesAllowed(loadOtaConfig().autoCheckEnabled);
    loadOutputDirectoryHandle().then((h) => {
      setLinkedFolderName(h ? h.name : '');
    });
  }, [isOpen, availableUpdate]);

  if (!isOpen) return null;

  const isDesktop = typeof window !== 'undefined' && Boolean(window.desktopAPI?.isDesktop);

  const handleChooseOutputFolder = async () => {
    setFolderPickerError('');
    if (isDesktop && window.desktopAPI?.selectOutputFolder) {
      const res = await window.desktopAPI.selectOutputFolder();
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

  const handleToggleUpdatesAllowed = () => {
    const next = !updatesAllowed;
    setUpdatesAllowed(next);
    const cfg = loadOtaConfig();
    saveOtaConfig({ ...cfg, autoCheckEnabled: next });
    onLog(next ? 'Enabled update prompts when new releases are found' : 'Disabled automatic update prompts (manual approval required)', 'info');
  };

  const handleSearchUpdates = async () => {
    setChecking(true);
    setCheckError('');
    try {
      const latest = await fetchLatestGitHubRelease('urcwesm', 'wesm-suite', undefined, true);
      setLatestRelease(latest);
      if (isNewerVersion(latest.tag_name, installedVersion)) {
        onUpdateDetected(latest);
        onLog(`Update available: ${latest.tag_name} (current v${installedVersion})`, 'warn');
      } else {
        onUpdateDetected(null);
        onLog(`Checked GitHub Releases: up to date (v${installedVersion})`, 'success');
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
    latestRelease && isNewerVersion(latestRelease.tag_name, installedVersion);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in">
      <div
        className="flex w-[760px] h-[700px] flex-col overflow-hidden rounded-3xl border shadow-2xl animate-fade-in"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between border-b px-6 py-4"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <h3 className="font-display text-base font-bold">
            Application Settings
          </h3>
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl p-2 transition-all hover:bg-white/10 hover:scale-105 active:scale-95"
            aria-label="Close settings"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div
          className="flex flex-wrap gap-2 border-b px-6 py-2.5"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <button
            type="button"
            onClick={() => setTab('themes')}
            className={`btn-3d inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white transition-all ${
              tab === 'themes' ? 'ring-2 ring-sky-400 scale-102' : 'opacity-80 hover:opacity-100'
            }`}
            style={{ backgroundColor: 'var(--theme-acc1)' }}
          >
            <Palette className="h-3.5 w-3.5" />
            Layouts & Themes
          </button>
          <button
            type="button"
            onClick={() => setTab('output')}
            className={`btn-3d inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white transition-all ${
              tab === 'output' ? 'ring-2 ring-sky-400 scale-102' : 'opacity-80 hover:opacity-100'
            }`}
            style={{ backgroundColor: 'var(--theme-acc2)' }}
          >
            <FolderOpen className="h-3.5 w-3.5" />
            Output Folder
          </button>
          <button
            type="button"
            onClick={() => setTab('updates')}
            className={`btn-3d relative inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white transition-all ${
              tab === 'updates' ? 'ring-2 ring-sky-400 scale-102' : 'opacity-80 hover:opacity-100'
            }`}
            style={{ backgroundColor: 'var(--theme-acc3)' }}
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Updates
            {(availableUpdate || hasNewer) && (
              <span className="h-2.5 w-2.5 rounded-full border border-white bg-red-500" aria-label="Update available" />
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab('about')}
            className={`btn-3d inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold text-white transition-all ${
              tab === 'about' ? 'ring-2 ring-sky-400 scale-102' : 'opacity-80 hover:opacity-100'
            }`}
            style={{ backgroundColor: 'var(--theme-acc4)' }}
          >
            <History className="h-3.5 w-3.5" />
            Release History
          </button>
        </div>

        {/* Content Body */}
        <div className="flex-1 overflow-y-auto p-6 animate-fade-in">
          {tab === 'themes' && (
            <div className="space-y-6 animate-fade-in">
              {/* 10 Layout Designs matching PS1 */}
              <div
                className="rounded-3xl border p-5 space-y-3 shadow-xl"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <h4 className="font-display text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--theme-sub)' }}>
                  Choose Layout Design (10 Options)
                </h4>
                <select
                  value={settings.layoutDesignId || 'layout_1'}
                  onChange={(e) => {
                    onUpdateSettings({ layoutDesignId: e.target.value });
                    onLog(`Switched layout design to ${e.target.value}`, 'info');
                  }}
                  className="w-full rounded-2xl border px-4 py-3 text-xs font-semibold outline-none shadow-sm transition-all hover:border-sky-400"
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    borderColor: 'var(--theme-border)',
                    color: 'var(--theme-text)',
                  }}
                >
                  {LAYOUT_DESIGNS.map((lay) => (
                    <option key={lay.id} value={lay.id}>
                      {lay.name} — {lay.desc}
                    </option>
                  ))}
                </select>
              </div>

              {/* 8 Color Themes Grid */}
              <div>
                <h4 className="mb-3 font-display text-xs font-bold uppercase tracking-wide" style={{ color: 'var(--theme-sub)' }}>
                  Choose Color Theme (8 Options)
                </h4>
                <div className="grid gap-3 sm:grid-cols-2">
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
                        className="flex flex-col gap-2.5 rounded-3xl border p-4 text-left shadow-lg transition-all transform hover:scale-[1.02] active:scale-95"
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

          {tab === 'output' && (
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
                      Direct disk export active: <strong className="font-mono-tabular">{settings.outputDirectory || 'Documents\\URC-WESM Reports'}</strong> (auto-creates Logsheet / SER / WER / NMMS subfolders)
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
                  Default Windows reference: <code className="font-mono-tabular">C:\Users\Public\Documents\URC-WESM Reports v4.4_test</code>
                </div>


              </div>
            </div>
          )}

          {tab === 'updates' && (
            <div className="space-y-4 animate-fade-in">
              <div
                className="rounded-3xl border p-6 space-y-5 shadow-2xl text-center"
                style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
              >
                <div>
                  <h4 className="font-display text-base font-bold">Search for Updates</h4>
                  <p className="mt-1 text-xs" style={{ color: 'var(--theme-sub)' }}>
                    Currently Installed Standalone Version: <strong className="font-mono-tabular" style={{ color: 'var(--theme-glow)' }}>v{installedVersion}</strong>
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

                <div
                  className="flex items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-left text-xs"
                  style={{ backgroundColor: 'var(--theme-card)', borderColor: 'var(--theme-border)' }}
                >
                  <div>
                    <div className="font-bold">Allow Update Prompts</div>
                    <div className="text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                      Updates only apply when you explicitly allow them. Turn off to suppress startup popups.
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleToggleUpdatesAllowed}
                    className={`btn-3d shrink-0 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white ${
                      updatesAllowed ? 'bg-emerald-600' : 'bg-slate-600'
                    }`}
                  >
                    {updatesAllowed ? 'Allowed' : 'Manual Only'}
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
                          onClick={() => onAllowUpdate(latestRelease)}
                          className="btn-3d inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-xs font-bold text-white"
                          style={{ backgroundColor: 'var(--theme-acc2)' }}
                        >
                          Allow Update
                        </button>
                      )}
                    </div>

                    {latestRelease.body && (
                      <pre
                        className="whitespace-pre-wrap rounded-2xl border p-3 font-sans text-xs leading-relaxed"
                        style={{
                          backgroundColor: 'var(--theme-input)',
                          borderColor: 'var(--theme-border)',
                          color: 'var(--theme-sub)',
                        }}
                      >
                        {latestRelease.body}
                      </pre>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}



          {tab === 'about' && (
            <div className="space-y-4 animate-fade-in">
              <div
                className="rounded-3xl border p-5 text-xs leading-relaxed shadow-xl"
                style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
              >
                <div className="font-display text-sm font-bold">
                  Universal Robina Corporation (URC) — WESM Operations Suite
                </div>
                <div className="mt-1" style={{ color: 'var(--theme-sub)' }}>
                  Facility: Kabankalan Biomass Fired Power Plant (KBFPP) · Compliance Framework: ERC Resolution No. 21, Series of 2016 (SER & WER)
                </div>
              </div>

              <div className="space-y-3">
                {RELEASE_HISTORY.map((rel) => (
                  <div
                    key={rel.version}
                    className="rounded-3xl border p-4 shadow-lg"
                    style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-display text-xs font-bold" style={{ color: 'var(--theme-glow)' }}>
                        {rel.version} · {rel.title}
                      </span>
                      <span className="font-mono-tabular text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                        {rel.date}
                      </span>
                    </div>
                    <ul className="mt-2 list-disc space-y-1 pl-4 text-xs" style={{ color: 'var(--theme-sub)' }}>
                      {rel.notes.map((n, i) => (
                        <li key={i}>{n}</li>
                      ))}
                    </ul>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        {/* Footer */}
        <div
          className="flex justify-end border-t px-6 py-4"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <button
            type="button"
            onClick={onClose}
            className="btn-3d rounded-2xl border px-6 py-2.5 text-xs font-bold"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Close Settings
          </button>
        </div>
      </div>
    </div>
  );
};
