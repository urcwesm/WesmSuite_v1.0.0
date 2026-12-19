import React, { useEffect, useRef, useState } from 'react';
import { Check, Crosshair, Loader2, RotateCcw, X } from 'lucide-react';
import { DEFAULT_APP_SETTINGS } from '../constants/themes';
import { SerFormData, SigPosition, UnitSpec, WerDayRow } from '../types/wesm';
import { addDaysIso, formatMmDdYyyy, parseLocalIsoDate, toIsoDate } from '../utils/dateHelpers';
import {
  buildSerWorkbooksFromTemplate,
  buildWerFromTemplate,
  prepareSerExcelForPdf,
  prepareWerExcelForPdf,
} from '../utils/ooxmlFiller';
import {
  ExcelPreviewResponse,
  makeTransparentSignature,
} from '../utils/wesmGenerators';
import { renderOoxmlSheetPreview } from '../utils/ooxmlSheetPreview';

export interface SerPreviewContext {
  unit: UnitSpec;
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
  unitKey: 'Unit 1' | 'Unit 2';
}

interface SignaturePositionModalProps {
  isOpen: boolean;
  mode: 'ser' | 'wer';
  sigDataUrl: string;
  initialPos: SigPosition;
  serPreview?: SerPreviewContext;
  werPreview?: WerPreviewContext;
  onConfirm: (pos: SigPosition) => void;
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
  serPreview,
  werPreview,
  onConfirm,
  onClose,
}) => {
  const [pos, setPos] = useState<SigPosition>(initialPos);
  const [zoom, setZoom] = useState<number>(92);
  const [cleanSigUrl, setCleanSigUrl] = useState<string>(sigDataUrl);
  const [loadingPreview, setLoadingPreview] = useState<boolean>(false);
  const [previewError, setPreviewError] = useState<string>('');
  const [sheetPreview, setSheetPreview] = useState<ExcelPreviewResponse | null>(null);
  const viewportRef = useRef<HTMLDivElement>(null);

  const dragRef = useRef<{
    active: boolean;
    startX: number;
    startY: number;
    origX: number;
    origY: number;
  }>({
    active: false,
    startX: 0,
    startY: 0,
    origX: 0,
    origY: 0,
  });

  useEffect(() => {
    setPos(initialPos);
  }, [initialPos, isOpen]);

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

  // Render real LibreOffice Excel sheet PNG matching the exported PDF layout 1:1
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    setLoadingPreview(true);
    setPreviewError('');

    (async () => {
      try {
        if (mode === 'ser') {
          const unit: UnitSpec = serPreview?.unit ?? {
            uNum: '1',
            cap: '30',
            fac: 'UNIT 1',
            tot: '30MW',
            uLbl: 'Unit 1',
          };
          const startDt = parseMmDdYyyyAndTime(
            serPreview?.sDateStr ?? formatMmDdYyyy(new Date()),
            serPreview?.sTimeStr ?? '00:00'
          );
          const endDt = parseMmDdYyyyAndTime(
            serPreview?.eDateStr ?? formatMmDdYyyy(new Date()),
            serPreview?.eTimeStr ?? '00:00'
          );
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
          const rendered = await renderOoxmlSheetPreview({
            xlsxBytes: pdfReady,
            mode: 'ser',
          });
          if (!cancelled) setSheetPreview(rendered);
        } else {
          const rows = werPreview?.rows?.length ? werPreview.rows : buildFallbackWerRows();
          const unitKey = werPreview?.unitKey ?? 'Unit 1';
          const werBytes = await buildWerFromTemplate({
            unitLabel: unitKey === 'Unit 2' ? '2(16MW)' : '1(30MW)',
            unitEvents: [],
            rows,
            unitKey,
          });
          const pdfReady = await prepareWerExcelForPdf({
            werBytes,
            unitEventsCount: 0,
            genRowCount: Math.min(rows.length, 7),
          });
          const rendered = await renderOoxmlSheetPreview({
            xlsxBytes: pdfReady,
            mode: 'wer',
          });
          if (!cancelled) setSheetPreview(rendered);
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

  const pageWidthPt = sheetPreview?.pageWidthPt ?? 595.304;
  const pageHeightPt = sheetPreview?.pageHeightPt ?? 841.89;
  const anchorXPt = sheetPreview?.anchorXPt ?? (mode === 'ser' ? 63.6 : 50.4);
  const anchorYPt = sheetPreview?.anchorYPt ?? (mode === 'ser' ? 708.5 : 337.5);

  const centerViewportOnSignature = (targetAnchorY: number, currentRelY: number, currentZoom: number) => {
    const el = viewportRef.current;
    if (!el) return;
    const zScale = currentZoom / 100;
    const sigCenterY = (targetAnchorY + currentRelY + pos.ptH / 2) * zScale;
    el.scrollTop = Math.max(0, sigCenterY - el.clientHeight * 0.52);
  };

  // Auto-center scroll on signature anchor when preview finishes loading
  useEffect(() => {
    if (!isOpen || !sheetPreview) return;
    centerViewportOnSignature(sheetPreview.anchorYPt, pos.relY, zoom);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, sheetPreview]);

  if (!isOpen) return null;

  const scale = zoom / 100;

  const handleMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    dragRef.current = {
      active: true,
      startX: e.clientX,
      startY: e.clientY,
      origX: pos.relX,
      origY: pos.relY,
    };
  };

  const handleMouseMove = (e: React.MouseEvent) => {
    if (!dragRef.current.active) return;
    const dx = (e.clientX - dragRef.current.startX) / scale;
    const dy = (e.clientY - dragRef.current.startY) / scale;
    const maxRelX = Math.max(0, pageWidthPt - anchorXPt - Math.max(20, pos.ptW));
    const minRelY = Math.max(-220, -anchorYPt + 10);
    const maxRelY = Math.max(0, pageHeightPt - anchorYPt - Math.max(15, pos.ptH));

    setPos((prev) => ({
      ...prev,
      relX: Math.round(Math.max(0, Math.min(maxRelX, dragRef.current.origX + dx)) * 10) / 10,
      relY: Math.round(Math.max(minRelY, Math.min(maxRelY, dragRef.current.origY + dy)) * 10) / 10,
    }));
  };

  const handleMouseUp = () => {
    dragRef.current.active = false;
  };

  const handleSizeChange = (newW: number) => {
    const aspect = pos.ptW > 0 ? pos.ptH / pos.ptW : 0.34;
    setPos((prev) => ({
      ...prev,
      ptW: newW,
      ptH: Math.round(newW * aspect * 10) / 10,
    }));
  };

  const handleResetCenter = () => {
    const centered =
      mode === 'ser'
        ? { ...DEFAULT_APP_SETTINGS.serSigPos }
        : { ...DEFAULT_APP_SETTINGS.werSigPos };
    setPos(centered);
    centerViewportOnSignature(anchorYPt, centered.relY, zoom);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs animate-fade-in"
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
    >
      <div
        className="flex h-[88vh] w-[820px] max-w-[96vw] flex-col overflow-hidden rounded-3xl border shadow-2xl animate-fade-in"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        <div
          className="flex items-center justify-between border-b px-6 py-4"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div>
            <h3 className="font-display text-base font-bold">
              Template Sheet & Signature Positioner ({mode === 'ser' ? 'Annex C-2 SER' : 'WER Page 4'})
            </h3>
            <p className="text-xs" style={{ color: 'var(--theme-sub)' }}>
              Live Excel Print Preview — drag the signature directly on the rendered template sheet.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-2xl p-2 transition-all hover:bg-white/10 hover:scale-105 active:scale-95"
            aria-label="Close positioner"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Scrollable 1:1 Excel-Exported Sheet Canvas */}
        <div
          ref={viewportRef}
          className="flex-1 overflow-auto bg-slate-900/85 p-6 flex justify-center items-start"
        >
          {loadingPreview ? (
            <div className="flex h-full min-h-[380px] flex-col items-center justify-center gap-3 text-slate-300">
              <Loader2 className="h-8 w-8 animate-spin text-sky-400" />
              <span className="text-xs font-semibold">Rendering live Excel sheet preview...</span>
            </div>
          ) : previewError ? (
            <div className="m-auto max-w-md rounded-2xl border border-red-500/40 bg-red-500/10 px-5 py-4 text-center text-xs font-semibold text-red-300">
              {previewError}
            </div>
          ) : (
            <div
              className="relative shrink-0 select-none bg-white shadow-2xl"
              style={{
                width: `${pageWidthPt * scale}px`,
                height: `${pageHeightPt * scale}px`,
              }}
            >
              {sheetPreview?.imageDataUrl && (
                <img
                  src={sheetPreview.imageDataUrl}
                  alt="Excel sheet print preview"
                  draggable={false}
                  className="pointer-events-none block h-full w-full"
                />
              )}

              {/* Draggable Transparent Signature Overlay */}
              {cleanSigUrl && (
                <div
                  onMouseDown={handleMouseDown}
                  title="Drag signature to reposition"
                  className="absolute cursor-move border border-dashed border-sky-500/80 bg-sky-500/5 hover:border-sky-600"
                  style={{
                    left: `${(anchorXPt + pos.relX) * scale}px`,
                    top: `${(anchorYPt + pos.relY) * scale}px`,
                    width: `${pos.ptW * scale}px`,
                    height: `${pos.ptH * scale}px`,
                  }}
                >
                  <img
                    src={cleanSigUrl}
                    alt="Uploaded e-Signature"
                    draggable={false}
                    className="h-full w-full object-contain pointer-events-none"
                  />
                </div>
              )}
            </div>
          )}
        </div>

        <div
          className="flex flex-wrap items-center justify-between gap-4 border-t px-6 py-4"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div className="flex flex-wrap items-center gap-5">
            <label className="flex items-center gap-2 text-xs font-semibold">
              <span style={{ color: 'var(--theme-sub)' }}>Sig Size ({Math.round(pos.ptW)}pt)</span>
              <input
                type="range"
                min={40}
                max={240}
                value={Math.round(pos.ptW)}
                onChange={(e) => handleSizeChange(Number(e.target.value))}
                className="w-28 accent-sky-500 cursor-pointer"
              />
            </label>

            <label className="flex items-center gap-2 text-xs font-semibold">
              <span style={{ color: 'var(--theme-sub)' }}>Zoom ({zoom}%)</span>
              <input
                type="range"
                min={50}
                max={150}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
                className="w-28 accent-sky-500 cursor-pointer"
              />
            </label>

            <span className="font-mono-tabular text-xs font-bold" style={{ color: 'var(--theme-glow)' }}>
              X: {pos.relX}pt · Y: {pos.relY}pt
            </span>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleResetCenter}
              className="btn-3d inline-flex items-center gap-1.5 border px-4 py-2.5 text-xs font-bold"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <Crosshair className="h-3.5 w-3.5" />
              Center
            </button>
            <button
              type="button"
              onClick={onClose}
              className="btn-3d inline-flex items-center gap-1.5 border px-4 py-2.5 text-xs font-bold"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              <RotateCcw className="h-3.5 w-3.5" />
              Cancel
            </button>
            <button
              type="button"
              onClick={() => {
                onConfirm(pos);
                onClose();
              }}
              className="btn-3d inline-flex items-center gap-1.5 px-5 py-2.5 text-xs font-bold text-white"
              style={{ backgroundColor: 'var(--theme-acc2)' }}
            >
              <Check className="h-3.5 w-3.5" />
              Confirm Position
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
