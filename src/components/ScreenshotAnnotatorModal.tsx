import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Circle,
  Hash,
  Minus,
  MousePointer2,
  MoveRight,
  Pencil,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
  X,
} from 'lucide-react';

type ToolKind = 'select' | 'rect' | 'ellipse' | 'line' | 'arrow' | 'text' | 'badge' | 'pen';

type HandleKind = 'nw' | 'ne' | 'sw' | 'se' | 'p1' | 'p2';

interface Point {
  x: number;
  y: number;
}

interface AnnotationBase {
  id: string;
  color: string;
  strokeWidth: number;
}

interface RectAnnotation extends AnnotationBase {
  type: 'rect' | 'ellipse';
  x: number;
  y: number;
  w: number;
  h: number;
  filled: boolean;
}

interface LineAnnotation extends AnnotationBase {
  type: 'line' | 'arrow';
  x1: number;
  y1: number;
  x2: number;
  y2: number;
}

interface TextAnnotation extends AnnotationBase {
  type: 'text';
  x: number;
  y: number;
  text: string;
  fontSize: number;
  bgBacking: boolean;
}

interface BadgeAnnotation extends AnnotationBase {
  type: 'badge';
  x: number;
  y: number;
  label: string;
  radius: number;
}

interface PenAnnotation extends AnnotationBase {
  type: 'pen';
  points: Point[];
}

export type Annotation =
  | RectAnnotation
  | LineAnnotation
  | TextAnnotation
  | BadgeAnnotation
  | PenAnnotation;

const COLORS = [
  { hex: '#F43F5E', name: 'Red' },
  { hex: '#F59E0B', name: 'Amber' },
  { hex: '#10B981', name: 'Emerald' },
  { hex: '#38BDF8', name: 'Sky' },
  { hex: '#FFFFFF', name: 'White' },
  { hex: '#0F172A', name: 'Dark' },
];

const SIZE_PRESETS = [
  { id: 'S', label: 'S', stroke: 3, font: 20, badge: 16 },
  { id: 'M', label: 'M', stroke: 5, font: 28, badge: 22 },
  { id: 'L', label: 'L', stroke: 8, font: 38, badge: 28 },
] as const;

type SizeId = (typeof SIZE_PRESETS)[number]['id'];

function makeId(): string {
  return `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
}

function cloneAnnotations(list: Annotation[]): Annotation[] {
  return list.map((a) =>
    a.type === 'pen' ? { ...a, points: a.points.map((p) => ({ ...p })) } : { ...a }
  );
}

function distToSegment(px: number, py: number, x1: number, y1: number, x2: number, y2: number): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-4) return Math.hypot(px - x1, py - y1);
  const t = Math.max(0, Math.min(1, ((px - x1) * dx + (py - y1) * dy) / lenSq));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

function getTextBox(
  ctx: CanvasRenderingContext2D | null,
  ann: TextAnnotation
): { x: number; y: number; w: number; h: number; lineHeight: number; lines: string[] } {
  const lines = ann.text.split('\n');
  const lineHeight = Math.round(ann.fontSize * 1.25);
  let maxW = ann.fontSize * 2;
  if (ctx) {
    ctx.save();
    ctx.font = `700 ${ann.fontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
    for (const line of lines) {
      maxW = Math.max(maxW, ctx.measureText(line || ' ').width);
    }
    ctx.restore();
  } else {
    for (const line of lines) {
      maxW = Math.max(maxW, line.length * ann.fontSize * 0.58);
    }
  }
  const padX = ann.bgBacking ? Math.round(ann.fontSize * 0.42) : 4;
  const padY = ann.bgBacking ? Math.round(ann.fontSize * 0.28) : 4;
  return {
    x: ann.x - padX,
    y: ann.y - padY,
    w: maxW + padX * 2,
    h: lines.length * lineHeight + padY * 2,
    lineHeight,
    lines,
  };
}

function getAnnotationBounds(
  ann: Annotation,
  ctx: CanvasRenderingContext2D | null
): { x: number; y: number; w: number; h: number } {
  if (ann.type === 'rect' || ann.type === 'ellipse') {
    const x = Math.min(ann.x, ann.x + ann.w);
    const y = Math.min(ann.y, ann.y + ann.h);
    return { x, y, w: Math.abs(ann.w), h: Math.abs(ann.h) };
  }
  if (ann.type === 'line' || ann.type === 'arrow') {
    const x = Math.min(ann.x1, ann.x2);
    const y = Math.min(ann.y1, ann.y2);
    return { x, y, w: Math.abs(ann.x2 - ann.x1), h: Math.abs(ann.y2 - ann.y1) };
  }
  if (ann.type === 'badge') {
    return {
      x: ann.x - ann.radius,
      y: ann.y - ann.radius,
      w: ann.radius * 2,
      h: ann.radius * 2,
    };
  }
  if (ann.type === 'text') {
    const b = getTextBox(ctx, ann);
    return { x: b.x, y: b.y, w: b.w, h: b.h };
  }
  if (ann.type === 'pen') {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    let maxY = -Infinity;
    for (const pt of ann.points) {
      if (pt.x < minX) minX = pt.x;
      if (pt.y < minY) minY = pt.y;
      if (pt.x > maxX) maxX = pt.x;
      if (pt.y > maxY) maxY = pt.y;
    }
    if (!Number.isFinite(minX)) return { x: 0, y: 0, w: 0, h: 0 };
    return { x: minX, y: minY, w: maxX - minX, h: maxY - minY };
  }
  return { x: 0, y: 0, w: 0, h: 0 };
}

function getSelectionHandles(
  ann: Annotation,
  ctx: CanvasRenderingContext2D | null
): { kind: HandleKind; x: number; y: number }[] {
  if (ann.type === 'rect' || ann.type === 'ellipse') {
    const b = getAnnotationBounds(ann, ctx);
    return [
      { kind: 'nw', x: b.x, y: b.y },
      { kind: 'ne', x: b.x + b.w, y: b.y },
      { kind: 'sw', x: b.x, y: b.y + b.h },
      { kind: 'se', x: b.x + b.w, y: b.y + b.h },
    ];
  }
  if (ann.type === 'line' || ann.type === 'arrow') {
    return [
      { kind: 'p1', x: ann.x1, y: ann.y1 },
      { kind: 'p2', x: ann.x2, y: ann.y2 },
    ];
  }
  return [];
}

function hitTestHandle(
  ann: Annotation,
  pt: Point,
  ctx: CanvasRenderingContext2D | null,
  tol = 16
): HandleKind | null {
  const handles = getSelectionHandles(ann, ctx);
  for (const h of handles) {
    if (Math.hypot(pt.x - h.x, pt.y - h.y) <= tol) {
      return h.kind;
    }
  }
  return null;
}

function hitTestAnnotation(
  ann: Annotation,
  pt: Point,
  ctx: CanvasRenderingContext2D | null,
  tol = 14
): boolean {
  if (ann.type === 'rect') {
    const b = getAnnotationBounds(ann, ctx);
    if (ann.filled) {
      return pt.x >= b.x - tol && pt.x <= b.x + b.w + tol && pt.y >= b.y - tol && pt.y <= b.y + b.h + tol;
    }
    const nearLeft = distToSegment(pt.x, pt.y, b.x, b.y, b.x, b.y + b.h) <= tol;
    const nearRight = distToSegment(pt.x, pt.y, b.x + b.w, b.y, b.x + b.w, b.y + b.h) <= tol;
    const nearTop = distToSegment(pt.x, pt.y, b.x, b.y, b.x + b.w, b.y) <= tol;
    const nearBottom = distToSegment(pt.x, pt.y, b.x, b.y + b.h, b.x + b.w, b.y + b.h) <= tol;
    return nearLeft || nearRight || nearTop || nearBottom;
  }
  if (ann.type === 'ellipse') {
    const b = getAnnotationBounds(ann, ctx);
    const rx = b.w / 2;
    const ry = b.h / 2;
    if (rx < 2 || ry < 2) return false;
    const cx = b.x + rx;
    const cy = b.y + ry;
    const nx = (pt.x - cx) / rx;
    const ny = (pt.y - cy) / ry;
    const norm = Math.sqrt(nx * nx + ny * ny);
    if (ann.filled) return norm <= 1.08;
    const approxTol = tol / Math.max(8, Math.min(rx, ry));
    return Math.abs(norm - 1) <= Math.max(0.14, approxTol);
  }
  if (ann.type === 'line' || ann.type === 'arrow') {
    return distToSegment(pt.x, pt.y, ann.x1, ann.y1, ann.x2, ann.y2) <= Math.max(tol, ann.strokeWidth + 6);
  }
  if (ann.type === 'badge') {
    return Math.hypot(pt.x - ann.x, pt.y - ann.y) <= ann.radius + 8;
  }
  if (ann.type === 'text') {
    const b = getTextBox(ctx, ann);
    return pt.x >= b.x - 6 && pt.x <= b.x + b.w + 6 && pt.y >= b.y - 6 && pt.y <= b.y + b.h + 6;
  }
  if (ann.type === 'pen') {
    for (let i = 1; i < ann.points.length; i++) {
      if (
        distToSegment(
          pt.x,
          pt.y,
          ann.points[i - 1].x,
          ann.points[i - 1].y,
          ann.points[i].x,
          ann.points[i].y
        ) <= Math.max(tol, ann.strokeWidth + 6)
      ) {
        return true;
      }
    }
  }
  return false;
}

function translateAnnotation(ann: Annotation, dx: number, dy: number): Annotation {
  if (ann.type === 'rect' || ann.type === 'ellipse') {
    return { ...ann, x: ann.x + dx, y: ann.y + dy };
  }
  if (ann.type === 'line' || ann.type === 'arrow') {
    return { ...ann, x1: ann.x1 + dx, y1: ann.y1 + dy, x2: ann.x2 + dx, y2: ann.y2 + dy };
  }
  if (ann.type === 'text' || ann.type === 'badge') {
    return { ...ann, x: ann.x + dx, y: ann.y + dy };
  }
  if (ann.type === 'pen') {
    return { ...ann, points: ann.points.map((p) => ({ x: p.x + dx, y: p.y + dy })) };
  }
  return ann;
}

function resizeAnnotation(
  orig: Annotation,
  handle: HandleKind,
  pt: Point
): Annotation {
  if (orig.type === 'rect' || orig.type === 'ellipse') {
    const x1 = Math.min(orig.x, orig.x + orig.w);
    const y1 = Math.min(orig.y, orig.y + orig.h);
    const x2 = Math.max(orig.x, orig.x + orig.w);
    const y2 = Math.max(orig.y, orig.y + orig.h);
    let nx1 = x1;
    let ny1 = y1;
    let nx2 = x2;
    let ny2 = y2;
    if (handle === 'nw') {
      nx1 = pt.x;
      ny1 = pt.y;
    } else if (handle === 'ne') {
      nx2 = pt.x;
      ny1 = pt.y;
    } else if (handle === 'sw') {
      nx1 = pt.x;
      ny2 = pt.y;
    } else if (handle === 'se') {
      nx2 = pt.x;
      ny2 = pt.y;
    }
    return {
      ...orig,
      x: Math.min(nx1, nx2),
      y: Math.min(ny1, ny2),
      w: Math.max(8, Math.abs(nx2 - nx1)),
      h: Math.max(8, Math.abs(ny2 - ny1)),
    };
  }
  if (orig.type === 'line' || orig.type === 'arrow') {
    if (handle === 'p1') return { ...orig, x1: pt.x, y1: pt.y };
    if (handle === 'p2') return { ...orig, x2: pt.x, y2: pt.y };
  }
  return orig;
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

function drawAnnotation(
  ctx: CanvasRenderingContext2D,
  ann: Annotation,
  isSelected: boolean
) {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';

  if (ann.type === 'rect') {
    const b = getAnnotationBounds(ann, ctx);
    if (ann.filled) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = ann.color;
      drawRoundedRectPath(ctx, b.x, b.y, b.w, b.h, 8);
      ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.strokeWidth;
    drawRoundedRectPath(ctx, b.x, b.y, b.w, b.h, 8);
    ctx.stroke();
  } else if (ann.type === 'ellipse') {
    const b = getAnnotationBounds(ann, ctx);
    const rx = b.w / 2;
    const ry = b.h / 2;
    const cx = b.x + rx;
    const cy = b.y + ry;
    if (ann.filled) {
      ctx.save();
      ctx.globalAlpha = 0.2;
      ctx.fillStyle = ann.color;
      ctx.beginPath();
      ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.strokeWidth;
    ctx.beginPath();
    ctx.ellipse(cx, cy, Math.max(1, rx), Math.max(1, ry), 0, 0, Math.PI * 2);
    ctx.stroke();
  } else if (ann.type === 'line') {
    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.strokeWidth;
    ctx.beginPath();
    ctx.moveTo(ann.x1, ann.y1);
    ctx.lineTo(ann.x2, ann.y2);
    ctx.stroke();
  } else if (ann.type === 'arrow') {
    const angle = Math.atan2(ann.y2 - ann.y1, ann.x2 - ann.x1);
    const headLen = Math.max(14, ann.strokeWidth * 3.8);
    const len = Math.hypot(ann.x2 - ann.x1, ann.y2 - ann.y1);
    const actualHead = Math.min(headLen, Math.max(8, len * 0.5));
    const endX = ann.x2 - Math.cos(angle) * (actualHead * 0.55);
    const endY = ann.y2 - Math.sin(angle) * (actualHead * 0.55);

    ctx.strokeStyle = ann.color;
    ctx.lineWidth = ann.strokeWidth;
    ctx.beginPath();
    ctx.moveTo(ann.x1, ann.y1);
    ctx.lineTo(endX, endY);
    ctx.stroke();

    ctx.fillStyle = ann.color;
    ctx.beginPath();
    ctx.moveTo(ann.x2, ann.y2);
    ctx.lineTo(
      ann.x2 - actualHead * Math.cos(angle - Math.PI / 6.5),
      ann.y2 - actualHead * Math.sin(angle - Math.PI / 6.5)
    );
    ctx.lineTo(
      ann.x2 - actualHead * Math.cos(angle + Math.PI / 6.5),
      ann.y2 - actualHead * Math.sin(angle + Math.PI / 6.5)
    );
    ctx.closePath();
    ctx.fill();
  } else if (ann.type === 'pen') {
    if (ann.points.length > 0) {
      ctx.strokeStyle = ann.color;
      ctx.lineWidth = ann.strokeWidth;
      ctx.beginPath();
      ctx.moveTo(ann.points[0].x, ann.points[0].y);
      for (let i = 1; i < ann.points.length; i++) {
        ctx.lineTo(ann.points[i].x, ann.points[i].y);
      }
      ctx.stroke();
    }
  } else if (ann.type === 'badge') {
    ctx.save();
    ctx.shadowColor = 'rgba(0,0,0,0.45)';
    ctx.shadowBlur = 10;
    ctx.shadowOffsetY = 3;
    ctx.fillStyle = ann.color;
    ctx.beginPath();
    ctx.arc(ann.x, ann.y, ann.radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();

    ctx.strokeStyle = ann.color === '#FFFFFF' ? '#0F172A' : '#FFFFFF';
    ctx.lineWidth = Math.max(2, Math.round(ann.radius * 0.12));
    ctx.beginPath();
    ctx.arc(ann.x, ann.y, ann.radius, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = ann.color === '#FFFFFF' ? '#0F172A' : '#FFFFFF';
    ctx.font = `800 ${Math.round(ann.radius * 1.15)}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(ann.label, ann.x, ann.y + 1);
  } else if (ann.type === 'text') {
    const box = getTextBox(ctx, ann);
    if (ann.bgBacking) {
      const isDarkText = ann.color === '#0F172A';
      ctx.save();
      ctx.shadowColor = 'rgba(0,0,0,0.4)';
      ctx.shadowBlur = 8;
      ctx.shadowOffsetY = 2;
      ctx.fillStyle = isDarkText ? 'rgba(248, 250, 252, 0.94)' : 'rgba(9, 13, 22, 0.88)';
      drawRoundedRectPath(ctx, box.x, box.y, box.w, box.h, 8);
      ctx.fill();
      ctx.restore();

      ctx.strokeStyle = ann.color;
      ctx.lineWidth = 2;
      drawRoundedRectPath(ctx, box.x, box.y, box.w, box.h, 8);
      ctx.stroke();
    } else {
      ctx.save();
      ctx.shadowColor = ann.color === '#0F172A' ? 'rgba(255,255,255,0.75)' : 'rgba(0,0,0,0.85)';
      ctx.shadowBlur = 6;
      ctx.shadowOffsetY = 1;
    }

    ctx.font = `700 ${ann.fontSize}px "Plus Jakarta Sans", system-ui, -apple-system, sans-serif`;
    ctx.fillStyle = ann.color;
    ctx.textAlign = 'left';
    ctx.textBaseline = 'top';
    box.lines.forEach((line, idx) => {
      ctx.fillText(line, ann.x, ann.y + idx * box.lineHeight);
    });
    if (!ann.bgBacking) {
      ctx.restore();
    }
  }

  if (isSelected) {
    const b = getAnnotationBounds(ann, ctx);
    const pad = 8;
    ctx.save();
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = 2;
    ctx.setLineDash([6, 4]);
    ctx.strokeRect(b.x - pad, b.y - pad, b.w + pad * 2, b.h + pad * 2);
    ctx.setLineDash([]);

    const handles = getSelectionHandles(ann, ctx);
    for (const h of handles) {
      ctx.fillStyle = '#0F172A';
      ctx.beginPath();
      ctx.arc(h.x, h.y, 7, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = 2.5;
      ctx.stroke();
    }
    ctx.restore();
  }

  ctx.restore();
}

interface ScreenshotAnnotatorModalProps {
  imageSrc: string;
  initialAnnotations?: Annotation[];
  caption: string;
  onCancel: () => void;
  onSave: (annotatedDataUrl: string, annotations: Annotation[]) => void;
}

const ANNOTATOR_PREFS_STORAGE_KEY = 'urc_wesm_opt4_annotator_prefs_v1';
const VALID_TOOLS: ToolKind[] = ['select', 'rect', 'ellipse', 'line', 'arrow', 'text', 'badge', 'pen'];
const VALID_SIZES: SizeId[] = ['S', 'M', 'L'];

interface AnnotatorPrefs {
  tool: ToolKind;
  color: string;
  sizeId: SizeId;
  fillShape: boolean;
  textBacking: boolean;
}

function loadAnnotatorPrefs(hasInitialAnnotations: boolean): AnnotatorPrefs {
  const fallback: AnnotatorPrefs = {
    tool: hasInitialAnnotations ? 'select' : 'arrow',
    color: '#F43F5E',
    sizeId: 'M',
    fillShape: false,
    textBacking: true,
  };
  try {
    const raw = localStorage.getItem(ANNOTATOR_PREFS_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw) as Partial<AnnotatorPrefs>;
    return {
      tool: parsed.tool && VALID_TOOLS.includes(parsed.tool) ? parsed.tool : fallback.tool,
      color: typeof parsed.color === 'string' && /^#[0-9a-f]{3,8}$/i.test(parsed.color) ? parsed.color : fallback.color,
      sizeId: parsed.sizeId && VALID_SIZES.includes(parsed.sizeId) ? parsed.sizeId : fallback.sizeId,
      fillShape: typeof parsed.fillShape === 'boolean' ? parsed.fillShape : fallback.fillShape,
      textBacking: typeof parsed.textBacking === 'boolean' ? parsed.textBacking : fallback.textBacking,
    };
  } catch {
    return fallback;
  }
}

function saveAnnotatorPrefs(prefs: AnnotatorPrefs): void {
  try {
    localStorage.setItem(ANNOTATOR_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore storage errors
  }
}

export const ScreenshotAnnotatorModal: React.FC<ScreenshotAnnotatorModalProps> = ({
  imageSrc,
  initialAnnotations,
  caption,
  onCancel,
  onSave,
}) => {
  const initialPrefs = useRef<AnnotatorPrefs>(
    loadAnnotatorPrefs(Boolean(initialAnnotations && initialAnnotations.length > 0))
  ).current;
  const [tool, setTool] = useState<ToolKind>(initialPrefs.tool);
  const [color, setColor] = useState<string>(initialPrefs.color);
  const [sizeId, setSizeId] = useState<SizeId>(initialPrefs.sizeId);
  const [fillShape, setFillShape] = useState<boolean>(initialPrefs.fillShape);
  const [textBacking, setTextBacking] = useState<boolean>(initialPrefs.textBacking);

  useEffect(() => {
    saveAnnotatorPrefs({ tool, color, sizeId, fillShape, textBacking });
  }, [color, fillShape, sizeId, textBacking, tool]);

  const [annotations, setAnnotations] = useState<Annotation[]>(() =>
    initialAnnotations ? cloneAnnotations(initialAnnotations) : []
  );
  const [redoStack, setRedoStack] = useState<Annotation[][]>([]);
  const [draftAnn, setDraftAnn] = useState<Annotation | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [imgSize, setImgSize] = useState<{ w: number; h: number } | null>(null);
  const [loadError, setLoadError] = useState<string>('');
  const [editingText, setEditingText] = useState<{
    id: string | null;
    x: number;
    y: number;
    value: string;
    color: string;
    fontSize: number;
    bgBacking: boolean;
  } | null>(null);

  const baseImgRef = useRef<HTMLImageElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textInputRef = useRef<HTMLTextAreaElement | null>(null);
  const undoHistoryRef = useRef<Annotation[][]>([]);
  const dragStateRef = useRef<
    | { mode: 'draw'; start: Point; ann: Annotation }
    | { mode: 'move'; id: string; lastPt: Point; snapshotBefore: Annotation[]; didMove: boolean }
    | {
        mode: 'resize';
        id: string;
        handle: HandleKind;
        orig: Annotation;
        snapshotBefore: Annotation[];
        didMove: boolean;
      }
    | null
  >(null);

  const activeSize = SIZE_PRESETS.find((s) => s.id === sizeId) || SIZE_PRESETS[1];
  const selectedAnn = annotations.find((a) => a.id === selectedId) || null;

  const pushUndoSnapshot = (snapshot: Annotation[]) => {
    undoHistoryRef.current = [...undoHistoryRef.current.slice(-39), cloneAnnotations(snapshot)];
  };

  const getNextBadgeNumber = useCallback((list: Annotation[]): string => {
    let maxN = 0;
    for (const a of list) {
      if (a.type === 'badge') {
        const parsed = parseInt(a.label, 10);
        if (Number.isFinite(parsed) && parsed > maxN) maxN = parsed;
      }
    }
    return String(maxN + 1);
  }, []);

  // Load base image
  useEffect(() => {
    let active = true;
    const img = new Image();
    img.onload = () => {
      if (!active) return;
      baseImgRef.current = img;
      setImgSize({ w: img.naturalWidth || 1280, h: img.naturalHeight || 720 });
      setLoadError('');
    };
    img.onerror = () => {
      if (!active) return;
      setLoadError('Could not load screenshot for editing.');
    };
    img.src = imageSrc;
    return () => {
      active = false;
    };
  }, [imageSrc]);

  // Sync style bar controls when selecting an existing annotation
  useEffect(() => {
    if (!selectedAnn) return;
    setColor(selectedAnn.color);
    if (selectedAnn.type === 'rect' || selectedAnn.type === 'ellipse') {
      setFillShape(selectedAnn.filled);
    }
    if (selectedAnn.type === 'text') {
      setTextBacking(selectedAnn.bgBacking);
    }
    const matchedSize = SIZE_PRESETS.find((s) =>
      selectedAnn.type === 'text'
        ? s.font === selectedAnn.fontSize
        : selectedAnn.type === 'badge'
          ? s.badge === selectedAnn.radius
          : s.stroke === selectedAnn.strokeWidth
    );
    if (matchedSize) setSizeId(matchedSize.id);
  }, [selectedId]); // eslint-disable-line react-hooks/exhaustive-deps

  // Redraw canvas whenever image or annotations change
  useEffect(() => {
    const canvas = canvasRef.current;
    const img = baseImgRef.current;
    if (!canvas || !img || !imgSize) return;
    if (canvas.width !== imgSize.w) canvas.width = imgSize.w;
    if (canvas.height !== imgSize.h) canvas.height = imgSize.h;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(img, 0, 0, imgSize.w, imgSize.h);
    for (const ann of annotations) {
      if (editingText?.id && ann.id === editingText.id) continue;
      drawAnnotation(ctx, ann, ann.id === selectedId);
    }
    if (draftAnn) {
      drawAnnotation(ctx, draftAnn, false);
    }
  }, [annotations, draftAnn, editingText?.id, imgSize, selectedId]);

  useEffect(() => {
    if (editingText && textInputRef.current) {
      textInputRef.current.focus();
      textInputRef.current.select();
    }
  }, [editingText?.id, editingText?.x, editingText?.y]);

  const commitPendingText = useCallback(
    (pending: typeof editingText) => {
      if (!pending) return;
      const trimmed = pending.value.trim();
      setEditingText(null);
      if (!trimmed) {
        if (pending.id) {
          setAnnotations((prev) => prev.filter((a) => a.id !== pending.id));
        }
        return;
      }
      setAnnotations((prev) => {
        setRedoStack([]);
        if (pending.id) {
          return prev.map((a) =>
            a.id === pending.id && a.type === 'text'
              ? {
                  ...a,
                  text: trimmed,
                  color: pending.color,
                  fontSize: pending.fontSize,
                  bgBacking: pending.bgBacking,
                }
              : a
          );
        }
        const created: TextAnnotation = {
          id: makeId(),
          type: 'text',
          x: pending.x,
          y: pending.y,
          text: trimmed,
          color: pending.color,
          strokeWidth: activeSize.stroke,
          fontSize: pending.fontSize,
          bgBacking: pending.bgBacking,
        };
        setSelectedId(created.id);
        return [...prev, created];
      });
    },
    [activeSize.stroke]
  );

  const handleUndo = useCallback(() => {
    if (undoHistoryRef.current.length === 0) return;
    const prev = undoHistoryRef.current[undoHistoryRef.current.length - 1];
    undoHistoryRef.current = undoHistoryRef.current.slice(0, -1);
    setRedoStack((r) => [...r, cloneAnnotations(annotations)]);
    setAnnotations(prev);
    setSelectedId(null);
  }, [annotations]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setRedoStack((r) => r.slice(0, -1));
    undoHistoryRef.current = [...undoHistoryRef.current.slice(-39), cloneAnnotations(annotations)];
    setAnnotations(next);
    setSelectedId(null);
  }, [annotations, redoStack]);

  const handleDeleteSelected = useCallback(() => {
    if (!selectedId) return;
    pushUndoSnapshot(annotations);
    setRedoStack([]);
    setAnnotations((prev) => prev.filter((a) => a.id !== selectedId));
    setSelectedId(null);
  }, [annotations, selectedId]);

  const handleClearAll = () => {
    if (annotations.length === 0) return;
    pushUndoSnapshot(annotations);
    setRedoStack([]);
    setAnnotations([]);
    setSelectedId(null);
  };

  // Keyboard shortcuts inside annotator
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      const inInput =
        target?.tagName === 'INPUT' || target?.tagName === 'TEXTAREA' || target?.isContentEditable;
      if (editingText) {
        if (e.key === 'Escape') {
          e.preventDefault();
          e.stopPropagation();
          setEditingText(null);
        }
        return;
      }
      if (inInput) return;
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onCancel();
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z' && !e.shiftKey) {
        e.preventDefault();
        e.stopPropagation();
        handleUndo();
      } else if (
        (e.ctrlKey || e.metaKey) &&
        (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))
      ) {
        e.preventDefault();
        e.stopPropagation();
        handleRedo();
      } else if ((e.key === 'Delete' || e.key === 'Backspace') && selectedId) {
        e.preventDefault();
        e.stopPropagation();
        handleDeleteSelected();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [editingText, handleDeleteSelected, handleRedo, handleUndo, onCancel, selectedId]);

  const getCanvasPoint = (e: React.PointerEvent<HTMLCanvasElement>): Point | null => {
    const canvas = canvasRef.current;
    if (!canvas || !imgSize) return null;
    const rect = canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const scaleX = imgSize.w / rect.width;
    const scaleY = imgSize.h / rect.height;
    return {
      x: Math.max(0, Math.min(imgSize.w, (e.clientX - rect.left) * scaleX)),
      y: Math.max(0, Math.min(imgSize.h, (e.clientY - rect.top) * scaleY)),
    };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    if (e.button !== 0 || !imgSize) return;
    if (editingText) {
      commitPendingText(editingText);
      return;
    }
    const pt = getCanvasPoint(e);
    if (!pt) return;
    const ctx = canvasRef.current?.getContext('2d') || null;

    if (tool === 'select') {
      // Check resize/endpoint handles on the currently selected shape first
      if (selectedAnn) {
        const handle = hitTestHandle(selectedAnn, pt, ctx);
        if (handle) {
          dragStateRef.current = {
            mode: 'resize',
            id: selectedAnn.id,
            handle,
            orig: selectedAnn,
            snapshotBefore: annotations,
            didMove: false,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }

      for (let i = annotations.length - 1; i >= 0; i--) {
        if (hitTestAnnotation(annotations[i], pt, ctx)) {
          const hit = annotations[i];
          setSelectedId(hit.id);
          dragStateRef.current = {
            mode: 'move',
            id: hit.id,
            lastPt: pt,
            snapshotBefore: annotations,
            didMove: false,
          };
          e.currentTarget.setPointerCapture(e.pointerId);
          return;
        }
      }
      setSelectedId(null);
      return;
    }

    if (tool === 'text') {
      pushUndoSnapshot(annotations);
      setEditingText({
        id: null,
        x: Math.min(pt.x, Math.max(0, imgSize.w - 180)),
        y: Math.min(pt.y, Math.max(0, imgSize.h - 48)),
        value: '',
        color,
        fontSize: activeSize.font,
        bgBacking: textBacking,
      });
      return;
    }

    if (tool === 'badge') {
      pushUndoSnapshot(annotations);
      setRedoStack([]);
      const badge: BadgeAnnotation = {
        id: makeId(),
        type: 'badge',
        x: pt.x,
        y: pt.y,
        label: getNextBadgeNumber(annotations),
        color,
        strokeWidth: activeSize.stroke,
        radius: activeSize.badge,
      };
      setAnnotations((prev) => [...prev, badge]);
      setSelectedId(badge.id);
      return;
    }

    let initial: Annotation;
    if (tool === 'rect' || tool === 'ellipse') {
      initial = {
        id: makeId(),
        type: tool,
        x: pt.x,
        y: pt.y,
        w: 0,
        h: 0,
        color,
        strokeWidth: activeSize.stroke,
        filled: fillShape,
      };
    } else if (tool === 'line' || tool === 'arrow') {
      initial = {
        id: makeId(),
        type: tool,
        x1: pt.x,
        y1: pt.y,
        x2: pt.x,
        y2: pt.y,
        color,
        strokeWidth: activeSize.stroke,
      };
    } else {
      initial = {
        id: makeId(),
        type: 'pen',
        points: [pt],
        color,
        strokeWidth: activeSize.stroke,
      };
    }
    setSelectedId(null);
    setDraftAnn(initial);
    dragStateRef.current = { mode: 'draw', start: pt, ann: initial };
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    const pt = getCanvasPoint(e);
    if (!pt) return;

    if (drag.mode === 'resize') {
      drag.didMove = true;
      setAnnotations((prev) =>
        prev.map((a) => (a.id === drag.id ? resizeAnnotation(drag.orig, drag.handle, pt) : a))
      );
      return;
    }

    if (drag.mode === 'move') {
      const dx = pt.x - drag.lastPt.x;
      const dy = pt.y - drag.lastPt.y;
      if (Math.abs(dx) < 0.2 && Math.abs(dy) < 0.2) return;
      drag.lastPt = pt;
      drag.didMove = true;
      setAnnotations((prev) =>
        prev.map((a) => (a.id === drag.id ? translateAnnotation(a, dx, dy) : a))
      );
      return;
    }

    let updated: Annotation;
    if (drag.ann.type === 'rect' || drag.ann.type === 'ellipse') {
      updated = { ...drag.ann, w: pt.x - drag.start.x, h: pt.y - drag.start.y };
    } else if (drag.ann.type === 'line' || drag.ann.type === 'arrow') {
      updated = { ...drag.ann, x2: pt.x, y2: pt.y };
    } else if (drag.ann.type === 'pen') {
      const last = drag.ann.points[drag.ann.points.length - 1];
      if (last && Math.hypot(pt.x - last.x, pt.y - last.y) < 3) return;
      updated = { ...drag.ann, points: [...drag.ann.points, pt] };
    } else {
      return;
    }
    drag.ann = updated;
    setDraftAnn(updated);
  };

  const handlePointerUp = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const drag = dragStateRef.current;
    if (!drag) return;
    dragStateRef.current = null;
    try {
      e.currentTarget.releasePointerCapture(e.pointerId);
    } catch {
      // ignore if already released
    }

    if (drag.mode === 'move' || drag.mode === 'resize') {
      if (drag.didMove) {
        pushUndoSnapshot(drag.snapshotBefore);
        setRedoStack([]);
      }
      return;
    }

    const fin = drag.ann;
    setDraftAnn(null);
    let valid = true;
    if (fin.type === 'rect' || fin.type === 'ellipse') {
      valid = Math.abs(fin.w) > 6 && Math.abs(fin.h) > 6;
    } else if (fin.type === 'line' || fin.type === 'arrow') {
      valid = Math.hypot(fin.x2 - fin.x1, fin.y2 - fin.y1) > 8;
    } else if (fin.type === 'pen') {
      valid = fin.points.length > 1;
    }
    if (valid) {
      pushUndoSnapshot(annotations);
      setRedoStack([]);
      setAnnotations((prev) => [...prev, fin]);
      setSelectedId(fin.id);
    }
  };

  const handleDoubleClick = (e: React.MouseEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas || !imgSize) return;
    const rect = canvas.getBoundingClientRect();
    const pt: Point = {
      x: (e.clientX - rect.left) * (imgSize.w / rect.width),
      y: (e.clientY - rect.top) * (imgSize.h / rect.height),
    };
    const ctx = canvas.getContext('2d');
    for (let i = annotations.length - 1; i >= 0; i--) {
      const a = annotations[i];
      if (a.type === 'text' && hitTestAnnotation(a, pt, ctx)) {
        pushUndoSnapshot(annotations);
        setEditingText({
          id: a.id,
          x: a.x,
          y: a.y,
          value: a.text,
          color: a.color,
          fontSize: a.fontSize,
          bgBacking: a.bgBacking,
        });
        return;
      }
    }
  };

  const openSelectedTextEditor = () => {
    if (!selectedAnn || selectedAnn.type !== 'text') return;
    pushUndoSnapshot(annotations);
    setEditingText({
      id: selectedAnn.id,
      x: selectedAnn.x,
      y: selectedAnn.y,
      value: selectedAnn.text,
      color: selectedAnn.color,
      fontSize: selectedAnn.fontSize,
      bgBacking: selectedAnn.bgBacking,
    });
  };

  const handleSave = () => {
    const img = baseImgRef.current;
    if (!img || !imgSize) return;

    let finalList = annotations;
    if (editingText) {
      const trimmed = editingText.value.trim();
      if (trimmed) {
        if (editingText.id) {
          finalList = finalList.map((a) =>
            a.id === editingText.id && a.type === 'text'
              ? {
                  ...a,
                  text: trimmed,
                  color: editingText.color,
                  fontSize: editingText.fontSize,
                  bgBacking: editingText.bgBacking,
                }
              : a
          );
        } else {
          finalList = [
            ...finalList,
            {
              id: makeId(),
              type: 'text',
              x: editingText.x,
              y: editingText.y,
              text: trimmed,
              color: editingText.color,
              strokeWidth: activeSize.stroke,
              fontSize: editingText.fontSize,
              bgBacking: editingText.bgBacking,
            },
          ];
        }
      }
    }

    const outCanvas = document.createElement('canvas');
    let outW = imgSize.w;
    let outH = imgSize.h;
    const maxW = 1280;
    const maxH = 900;
    if (outW > maxW) {
      outH = Math.round((outH * maxW) / outW);
      outW = maxW;
    }
    if (outH > maxH) {
      outW = Math.round((outW * maxH) / outH);
      outH = maxH;
    }
    outCanvas.width = Math.max(1, outW);
    outCanvas.height = Math.max(1, outH);
    const outCtx = outCanvas.getContext('2d');
    if (!outCtx) return;

    const scaleX = outCanvas.width / imgSize.w;
    const scaleY = outCanvas.height / imgSize.h;
    outCtx.drawImage(img, 0, 0, outCanvas.width, outCanvas.height);
    outCtx.save();
    outCtx.scale(scaleX, scaleY);
    for (const ann of finalList) {
      drawAnnotation(outCtx, ann, false);
    }
    outCtx.restore();

    let dataUrl = '';
    try {
      const webp = outCanvas.toDataURL('image/webp', 0.85);
      dataUrl = webp.startsWith('data:image/webp') ? webp : outCanvas.toDataURL('image/jpeg', 0.88);
    } catch {
      dataUrl = outCanvas.toDataURL('image/jpeg', 0.88);
    }
    onSave(dataUrl, cloneAnnotations(finalList));
  };

  const tools: { id: ToolKind; label: string; icon: React.ReactNode }[] = [
    { id: 'select', label: 'Select', icon: <MousePointer2 className="h-3.5 w-3.5" /> },
    { id: 'rect', label: 'Box', icon: <Square className="h-3.5 w-3.5" /> },
    { id: 'ellipse', label: 'Circle', icon: <Circle className="h-3.5 w-3.5" /> },
    { id: 'line', label: 'Line', icon: <Minus className="h-3.5 w-3.5" /> },
    { id: 'arrow', label: 'Arrow', icon: <MoveRight className="h-3.5 w-3.5" /> },
    { id: 'text', label: 'Text', icon: <Type className="h-3.5 w-3.5" /> },
    { id: 'badge', label: 'Step #', icon: <Hash className="h-3.5 w-3.5" /> },
    { id: 'pen', label: 'Draw', icon: <Pencil className="h-3.5 w-3.5" /> },
  ];

  const showFillToggle =
    tool === 'rect' ||
    tool === 'ellipse' ||
    selectedAnn?.type === 'rect' ||
    selectedAnn?.type === 'ellipse';
  const showTextToggle = tool === 'text' || selectedAnn?.type === 'text';

  const cursorClass =
    tool === 'select' ? 'cursor-default' : tool === 'text' ? 'cursor-text' : 'cursor-crosshair';

  return createPortal(
    <div
      className="fixed inset-0 z-[90] flex flex-col bg-black/85 p-3 sm:p-4 backdrop-blur-sm animate-fade-in"
      onClick={(e) => e.stopPropagation()}
    >
      <div
        className="flex h-full w-full flex-col overflow-hidden rounded-3xl border shadow-2xl"
        style={{
          backgroundColor: 'var(--theme-card)',
          borderColor: 'var(--theme-border)',
          color: 'var(--theme-text)',
        }}
      >
        {/* Top Toolbar */}
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2.5"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-panel)' }}
        >
          <div className="flex flex-wrap items-center gap-1.5">
            {tools.map((t) => {
              const active = tool === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    if (editingText) commitPendingText(editingText);
                    setTool(t.id);
                  }}
                  title={t.id === 'select' ? 'Select, move, resize, or edit annotations' : t.label}
                  className="inline-flex items-center gap-1 rounded-xl border px-2.5 py-1.5 text-[11px] font-bold transition-colors cursor-pointer"
                  style={{
                    backgroundColor: active ? 'var(--theme-acc1)' : 'var(--theme-input)',
                    borderColor: active ? 'var(--theme-acc1)' : 'var(--theme-border)',
                    color: active ? '#ffffff' : 'var(--theme-text)',
                  }}
                >
                  {t.icon}
                  <span className="hidden sm:inline">{t.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={handleUndo}
              disabled={undoHistoryRef.current.length === 0}
              className="rounded-xl border p-1.5 disabled:opacity-40 hover:bg-white/10 cursor-pointer"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-input)' }}
              title="Undo (Ctrl+Z)"
              aria-label="Undo"
            >
              <Undo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={handleRedo}
              disabled={redoStack.length === 0}
              className="rounded-xl border p-1.5 disabled:opacity-40 hover:bg-white/10 cursor-pointer"
              style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-input)' }}
              title="Redo (Ctrl+Y)"
              aria-label="Redo"
            >
              <Redo2 className="h-3.5 w-3.5" />
            </button>
            <button
              type="button"
              onClick={onCancel}
              className="rounded-xl border px-3 py-1.5 text-[11px] font-bold hover:bg-white/10 cursor-pointer"
              style={{ borderColor: 'var(--theme-border)' }}
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={handleSave}
              disabled={!imgSize}
              className="btn-3d inline-flex items-center gap-1.5 rounded-xl px-3.5 py-1.5 text-[11px] font-extrabold text-white disabled:opacity-50 cursor-pointer"
              style={{ backgroundColor: 'var(--theme-acc2)' }}
            >
              <Check className="h-3.5 w-3.5" />
              Save Annotated
            </button>
          </div>
        </div>

        {/* Style Sub-bar */}
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b px-4 py-2 text-[11px]"
          style={{ borderColor: 'var(--theme-border)', backgroundColor: 'var(--theme-bg)' }}
        >
          <div className="flex flex-wrap items-center gap-3">
            {/* Color Swatches */}
            <div className="flex items-center gap-1.5">
              <span className="font-bold" style={{ color: 'var(--theme-sub)' }}>
                Color
              </span>
              {COLORS.map((c) => {
                const active = color === c.hex;
                return (
                  <button
                    key={c.hex}
                    type="button"
                    onClick={() => {
                      setColor(c.hex);
                      if (editingText) {
                        setEditingText((prev) => (prev ? { ...prev, color: c.hex } : null));
                      } else if (selectedId) {
                        pushUndoSnapshot(annotations);
                        setRedoStack([]);
                        setAnnotations((prev) =>
                          prev.map((a) => (a.id === selectedId ? { ...a, color: c.hex } : a))
                        );
                      }
                    }}
                    title={c.name}
                    aria-label={`Color ${c.name}`}
                    className={`h-5 w-5 rounded-full border-2 transition-transform cursor-pointer ${
                      active ? 'scale-115 border-sky-400 ring-2 ring-sky-400/40' : 'border-white/30'
                    }`}
                    style={{ backgroundColor: c.hex }}
                  />
                );
              })}
            </div>

            {/* Size Presets */}
            <div className="flex items-center gap-1">
              <span className="mr-0.5 font-bold" style={{ color: 'var(--theme-sub)' }}>
                Size
              </span>
              {SIZE_PRESETS.map((s) => {
                const active = sizeId === s.id;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => {
                      setSizeId(s.id);
                      if (editingText) {
                        setEditingText((prev) => (prev ? { ...prev, fontSize: s.font } : null));
                      } else if (selectedId) {
                        pushUndoSnapshot(annotations);
                        setRedoStack([]);
                        setAnnotations((prev) =>
                          prev.map((a) => {
                            if (a.id !== selectedId) return a;
                            if (a.type === 'text') return { ...a, fontSize: s.font, strokeWidth: s.stroke };
                            if (a.type === 'badge') return { ...a, radius: s.badge, strokeWidth: s.stroke };
                            return { ...a, strokeWidth: s.stroke };
                          })
                        );
                      }
                    }}
                    className="rounded-lg border px-2 py-0.5 text-[10px] font-extrabold cursor-pointer"
                    style={{
                      backgroundColor: active ? 'var(--theme-acc1)' : 'var(--theme-input)',
                      borderColor: active ? 'var(--theme-acc1)' : 'var(--theme-border)',
                      color: active ? '#ffffff' : 'var(--theme-sub)',
                    }}
                  >
                    {s.label}
                  </button>
                );
              })}
            </div>

            {showFillToggle && (
              <button
                type="button"
                onClick={() => {
                  const next = !fillShape;
                  setFillShape(next);
                  if (selectedAnn && (selectedAnn.type === 'rect' || selectedAnn.type === 'ellipse')) {
                    pushUndoSnapshot(annotations);
                    setRedoStack([]);
                    setAnnotations((prev) =>
                      prev.map((a) =>
                        a.id === selectedAnn.id && (a.type === 'rect' || a.type === 'ellipse')
                          ? { ...a, filled: next }
                          : a
                      )
                    );
                  }
                }}
                className="rounded-lg border px-2 py-0.5 text-[10px] font-bold cursor-pointer"
                style={{
                  backgroundColor: fillShape ? 'rgba(56, 189, 248, 0.2)' : 'var(--theme-input)',
                  borderColor: fillShape ? 'rgba(56, 189, 248, 0.5)' : 'var(--theme-border)',
                  color: fillShape ? '#7DD3FC' : 'var(--theme-sub)',
                }}
              >
                {fillShape ? 'Fill: ON' : 'Fill: OFF'}
              </button>
            )}

            {showTextToggle && (
              <button
                type="button"
                onClick={() => {
                  const next = !textBacking;
                  setTextBacking(next);
                  if (editingText) {
                    setEditingText((prev) => (prev ? { ...prev, bgBacking: next } : null));
                  } else if (selectedAnn && selectedAnn.type === 'text') {
                    pushUndoSnapshot(annotations);
                    setRedoStack([]);
                    setAnnotations((prev) =>
                      prev.map((a) =>
                        a.id === selectedAnn.id && a.type === 'text'
                          ? { ...a, bgBacking: next }
                          : a
                      )
                    );
                  }
                }}
                className="rounded-lg border px-2 py-0.5 text-[10px] font-bold cursor-pointer"
                style={{
                  backgroundColor: textBacking ? 'rgba(16, 185, 129, 0.2)' : 'var(--theme-input)',
                  borderColor: textBacking ? 'rgba(16, 185, 129, 0.5)' : 'var(--theme-border)',
                  color: textBacking ? '#6EE7B7' : 'var(--theme-sub)',
                }}
              >
                {textBacking ? 'Label Box: ON' : 'Label Box: OFF'}
              </button>
            )}

            {selectedAnn?.type === 'text' && (
              <button
                type="button"
                onClick={openSelectedTextEditor}
                className="rounded-lg border border-sky-500/45 bg-sky-500/15 px-2.5 py-0.5 text-[10px] font-bold text-sky-300 hover:bg-sky-500/25 cursor-pointer"
              >
                Edit Text
              </button>
            )}

            {selectedAnn?.type === 'badge' && (
              <label className="inline-flex items-center gap-1.5 text-[10px] font-bold" style={{ color: 'var(--theme-sub)' }}>
                Badge
                <input
                  type="text"
                  maxLength={3}
                  value={selectedAnn.label}
                  onChange={(e) => {
                    const val = e.target.value;
                    setAnnotations((prev) =>
                      prev.map((a) =>
                        a.id === selectedAnn.id && a.type === 'badge'
                          ? { ...a, label: val || '1' }
                          : a
                      )
                    );
                  }}
                  className="w-11 rounded-md border px-1.5 py-0.5 text-center text-[10px] font-bold outline-none"
                  style={{
                    backgroundColor: 'var(--theme-input)',
                    borderColor: 'var(--theme-border)',
                    color: 'var(--theme-text)',
                  }}
                />
              </label>
            )}
          </div>

          <div className="flex items-center gap-2">
            {selectedAnn && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="inline-flex items-center gap-1 rounded-lg border border-rose-500/40 bg-rose-500/15 px-2.5 py-0.5 text-[10px] font-bold text-rose-300 hover:bg-rose-500/25 cursor-pointer"
              >
                <Trash2 className="h-3 w-3" />
                Delete Selected
              </button>
            )}
            <button
              type="button"
              onClick={handleClearAll}
              disabled={annotations.length === 0}
              className="rounded-lg border px-2.5 py-0.5 text-[10px] font-bold disabled:opacity-40 hover:bg-white/10 cursor-pointer"
              style={{ borderColor: 'var(--theme-border)', color: 'var(--theme-sub)' }}
            >
              Clear All
            </button>
          </div>
        </div>

        {/* Canvas Workspace */}
        <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-auto bg-black/50 p-4">
          {loadError ? (
            <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 text-xs text-rose-300">
              {loadError}
            </div>
          ) : !imgSize ? (
            <div className="text-xs" style={{ color: 'var(--theme-sub)' }}>
              Loading screenshot...
            </div>
          ) : (
            <div className="relative inline-block max-w-full shadow-2xl">
              <canvas
                ref={canvasRef}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onDoubleClick={handleDoubleClick}
                className={`block max-h-[70vh] max-w-full rounded-xl border border-white/15 touch-none ${cursorClass}`}
                style={{ width: 'auto', height: 'auto' }}
              />

              {editingText && imgSize && (
                <div
                  className="absolute z-20"
                  style={{
                    left: `${(editingText.x / imgSize.w) * 100}%`,
                    top: `${(editingText.y / imgSize.h) * 100}%`,
                  }}
                >
                  <textarea
                    ref={textInputRef}
                    value={editingText.value}
                    rows={2}
                    placeholder="Type label..."
                    onChange={(e) =>
                      setEditingText((prev) => (prev ? { ...prev, value: e.target.value } : null))
                    }
                    onKeyDown={(e) => {
                      if (e.key === 'Enter' && !e.shiftKey) {
                        e.preventDefault();
                        commitPendingText(editingText);
                      } else if (e.key === 'Escape') {
                        e.preventDefault();
                        setEditingText(null);
                      }
                    }}
                    className="min-w-[160px] rounded-lg border-2 px-2 py-1 text-xs font-bold shadow-xl outline-none"
                    style={{
                      backgroundColor: editingText.bgBacking
                        ? editingText.color === '#0F172A'
                          ? 'rgba(248, 250, 252, 0.96)'
                          : 'rgba(9, 13, 22, 0.92)'
                        : 'rgba(0,0,0,0.45)',
                      borderColor: editingText.color,
                      color: editingText.color,
                    }}
                  />
                  <div className="mt-1 flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => commitPendingText(editingText)}
                      className="rounded-md bg-emerald-600 px-2 py-0.5 text-[10px] font-bold text-white cursor-pointer"
                    >
                      {editingText.id ? 'Update Text' : 'Add Text'}
                    </button>
                    <button
                      type="button"
                      onClick={() => setEditingText(null)}
                      className="rounded-md bg-slate-800 px-2 py-0.5 text-[10px] font-bold text-slate-200 cursor-pointer"
                    >
                      <X className="inline h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>

        {/* Footer Hint */}
        <div
          className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-t px-4 py-1.5 text-[10px]"
          style={{
            borderColor: 'var(--theme-border)',
            backgroundColor: 'var(--theme-panel)',
            color: 'var(--theme-sub)',
          }}
        >
          <span>
            {caption ? `Editing: ${caption}` : 'Use Select to click, move, resize corners/endpoints, recolor, or edit any saved annotation.'}
          </span>
          <span>Annotations stay editable when you reopen Annotate · Click Save Annotated when done</span>
        </div>
      </div>
    </div>,
    document.body
  );
};
