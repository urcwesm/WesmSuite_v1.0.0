import { DesktopExecutableInfo, GitHubRelease, OtaConfig } from '../types/wesm';
import { APP_DEFAULT_VERSION } from '../constants/themes';

const OTA_STORAGE_KEY = 'urc_wesm_ota_config_v1';

export const DEFAULT_OTA_CONFIG: OtaConfig = {
  owner: 'urcwesm',
  repo: 'WesmSuite_v1.0.0',
  token: '',
  autoCheckEnabled: true,
  checkIntervalMinutes: 15,
  installedVersion: APP_DEFAULT_VERSION,
  lastCheckedAt: null,
  dismissedTag: null,
};

export function loadOtaConfig(): OtaConfig {
  try {
    const raw = localStorage.getItem(OTA_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_OTA_CONFIG };
    const parsed = JSON.parse(raw) as Partial<OtaConfig>;
    const migratedRepo =
      parsed.repo && parsed.repo !== 'URC-WESM-Suite' && parsed.repo !== 'wesm-suite'
        ? parsed.repo
        : 'WesmSuite_v1.0.0';
    return {
      ...DEFAULT_OTA_CONFIG,
      ...parsed,
      repo: migratedRepo,
      installedVersion: APP_DEFAULT_VERSION,
    };
  } catch {
    return { ...DEFAULT_OTA_CONFIG };
  }
}

export function saveOtaConfig(cfg: OtaConfig): void {
  try {
    localStorage.setItem(OTA_STORAGE_KEY, JSON.stringify(cfg));
  } catch {
    // ignore storage quota error
  }
}

export function parseSemver(versionStr: string): [number, number, number] {
  const match = versionStr.trim().match(/(\d+(?:\.\d+){1,2})/);
  if (match) {
    const parts = match[1].split('.').map((p) => parseInt(p, 10) || 0);
    return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
  }
  const cleaned = versionStr.trim().replace(/^v/i, '').split('-')[0];
  const parts = cleaned.split('.').map((p) => {
    const n = parseInt(p.replace(/[^\d]/g, ''), 10);
    return Number.isFinite(n) ? n : 0;
  });
  return [parts[0] || 0, parts[1] || 0, parts[2] || 0];
}

export function isNewerVersion(remoteTag: string, localVersion: string): boolean {
  const [rMaj, rMin, rPat] = parseSemver(remoteTag);
  const [lMaj, lMin, lPat] = parseSemver(localVersion);
  if (rMaj !== lMaj) return rMaj > lMaj;
  if (rMin !== lMin) return rMin > lMin;
  return rPat > lPat;
}

export function normalizeSha256Digest(digest?: string | null): string {
  return String(digest || '')
    .trim()
    .replace(/^sha256:/i, '')
    .toLowerCase();
}

export function isReleaseUpdateAvailable(
  release: GitHubRelease,
  localVersion: string,
  exeInfo?: DesktopExecutableInfo | null
): boolean {
  const localSha = normalizeSha256Digest(exeInfo?.sha256);
  if (localSha && Array.isArray(release.assets) && release.assets.length > 0) {
    const matchesSameBinary = release.assets.some((asset) => {
      const assetSha = normalizeSha256Digest(asset.digest);
      return Boolean(assetSha) && assetSha === localSha;
    });
    if (matchesSameBinary) {
      return false;
    }
  }

  const effectiveVersion = exeInfo?.installedTag || localVersion;
  return isNewerVersion(release.tag_name, effectiveVersion);
}

export function normalizeRepoInput(input: string): { owner: string; repo: string } | null {
  const trimmed = input
    .trim()
    .replace(/^https?:\/\/github\.com\//i, '')
    .replace(/\.git$/i, '')
    .replace(/^\/+|\/+$/g, '');
  const parts = trimmed.split('/').filter(Boolean);
  if (parts.length >= 2) {
    return { owner: parts[0], repo: parts[1] };
  }
  return null;
}

function buildHeaders(token?: string): HeadersInit {
  const headers: Record<string, string> = {
    Accept: 'application/vnd.github+json',
  };
  if (token && token.trim()) {
    headers.Authorization = `Bearer ${token.trim()}`;
  }
  return headers;
}

const RELEASE_CACHE_KEY = 'urc_wesm_latest_release_cache_v1';
const CLIENT_CACHE_TTL_MS = 5 * 60_000;
const CLIENT_FRESH_COOLDOWN_MS = 30_000;

interface CachedReleaseEntry {
  key: string;
  ts: number;
  data: GitHubRelease;
}

function readCachedRelease(key: string): CachedReleaseEntry | null {
  try {
    const raw = localStorage.getItem(RELEASE_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as CachedReleaseEntry;
    if (parsed?.key === key && parsed?.data?.tag_name && typeof parsed?.ts === 'number') {
      return parsed;
    }
    return null;
  } catch {
    return null;
  }
}

function writeCachedRelease(key: string, data: GitHubRelease): void {
  try {
    const entry: CachedReleaseEntry = { key, ts: Date.now(), data };
    localStorage.setItem(RELEASE_CACHE_KEY, JSON.stringify(entry));
  } catch {
    // ignore storage quota error
  }
}

export async function fetchLatestGitHubRelease(
  owner: string,
  repo: string,
  token?: string,
  fresh = false
): Promise<GitHubRelease> {
  const cleanOwner = owner.trim();
  const cleanRepo = repo.trim();
  if (!cleanOwner || !cleanRepo) {
    throw new Error('Enter a GitHub repository owner and name first.');
  }

  const cacheKey = `${cleanOwner}/${cleanRepo}`;
  const hasToken = Boolean(token && token.trim());
  const cached = !hasToken ? readCachedRelease(cacheKey) : null;
  if (cached) {
    const age = Date.now() - cached.ts;
    if ((!fresh && age < CLIENT_CACHE_TTL_MS) || age < CLIENT_FRESH_COOLDOWN_MS) {
      return cached.data;
    }
  }

  // Primary: local backend proxy using GitHub's Atom feed + latest redirect (no 60/hr API rate limit)
  try {
    const headers: Record<string, string> = {};
    if (hasToken) {
      headers.Authorization = `Bearer ${token!.trim()}`;
    }
    const proxyRes = await fetch(
      `/api/github-latest-release?owner=${encodeURIComponent(cleanOwner)}&repo=${encodeURIComponent(cleanRepo)}${fresh ? '&fresh=1' : ''}`,
      { headers, cache: 'no-store' }
    );
    const contentType = proxyRes.headers.get('content-type') || '';
    if (proxyRes.ok && contentType.includes('application/json')) {
      const data = (await proxyRes.json()) as GitHubRelease;
      if (!hasToken && data?.tag_name) writeCachedRelease(cacheKey, data);
      return data;
    }
    if (proxyRes.status === 403 || proxyRes.status === 429) {
      if (cached) return cached.data;
    }
    if (contentType.includes('application/json')) {
      const errBody = (await proxyRes.json().catch(() => null)) as { error?: string } | null;
      if (errBody?.error) {
        if (cached && /rate limit/i.test(errBody.error)) {
          return cached.data;
        }
        throw new Error(errBody.error);
      }
    }
  } catch (err) {
    if (err instanceof Error && !err.message.includes('Failed to fetch')) {
      if (cached && /rate limit/i.test(err.message)) {
        return cached.data;
      }
      throw err;
    }
  }

  const url = `https://api.github.com/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/releases/latest`;
  const res = await fetch(url, {
    headers: buildHeaders(token),
    cache: 'no-store',
  });

  if (res.status === 404) {
    // Fallback: check /releases in case only pre-releases exist or no releases published yet
    const listRes = await fetch(
      `https://api.github.com/repos/${encodeURIComponent(cleanOwner)}/${encodeURIComponent(cleanRepo)}/releases?per_page=1`,
      { headers: buildHeaders(token), cache: 'no-store' }
    );
    if (listRes.ok) {
      const items = (await listRes.json()) as GitHubRelease[];
      if (items.length > 0) {
        if (!hasToken && items[0]?.tag_name) writeCachedRelease(cacheKey, items[0]);
        return items[0];
      }
    }
    throw new Error('Repository or published GitHub Release not found (404). Check owner/repo or publish a release first.');
  }

  if (res.status === 403 || res.status === 429) {
    if (cached) return cached.data;
    throw new Error('GitHub API rate limit reached for this network. Please wait a few minutes and try again.');
  }

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`GitHub API error (${res.status}): ${errText || res.statusText}`);
  }

  const data = (await res.json()) as GitHubRelease;
  if (!hasToken && data?.tag_name) writeCachedRelease(cacheKey, data);
  return data;
}

export async function fetchGitHubReleases(
  owner: string,
  repo: string,
  token?: string
): Promise<GitHubRelease[]> {
  if (!owner.trim() || !repo.trim()) return [];
  const url = `https://api.github.com/repos/${encodeURIComponent(owner.trim())}/${encodeURIComponent(repo.trim())}/releases?per_page=10`;
  const res = await fetch(url, {
    headers: buildHeaders(token),
    cache: 'no-store',
  });
  if (!res.ok) {
    throw new Error(`Failed to fetch release list (${res.status})`);
  }
  return (await res.json()) as GitHubRelease[];
}

export async function publishGitHubRelease(params: {
  owner: string;
  repo: string;
  token: string;
  tagName: string;
  title: string;
  notes: string;
  prerelease?: boolean;
}): Promise<GitHubRelease> {
  const { owner, repo, token, tagName, title, notes, prerelease } = params;
  if (!token.trim()) {
    throw new Error('A GitHub Personal Access Token (with repo write access) is required to publish a release directly.');
  }
  const cleanTag = tagName.trim().startsWith('v') ? tagName.trim() : `v${tagName.trim()}`;
  const url = `https://api.github.com/repos/${encodeURIComponent(owner.trim())}/${encodeURIComponent(repo.trim())}/releases`;

  const res = await fetch(url, {
    method: 'POST',
    headers: {
      ...buildHeaders(token),
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      tag_name: cleanTag,
      name: title.trim() || `URC-WESM Suite ${cleanTag}`,
      body: notes.trim(),
      draft: false,
      prerelease: Boolean(prerelease),
      generate_release_notes: !notes.trim(),
    }),
  });

  if (!res.ok) {
    const data = await res.json().catch(() => null);
    const msg = data?.message || res.statusText;
    throw new Error(`Failed to publish GitHub Release (${res.status}): ${msg}`);
  }

  return (await res.json()) as GitHubRelease;
}

export function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '0 KB';
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

/**
 * Generates a ready-to-drop-in PowerShell WinForms OTA module for WESM_Generator
 * so Windows PCs running the desktop .ps1 / .exe also check GitHub Releases and auto-update.
 */
export function generatePowerShellOtaModule(owner: string, repo: string, currentVersion: string): string {
  const safeOwner = owner.trim() || 'YOUR_GITHUB_USERNAME';
  const safeRepo = repo.trim() || 'WesmSuite_v1.0.0';
  const safeVer = currentVersion.replace(/^v/i, '') || APP_DEFAULT_VERSION;

  return [
    '# ==============================================================================',
    '# URC-WESM Suite — GitHub Releases Over-The-Air (OTA) Auto-Updater Module',
    `# Repo: https://github.com/${safeOwner}/${safeRepo}`,
    `# Current Version: ${safeVer}`,
    '# Paste into WESM_Generator.ps1 and call Check-ForGitHubUpdates -Silent on load',
    '# ==============================================================================',
    '',
    `$script:AppVersion   = "${safeVer}"`,
    `$script:GitHubOwner  = "${safeOwner}"`,
    `$script:GitHubRepo   = "${safeRepo}"`,
    '',
    'function Compare-SemVer {',
    '    param([string]$RemoteTag, [string]$LocalVer)',
    "    $r = ($RemoteTag -replace '^[vV]','').Split('-')[0].Split('.') | ForEach-Object { [int]($_ -replace '[^0-9]','') }",
    "    $l = ($LocalVer  -replace '^[vV]','').Split('-')[0].Split('.') | ForEach-Object { [int]($_ -replace '[^0-9]','') }",
    '    for ($i = 0; $i -lt 3; $i++) {',
    '        $rv = if ($i -lt $r.Count) { $r[$i] } else { 0 }',
    '        $lv = if ($i -lt $l.Count) { $l[$i] } else { 0 }',
    '        if ($rv -gt $lv) { return $true }',
    '        if ($rv -lt $lv) { return $false }',
    '    }',
    '    return $false',
    '}',
    '',
    'function Get-LatestGitHubRelease {',
    '    [Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12',
    '    $uri = "https://api.github.com/repos/$($script:GitHubOwner)/$($script:GitHubRepo)/releases/latest"',
    '    $headers = @{ "User-Agent" = "URC-WESM-Suite-OTA"; "Accept" = "application/vnd.github+json" }',
    '    return Invoke-RestMethod -Uri $uri -Headers $headers -TimeoutSec 12',
    '}',
    '',
    'function Invoke-OtaInstall {',
    '    param($Release)',
    "    $asset = $Release.assets | Where-Object { $_.name -match '\\.(exe|ps1|zip)$' } | Select-Object -First 1",
    '    if (-not $asset) {',
    '        Start-Process $Release.html_url',
    '        return',
    '    }',
    '    $dlPath = Join-Path $env:TEMP $asset.name',
    '    Write-AppLog "Downloading OTA update $($Release.tag_name): $($asset.name)..."',
    '    Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $dlPath -UseBasicParsing',
    '',
    "    if ($asset.name -match '\\.exe$') {",
    '        $curExe = [System.Diagnostics.Process]::GetCurrentProcess().MainModule.FileName',
    "        if ($asset.name -match 'Setup') {",
    '            Start-Process $dlPath -ArgumentList "/SILENT"',
    '        } else {',
    '            $bat = Join-Path $env:TEMP "urc_ota_swap.bat"',
    '            @"',
    '@echo off',
    'timeout /t 2 /nobreak >nul',
    'move /Y "$dlPath" "$curExe"',
    'start "" "$curExe"',
    'del "%~f0"',
    '"@ | Set-Content -Path $bat -Encoding ASCII',
    '            Start-Process cmd.exe -ArgumentList "/c `"$bat`"" -WindowStyle Hidden',
    '        }',
    '        if ($script:mf) { $script:mf.Close() }',
    "    } elseif ($asset.name -match '\\.ps1$' -and $PSCommandPath) {",
    '        Copy-Item $dlPath $PSCommandPath -Force',
    '        Start-Process powershell.exe -ArgumentList "-ExecutionPolicy Bypass -File `"$PSCommandPath`""',
    '        if ($script:mf) { $script:mf.Close() }',
    '    } else {',
    '        Start-Process "explorer.exe" "/select,`"$dlPath`""',
    '    }',
    '}',
    '',
    'function Check-ForGitHubUpdates {',
    '    param([switch]$Silent)',
    '    try {',
    '        $rel = Get-LatestGitHubRelease',
    '        if (Compare-SemVer $rel.tag_name $script:AppVersion) {',
    '            Write-AppLog "OTA Update Available: $($rel.tag_name) (Current: v$($script:AppVersion))"',
    '            $msg = "A new update is available on GitHub Releases!`n`nCurrent: v$($script:AppVersion)`nLatest:  $($rel.tag_name) ($($rel.name))`n`nRelease Notes:`n$($rel.body)`n`nDownload and apply update now?"',
    '            if (Show-Ask $msg "OTA Update Available - $($rel.tag_name)") {',
    '                Invoke-OtaInstall $rel',
    '            }',
    '        } elseif (-not $Silent) {',
    '            Show-Msg "You are running the latest version (v$($script:AppVersion))." "Up to Date"',
    '        }',
    '    } catch {',
    '        if (-not $Silent) {',
    '            Show-Msg "Unable to check GitHub Releases:`n$($_.Exception.Message)" "Update Check Failed" 48',
    '        }',
    '    }',
    '}',
    '',
    '# Example: Add Update button to Dashboard / Settings:',
    '# $bUpdate = New-Btn "Check Updates" 18 440 184 36 "#059669"',
    '# $bUpdate.Add_Click({ Check-ForGitHubUpdates })',
    '# On Dashboard Shown: Check-ForGitHubUpdates -Silent',
  ].join('\n');
}
