import React, { useEffect, useRef, useState } from 'react';
import { Check, Copy, Crosshair, Loader2, RotateCcw, X } from 'lucide-react';
import { DEFAULT_APP_SETTINGS } from '../constants/themes';
import { ScannedSerEvent, SerFormData, SigPosition, UnitSpec, WerDayRow } from '../types/wesm';
import { addDaysIso, formatMmDdYyyy, parseLocalIsoDate, toIsoDate } from '../utils/dateHelpers';
import {
  buildSerWorkbooksFromTemplate,
  buildWerFromTemplate,
  prepareSerExcelForPdf,
  prepareWerExcelForPdf,
} from '../utils/ooxmlFiller';
import { makeTransparentSignature } from '../utils/wesmGenerators';
import { renderOoxmlAllSheetPreviews, type SheetPagePreview } from '../utils/ooxmlSheetPreview';

export interface SerPreviewContext {
  unitSelection: 'unit1' | 'unit2' | 'both';
  unit: UnitSpec;
  units?: UnitSpec[];
  eventType: string;
  causeCode: string;
  sDateStr: string;
  sTimeStr: string;
  eDateStr: string;
  eTimeStr: string;
  summary: string;
}

export interface WerPreviewContext {
  rows: WerDayRow[];
  unitKey?: 'Unit 1' | 'Unit 2';
  unitEvents?: ScannedSerEvent[];
  unit1Events?: ScannedSerEvent[];
  unit2Events?: ScannedSerEvent[];
}

interface PreviewDocumentPages {
  key: 'left' | 'right';
  label: string;
  subtitle: string;
  pages: SheetPagePreview[];
}

interface SignaturePositionModalProps {
  isOpen: boolean;
  mode: 'ser' | 'wer';
  sigDataUrl: string;
  initialPos: SigPosition;
  initialPos2?: SigPosition;
  serPreview?: SerPreviewContext;
  werPreview?: WerPreviewContext;
  onConfirm: (pos1: SigPosition, pos2?: SigPosition) => void;
  onClose: () => void;
}

function parseMmDdYyyyAndTime(dateStr: string, timeStr: string): Date {
  const dm = dateStr.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
  const tm = timeStr.trim().match(/^(\d{1,2}):(\d{2})$/);
  const now = new Date();
  const dt = dm
    ? new Date(parseInt(dm[3], 10), parseInt(dm[1], 10) - 1, parseInt(dm[2], 10))
    : new Date(now.getFullYear(), now.getMonth(), now.getDate());
  if (tm) {
    dt.setHours(parseInt(tm[1], 10), parseInt(tm[2], 10), 0, 0);
  }
  return dt;
}

function buildFallbackWerRows(): WerDayRow[] {
  const baseIso = toIsoDate(new Date());
  return Array.from({ length: 7 }).map((_, i) => {
    const iso = addDaysIso(baseIso, i);
    return {
      isoDate: iso,
      dateStr: formatMmDdYyyy(parseLocalIsoDate(iso)),
      dayLabel: `Day ${i + 1}`,
      unit1Mwh: '0',
      unit2Mwh: '0',
    };
  });
}

export const SignaturePositionModal: React.FC<SignaturePositionModalProps> = ({
  isOpen,
  mode,
  sigDataUrl,
  initialPos,
  initialPos2,
  serPreview,
  werPreview,
  onConfirm,
  onClose,
}) => {
  const isTwoFileMode =
    mode === 'wer' || (mode === 'ser' && serPreview?.unitSelection === 'both');

  const [pos1, setPos1] = useState<SigPosition>(initialPos);
  const [pos2, setPos2] = useState<SigPosition>(initialPos2 ?? initialPos);
  const [activePane, setActivePane] = useState<'left' | 'right'>('left');
  const [zoom, setZoom] = useState<number>(isTwoFileMode ? 76 : 92);
  const [cleanSigUrl, setCleanSigUrl] = useState<string>(sigDataUrl);
  const [loadingPreview, setLoadingPreview] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string>('');
  const [docStreams, setDocStreams] = useState<PreviewDocumentPages[]>([]);

  const viewportRef = useRef<HTMLDivElement>(null);
  const pageRowRefs = useRef<(HTMLDivElement | null)[]>([]);

  const [draggingPane, setDraggingPane] = useState<'left' | 'right' | null>(null);
  const [isPanning, setIsPanning] = useState<boolean>(false);

  const dragRef = useRef<{
    pane: 'left' | 'right' | null;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    pane: null,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  const panRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origScrollLeft: number;
    origScrollTop: number;
    moved: boolean;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    origScrollLeft: 0,
    origScrollTop: 0,
    moved: false,
  });
  const justPannedRef = useRef<boolean>(false);

  useEffect(() => {
    setPos1(initialPos);
    setPos2(initialPos2 ?? initialPos);
    setActivePane('left');
    setZoom(isTwoFileMode ? 76 : 92);
  }, [initialPos, initialPos2, isOpen, isTwoFileMode]);

  useEffect(() => {
    let active = true;
    if (sigDataUrl) {
      makeTransparentSignature(sigDataUrl).then((url) => {
        if (active) setCleanSigUrl(url);
      });
    } else {
      setCleanSigUrl('');
    }
    return () => {
      active = false;
    };
  }, [sigDataUrl]);

  const serPreviewKey = JSON.stringify(serPreview ?? null);
  const werPreviewKey = JSON.stringify(werPreview ?? null);

  // Render exact workbook PDFs (or OOXML canvas fallback) for all preview files
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingPreview(true);
    setPreviewError('');

    (async () => {
      try {
        if (mode === 'ser') {
          const startDt = parseMmDdYyyyAndTime(
            serPreview?.sDateStr ?? formatMmDdYyyy(new Date()),
            serPreview?.sTimeStr ?? '00:00'
          );
          const endDt = parseMmDdYyyyAndTime(
            serPreview?.eDateStr ?? formatMmDdYyyy(new Date()),
            serPreview?.eTimeStr ?? '00:00'
          );

          const targetUnits: UnitSpec[] =
            serPreview?.units && serPreview.units.length > 0
              ? serPreview.units
              : [
                  serPreview?.unit ?? {
                    uNum: '1',
                    cap: '30',
                    fac: 'UNIT 1',
                    tot: '30MW',
                    uLbl: 'Unit 1',
                  },
                ];

          const built = await Promise.all(
            targetUnits.map(async (unit, idx) => {
              const formData: SerFormData = {
                unitSelection: unit.uNum === '2' ? 'unit2' : 'unit1',
                causeCode: serPreview?.causeCode || '0',
                eventType: serPreview?.eventType || 'Planned Outage (GOMP)',
                startDate: toIsoDate(startDt),
                startHour: startDt.getHours(),
                startMinute: startDt.getMinutes(),
                endDate: toIsoDate(endDt),
                endHour: endDt.getHours(),
                endMinute: endDt.getMinutes(),
                summary: serPreview?.summary || '',
                sigDataUrl: '',
                sigFileName: '',
                sigPos: initialPos,
              };
              const { annexBytes } = await buildSerWorkbooksFromTemplate({
                unit,
                data: formData,
                startDt,
                endDt,
              });
              const pdfReady = await prepareSerExcelForPdf({ annexBytes });
              const pages = await renderOoxmlAllSheetPreviews({
                xlsxBytes: pdfReady,
                mode: 'ser',
              });
              return {
                key: idx === 0 ? ('left' as const) : ('right' as const),
                label: `File ${idx + 1} · ${unit.uLbl} (${unit.tot})`,
                subtitle: `Annex C-2 SER_${unit.uLbl}.pdf`,
                pages,
              };
            })
          );

          if (!cancelled) setDocStreams(built);
        } else {
          const rows = werPreview?.rows?.length ? werPreview.rows : buildFallbackWerRows();
          const u1Events = werPreview?.unit1Events ?? werPreview?.unitEvents ?? [];
          const u2Events = werPreview?.unit2Events ?? [];

          const unitConfigs: {
            pane: 'left' | 'right';
            unitKey: 'Unit 1' | 'Unit 2';
            unitLabel: string;
            label: string;
            subtitle: string;
            events: ScannedSerEvent[];
          }[] = [
            {
              pane: 'left',
              unitKey: 'Unit 1',
              unitLabel: '1(30MW)',
              label: 'File 1 · Unit01 (30MW)',
              subtitle: `Unit 1 · ${u1Events.length} outage event(s)`,
              events: u1Events,
            },
            {
              pane: 'right',
              unitKey: 'Unit 2',
              unitLabel: '2(16MW)',
              label: 'File 2 · Unit02 (16MW)',
              subtitle: `Unit 2 · ${u2Events.length} outage event(s)`,
              events: u2Events,
            },
          ];

          const built = await Promise.all(
            unitConfigs.map(async (cfg) => {
              const werBytes = await buildWerFromTemplate({
                unitLabel: cfg.unitLabel,
                unitEvents: cfg.events,
                rows,
                unitKey: cfg.unitKey,
              });
              const pdfReady = await prepareWerExcelForPdf({
                werBytes,
                unitEventsCount: cfg.events.length,
                genRowCount: Math.min(rows.length, 7),
              });
              const pages = await renderOoxmlAllSheetPreviews({
                xlsxBytes: pdfReady,
                mode: 'wer',
              });
              return {
                key: cfg.pane,
                label: cfg.label,
                subtitle: cfg.subtitle,
                pages,
              };
            })
          );

          if (!cancelled) setDocStreams(built);
        }
      } catch (err) {
        if (!cancelled) {
          setPreviewError(
            err instanceof Error ? err.message : 'Unable to render Excel sheet preview.'
          );
        }
      } finally {
        if (!cancelled) setLoadingPreview(false);
      }
    })();

    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, mode, serPreviewKey, werPreviewKey]);

  const leftStream = docStreams[0] ?? null;
  const rightStream = docStreams[1] ?? null;
  const maxPages = Math.max(
    leftStream?.pages.length ?? 0,
    rightStream?.pages.length ?? 0
  );

  const sigRowIndex = Math.max(
    0,
    leftStream?.pages.findIndex((p) => p.isSignatureTarget) ?? 0
  );
  const leftSigPage = leftStream?.pages[sigRowIndex] ?? null;
  const rightSigPage = rightStream?.pages[sigRowIndex] ?? null;

  const centerViewportOnSignature = (
    targetAnchorY: number,
    currentRelY: number,
    currentPtH: number,
    currentZoom: number
  ) => {
    const el = viewportRef.current;
    const rowEl = pageRowRefs.current[sigRowIndex];
    if (!el) return;
    const zScale = currentZoom / 100;
    const rowOffsetTop = rowEl ? rowEl.offsetTop : 0;
    const sigCenterY = rowOffsetTop + (targetAnchorY + currentRelY + currentPtH / 2) * zScale;
    el.scrollTop = Math.max(0, sigCenterY - el.clientHeight * 0.52);
  };

  const scrollToPageRow = (idx: number) => {
    const el = viewportRef.current;
    const rowEl = pageRowRefs.current[idx];
    if (!el || !rowEl) return;
    el.scrollTo({ top: Math.max(0, rowEl.offsetTop - 16), behavior: 'smooth' });
  };

  useEffect(() => {
    if (!isOpen || docStreams.length === 0 || !leftSigPage) return;
    const id = window.requestAnimationFrame(() => {
      centerViewportOnSignature(leftSigPage.anchorYPt, pos1.relY, pos1.ptH, zoom);
    });
    return () => window.cancelAnimationFrame(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, docStreams]);

  const scale = zoom / 100;

  useEffect(() => {
    if (!draggingPane) return;

    const targetPage = draggingPane === 'right' ? (rightSigPage ?? leftSigPage) : leftSigPage;
    const pW = targetPage?.pageWidthPt ?? 595.304;
    const pH = targetPage?.pageHeightPt ?? 841.89;
    const aX = targetPage?.anchorXPt ?? (mode === 'ser' ? 63.6 : 50.4);
    const aY = targetPage?.anchorYPt ?? (mode === 'ser' ? 708.5 : 337.5);
    const updater = draggingPane === 'right' ? setPos2 : setPos1;

    const onWindowMouseMove = (e: MouseEvent) => {
      if (!dragRef.current.pane) return;
      const dx = (e.clientX - dragRef.current.startX) / scale;
      const dy = (e.clientY - dragRef.current.startY) / scale;

      updater((prev) => {
        const keepVisiblePt = 16;
        const minRelX = -aX - prev.ptW + keepVisiblePt;
        const maxRelX = pW - aX - keepVisiblePt;
        const minRelY = -aY - prev.ptH + keepVisiblePt;
        const maxRelY = pH - aY - keepVisiblePt;
        return {
          ...prev,
          relX:
            Math.round(
              Math.max(minRelX, Math.min(maxRelX, dragRef.current.origX + dx)) * 10
            ) / 10,
          relY:
            Math.round(
              Math.max(minRelY, Math.min(maxRelY, dragRef.current.origY + dy)) * 10
            ) / 10,
        };
      });
    };

    const onWindowMouseUp = () => {
      dragRef.current.pane = null;
      setDraggingPane(null);
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, [draggingPane, scale, leftSigPage, rightSigPage, mode]);

  useEffect(() => {
    if (!isPanning) return;

    const onWindowMouseMove = (e: MouseEvent) => {
      if (!panRef.current.active) return;
      const el = viewportRef.current;
      if (!el) return;
      const dx = e.clientX - panRef.current.startX;
      const dy = e.clientY - panRef.current.startY;
      if (Math.abs(dx) >= 4 || Math.abs(dy) >= 4) {
        panRef.current.moved = true;
      }
      el.scrollLeft = panRef.current.origScrollLeft - dx;
      el.scrollTop = panRef.current.origScrollTop - dy;
    };

    const onWindowMouseUp = () => {
      justPannedRef.current = panRef.current.moved;
      panRef.current.active = false;
      setIsPanning(false);
    };

    window.addEventListener('mousemove', onWindowMouseMove);
    window.addEventListener('mouseup', onWindowMouseUp);
    return () => {
      window.removeEventListener('mousemove', onWindowMouseMove);
      window.removeEventListener('mouseup', onWindowMouseUp);
    };
  }, [isPanning]);

  if (!isOpen) return null;

  const activePos = activePane === 'right' && docStreams.length > 1 ? pos2 : pos1;
  const setActivePos = activePane === 'right' && docStreams.length > 1 ? setPos2 : setPos1;

  const handleViewportMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.button !== 1) return;
    const el = viewportRef.current;
    if (!el) return;
    if (e.button === 1) e.preventDefault();
    justPannedRef.current = false;
    panRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origScrollLeft: el.scrollLeft,
      origScrollTop: el.scrollTop,
      moved: false,
    };
    setIsPanning(true);
  };

  const startDrag = (pane: 'left' | 'right', e: React.MouseEvent) => {
    e.preventDefault();
    e.stopPropagation();
    const current = pane === 'right' ? pos2 : pos1;
    setActivePane(pane);
    dragRef.current = {
      pane,
      startX: e.clientX,
      startY: e.clientY,
      origX: current.relX,
      origY: current.relY,
    };
    setDraggingPane(pane);
  };

  const handleSizeChange = (newW: number) => {
    setActivePos((prev) => {
      const aspect = prev.ptW > 0 ? prev.ptH / prev.ptW : 0.34;
      return {
        ...prev,
        ptW: newW,
        ptH: Math.round(newW * aspect * 10) / 10,
      };
    });
  };

  const handleResetCenter = () => {
    const centered =
      mode === 'ser'
        ? { ...DEFAULT_APP_SETTINGS.serSigPos }
        : { ...DEFAULT_APP_SETTINGS.werSigPos };
    setActivePos(centered);
    const sigPg = activePane === 'right' ? (rightSigPage ?? leftSigPage) : leftSigPage;
    if (sigPg) {
      centerViewportOnSignature(sigPg.anchorYPt, centered.relY, centered.ptH, zoom);
    }
  };

  const handleCopyLeftToRight = () => {
    setPos2({ ...pos1 });
    setActivePane('right');
  };

  const renderPageCard = (
    stream: PreviewDocumentPages,
    pg: SheetPagePreview,
    sigPos: SigPosition
  ) => {
    const isPaneActive = activePane === stream.key;
    return (
      <div key={`${stream.key}_${pg.pageNumber}`} className="flex flex-col items-center gap-2 shrink-0">
        <div className="flex flex-wrap items-center justify-center gap-2 text-[11px] font-semibold text-slate-300">
          <span className="font-bold text-slate-100">{stream.label}</span>
          <span className="text-slate-400">·</span>
          <span>{stream.subtitle}</span>
          {pg.isSignatureTarget && (
            <span className="rounded-md bg-sky-500/20 px-1.5 py-0.5 text-[10px] font-bold text-sky-300">
              Signature Sheet
            </span>
          )}
        </div>

        <div
          onClick={() => {
            if (justPannedRef.current) {
              justPannedRef.current = false;
              return;
            }
            if (pg.isSignatureTarget) setActivePane(stream.key);
          }}
          className={`relative shrink-0 overflow-visible select-none bg-white shadow-2xl transition-shadow ${
            pg.isSignatureTarget && docStreams.length > 1 && isPaneActive
              ? 'ring-2 ring-sky-400/80'
              : ''
          }`}
          style={{
            width: `${pg.pageWidthPt * scale}px`,
            height: `${pg.pageHeightPt * scale}px`,
          }}
        >
          <img
            src={pg.imageDataUrl}
            alt={`${stream.label} ${pg.sheetName}`}
            draggable={false}
            className="pointer-events-none block h-full w-full"
          />

          {pg.isSignatureTarget && cleanSigUrl && (
            <div
              onMouseDown={(e) => startDrag(stream.key, e)}
              title={`Drag ${stream.label} signature (even past page borders)`}
              className={`group absolute cursor-move border border-dashed transition-colors ${
                isPaneActive
                  ? 'border-sky-500 bg-sky-500/10'
                  : 'border-amber-400/80 bg-amber-400/5 hover:border-sky-400'
              }`}
              style={{
                left: `${(pg.anchorXPt + sigPos.relX) * scale}px`,
                top: `${(pg.anchorYPt + sigPos.relY) * scale}px`,
                width: `${sigPos.ptW * scale}px`,
                height: `${sigPos.ptH * scale}px`,
              }}
            >
              {docStreams.length > 1 && (
                <span
                  className={`pointer-events-none absolute -top-4 left-0 rounded px-1 py-0 text-[9px] font-bold whitespace-nowrap shadow ${
                    isPaneActive ? 'bg-sky-500 text-white' : 'bg-slate-800/90 text-slate-200'
                  }`}
                >
                  {stream.key === 'left' ? 'Unit 1' : 'Unit 2'}
                </span>
              )}
              <img
                src={cleanSigUrl}
                alt={`e-Signature ${stream.label}`}
                draggable={false}
                className="h-full w-full object-contain pointer-events-none"
              />
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-3 backdrop-blur-xs animate-fade-in">
      <div
        className={`flex h-[90vh] flex-col overflow-hidden rounded-3xl border shadow-2xl animate-fade-in ${
          isTwoFileMode ? 'w-[1220px] max-w-[97vw]' : 'w-[820px] max-w-[96vw]'
        }`}
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-6 py-3.5"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div>
            <h3 className="font-display text-base font-bold">
              {docStreams.length > 1
                ? `Side-by-Side 2-File Sheet Preview & Signature Positioner (${
                    mode === 'ser' ? 'Annex C-2 Unit 1 & Unit 2' : 'WER Unit01 & Unit02 · All 4 Sheets'
                  })`
                : `Template Sheet Preview & Signature Positioner (${
                    mode === 'ser' ? 'Annex C-2 SER' : 'WER All 4 Worksheets'
                  })`}
            </h3>
            <p className="text-xs" style={{ color: 'var(--theme-sub)' }}>
              Live worksheet preview (PDF is only generated when you click Generate) — drag signatures anywhere, or drag the sheet to pan when zoomed.
            </p>
          </div>
          <div className="flex items-center gap-2">
            {mode === 'wer' && leftStream && leftStream.pages.length > 1 && (
              <div
                className="hidden sm:flex items-center gap-1 rounded-xl border p-1"
                style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-input)' }}
              >
                {leftStream.pages.map((pg, idx) => (
                  <button
                    key={pg.sheetName}
                    type="button"
                    onClick={() => scrollToPageRow(idx)}
                    className="rounded-lg px-2 py-1 text-[11px] font-bold transition-colors hover:bg-white/10"
                    style={
                      pg.isSignatureTarget
                        ? { backgroundColor: 'var(--theme-acc1)', color: '#ffffff' }
                        : { color: 'var(--theme-sub)' }
                    }
                    title={pg.sheetName}
                  >
                    P{pg.pageNumber}
                    {pg.isSignatureTarget ? ' · Sig' : ''}
                  </button>
                ))}
              </div>
            )}
            <button
              type="button"
              onClick={onClose}
              className="rounded-2xl p-2 transition-all hover:bg-white/10 hover:scale-105 active:scale-95"
              aria-label="Close positioner"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
        </div>

        {/* Scrollable & Pannable 1:1 Multi-Page Side-by-Side Canvas */}
        <div
          ref={viewportRef}
          onMouseDown={handleViewportMouseDown}
          className={`preview-scrollbars relative flex-1 overflow-x-auto overflow-y-auto bg-slate-900/90 ${
            isPanning ? 'cursor-grabbing select-none' : 'cursor-grab'
          }`}
        >
          <div className="mx-auto flex min-h-full w-max min-w-full flex-col items-center gap-8 px-12 py-8">
            {loadingPreview ? (
              <div className="flex h-full min-h-[380px] flex-col items-center justify-center gap-3 text-slate-300">
                <Loader2 className="h-8 w-8 animate-spin text-sky-400" />
                <span className="text-xs font-semibold">
                  Rendering worksheet previews for {isTwoFileMode ? 'both Unit 1 & Unit 2' : 'sheet'}...
                </span>
              </div>
            ) : previewError ? (
              <div className="m-auto max-w-md rounded-2xl border border-red-500/40 bg-red-500/10 px-5 py-4 text-center text-xs font-semibold text-red-300">
                {previewError}
              </div>
            ) : (
              Array.from({ length: maxPages }).map((_, rowIdx) => {
                const pLeft = leftStream?.pages[rowIdx];
                const pRight = rightStream?.pages[rowIdx];
                const titleName = pLeft?.sheetName ?? pRight?.sheetName ?? `Page ${rowIdx + 1}`;
                return (
                  <div
                    key={`row_${rowIdx}`}
                    ref={(el) => {
                      pageRowRefs.current[rowIdx] = el;
                    }}
                    className="flex flex-col items-center gap-3 shrink-0"
                  >
                    <div className="rounded-full border border-slate-700 bg-slate-800/90 px-3 py-1 text-[11px] font-bold text-slate-200">
                      Page {rowIdx + 1} of {maxPages} — {titleName}
                    </div>
                    <div className="flex flex-row items-start justify-center gap-8">
                      {leftStream && pLeft && renderPageCard(leftStream, pLeft, pos1)}
                      {rightStream && pRight && renderPageCard(rightStream, pRight, pos2)}
                    </div>
                  </div>
                );
              })
            )}
          </div>
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-3 border-t px-6 py-3.5"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div className="flex flex-wrap items-center gap-4">
            {docStreams.length > 1 && (
              <div
                className="flex items-center gap-1 rounded-xl border p-1"
                style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-input)' }}
              >
                <button
                  type="button"
                  onClick={() => setActivePane('left')}
                  className="rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors"
                  style={
                    activePane === 'left'
                      ? { backgroundColor: 'var(--theme-acc1)', color: '#ffffff' }
                      : { color: 'var(--theme-sub)' }
                  }
                >
                  Unit 1
                </button>
                <button
                  type="button"
                  onClick={() => setActivePane('right')}
                  className="rounded-lg px-2.5 py-1 text-[11px] font-bold transition-colors"
                  style={
                    activePane === 'right'
                      ? { backgroundColor: 'var(--theme-acc1)', color: '#ffffff' }
                      : { color: 'var(--theme-sub)' }
                  }
                >
                  Unit 2
                </button>
                <button
                  type="button"
                  onClick={handleCopyLeftToRight}
                  title="Copy Unit 1 signature position & size to Unit 2"
                  className="ml-0.5 inline-flex items-center gap-1 rounded-lg px-2 py-1 text-[11px] font-semibold hover:bg-white/10"
                  style={{ color: 'var(--theme-glow)' }}
                >
                  <Copy className="h-3 w-3" />
                  U1→U2
                </button>
              </div>
            )}

            <label className="flex items-center gap-2 text-xs font-semibold">
              <span style={{ color: 'var(--theme-sub)' }}>
                Size ({Math.round(activePos.ptW)}pt)
              </span>
              <input
                type="range"
                min={40}
                max={240}
                value={Math.round(activePos.ptW)}
                onChange={(e) => handleSizeChange(Number(e.target.value))}
                className="w-24 accent-sky-500 cursor-pointer"
              />
            </label>

            <label className="flex items-center gap-2 text-xs font-semibold">
              <span style={{ color: 'var(--theme-sub)' }}>Zoom ({zoom}%)</span>
              <input
                type="range"
                min={50}
                max={180}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-24 accent-sky-500 cursor-pointer"
              />
            </label>

            <span className="font-mono-tabular text-xs font-bold" style={{ color: 'var(--theme-glow)' }}>
              {docStreams.length > 1 ? (activePane === 'left' ? 'U1 ' : 'U2 ') : ''}
              X: {activePos.relX}pt · Y: {activePos.relY}pt
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetCenter}
              className="btn-3d inline-flex items-center gap-1.5 border px-3.5 py-2 text-xs font-bold"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <Crosshair className="h-3.5 w-3.5" />
              Center
            </button>
            <button
              type="button"
              onClick={onClose}
              className="btn-3d inline-flex items-center gap-1.5 border px-3.5 py-2 text-xs font-bold"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirm(pos1, docStreams.length > 1 ? pos2 : undefined);
                onClose();
              }}
              className="btn-3d inline-flex items-center gap-1.5 px-4 py-2 text-xs font-bold text-white"
              style={{ backgroundColor: 'var(--theme-acc2)' }}
            >
              <Check className="h-3.5 w-3.5" />
              Confirm {docStreams.length > 1 ? 'Positions' : 'Position'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
