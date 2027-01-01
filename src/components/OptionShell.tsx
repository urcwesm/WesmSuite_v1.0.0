import React from 'react';
import { ArrowLeft } from 'lucide-react';
import { getOptionLayoutStyle, OptionLayoutStyle } from '../utils/optionLayoutStyle';
import { useLeftPanel } from './LeftPanelContext';

interface OptionShellProps {
  layoutId?: string;
  accentColor: string;
  title: string;
  moduleTag?: string;
  moduleIcon: React.ComponentType<{ className?: string; style?: React.CSSProperties }>;
  windowControls?: React.ReactNode;
  onBack: () => void;
  /** Optional summary block placed inside sidebars, top utility ribbon, or bottom dock */
  asideMeta?: React.ReactNode;
  /** Optional scrollable content rendered inside sidebar panels below the Back button */
  asideContent?: React.ReactNode;
  /** Keeps wide horizontal canvas free for the Option 4 24x12 interval grid */
  preserveWideCanvas?: boolean;
  /** Optional class override for the scrollable content body */
  bodyClassName?: string;
  children: React.ReactNode;
}

export const OptionShell: React.FC<OptionShellProps> = ({
  layoutId = 'layout_1',
  accentColor,
  title,
  moduleTag,
  moduleIcon: ModuleIcon,
  windowControls,
  onBack,
  asideMeta,
  asideContent,
  preserveWideCanvas = false,
  bodyClassName,
  children,
}) => {
  const { leftPanelOpen } = useLeftPanel();
  const optStyle: OptionLayoutStyle = getOptionLayoutStyle(layoutId);
  const borderColor = optStyle.isHighContrast ? 'var(--theme-text)' : 'var(--theme-border)';
  const glassCardBg = 'color-mix(in srgb, var(--theme-card) 82%, transparent)';
  const glassPanelBg = 'color-mix(in srgb, var(--theme-panel) 78%, transparent)';

  const renderBody = (extraClass = '') => (
    <div
      className={bodyClassName || `${optStyle.bodyClass} ${extraClass}`}
      style={
        optStyle.isGlass
          ? {
              backgroundColor: glassPanelBg,
              borderColor,
            }
          : undefined
      }
    >
      {children}
    </div>
  );

  // ── Shell 4: Slim Icon Rail (used on all 4 options including Option 4) ──
  if (optStyle.shell === 'icon-rail') {
    return (
      <div className="flex h-full min-h-0 flex-1 flex-row overflow-hidden animate-fade-in">
        <aside
          className={optStyle.sidebarClass}
          style={{ backgroundColor: 'var(--theme-card)', borderColor }}
        >
          <button
            type="button"
            onClick={onBack}
            title="Back to Dashboard"
            aria-label="Back to Dashboard"
            className="app-no-drag flex h-8 w-8 items-center justify-center rounded-none border border-red-600 bg-red-600 text-white transition-colors hover:bg-red-500"
          >
            <ArrowLeft className="h-4 w-4" />
          </button>
          <div
            className={optStyle.accentBadgeClass}
            style={{ backgroundColor: accentColor }}
            title={title}
          >
            <ModuleIcon className="h-5 w-5" />
          </div>
          {moduleTag && (
            <span
              className="mt-auto text-[10px] font-bold tracking-widest uppercase [writing-mode:vertical-rl] rotate-180 select-none"
              style={{ color: 'var(--theme-sub)' }}
            >
              {moduleTag}
            </span>
          )}
        </aside>

        <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden">
          <div
            className={optStyle.headerClass}
            style={{ backgroundColor: 'var(--theme-panel)', borderColor }}
          >
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              <span className="font-display truncate text-sm font-extrabold tracking-tight">
                {title}
              </span>
              {asideMeta && (
                <div className="hidden md:flex min-w-0 items-center gap-2 text-[11px]" style={{ color: 'var(--theme-sub)' }}>
                  {asideMeta}
                </div>
              )}
            </div>
            {windowControls}
          </div>
          {renderBody()}
        </div>
      </div>
    );
  }

  // ── Shell 8: Bottom Docked Operations Tray (used on all 4 options) ──
  if (optStyle.shell === 'bottom-dock') {
    return (
      <div className={optStyle.outerClass} style={optStyle.outerStyle}>
        <div
          className={optStyle.headerClass}
          style={{ backgroundColor: 'var(--theme-panel)', borderColor }}
        >
          <div className="flex min-w-0 flex-1 items-center gap-2">
            <ModuleIcon className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
            <span className="font-display truncate text-xs font-extrabold tracking-tight">
              {title}
            </span>
          </div>
          {windowControls}
        </div>

        {renderBody()}

        <div
          className={optStyle.sidebarClass}
          style={{ backgroundColor: 'var(--theme-card)', borderColor }}
        >
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <button type="button" onClick={onBack} className={optStyle.backBtnClass}>
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to Dashboard
            </button>
            <span
              className="hidden sm:inline text-[11px] font-semibold truncate"
              style={{ color: 'var(--theme-sub)' }}
            >
              {moduleTag ? `${moduleTag} Workspace` : title}
            </span>
          </div>
          {asideMeta && (
            <div className="flex min-w-0 flex-wrap items-center gap-2 text-[11px]" style={{ color: 'var(--theme-sub)' }}>
              {asideMeta}
            </div>
          )}
        </div>
      </div>
    );
  }

  // ── Sidebars (Left: layout_1 / layout_5 / layout_9, Right: layout_2) for Options 1–3 ──
  if (
    !preserveWideCanvas &&
    (optStyle.shell === 'left-sidebar' ||
      optStyle.shell === 'right-sidebar' ||
      optStyle.shell === 'plant-asymmetric' ||
      optStyle.shell === 'floating-glass')
  ) {
    const isRight = optStyle.shell === 'right-sidebar';
    const isCollapsibleLeft = optStyle.shell === 'left-sidebar';
    const sidebarBg = optStyle.isGlass ? glassCardBg : 'var(--theme-card)';

    const rawSidebarEl = (
      <aside
        className={`${optStyle.sidebarClass} min-h-0 ${
          asideContent ? 'max-h-[46vh] lg:max-h-none lg:h-full overflow-hidden' : ''
        } ${
          isCollapsibleLeft
            ? `h-full transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                leftPanelOpen ? 'translate-x-0' : '-translate-x-full'
              }`
            : ''
        }`}
        style={{ backgroundColor: sidebarBg, borderColor }}
      >
        <div className="app-drag-region flex shrink-0 items-start gap-3">
          <div
            className={optStyle.accentBadgeClass}
            style={{ backgroundColor: accentColor }}
          >
            <ModuleIcon className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            {moduleTag && (
              <div
                className="text-[10px] font-bold uppercase tracking-wider"
                style={{ color: accentColor }}
              >
                {moduleTag}
              </div>
            )}
            <h2 className="font-display text-sm font-extrabold leading-snug tracking-tight">
              {title}
            </h2>
          </div>
        </div>

        <button
          type="button"
          onClick={onBack}
          className={`${optStyle.backBtnClass} w-full shrink-0`}
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          Back to Dashboard
        </button>

        {asideContent && (
          <div className="min-h-0 flex-1 overflow-y-auto px-0.5 py-1 space-y-2">
            {asideContent}
          </div>
        )}

        {asideMeta && (
          <div
            className="mt-auto shrink-0 pt-3 border-t text-xs space-y-2"
            style={{ borderColor, color: 'var(--theme-sub)' }}
          >
            {asideMeta}
          </div>
        )}
      </aside>
    );

    const sidebarEl = isCollapsibleLeft ? (
      <div
        className={`shrink-0 overflow-hidden transition-[width,height,opacity] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
          leftPanelOpen ? 'w-full lg:w-[228px] opacity-100' : 'h-0 w-0 lg:h-auto opacity-0 pointer-events-none'
        }`}
        aria-hidden={!leftPanelOpen}
      >
        {rawSidebarEl}
      </div>
    ) : (
      rawSidebarEl
    );

    const mainCol = (
      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden gap-2.5">
        <div
          className={optStyle.headerClass}
          style={{
            backgroundColor: optStyle.isGlass ? glassCardBg : 'var(--theme-panel)',
            borderColor,
            ...optStyle.headerStyle,
          }}
        >
          <div className="flex items-center gap-2.5 min-w-0">
            {isCollapsibleLeft && !leftPanelOpen ? (
              <>
                <button
                  type="button"
                  onClick={onBack}
                  className={`app-no-drag ${optStyle.backBtnClass}`}
                >
                  <ArrowLeft className="h-3.5 w-3.5" />
                  Back to Dashboard
                </button>
                <div className="flex items-center gap-2 min-w-0">
                  <ModuleIcon className="h-4 w-4 shrink-0" style={{ color: accentColor }} />
                  <span className="font-display truncate text-sm font-extrabold tracking-tight">
                    {title}
                  </span>
                </div>
              </>
            ) : (
              <>
                <ModuleIcon className="h-3.5 w-3.5 shrink-0" style={{ color: accentColor }} />
                <span className="font-display truncate text-xs font-bold" style={{ color: 'var(--theme-sub)' }}>
                  {optStyle.shell === 'right-sidebar'
                    ? 'Industrial Control Console'
                    : optStyle.shell === 'plant-asymmetric'
                      ? 'Biomass Plant Operations'
                      : optStyle.shell === 'floating-glass'
                        ? 'Floating Glass Workspace'
                        : 'URC-WESM Operations Suite'}
                </span>
              </>
            )}
          </div>
          {windowControls}
        </div>
        {renderBody(optStyle.isGlass ? 'w-full max-w-full' : '')}
      </div>
    );

    return (
      <div
        className={`flex h-full min-h-0 flex-1 flex-col lg:flex-row overflow-hidden animate-fade-in ${
          optStyle.isGlass ? 'gap-3 p-3' : ''
        }`}
        style={optStyle.outerStyle}
      >
        {isRight ? (
          <>
            {mainCol}
            {sidebarEl}
          </>
        ) : (
          <>
            {sidebarEl}
            {mainCol}
          </>
        )}
      </div>
    );
  }

  // ── Top-bar shells (layout_3, layout_6, layout_7, layout_10, and Option 4 compact top modes) ──
  return (
    <div className={optStyle.outerClass} style={optStyle.outerStyle}>
      <div
        className={optStyle.headerClass}
        style={{
          backgroundColor: optStyle.isGlass ? glassCardBg : 'var(--theme-card)',
          borderColor,
          ...optStyle.headerStyle,
        }}
      >
        <div className="flex min-w-0 flex-1 items-center gap-3">
          <button type="button" onClick={onBack} className={`app-no-drag ${optStyle.backBtnClass}`}>
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Dashboard
          </button>

          {optStyle.isHighContrast ? (
            <div className="flex items-center gap-2.5 min-w-0">
              <div
                className={optStyle.accentBadgeClass}
                style={{ backgroundColor: accentColor, borderColor: 'var(--theme-text)' }}
              >
                <ModuleIcon className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                {moduleTag && (
                  <div className="text-[10px] font-black uppercase tracking-widest" style={{ color: accentColor }}>
                    {moduleTag}
                  </div>
                )}
                <span className="font-display block truncate text-base font-black tracking-tight">
                  {title}
                </span>
              </div>
            </div>
          ) : (
            <div className="flex items-center gap-2.5 min-w-0">
              <ModuleIcon className="h-5 w-5 shrink-0" style={{ color: accentColor }} />
              <span
                className={`font-display truncate font-extrabold tracking-tight ${
                  optStyle.isExecutive ? 'text-lg' : 'text-base'
                }`}
              >
                {title}
              </span>
            </div>
          )}
        </div>
        {windowControls}
      </div>

      {/* Dedicated horizontal console strip for Top Console (layout_7) & Audit Masthead (layout_10) */}
      {!preserveWideCanvas &&
        (optStyle.shell === 'top-console' || optStyle.shell === 'audit-masthead' || optStyle.shell === 'top-executive') &&
        asideMeta && (
          <div
            className={optStyle.sidebarClass}
            style={{ backgroundColor: 'var(--theme-panel)', borderColor }}
          >
            {asideMeta}
          </div>
        )}

      {renderBody()}
    </div>
  );
};
