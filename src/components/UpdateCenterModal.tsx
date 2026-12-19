import React from 'react';
import {
  AlertTriangle,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  RefreshCw,
  X,
} from 'lucide-react';
import { GitHubRelease, OtaConfig } from '../types/wesm';
import { formatBytes, isNewerVersion } from '../utils/githubOta';

interface UpdateCenterModalProps {
  isOpen: boolean;
  otaConfig: OtaConfig;
  latestRelease: GitHubRelease | null;
  checking: boolean;
  checkError: string;
  onCheckNow: () => Promise<void>;
  onApplyUpdate: (release: GitHubRelease) => void;
  onLog: (msg: string, level?: 'info' | 'success' | 'warn' | 'error') => void;
  onClose: () => void;
}

export const UpdateCenterModal: React.FC<UpdateCenterModalProps> = ({
  isOpen,
  otaConfig,
  latestRelease,
  checking,
  checkError,
  onCheckNow,
  onApplyUpdate,
  onClose,
}) => {
  if (!isOpen) return null;

  const hasNewer =
    latestRelease && isNewerVersion(latestRelease.tag_name, otaConfig.installedVersion);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs">
      <div
        className="flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-xl border shadow-2xl"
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
          <div className="flex items-center gap-3">
            <div
              className="flex h-9 w-9 items-center justify-center rounded-lg text-white"
              style={{ backgroundColor: 'var(--theme-acc1)' }}
            >
              <ArrowUpCircle className="h-5 w-5" />
            </div>
            <div>
              <h3 className="font-display text-base font-bold">
                Standalone App Update Center
              </h3>
              <p className="font-mono-tabular text-xs" style={{ color: 'var(--theme-sub)' }}>
                Installed Version: v{otaConfig.installedVersion} (Standalone Desktop App)
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-2 transition-colors hover:bg-white/10"
            aria-label="Close update center"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-6">
          {/* Search for Updates Control Bar */}
          <div
            className="flex flex-wrap items-center justify-between gap-4 rounded-xl border p-5"
            style={{ backgroundColor: 'var(--theme-panel)', borderColor: 'var(--theme-border)' }}
          >
            <div>
              <h4 className="font-display text-sm font-bold">Over-The-Air (OTA) Update Search</h4>
              <p className="text-xs" style={{ color: 'var(--theme-sub)' }}>
                Query GitHub Releases to check if a newer version of the standalone app is available.
              </p>
            </div>
            <button
              type="button"
              onClick={onCheckNow}
              disabled={checking}
              className="inline-flex items-center gap-2 rounded-lg px-5 py-2.5 text-xs font-semibold text-white transition-opacity hover:opacity-90 disabled:opacity-50 whitespace-nowrap shrink-0"
              style={{ backgroundColor: 'var(--theme-acc1)' }}
            >
              <RefreshCw className={`h-4 w-4 ${checking ? 'animate-spin' : ''}`} />
              {checking ? 'Searching Releases...' : 'Search for Updates'}
            </button>
          </div>

          {checkError && (
            <div className="flex items-center gap-2 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-xs text-red-300">
              <AlertTriangle className="h-4 w-4 shrink-0" />
              {checkError}
            </div>
          )}

          {!latestRelease && !checkError && (
            <div
              className="rounded-xl border p-6 text-center text-xs"
              style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
            >
              Click <strong style={{ color: 'var(--theme-text)' }}>Search for Updates</strong> above to check GitHub Releases for the latest standalone app release.
            </div>
          )}

          {latestRelease && (
            <div
              className="rounded-xl border p-5"
              style={{
                backgroundColor: 'var(--theme-panel)',
                borderColor: hasNewer ? 'var(--theme-acc2)' : 'var(--theme-border)',
              }}
            >
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <div className="flex items-center gap-2 text-xs font-semibold">
                    {hasNewer ? (
                      <span className="inline-flex items-center gap-1.5 text-emerald-400">
                        <ArrowUpCircle className="h-4 w-4" />
                        Update Available
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1.5 text-sky-400">
                        <CheckCircle2 className="h-4 w-4" />
                        You Are Running the Latest Version
                      </span>
                    )}
                    <span style={{ color: 'var(--theme-sub)' }}>·</span>
                    <span className="font-mono-tabular" style={{ color: 'var(--theme-sub)' }}>
                      Latest: {latestRelease.tag_name} (Published{' '}
                      {new Date(latestRelease.published_at).toLocaleDateString()})
                    </span>
                  </div>
                  <h4 className="font-display mt-1 text-base font-bold">
                    {latestRelease.name || latestRelease.tag_name}
                  </h4>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {hasNewer && (
                    <button
                      type="button"
                      onClick={() => onApplyUpdate(latestRelease)}
                      className="inline-flex items-center gap-1.5 rounded-lg px-4 py-2 text-xs font-semibold text-white whitespace-nowrap shrink-0"
                      style={{ backgroundColor: 'var(--theme-acc2)' }}
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download & Update ({latestRelease.tag_name})
                    </button>
                  )}
                  <a
                    href={latestRelease.html_url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium hover:bg-white/5 whitespace-nowrap shrink-0"
                    style={{ borderColor: 'var(--theme-border)' }}
                  >
                    <ExternalLink className="h-3.5 w-3.5" />
                    GitHub Release
                  </a>
                </div>
              </div>

              {latestRelease.body && (
                <pre
                  className="mt-3 whitespace-pre-wrap rounded-lg border p-3 font-sans text-xs leading-relaxed"
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    borderColor: 'var(--theme-border)',
                    color: 'var(--theme-sub)',
                  }}
                >
                  {latestRelease.body}
                </pre>
              )}

              {latestRelease.assets.length > 0 && (
                <div className="mt-4">
                  <div className="mb-1.5 text-xs font-semibold" style={{ color: 'var(--theme-sub)' }}>
                    Standalone App Package Assets ({latestRelease.assets.length})
                  </div>
                  <div className="divide-y rounded-lg border" style={{ borderColor: 'var(--theme-border)' }}>
                    {latestRelease.assets.map((asset) => (
                      <div
                        key={asset.id}
                        className="flex items-center justify-between gap-3 px-3 py-2 text-xs"
                      >
                        <span className="font-mono-tabular truncate font-medium">{asset.name}</span>
                        <div className="flex items-center gap-3 shrink-0">
                          <span className="font-mono-tabular" style={{ color: 'var(--theme-sub)' }}>
                            {formatBytes(asset.size)} · {asset.download_count} downloads
                          </span>
                          <a
                            href={asset.browser_download_url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 font-semibold hover:underline"
                            style={{ color: 'var(--theme-glow)' }}
                          >
                            <Download className="h-3.5 w-3.5" />
                            Download
                          </a>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        <div
          className="flex justify-between border-t px-6 py-3"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <span className="font-mono-tabular text-xs" style={{ color: 'var(--theme-sub)' }}>
            URC-WESM Standalone Suite v{otaConfig.installedVersion}
          </span>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border px-4 py-2 text-xs font-semibold hover:bg-white/5"
            style={{ borderColor: 'var(--theme-border)' }}
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
