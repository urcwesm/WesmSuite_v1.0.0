import { AppSettings, ThemeDefinition } from '../types/wesm';

export const APP_DEFAULT_VERSION = '1.0.10';

export const THEME_BANK: Record<string, ThemeDefinition> = {
  'Cyber Studio (Dark)': {
    name: 'Cyber Studio (Dark)',
    bg: '#090D16',
    card: '#0F1623',
    panel: '#111827',
    input: '#162032',
    border: '#1E293B',
    text: '#F8FAFC',
    sub: '#94A3B8',
    acc1: '#2D89EF',
    acc2: '#00A36C',
    acc3: '#8E44AD',
    acc4: '#D97706',
    glow: '#38BDF8',
    isLight: false,
  },
  'Executive Light (Clean)': {
    name: 'Executive Light (Clean)',
    bg: '#F1F5F9',
    card: '#FFFFFF',
    panel: '#F8FAFC',
    input: '#E2E8F0',
    border: '#CBD5E1',
    text: '#0F172A',
    sub: '#475569',
    acc1: '#1D4ED8',
    acc2: '#047857',
    acc3: '#6D28D9',
    acc4: '#D97706',
    glow: '#2563EB',
    isLight: true,
  },
  'URC Corporate Navy & Gold': {
    name: 'URC Corporate Navy & Gold',
    bg: '#071324',
    card: '#0D1F38',
    panel: '#102542',
    input: '#163259',
    border: '#23487A',
    text: '#F8FAFC',
    sub: '#93C5FD',
    acc1: '#0284C7',
    acc2: '#059669',
    acc3: '#D97706',
    acc4: '#F59E0B',
    glow: '#F59E0B',
    isLight: false,
  },
  'Emerald Forest (Dark)': {
    name: 'Emerald Forest (Dark)',
    bg: '#061410',
    card: '#0B211B',
    panel: '#0D261F',
    input: '#13362C',
    border: '#1E4D40',
    text: '#ECFDF5',
    sub: '#6EE7B7',
    acc1: '#059669',
    acc2: '#0D9488',
    acc3: '#D97706',
    acc4: '#10B981',
    glow: '#34D399',
    isLight: false,
  },
  'Midnight Crimson (Dark)': {
    name: 'Midnight Crimson (Dark)',
    bg: '#12080C',
    card: '#1D0E14',
    panel: '#241119',
    input: '#331823',
    border: '#4C2233',
    text: '#FFF1F2',
    sub: '#FDA4AF',
    acc1: '#E11D48',
    acc2: '#0D9488',
    acc3: '#9333EA',
    acc4: '#F59E0B',
    glow: '#FB7185',
    isLight: false,
  },
  'Arctic Nord (Slate)': {
    name: 'Arctic Nord (Slate)',
    bg: '#1E222A',
    card: '#252A34',
    panel: '#2E3440',
    input: '#3B4252',
    border: '#4C566A',
    text: '#ECEFF4',
    sub: '#D8DEE9',
    acc1: '#5E81AC',
    acc2: '#A3BE8C',
    acc3: '#B48EAD',
    acc4: '#EBCB8B',
    glow: '#88C0D0',
    isLight: false,
  },
  'Solarized Amber (Dark)': {
    name: 'Solarized Amber (Dark)',
    bg: '#002B36',
    card: '#073642',
    panel: '#094352',
    input: '#0D5263',
    border: '#18687D',
    text: '#FDF6E3',
    sub: '#93A1A1',
    acc1: '#268BD2',
    acc2: '#2AA198',
    acc3: '#B58900',
    acc4: '#CB4B16',
    glow: '#CB4B16',
    isLight: false,
  },
  'Royal Obsidian & Cyan': {
    name: 'Royal Obsidian & Cyan',
    bg: '#0B0F19',
    card: '#13192B',
    panel: '#182038',
    input: '#202B4A',
    border: '#2E3D69',
    text: '#F8FAFC',
    sub: '#94A3B8',
    acc1: '#06B6D4',
    acc2: '#10B981',
    acc3: '#6366F1',
    acc4: '#F59E0B',
    glow: '#22D3EE',
    isLight: false,
  },
};

export const LAYOUT_DESIGNS: { id: string; name: string; desc: string }[] = [
  { id: 'layout_1', name: '01. Classic Desktop Suite', desc: 'Left sidebar with 2x2 raised 3D module cards.' },
  { id: 'layout_2', name: '02. Industrial Control Room', desc: 'Right telemetry sidebar with sharp stacked console rows.' },
  { id: 'layout_3', name: '03. Executive Management Deck', desc: 'Clean top header, utility strip, and hairline editorial cards.' },
  { id: 'layout_4', name: '04. Minimalist Data Grid', desc: 'Slim left icon rail and full-width structured table launcher.' },
  { id: 'layout_5', name: '05. Biomass Plant Operator', desc: 'Left plant sidebar with 1+3 asymmetric hero & stack grid.' },
  { id: 'layout_6', name: '06. Dual-Column Split Workspace', desc: '50/50 split with vertical launcher on left and monitor on right.' },
  { id: 'layout_7', name: '07. Expanded Console Hub', desc: 'Top bar with 3-up utility row and 4-column card deck.' },
  { id: 'layout_8', name: '08. Compact Operations Tray', desc: 'Streamlined top grid with bottom docked action tray.' },
  { id: 'layout_9', name: '09. Modern Glassmorphic Suite', desc: 'Detached floating glass islands with subtle gradient depth.' },
  { id: 'layout_10', name: '10. High-Contrast Auditor', desc: 'Bold masthead with thick-bordered numbered compliance ledger.' },
];

export const CAUSE_CODES = [
  '0',
  '9131',
  '9040',
  '3612',
  '850',
  '9320',
  '2',
  '6415',
  '4250',
  '4499',
  '4261',
  '3620',
];

export const EVENT_TYPES = [
  'Planned Outage (GOMP)',
  'Maintenance Outage',
  'Forced Outage (Class 0)',
  'Forced Outage (Class 1)',
  'Forced Outage (Class 2)',
  'Forced Outage (Class 3)',
  'Outside Management Control (OMC) Outage',
  'Extended Outage GOMP',
  'Maintenance Derating',
  'Forced Derating (Class 1)',
  'Forced Derating (Class 2)',
  'Forced Derating (Class 3)',
];

export const DEFAULT_SER_TO = 'Hernane.Bocol@urc.com.ph; iedgenco@erc.ph; outagereports@erc.ph';
export const DEFAULT_SER_CC =
  'Roselia.Matillano@urc.com.ph; jayvee.sotomango@urc.com.ph; Ryan.Lazo@urc.com.ph; sugar.galve@durbi.com.ph';

export const DEFAULT_WER_TO =
  '"ERC IED GenCo" <iedgenco@erc.ph>; "Jean Rose E. Villagracia" <jrevillagracia@erc.ph>';
export const DEFAULT_WER_CC =
  '<Hernane.Bocol@urc.com.ph>; "Roselia T. Matillano" <Roselia.Matillano@urc.com.ph>; "Glenn Nicolas Guinanao" <Glenn.Guinanao@urc.com.ph>';

export const DEFAULT_APP_SETTINGS: AppSettings = {
  themeName: 'Cyber Studio (Dark)',
  layoutDesignId: 'layout_1',
  outputDirectory: 'Desktop\\GENERATED FILES',
  serScanDirectory: '',
  sbFilePath: '',
  sbFileName: '',
  layoutDensity: 'comfortable',
  cornerRadius: 'rounded',
  surfaceStyle: 'elevated',
  serTo: DEFAULT_SER_TO,
  serCc: DEFAULT_SER_CC,
  werTo: DEFAULT_WER_TO,
  werCc: DEFAULT_WER_CC,
  serSigDataUrl: '',
  serSigName: '',
  serSigFilePath: '',
  serSigPos: { relX: 4, relY: 12, ptW: 110, ptH: 36 },
  serSigPos2: { relX: 4, relY: 12, ptW: 110, ptH: 36 },
  werSigDataUrl: '',
  werSigName: '',
  werSigFilePath: '',
  werSigPos: { relX: 153, relY: -2, ptW: 110, ptH: 38 },
  werSigPos2: { relX: 153, relY: -2, ptW: 110, ptH: 38 },
  todayResetOffset: 0,
  todayResetDate: new Date().toISOString().slice(0, 10),
  showChecklistPanel: true,
  showClockPanel: true,
  showHistoryPanel: true,
  showActivityPanel: true,
};

export interface ReleaseHistoryItem {
  version: string;
  date: string;
  title: string;
  notes?: string[];
  entries?: { date: string; notes: string[] }[];
}

export const RELEASE_HISTORY: ReleaseHistoryItem[] = [
  {
    version: 'v1.0.10',
    date: 'January 1, 2027',
    title: 'SER Initial/Final Flow, Nested Folders, 3D Buttons & Collapsible Panels',
    entries: [
      {
        date: 'January 1, 2027',
        notes: [
          'Updated Option 2 (SER) save path to Generated Significant Report\\<mmddyyyy>\\<unit1|unit2|both>\\.',
          'Moved generated file lists into the left panel as a compact, collapsible Generated Files button in both Option 2 and Option 3 (filename-only, small text).',
          'Option 2 now saves all generated filenames across reports and restarts, with a Clear button to wipe the list.',
          'Added a collapse/expand toggle button for Saved SER Reports in Option 2.',
          'Added a Cancel button to the Duplicate File Detected dialog.',
        ],
      },
      {
        date: 'December 30, 2026',
        notes: [
          'Applied consistent 3D bulging buttons across all layouts, modules, header controls, and modals.',
          'Added looping 24-hour Start & End time pickers in Option 2 (SER) with mouse-wheel scroll, up/down click buttons, and keyboard arrow wrap (00–23 and 00–59).',
          'Added Option 2 Initial Report & Final Report two-stage workflow (with optional Resumption Excel in Initial Report) and remembered "Use Now" / "Leave Blank" preference across sessions.',
          'Bundled the 6-step annotated "how to setup extension" guide directly into Option 4 Help for offline and standalone .exe builds.',
        ],
      },
    ],
  },
  {
    version: 'v1.0.9',
    date: 'December 30, 2026',
    title: 'Exact Screenshot Date Matching & Simplified Help Guide',
    notes: [
      'Fixed Option 4 Daily and Day Ahead Nomination screenshots by matching the exact Bid List table (Status, Start, Type, Resource, Bid ID, Ramp, EN, Submission Source) including split fixed-header grids (Bridge v1.9.33).',
      'Strictly matches the app Forecast Date against the Start column (preferring Valid status) before opening Nominations and capturing, with matched-row confirmation and diagnostics.',
      'Fixed false-positive selected-row/tab checks, duplicate click dispatch, and stray fallback clicks during screenshot preparation (Bridge v1.9.30–v1.9.32).',
      'Added glued date format support (e.g., 30DEC2026) and extended screenshot preparation timeouts so slow MPI refreshes finish cleanly.',
      'Cleared built-in Option 4 Help guides and redesigned the Help panel with a simpler, beginner-friendly layout for custom step-by-step guides and screenshots.',
      'Updated both Firefox and Chrome/Edge MPI Bridge extensions to v1.9.33.',
    ],
  },
  {
    version: 'v1.0.8',
    date: 'December 28, 2026',
    title: 'Multi-Browser Bridge, Background Updates & Keep-Alive',
    entries: [
      {
        date: 'December 28, 2026',
        notes: [
          'Added Chrome/Edge MV3 bridge (v1.9.22), strict browser selector, hidden extension storage, and browser-matched messages.',
          'Simplified Keep-Alive to Refresh Current Display every 5 min and fixed the missing Windows taskbar icon.',
          'Removed the update release notes box, enabled non-blocking background updates with Restart & Install, and made Settings Layouts/Colors collapsible.',
          'Saved Option 3 Day 1–7 textbox values across restarts and hid Close Settings inside sub-panels.',
          'Smoothed Compliance Graph curves and added continuous red/green Probable Breach Flag (Y/N) highlights between intervals.',
        ],
      },
      {
        date: 'December 27, 2026',
        notes: [
          'Moved Keep-Alive into the background extension (v1.9.21) with login-needed detection.',
          'Added direct Excel Ctrl+V paste (0–20 MW) and fixed Screenshot button targeting (v1.9.20).',
          'Made the Option 4 Menu a floating portal and prevented 3D buttons from shifting the layout.',
        ],
      },
    ],
  },
  {
    version: 'v1.0.7',
    date: 'December 26, 2026',
    title: 'Upload Reliability & Auto-Updating Dates',
    notes: [
      'Improved MPI Keep-Alive (v1.9.19) and Excel/XML upload attach retries (v1.9.17–v1.9.18).',
      'Added auto-rolling Daily/Day-Ahead date pickers and removed the unused Time Slider.',
    ],
  },
  {
    version: 'v1.0.6',
    date: 'December 25, 2026',
    title: 'Resize Handles, Compliance Pop-Out & Screenshot',
    notes: [
      'Added Expand-mode drag resize handles, detached movable Compliance Intervals window, and Panel View toggles.',
      'Added Bid/Offer Screenshot capture (v1.9.16) with dual-monitor support and silent Keep-Alive switch.',
    ],
  },
  {
    version: 'v1.0.5',
    date: 'December 24, 2026',
    title: 'Sidebar, Panel Toggles & Persistence Fix',
    notes: [
      'Fixed desktop settings/checklist resetting on restart using a fixed local port.',
      'Added collapsible left sidebar, dashboard panel visibility toggles, Option 4 Menu, and first-load Compliance fix (v1.9.12).',
    ],
  },
  {
    version: 'v1.0.4',
    date: 'December 23, 2026',
    title: 'Compliance Scaling & Theme Polish',
    notes: [
      'Adjusted proportional Compliance Graph Y-axis scaling and fixed dark/light date picker icons.',
      'Added 3D Settings buttons and persisted all Option 4 settings and defaults.',
    ],
  },
  {
    version: 'v1.0.3',
    date: 'December 22, 2026',
    title: '1-Click Setup, Flat XML & RTD Alerts',
    notes: [
      'Added 1-Click Firefox setup with progress bar, live status indicators, and Close Application button.',
      'Switched to flat XML exports, added RTD Dispatch sound alerts, and fixed Compliance auto-switching.',
    ],
  },
  {
    version: 'v1.0.2',
    date: 'December 21, 2026',
    title: 'Nomination Updater, RTD Timer & Layouts',
    notes: [
      'Renamed Option 4 to Nomination Updater with RTD Dispatch Timer and live MPI tab switching (v1.9.11).',
      'Redesigned 10 layouts, added fullscreen maximize/drag resize, updated EXE icon, and fixed WER folder naming.',
    ],
  },
  {
    version: 'v1.0.1',
    date: 'December 20, 2026',
    title: 'UI Polish, Smart Saving & PDF Flow',
    notes: [
      'Added live clock, report checklist, notification bell, remembered folders/signatures, and duplicate folder handling.',
      'Added PDF preview prompt, progress overlay, rate-limit protection, and Option 4 desktop calibration.',
    ],
  },
  {
    version: 'v1.0.0',
    date: 'December 19, 2026',
    title: 'Initial Web & Desktop Release',
    notes: [
      'Launched 4-module WESM suite with template-accurate SER/WER Excel & PDF exports and Outlook email compose.',
      'Added Option 4 24x12 grid, XML export, 10 layouts, 8 themes, and GitHub Releases updater.',
    ],
  },
];
