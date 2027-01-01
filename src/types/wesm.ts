export type ModuleId = 'dashboard' | 'logsheet' | 'ser' | 'wer' | 'nomination';

export interface ThemeDefinition {
  name: string;
  bg: string;
  card: string;
  panel: string;
  input: string;
  border: string;
  text: string;
  sub: string;
  acc1: string;
  acc2: string;
  acc3: string;
  acc4: string;
  glow: string;
  isLight: boolean;
}

export interface SigPosition {
  relX: number; // percentage or pt offset X
  relY: number; // percentage or pt offset Y
  ptW: number;
  ptH: number;
}

export interface UnitSpec {
  uNum: string;
  cap: string;
  fac: string;
  tot: string;
  uLbl: string;
}

export interface SerFormData {
  unitSelection: 'unit1' | 'unit2' | 'both';
  causeCode: string;
  eventType: string;
  startDate: string; // YYYY-MM-DD
  startHour: number;
  startMinute: number;
  endDate: string; // YYYY-MM-DD or '' when left blank (Pre-Final)
  endHour: number | null;
  endMinute: number | null;
  stage?: 'prefinal' | 'final';
  includeResumptionInInitial?: boolean;
  summary: string;
  sigDataUrl: string;
  sigFileName: string;
  sigPos: SigPosition;
  sigPos2?: SigPosition;
}

export interface SerSavedDraft {
  id: string;
  stage: 'prefinal' | 'final';
  unitSelection: SerFormData['unitSelection'];
  causeCode: string;
  eventType: string;
  startDate: string;
  startHour: number;
  startMinute: number;
  endDate: string;
  endHour: number | null;
  endMinute: number | null;
  includeResumptionInInitial?: boolean;
  summary: string;
  createdAt: string;
  updatedAt: string;
  lastGeneratedFiles?: string[];
  savedFolderDisplay?: string;
}

export interface ScannedSerEvent {
  fileName: string;
  unit: 'Unit 1' | 'Unit 2';
  dateOut: string;
  timeOut: string;
  dateIn: string;
  timeIn: string;
  classification: string;
  causeCode: string;
  remarks: string;
}

export interface WerDayRow {
  dateStr: string; // MM/dd/yyyy
  isoDate: string; // YYYY-MM-DD
  dayLabel: string;
  unit1Mwh: string;
  unit2Mwh: string;
}

export interface GeneratedReportRecord {
  id: string;
  module: 'Logsheet' | 'SER' | 'WER' | 'Nomination';
  fileName: string;
  fileType: 'xlsx' | 'pdf' | 'xml' | 'zip';
  timestamp: string; // ISO
  sizeLabel: string;
  dataBase64?: string; // stored for quick re-download if small
}

export interface GitHubReleaseAsset {
  id: number;
  name: string;
  size: number;
  download_count: number;
  browser_download_url: string;
  content_type: string;
  digest?: string;
}

export interface GitHubRelease {
  id: number;
  tag_name: string;
  name: string;
  body: string;
  draft: boolean;
  prerelease: boolean;
  published_at: string;
  html_url: string;
  assets: GitHubReleaseAsset[];
}

export interface OtaConfig {
  owner: string;
  repo: string;
  token: string;
  autoCheckEnabled: boolean;
  checkIntervalMinutes: number;
  installedVersion: string;
  lastCheckedAt: string | null;
  dismissedTag: string | null;
}

export interface AppSettings {
  themeName: string;
  layoutDesignId: string;
  outputDirectory: string;
  serScanDirectory?: string;
  sbFilePath?: string;
  sbFileName?: string;
  layoutDensity: 'compact' | 'comfortable' | 'spacious';
  cornerRadius: 'sharp' | 'rounded' | 'pill';
  surfaceStyle: 'flat' | 'elevated';
  serTo: string;
  serCc: string;
  werTo: string;
  werCc: string;
  serSigDataUrl: string;
  serSigName: string;
  serSigFilePath?: string;
  serSigPos: SigPosition;
  serSigPos2?: SigPosition;
  werSigDataUrl: string;
  werSigName: string;
  werSigFilePath?: string;
  werSigPos: SigPosition;
  werSigPos2?: SigPosition;
  todayResetOffset: number;
  todayResetDate: string;
  showChecklistPanel?: boolean;
  showClockPanel?: boolean;
  showHistoryPanel?: boolean;
  showActivityPanel?: boolean;
}

export interface SessionLogEntry {
  id: string;
  time: string;
  message: string;
  level: 'info' | 'success' | 'warn' | 'error';
}

export interface UpdateProgressState {
  active: boolean;
  tagName: string;
  stage: 'starting' | 'downloading' | 'verifying' | 'ready' | 'installing' | 'error';
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  message: string;
}

export interface DesktopExecutableInfo {
  sha256: string | null;
  installedTag: string | null;
  isPackagedExe: boolean;
}
