import React from 'react';

export type OptionShellType =
  | 'left-sidebar'
  | 'right-sidebar'
  | 'top-executive'
  | 'icon-rail'
  | 'plant-asymmetric'
  | 'split-screen'
  | 'top-console'
  | 'bottom-dock'
  | 'floating-glass'
  | 'audit-masthead';

export interface OptionLayoutStyle {
  id: string;
  shell: OptionShellType;
  outerClass: string;
  outerStyle?: React.CSSProperties;
  headerClass: string;
  headerStyle?: React.CSSProperties;
  backBtnClass: string;
  bodyClass: string;
  cardClass: string;
  subPanelClass: string;
  btnClass: string;
  inputClass: string;
  sidebarClass: string;
  accentBadgeClass: string;
  isGlass?: boolean;
  isCompact?: boolean;
  isHighContrast?: boolean;
  isSharp?: boolean;
  isSplit?: boolean;
  isAsymmetric?: boolean;
  isExecutive?: boolean;
  isConsole?: boolean;
  isBottomDock?: boolean;
  isIconRail?: boolean;
  isLeftSidebar?: boolean;
  isRightSidebar?: boolean;
}

const OPTION_LAYOUT_STYLES: Record<string, OptionLayoutStyle> = {
  layout_1: {
    id: 'layout_1',
    shell: 'left-sidebar',
    outerClass: 'flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in',
    headerClass:
      'app-drag-region flex shrink-0 items-center justify-between gap-3 border-b px-4 py-2.5 shadow-sm select-none',
    backBtnClass:
      'btn-3d inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-3 py-1.5 text-xs font-bold text-white hover:bg-red-500 whitespace-nowrap shrink-0',
    bodyClass: 'mx-auto w-full max-w-5xl flex-1 space-y-5 overflow-y-auto p-5',
    cardClass: 'rounded-3xl border p-6 shadow-xl',
    subPanelClass: 'rounded-2xl border shadow-inner',
    btnClass: 'btn-3d rounded-2xl',
    inputClass: 'rounded-2xl border shadow-inner',
    sidebarClass: 'w-full lg:w-[228px] shrink-0 border-b lg:border-b-0 lg:border-r p-4 flex flex-col gap-4',
    accentBadgeClass: 'flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl text-white shadow-md',
    isLeftSidebar: true,
  },

  layout_2: {
    id: 'layout_2',
    shell: 'right-sidebar',
    outerClass: 'flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in',
    headerClass:
      'app-drag-region flex shrink-0 items-center justify-between gap-3 border-b-2 px-4 py-2 select-none',
    backBtnClass:
      'inline-flex items-center justify-center gap-1.5 rounded-sm border-2 border-b-4 border-black/40 bg-red-700 px-3 py-1.5 text-xs font-bold text-white transition-all hover:bg-red-600 active:translate-y-0.5 active:border-b-2 whitespace-nowrap shrink-0',
    bodyClass: 'w-full max-w-full flex-1 space-y-3.5 overflow-y-auto p-4',
    cardClass: 'rounded-sm border-2 p-5',
    subPanelClass: 'rounded-sm border',
    btnClass:
      'rounded-sm border-2 border-b-4 border-black/35 transition-all hover:brightness-110 active:translate-y-0.5 active:border-b-2',
    inputClass: 'rounded-sm border-2',
    sidebarClass: 'w-full lg:w-[232px] shrink-0 border-t-2 lg:border-t-0 lg:border-l-2 p-4 flex flex-col gap-3.5',
    accentBadgeClass: 'flex h-9 w-9 shrink-0 items-center justify-center rounded-sm border-2 border-black/40 text-white',
    isSharp: true,
    isRightSidebar: true,
  },

  layout_3: {
    id: 'layout_3',
    shell: 'top-executive',
    outerClass: 'flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in',
    headerClass:
      'app-drag-region flex shrink-0 items-center justify-between gap-3 border-b px-6 py-3.5 select-none',
    backBtnClass:
      'inline-flex items-center justify-center gap-1.5 rounded-lg border border-red-500/45 bg-transparent px-3 py-1.5 text-xs font-semibold text-red-500 dark:text-red-400 transition-colors hover:bg-red-500/10 whitespace-nowrap shrink-0',
    bodyClass: 'mx-auto w-full max-w-4xl flex-1 space-y-6 overflow-y-auto px-6 py-6',
    cardClass: 'rounded-lg border p-6',
    subPanelClass: 'rounded-lg border',
    btnClass: 'rounded-lg border transition-colors hover:brightness-110 active:scale-[0.99]',
    inputClass: 'rounded-lg border',
    sidebarClass: 'w-full border-b px-6 py-2.5 flex flex-wrap items-center justify-between gap-3',
    accentBadgeClass: 'flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-white',
    isExecutive: true,
  },

  layout_4: {
    id: 'layout_4',
    shell: 'icon-rail',
    outerClass: 'flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in',
    headerClass:
      'app-drag-region flex shrink-0 items-center justify-between gap-3 border-b px-4 py-1.5 select-none',
    backBtnClass:
      'inline-flex items-center justify-center gap-1 rounded-none border border-red-600 bg-red-600 px-2.5 py-1 text-xs font-bold text-white transition-colors hover:bg-red-500 whitespace-nowrap shrink-0',
    bodyClass: 'w-full max-w-full flex-1 space-y-3 overflow-y-auto p-3.5',
    cardClass: 'rounded-none border p-4',
    subPanelClass: 'rounded-none border',
    btnClass: 'rounded-none border transition-colors hover:brightness-110 active:opacity-90',
    inputClass: 'rounded-none border',
    sidebarClass: 'w-12 shrink-0 border-r flex flex-col items-center py-3 gap-3',
    accentBadgeClass: 'flex h-8 w-8 shrink-0 items-center justify-center rounded-none text-white',
    isCompact: true,
    isSharp: true,
    isIconRail: true,
  },

  layout_5: {
    id: 'layout_5',
    shell: 'plant-asymmetric',
    outerClass: 'flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in',
    headerClass:
      'app-drag-region flex shrink-0 items-center justify-between gap-3 border-b-2 px-5 py-2.5 shadow-sm select-none',
    backBtnClass:
      'inline-flex items-center justify-center gap-1.5 rounded-xl border-b-[3px] border-black/35 bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-sm transition-transform hover:-translate-y-0.5 active:translate-y-0.5 whitespace-nowrap shrink-0',
    bodyClass: 'mx-auto w-full max-w-6xl flex-1 space-y-4 overflow-y-auto p-4',
    cardClass: 'rounded-xl border border-b-[3px] p-5 shadow-md',
    subPanelClass: 'rounded-xl border shadow-inner',
    btnClass:
      'rounded-xl border-b-[3px] border-black/30 shadow-md transition-transform hover:-translate-y-0.5 active:translate-y-0.5',
    inputClass: 'rounded-xl border',
    sidebarClass: 'w-full lg:w-[216px] shrink-0 border-b-2 lg:border-b-0 lg:border-r-2 p-4 flex flex-col gap-3.5',
    accentBadgeClass: 'flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border-b-[3px] border-black/30 text-white shadow-sm',
    isAsymmetric: true,
    isLeftSidebar: true,
  },

  layout_6: {
    id: 'layout_6',
    shell: 'split-screen',
    outerClass: 'flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in',
    headerClass:
      'app-drag-region flex shrink-0 items-center justify-between gap-3 border-b px-5 py-2.5 shadow-xs select-none',
    backBtnClass:
      'inline-flex items-center justify-center gap-1.5 rounded-xl border border-red-500/40 bg-red-600 px-3 py-1.5 text-xs font-bold text-white transition-all hover:bg-red-500 active:scale-[0.98] whitespace-nowrap shrink-0',
    bodyClass: 'mx-auto w-full max-w-6xl flex-1 space-y-4 overflow-y-auto p-5',
    cardClass: 'rounded-2xl border p-5 shadow-md',
    subPanelClass: 'rounded-xl border',
    btnClass: 'rounded-xl border shadow-sm transition-all hover:brightness-110 active:scale-[0.99]',
    inputClass: 'rounded-xl border',
    sidebarClass: 'w-full border-b px-5 py-2.5 flex flex-wrap items-center justify-between gap-3',
    accentBadgeClass: 'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-sm',
    isSplit: true,
  },

  layout_7: {
    id: 'layout_7',
    shell: 'top-console',
    outerClass: 'flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in',
    headerClass:
      'app-drag-region flex shrink-0 items-center justify-between gap-3 border-b px-5 py-2.5 shadow-sm select-none',
    backBtnClass:
      'inline-flex items-center justify-center gap-1.5 rounded-xl bg-red-600 px-3.5 py-1.5 text-xs font-bold text-white shadow-md transition-all hover:-translate-y-0.5 hover:bg-red-500 whitespace-nowrap shrink-0',
    bodyClass: 'w-full max-w-full flex-1 space-y-4 overflow-y-auto p-5',
    cardClass: 'rounded-2xl border p-5 shadow-lg',
    subPanelClass: 'rounded-xl border',
    btnClass: 'rounded-xl border shadow-md transition-all hover:-translate-y-0.5 active:translate-y-0',
    inputClass: 'rounded-xl border',
    sidebarClass: 'w-full border-b px-5 py-2 flex flex-wrap items-center justify-between gap-3',
    accentBadgeClass: 'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-white shadow-md',
    isConsole: true,
  },

  layout_8: {
    id: 'layout_8',
    shell: 'bottom-dock',
    outerClass: 'flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in',
    headerClass:
      'app-drag-region flex shrink-0 items-center justify-between gap-3 border-b px-3.5 py-1.5 select-none',
    backBtnClass:
      'inline-flex items-center justify-center gap-1.5 rounded-md border-b-2 border-black/35 bg-red-600 px-3 py-1 text-[11px] font-bold text-white hover:bg-red-500 active:translate-y-px whitespace-nowrap shrink-0',
    bodyClass: 'mx-auto w-full max-w-5xl flex-1 space-y-2.5 overflow-y-auto p-3',
    cardClass: 'rounded-md border border-b-2 p-3.5 shadow-xs',
    subPanelClass: 'rounded-md border',
    btnClass: 'rounded-md border border-b-2 shadow-xs transition-all hover:brightness-110 active:translate-y-px',
    inputClass: 'rounded-md border',
    sidebarClass: 'w-full shrink-0 border-t px-4 py-2 flex flex-wrap items-center justify-between gap-3',
    accentBadgeClass: 'flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-white',
    isCompact: true,
    isBottomDock: true,
  },

  layout_9: {
    id: 'layout_9',
    shell: 'floating-glass',
    outerClass: 'flex h-full min-h-0 flex-1 flex-col gap-2.5 overflow-hidden p-2.5 animate-fade-in',
    outerStyle: {
      backgroundImage:
        'radial-gradient(circle at 12% 10%, color-mix(in srgb, var(--theme-glow) 18%, transparent), transparent 44%), radial-gradient(circle at 88% 90%, color-mix(in srgb, var(--theme-acc3) 18%, transparent), transparent 44%)',
    },
    headerClass:
      'app-drag-region flex shrink-0 items-center justify-between gap-3 rounded-3xl border px-5 py-2.5 shadow-xl backdrop-blur-md select-none',
    headerStyle: {
      backgroundColor: 'color-mix(in srgb, var(--theme-card) 82%, transparent)',
    },
    backBtnClass:
      'inline-flex items-center justify-center gap-1.5 rounded-2xl border border-white/20 bg-red-600/90 px-3.5 py-1.5 text-xs font-bold text-white shadow-lg backdrop-blur-md transition-all hover:scale-[1.02] hover:bg-red-500 whitespace-nowrap shrink-0',
    bodyClass:
      'mx-auto w-full max-w-5xl flex-1 space-y-4 overflow-y-auto rounded-3xl border p-5 shadow-xl backdrop-blur-md',
    cardClass: 'rounded-3xl border p-5 shadow-lg backdrop-blur-md',
    subPanelClass: 'rounded-2xl border backdrop-blur-md',
    btnClass:
      'rounded-2xl border backdrop-blur-md shadow-lg transition-all hover:scale-[1.01] hover:brightness-110 active:scale-[0.99]',
    inputClass: 'rounded-2xl border backdrop-blur-md',
    sidebarClass: 'w-full lg:w-[224px] shrink-0 rounded-3xl border p-4 shadow-xl backdrop-blur-md flex flex-col gap-4',
    accentBadgeClass: 'flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl border border-white/25 text-white shadow-lg',
    isGlass: true,
    isLeftSidebar: true,
  },

  layout_10: {
    id: 'layout_10',
    shell: 'audit-masthead',
    outerClass: 'flex h-full min-h-0 flex-1 flex-col overflow-hidden animate-fade-in',
    headerClass:
      'app-drag-region flex shrink-0 items-center justify-between gap-3 border-b-2 px-5 py-3 select-none',
    backBtnClass:
      'inline-flex items-center justify-center gap-1.5 rounded-lg border-2 border-red-500 bg-transparent px-3 py-1 text-xs font-extrabold text-red-500 dark:text-red-400 transition-colors hover:bg-red-600 hover:text-white whitespace-nowrap shrink-0',
    bodyClass: 'mx-auto w-full max-w-5xl flex-1 space-y-4 overflow-y-auto p-5',
    cardClass: 'rounded-lg border-2 p-5',
    subPanelClass: 'rounded-lg border-2',
    btnClass: 'rounded-lg border-2 transition-colors hover:brightness-110 active:scale-[0.99]',
    inputClass: 'rounded-lg border-2',
    sidebarClass: 'w-full border-b-2 px-5 py-2.5 flex flex-wrap items-center justify-between gap-3',
    accentBadgeClass: 'flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border-2 text-white',
    isHighContrast: true,
  },
};

export function getOptionLayoutStyle(layoutId?: string): OptionLayoutStyle {
  return OPTION_LAYOUT_STYLES[layoutId || 'layout_1'] || OPTION_LAYOUT_STYLES.layout_1;
}
