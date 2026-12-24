import JSZip from 'jszip';
import { jsPDF } from 'jspdf';
import type { ExcelPreviewResponse } from './wesmGenerators';

const A4_WIDTH_PT = 595.304;
const A4_HEIGHT_PT = 841.89;
const EXCEL_EPOCH_UTC_MS = Date.UTC(1899, 11, 30, 0, 0, 0, 0);
const EMU_PER_PT = 12700;

interface ParsedColor {
  rgb?: string;
  theme?: string;
  tint?: string;
  indexed?: string;
}

interface ParsedFont {
  name: string;
  sizePt: number;
  bold: boolean;
  italic: boolean;
  underline: boolean;
  color: string;
}

interface RichRun {
  text: string;
  font?: Partial<ParsedFont>;
}

interface ParsedBorderSide {
  style: string;
  color: string;
}

interface ParsedBorder {
  left?: ParsedBorderSide;
  right?: ParsedBorderSide;
  top?: ParsedBorderSide;
  bottom?: ParsedBorderSide;
}

interface ParsedXf {
  numFmtId: number;
  fontId: number;
  fillId: number;
  borderId: number;
  hAlign: string;
  vAlign: string;
  wrapText: boolean;
  indent: number;
}

interface MergedRange {
  r1: number; // 0-based
  c1: number;
  r2: number;
  c2: number;
}

interface CellAnchor {
  col: number;
  colOffEmu: number;
  row: number;
  rowOffEmu: number;
}

interface DrawingImage {
  src: string;
  from: CellAnchor;
  to?: CellAnchor;
  extCxEmu?: number;
  extCyEmu?: number;
  crop?: { l: number; t: number; r: number; b: number };
}

const INDEXED_COLORS: Record<number, string> = {
  0: '#000000',
  1: '#FFFFFF',
  2: '#FF0000',
  3: '#00FF00',
  4: '#0000FF',
  5: '#FFFF00',
  6: '#FF00FF',
  7: '#00FFFF',
  8: '#000000',
  9: '#FFFFFF',
  10: '#FF0000',
  11: '#00FF00',
  12: '#0000FF',
  13: '#FFFF00',
  14: '#FF00FF',
  15: '#00FFFF',
  16: '#800000',
  17: '#008000',
  18: '#000080',
  19: '#808000',
  20: '#800080',
  21: '#008080',
  22: '#C0C0C0',
  23: '#808080',
  24: '#9999FF',
  25: '#993366',
  26: '#FFFFCC',
  27: '#CCFFFF',
  28: '#660066',
  29: '#FF8080',
  30: '#0066CC',
  31: '#CCCCFF',
  32: '#000080',
  33: '#FF00FF',
  34: '#FFFF00',
  35: '#00FFFF',
  36: '#800080',
  37: '#800000',
  38: '#008080',
  39: '#0000FF',
  40: '#00CCFF',
  41: '#CCFFFF',
  42: '#CCFFCC',
  43: '#FFFF99',
  44: '#99CCFF',
  45: '#FF99CC',
  46: '#CC99FF',
  47: '#FFCC99',
  48: '#3366FF',
  49: '#33CCCC',
  50: '#99CC00',
  51: '#FFCC00',
  52: '#FF9900',
  53: '#FF6600',
  54: '#666699',
  55: '#969696',
  56: '#003366',
  57: '#339966',
  58: '#003300',
  59: '#333300',
  60: '#993300',
  61: '#993366',
  62: '#333399',
  63: '#333333',
  64: '#000000',
};

const DEFAULT_THEME_COLORS: Record<number, string> = {
  0: '#FFFFFF', // lt1
  1: '#000000', // dk1
  2: '#EEECE1', // lt2
  3: '#1F497D', // dk2
  4: '#4F81BD', // accent1
  5: '#C0504D', // accent2
  6: '#9BBB59', // accent3
  7: '#8064A2', // accent4
  8: '#4BACC6', // accent5
  9: '#F79646', // accent6
};

const BORDER_RANK: Record<string, number> = {
  none: 0,
  hair: 1,
  dotted: 2,
  dashed: 3,
  dashDot: 3,
  dashDotDot: 3,
  thin: 4,
  mediumDashed: 5,
  mediumDashDot: 5,
  mediumDashDotDot: 5,
  slantDashDot: 5,
  medium: 6,
  thick: 7,
  double: 8,
};

function colLettersToIndex(col: string): number {
  let idx = 0;
  for (let i = 0; i < col.length; i++) {
    idx = idx * 26 + (col.charCodeAt(i) - 64);
  }
  return idx - 1;
}

function parseCellRef(ref: string): { row: number; col: number } | null {
  const m = ref.match(/^([A-Z]+)(\d+)$/i);
  if (!m) return null;
  return {
    col: colLettersToIndex(m[1].toUpperCase()),
    row: parseInt(m[2], 10) - 1,
  };
}

function parseRangeRef(ref: string): MergedRange | null {
  const parts = ref.split(':');
  if (parts.length !== 2) return null;
  const a = parseCellRef(parts[0]);
  const b = parseCellRef(parts[1]);
  if (!a || !b) return null;
  return {
    r1: Math.min(a.row, b.row),
    c1: Math.min(a.col, b.col),
    r2: Math.max(a.row, b.row),
    c2: Math.max(a.col, b.col),
  };
}

function applyTint(hex: string, tintStr?: string): string {
  if (!tintStr) return hex;
  const tint = parseFloat(tintStr);
  if (!Number.isFinite(tint) || tint === 0) return hex;
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  let r = parseInt(clean.slice(0, 2), 16);
  let g = parseInt(clean.slice(2, 4), 16);
  let b = parseInt(clean.slice(4, 6), 16);
  if (tint > 0) {
    r = Math.round(r + (255 - r) * tint);
    g = Math.round(g + (255 - g) * tint);
    b = Math.round(b + (255 - b) * tint);
  } else {
    r = Math.round(r * (1 + tint));
    g = Math.round(g * (1 + tint));
    b = Math.round(b * (1 + tint));
  }
  const toHex = (n: number) => Math.max(0, Math.min(255, n)).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`;
}

function parseXmlDoc(xml: string): Document {
  return new DOMParser().parseFromString(xml, 'application/xml');
}

function getChildrenByLocalName(parent: Element | null | undefined, name: string): Element[] {
  if (!parent) return [];
  const out: Element[] = [];
  for (let i = 0; i < parent.children.length; i++) {
    const ch = parent.children[i];
    if (ch.localName === name) out.push(ch);
  }
  return out;
}

function getFirstChildByLocalName(parent: Element | null | undefined, name: string): Element | null {
  if (!parent) return null;
  for (let i = 0; i < parent.children.length; i++) {
    const ch = parent.children[i];
    if (ch.localName === name) return ch;
  }
  return null;
}

function isBoolXmlFlagOn(parent: Element | null, tag: string): boolean | undefined {
  const el = getFirstChildByLocalName(parent, tag);
  if (!el) return undefined;
  const val = el.getAttribute('val');
  if (val === null) return true;
  if (val === '0' || val === 'false' || val === 'none') return false;
  return true;
}

function resolveColor(el: Element | null, themeColors: Record<number, string>, fallback: string): string {
  if (!el) return fallback;
  const c: ParsedColor = {
    rgb: el.getAttribute('rgb') || undefined,
    theme: el.getAttribute('theme') || undefined,
    tint: el.getAttribute('tint') || undefined,
    indexed: el.getAttribute('indexed') || undefined,
  };
  if (c.rgb) {
    const hex = c.rgb.length === 8 ? c.rgb.slice(2) : c.rgb;
    if (/^[0-9A-Fa-f]{6}$/.test(hex)) return `#${hex}`;
  }
  if (c.theme !== undefined) {
    const idx = parseInt(c.theme, 10);
    const base = themeColors[idx] ?? DEFAULT_THEME_COLORS[idx] ?? fallback;
    return applyTint(base, c.tint);
  }
  if (c.indexed !== undefined) {
    const idx = parseInt(c.indexed, 10);
    if (INDEXED_COLORS[idx]) return INDEXED_COLORS[idx];
  }
  return fallback;
}

function parseThemeColors(themeXml: string | null): Record<number, string> {
  const out: Record<number, string> = { ...DEFAULT_THEME_COLORS };
  if (!themeXml) return out;
  try {
    const doc = parseXmlDoc(themeXml);
    const clrScheme = doc.getElementsByTagName('a:clrScheme')[0] || doc.getElementsByTagName('clrScheme')[0];
    if (!clrScheme) return out;
    // OOXML theme index mapping swaps lt1/dk1 and lt2/dk2
    const keys = ['lt1', 'dk1', 'lt2', 'dk2', 'accent1', 'accent2', 'accent3', 'accent4', 'accent5', 'accent6'];
    keys.forEach((k, idx) => {
      const node = getFirstChildByLocalName(clrScheme, k);
      if (!node) return;
      const srgb = getFirstChildByLocalName(node, 'srgbClr');
      const sys = getFirstChildByLocalName(node, 'sysClr');
      const val = srgb?.getAttribute('val') || sys?.getAttribute('lastClr');
      if (val && /^[0-9A-Fa-f]{6}$/.test(val)) {
        out[idx] = `#${val}`;
      }
    });
  } catch {
    // Keep defaults
  }
  return out;
}

function parseFontElement(el: Element, themeColors: Record<number, string>): Partial<ParsedFont> {
  const szEl = getFirstChildByLocalName(el, 'sz');
  const nameEl = getFirstChildByLocalName(el, 'name') || getFirstChildByLocalName(el, 'rFont');
  const colEl = getFirstChildByLocalName(el, 'color');
  const font: Partial<ParsedFont> = {};
  const rawName = nameEl?.getAttribute('val')?.trim();
  if (rawName) font.name = rawName;
  const sz = szEl ? parseFloat(szEl.getAttribute('val') || '') : NaN;
  if (Number.isFinite(sz) && sz > 0) font.sizePt = sz;
  const bold = isBoolXmlFlagOn(el, 'b');
  if (bold !== undefined) font.bold = bold;
  const italic = isBoolXmlFlagOn(el, 'i');
  if (italic !== undefined) font.italic = italic;
  const underline = isBoolXmlFlagOn(el, 'u');
  if (underline !== undefined) font.underline = underline;
  if (colEl) font.color = resolveColor(colEl, themeColors, '#000000');
  return font;
}

function excelColWidthToPt(charWidth: number): number {
  // Standard Excel MDW = 7px at 96dpi
  const px =
    charWidth < 1
      ? Math.round(charWidth * 12)
      : Math.trunc(((256 * charWidth + Math.trunc(128 / 7)) / 256) * 7);
  return (px * 72) / 96;
}

function formatExcelNumber(raw: string, numFmtId: number, fmtCode: string): string {
  const n = Number(raw);
  if (!Number.isFinite(n)) return raw;
  const code = (fmtCode || '').toLowerCase();

  const isDate =
    numFmtId === 14 ||
    numFmtId === 15 ||
    numFmtId === 16 ||
    numFmtId === 17 ||
    numFmtId === 22 ||
    (code.includes('y') && code.includes('d')) ||
    (code.includes('m') && code.includes('d') && !code.includes('h:'));
  const isTime =
    numFmtId === 18 ||
    numFmtId === 19 ||
    numFmtId === 20 ||
    numFmtId === 21 ||
    (code.includes('h') && code.includes('m') && !code.includes('y'));

  if (isDate || isTime) {
    const dt = new Date(EXCEL_EPOCH_UTC_MS + n * 86_400_000);
    const m = dt.getUTCMonth() + 1;
    const d = dt.getUTCDate();
    const mm = String(m).padStart(2, '0');
    const dd = String(d).padStart(2, '0');
    const yyyy = dt.getUTCFullYear();
    const hh = String(dt.getUTCHours()).padStart(2, '0');
    const mi = String(dt.getUTCMinutes()).padStart(2, '0');
    if (isDate && isTime) return `${mm}/${dd}/${yyyy} ${hh}:${mi}`;
    if (isTime) return `${hh}:${mi}`;
    if (numFmtId === 14 && !fmtCode) return `${m}/${d}/${yyyy}`;
    return `${mm}/${dd}/${yyyy}`;
  }

  if (code.includes('0.00') || numFmtId === 2 || numFmtId === 4) {
    return n.toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  }
  if (code.includes('0.0') && !code.includes('0.00')) {
    return n.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  }
  if (numFmtId === 3 || code.includes('#,##0')) {
    return Math.round(n).toLocaleString('en-US');
  }
  if (Number.isInteger(n)) return String(n);
  return String(Math.round(n * 100) / 100);
}

function buildCanvasFont(f: ParsedFont, scale = 1): string {
  const family = `"${f.name.trim()}", Calibri, "Segoe UI", Arial, sans-serif`;
  // Canvas is scaled by dpiScale so 1 CSS px unit === 1 typographic point (pt).
  // Using "pt" here would multiply font size by 96/72 (1.333x) and clip text out of cells.
  const sizePx = Math.max(4, f.sizePt * scale);
  return `${f.italic ? 'italic ' : ''}${f.bold ? 'bold ' : ''}${sizePx.toFixed(3)}px ${family}`;
}

interface StyledToken {
  text: string;
  font: ParsedFont;
  width: number;
  isNewline?: boolean;
  isSpace?: boolean;
}

function layoutRichLines(
  ctx: CanvasRenderingContext2D,
  runs: RichRun[],
  baseFont: ParsedFont,
  maxWidth: number,
  wrap: boolean,
  scale = 1
): StyledToken[][] {
  const tokens: StyledToken[] = [];
  for (const run of runs) {
    const f: ParsedFont = {
      name: run.font?.name ?? baseFont.name,
      sizePt: run.font?.sizePt ?? baseFont.sizePt,
      bold: run.font?.bold ?? baseFont.bold,
      italic: run.font?.italic ?? baseFont.italic,
      underline: run.font?.underline ?? baseFont.underline,
      color: run.font?.color ?? baseFont.color,
    };
    ctx.font = buildCanvasFont(f, scale);
    const normalized = run.text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    const pieces = normalized.split(/(\n|\s+)/);
    for (const p of pieces) {
      if (!p) continue;
      if (p === '\n') {
        tokens.push({ text: '\n', font: f, width: 0, isNewline: true });
      } else if (/^\s+$/.test(p)) {
        tokens.push({ text: p, font: f, width: ctx.measureText(p).width, isSpace: true });
      } else {
        tokens.push({ text: p, font: f, width: ctx.measureText(p).width });
      }
    }
  }

  const lines: StyledToken[][] = [];
  let cur: StyledToken[] = [];
  let curW = 0;

  const flush = () => {
    while (cur.length > 0 && cur[cur.length - 1].isSpace) {
      cur.pop();
    }
    lines.push(cur);
    cur = [];
    curW = 0;
  };

  for (const tok of tokens) {
    if (tok.isNewline) {
      flush();
      continue;
    }
    if (!wrap) {
      cur.push(tok);
      curW += tok.width;
      continue;
    }
    if (tok.isSpace && cur.length === 0) continue;
    if (cur.length > 0 && !tok.isSpace && curW + tok.width > maxWidth) {
      flush();
    }
    if (tok.isSpace && cur.length === 0) continue;
    cur.push(tok);
    curW += tok.width;
  }
  if (cur.length > 0 || lines.length === 0) flush();
  return lines;
}

function pickStrongerBorder(
  a: ParsedBorderSide | undefined,
  b: ParsedBorderSide | undefined
): ParsedBorderSide | undefined {
  if (!a || !a.style || a.style === 'none') return b;
  if (!b || !b.style || b.style === 'none') return a;
  return (BORDER_RANK[b.style] ?? 0) > (BORDER_RANK[a.style] ?? 0) ? b : a;
}

function drawBorderSide(
  ctx: CanvasRenderingContext2D,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  side: ParsedBorderSide | undefined
) {
  if (!side || !side.style || side.style === 'none') return;
  ctx.save();
  ctx.strokeStyle = side.color || '#000000';
  ctx.lineCap = 'square';
  let lw = 0.65;
  if (side.style === 'medium' || side.style === 'mediumDashed' || side.style === 'mediumDashDot' || side.style === 'mediumDashDotDot') {
    lw = 1.45;
  } else if (side.style === 'thick') {
    lw = 2.1;
  } else if (side.style === 'hair') {
    lw = 0.38;
  }
  ctx.lineWidth = lw;
  if (side.style === 'dashed' || side.style === 'mediumDashed') ctx.setLineDash([3, 2]);
  else if (side.style === 'dotted') ctx.setLineDash([1, 1.5]);

  if (side.style === 'double') {
    const isHoriz = Math.abs(y1 - y2) < 0.01;
    const off = 0.95;
    ctx.lineWidth = 0.6;
    ctx.beginPath();
    ctx.moveTo(x1 - (isHoriz ? 0 : off), y1 - (isHoriz ? off : 0));
    ctx.lineTo(x2 - (isHoriz ? 0 : off), y2 - (isHoriz ? off : 0));
    ctx.stroke();
    ctx.beginPath();
    ctx.moveTo(x1 + (isHoriz ? 0 : off), y1 + (isHoriz ? off : 0));
    ctx.lineTo(x2 + (isHoriz ? 0 : off), y2 + (isHoriz ? off : 0));
    ctx.stroke();
  } else {
    ctx.beginPath();
    ctx.moveTo(x1, y1);
    ctx.lineTo(x2, y2);
    ctx.stroke();
  }
  ctx.restore();
}

function loadImage(dataUrl: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function resolveZipRelativePath(baseFilePath: string, target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  const parts = baseFilePath.split('/');
  parts.pop();
  for (const seg of target.split('/')) {
    if (seg === '.' || seg === '') continue;
    if (seg === '..') parts.pop();
    else parts.push(seg);
  }
  return parts.join('/');
}

function mimeForImagePath(path: string): string {
  const lower = path.toLowerCase();
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.gif')) return 'image/gif';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/png';
}

function parseAnchorCoords(el: Element | null): CellAnchor | null {
  if (!el) return null;
  const col = parseInt(getFirstChildByLocalName(el, 'col')?.textContent || '0', 10);
  const colOffEmu = parseInt(getFirstChildByLocalName(el, 'colOff')?.textContent || '0', 10);
  const row = parseInt(getFirstChildByLocalName(el, 'row')?.textContent || '0', 10);
  const rowOffEmu = parseInt(getFirstChildByLocalName(el, 'rowOff')?.textContent || '0', 10);
  if (!Number.isFinite(col) || !Number.isFinite(row)) return null;
  return {
    col,
    colOffEmu: Number.isFinite(colOffEmu) ? colOffEmu : 0,
    row,
    rowOffEmu: Number.isFinite(rowOffEmu) ? rowOffEmu : 0,
  };
}

async function parseSheetDrawings(
  zip: JSZip,
  ws: Element,
  sheetPath: string,
  includeSignature: boolean
): Promise<DrawingImage[]> {
  const drawingRef = getFirstChildByLocalName(ws, 'drawing');
  if (!drawingRef) return [];
  const drawingRid =
    drawingRef.getAttribute('r:id') ||
    drawingRef.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id');
  if (!drawingRid) return [];

  const sheetRelsPath = sheetPath.replace(/worksheets\/([^/]+)$/, 'worksheets/_rels/$1.rels');
  const sheetRelsXml = await zip.file(sheetRelsPath)?.async('string');
  if (!sheetRelsXml) return [];

  const sRelsDoc = parseXmlDoc(sheetRelsXml);
  let drawingTarget = '';
  for (const rel of getChildrenByLocalName(sRelsDoc.documentElement, 'Relationship')) {
    if (rel.getAttribute('Id') === drawingRid) {
      drawingTarget = rel.getAttribute('Target') || '';
      break;
    }
  }
  if (!drawingTarget) return [];

  const drawingPath = resolveZipRelativePath(sheetPath, drawingTarget);
  const drawingXml = await zip.file(drawingPath)?.async('string');
  if (!drawingXml) return [];

  const drawingRelsPath = drawingPath.replace(/drawings\/([^/]+)$/, 'drawings/_rels/$1.rels');
  const drawingRelsXml = await zip.file(drawingRelsPath)?.async('string');
  const relMap = new Map<string, string>();
  if (drawingRelsXml) {
    const dRelsDoc = parseXmlDoc(drawingRelsXml);
    for (const rel of getChildrenByLocalName(dRelsDoc.documentElement, 'Relationship')) {
      const id = rel.getAttribute('Id') || '';
      const target = rel.getAttribute('Target') || '';
      if (id && target) relMap.set(id, target);
    }
  }

  const out: DrawingImage[] = [];
  const dDoc = parseXmlDoc(drawingXml);
  for (const anchor of Array.from(dDoc.documentElement.children)) {
    const local = anchor.localName;
    if (local !== 'twoCellAnchor' && local !== 'oneCellAnchor') continue;
    const from = parseAnchorCoords(getFirstChildByLocalName(anchor, 'from'));
    if (!from) continue;
    const to = local === 'twoCellAnchor' ? parseAnchorCoords(getFirstChildByLocalName(anchor, 'to')) ?? undefined : undefined;
    const extEl = getFirstChildByLocalName(anchor, 'ext');
    const extCxEmu = extEl ? parseInt(extEl.getAttribute('cx') || '0', 10) : undefined;
    const extCyEmu = extEl ? parseInt(extEl.getAttribute('cy') || '0', 10) : undefined;

    const pic = getFirstChildByLocalName(anchor, 'pic');
    const blipFill = getFirstChildByLocalName(pic, 'blipFill');
    const blip = getFirstChildByLocalName(blipFill, 'blip');
    if (!blip) continue;
    const embedId =
      blip.getAttribute('r:embed') ||
      blip.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'embed');
    if (!embedId) continue;

    const target = relMap.get(embedId);
    if (!target) continue;
    const mediaPath = resolveZipRelativePath(drawingPath, target);
    // Skip dynamic signature image during live drag-preview (React overlays it separately)
    if (!includeSignature && mediaPath.toLowerCase().includes('image_sig')) continue;

    const mediaFile = zip.file(mediaPath);
    if (!mediaFile) continue;
    const bytes = await mediaFile.async('uint8array');
    const srcRect = getFirstChildByLocalName(blipFill, 'srcRect');
    const crop = srcRect
      ? {
          l: (parseInt(srcRect.getAttribute('l') || '0', 10) || 0) / 100000,
          t: (parseInt(srcRect.getAttribute('t') || '0', 10) || 0) / 100000,
          r: (parseInt(srcRect.getAttribute('r') || '0', 10) || 0) / 100000,
          b: (parseInt(srcRect.getAttribute('b') || '0', 10) || 0) / 100000,
        }
      : undefined;

    out.push({
      src: `data:${mimeForImagePath(mediaPath)};base64,${uint8ToBase64(bytes)}`,
      from,
      to,
      extCxEmu,
      extCyEmu,
      crop,
    });
  }
  return out;
}

interface RenderedSheetResult {
  canvas: HTMLCanvasElement;
  imageDataUrl: string;
  pageWidthPt: number;
  pageHeightPt: number;
  anchorXPt: number;
  anchorYPt: number;
  sheetScale: number;
}

/**
 * Core OOXML worksheet-to-canvas renderer driven directly by the actual Excel template XML.
 */
async function renderWorksheetToCanvas(params: {
  zip: JSZip;
  sheetPath: string;
  maxColCount: number;
  minRowCount: number;
  maxRowCap: number;
  anchorRowZero: number;
  includeSignature: boolean;
  dpiScale: number;
}): Promise<RenderedSheetResult> {
  const {
    zip,
    sheetPath,
    maxColCount,
    minRowCount,
    maxRowCap,
    anchorRowZero,
    includeSignature,
    dpiScale,
  } = params;
  const sheetXml = await zip.file(sheetPath)?.async('string');
  if (!sheetXml) {
    throw new Error(`Missing worksheet data (${sheetPath}) for preview.`);
  }

  const stylesXml = (await zip.file('xl/styles.xml')?.async('string')) ?? null;
  const themeXml = (await zip.file('xl/theme/theme1.xml')?.async('string')) ?? null;
  const sstXml = (await zip.file('xl/sharedStrings.xml')?.async('string')) ?? null;

  const themeColors = parseThemeColors(themeXml);

  // Parse sharedStrings including rich text runs
  const sharedStrings: RichRun[][] = [];
  if (sstXml) {
    const sstDoc = parseXmlDoc(sstXml);
    for (const si of getChildrenByLocalName(sstDoc.documentElement, 'si')) {
      const rNodes = getChildrenByLocalName(si, 'r');
      if (rNodes.length > 0) {
        const runs: RichRun[] = [];
        for (const rEl of rNodes) {
          const tEl = getFirstChildByLocalName(rEl, 't');
          const rPr = getFirstChildByLocalName(rEl, 'rPr');
          const txt = tEl?.textContent || '';
          if (txt) {
            runs.push({
              text: txt,
              font: rPr ? parseFontElement(rPr, themeColors) : undefined,
            });
          }
        }
        sharedStrings.push(runs);
      } else {
        const ts = si.getElementsByTagName('t');
        let text = '';
        for (let i = 0; i < ts.length; i++) text += ts[i].textContent || '';
        sharedStrings.push(text ? [{ text }] : []);
      }
    }
  }

  // Parse styles
  const numFmts: Record<number, string> = {};
  const fonts: ParsedFont[] = [];
  const fills: string[] = [];
  const borders: ParsedBorder[] = [];
  const cellXfs: ParsedXf[] = [];

  if (stylesXml) {
    const sDoc = parseXmlDoc(stylesXml);
    const root = sDoc.documentElement;

    for (const nf of getChildrenByLocalName(getFirstChildByLocalName(root, 'numFmts'), 'numFmt')) {
      const id = parseInt(nf.getAttribute('numFmtId') || '0', 10);
      numFmts[id] = nf.getAttribute('formatCode') || '';
    }

    for (const f of getChildrenByLocalName(getFirstChildByLocalName(root, 'fonts'), 'font')) {
      const parsed = parseFontElement(f, themeColors);
      fonts.push({
        name: parsed.name || 'Calibri',
        sizePt: parsed.sizePt || 11,
        bold: Boolean(parsed.bold),
        italic: Boolean(parsed.italic),
        underline: Boolean(parsed.underline),
        color: parsed.color || '#000000',
      });
    }

    for (const fl of getChildrenByLocalName(getFirstChildByLocalName(root, 'fills'), 'fill')) {
      const pf = getFirstChildByLocalName(fl, 'patternFill');
      const pType = pf?.getAttribute('patternType') || 'none';
      if (pType === 'solid') {
        const fg = getFirstChildByLocalName(pf, 'fgColor');
        fills.push(resolveColor(fg, themeColors, ''));
      } else {
        fills.push('');
      }
    }

    for (const br of getChildrenByLocalName(getFirstChildByLocalName(root, 'borders'), 'border')) {
      const parseSide = (tag: string): ParsedBorderSide | undefined => {
        const sEl = getFirstChildByLocalName(br, tag);
        const st = sEl?.getAttribute('style') || '';
        if (!st || st === 'none') return undefined;
        return {
          style: st,
          color: resolveColor(getFirstChildByLocalName(sEl, 'color'), themeColors, '#000000'),
        };
      };
      borders.push({
        left: parseSide('left'),
        right: parseSide('right'),
        top: parseSide('top'),
        bottom: parseSide('bottom'),
      });
    }

    for (const xf of getChildrenByLocalName(getFirstChildByLocalName(root, 'cellXfs'), 'xf')) {
      const align = getFirstChildByLocalName(xf, 'alignment');
      const hAlign = align?.getAttribute('horizontal') || '';
      cellXfs.push({
        numFmtId: parseInt(xf.getAttribute('numFmtId') || '0', 10),
        fontId: parseInt(xf.getAttribute('fontId') || '0', 10),
        fillId: parseInt(xf.getAttribute('fillId') || '0', 10),
        borderId: parseInt(xf.getAttribute('borderId') || '0', 10),
        hAlign,
        vAlign: align?.getAttribute('vertical') || 'bottom',
        wrapText: align?.getAttribute('wrapText') === '1' || hAlign === 'justify',
        indent: parseInt(align?.getAttribute('indent') || '0', 10) || 0,
      });
    }
  }

  // Parse worksheet metadata
  const doc = parseXmlDoc(sheetXml);
  const ws = doc.documentElement;

  const fmtPr = getFirstChildByLocalName(ws, 'sheetFormatPr');
  const defaultRowHt = parseFloat(fmtPr?.getAttribute('defaultRowHeight') || '15') || 15;
  const defaultColChars = parseFloat(fmtPr?.getAttribute('defaultColWidth') || '8.43') || 8.43;

  const marginsEl = getFirstChildByLocalName(ws, 'pageMargins');
  const marginLeftPt = (parseFloat(marginsEl?.getAttribute('left') || '0.7') || 0.7) * 72;
  const marginRightPt = (parseFloat(marginsEl?.getAttribute('right') || '0.7') || 0.7) * 72;
  const marginTopPt = (parseFloat(marginsEl?.getAttribute('top') || '0.75') || 0.75) * 72;
  const marginBottomPt = (parseFloat(marginsEl?.getAttribute('bottom') || '0.75') || 0.75) * 72;

  const printOpts = getFirstChildByLocalName(ws, 'printOptions');
  const horizontalCentered = printOpts?.getAttribute('horizontalCentered') === '1';
  const verticalCentered = printOpts?.getAttribute('verticalCentered') === '1';

  const sheetPr = getFirstChildByLocalName(ws, 'sheetPr');
  const pageSetUpPr = getFirstChildByLocalName(sheetPr, 'pageSetUpPr');
  const fitToPage = pageSetUpPr?.getAttribute('fitToPage') === '1';
  const pageSetup = getFirstChildByLocalName(ws, 'pageSetup');
  const xmlScale = pageSetup ? parseFloat(pageSetup.getAttribute('scale') || '') : NaN;

  const colWidthsPt: number[] = [];
  for (let c = 0; c < maxColCount; c++) {
    colWidthsPt.push(excelColWidthToPt(defaultColChars));
  }
  const colsEl = getFirstChildByLocalName(ws, 'cols');
  for (const colEl of getChildrenByLocalName(colsEl, 'col')) {
    const minC = parseInt(colEl.getAttribute('min') || '1', 10) - 1;
    const maxC = parseInt(colEl.getAttribute('max') || '1', 10) - 1;
    const w = parseFloat(colEl.getAttribute('width') || '');
    if (Number.isFinite(w) && w > 0) {
      const pt = excelColWidthToPt(w);
      for (let c = Math.max(0, minC); c <= Math.min(maxColCount - 1, maxC); c++) {
        colWidthsPt[c] = pt;
      }
    }
  }

  // Parse merges
  const mergeMap = new Map<string, MergedRange>();
  const mergeIdMap = new Map<string, number>();
  const skipMap = new Set<string>();
  const mergeCellsEl = getFirstChildByLocalName(ws, 'mergeCells');
  let mIdx = 0;
  for (const mc of getChildrenByLocalName(mergeCellsEl, 'mergeCell')) {
    const rg = parseRangeRef(mc.getAttribute('ref') || '');
    if (!rg) continue;
    mIdx += 1;
    mergeMap.set(`${rg.r1},${rg.c1}`, rg);
    for (let r = rg.r1; r <= rg.r2; r++) {
      for (let c = rg.c1; c <= rg.c2; c++) {
        mergeIdMap.set(`${r},${c}`, mIdx);
        if (r !== rg.r1 || c !== rg.c1) skipMap.add(`${r},${c}`);
      }
    }
  }

  // Parse rows and cells (keep xfId on ALL cells so merged edge borders render identically to Excel)
  interface CellData {
    runs: RichRun[];
    xfId: number;
    isNumeric: boolean;
  }
  const rowHeightsPt = new Map<number, number>();
  const cells = new Map<string, CellData>();
  let maxRow = minRowCount;

  const sheetData = getFirstChildByLocalName(ws, 'sheetData');
  for (const rowEl of getChildrenByLocalName(sheetData, 'row')) {
    const rIdx = parseInt(rowEl.getAttribute('r') || '1', 10) - 1;
    if (rowEl.getAttribute('hidden') === '1') {
      rowHeightsPt.set(rIdx, 0);
      continue;
    }
    const htAttr = rowEl.getAttribute('ht');
    if (htAttr) {
      const ht = parseFloat(htAttr);
      if (Number.isFinite(ht) && ht >= 0) rowHeightsPt.set(rIdx, ht);
    }

    for (const cEl of getChildrenByLocalName(rowEl, 'c')) {
      const ref = cEl.getAttribute('r') || '';
      const pos = parseCellRef(ref);
      if (!pos || pos.col >= maxColCount) continue;
      const t = cEl.getAttribute('t') || '';
      const sAttr = cEl.getAttribute('s');
      const xfId = sAttr ? parseInt(sAttr, 10) : 0;
      const xf = cellXfs[xfId];

      let runs: RichRun[] = [];
      let isNumeric = false;
      if (t === 's') {
        const vText = getFirstChildByLocalName(cEl, 'v')?.textContent || '';
        const idx = parseInt(vText, 10);
        runs = sharedStrings[idx] ?? [];
      } else if (t === 'inlineStr') {
        const isEl = getFirstChildByLocalName(cEl, 'is');
        const ts = isEl ? isEl.getElementsByTagName('t') : [];
        let txt = '';
        for (let i = 0; i < ts.length; i++) txt += ts[i].textContent || '';
        if (txt) runs = [{ text: txt }];
      } else if (t === 'str') {
        const txt = getFirstChildByLocalName(cEl, 'v')?.textContent || '';
        if (txt) runs = [{ text: txt }];
      } else if (t === 'b') {
        runs = [{ text: getFirstChildByLocalName(cEl, 'v')?.textContent === '1' ? 'TRUE' : 'FALSE' }];
      } else {
        const vText = getFirstChildByLocalName(cEl, 'v')?.textContent || '';
        if (vText !== '') {
          isNumeric = true;
          runs = [{ text: formatExcelNumber(vText, xf?.numFmtId || 0, numFmts[xf?.numFmtId || 0] || '') }];
        }
      }

      if (runs.length > 0 || (xf && (xf.fillId > 0 || xf.borderId > 0))) {
        cells.set(`${pos.row},${pos.col}`, { runs, xfId, isNumeric });
        if (runs.length > 0 && pos.row + 1 > maxRow && pos.row < maxRowCap) maxRow = pos.row + 1;
      }
    }
  }

  maxRow = Math.max(minRowCount, Math.min(maxRow, maxRowCap));

  const colX: number[] = [0];
  for (let c = 0; c < maxColCount; c++) {
    colX.push(colX[c] + colWidthsPt[c]);
  }
  const totalSheetW = colX[maxColCount];

  const rowY: number[] = [0];
  for (let r = 0; r < maxRow; r++) {
    rowY.push(rowY[r] + (rowHeightsPt.get(r) ?? defaultRowHt));
  }
  const totalSheetH = rowY[maxRow];

  const printableW = A4_WIDTH_PT - marginLeftPt - marginRightPt;
  const printableH = A4_HEIGHT_PT - marginTopPt - marginBottomPt;
  let sheetScale = 1.0;
  if (fitToPage) {
    sheetScale = Math.min(1.0, printableW / Math.max(1, totalSheetW), printableH / Math.max(1, totalSheetH));
  } else if (Number.isFinite(xmlScale) && xmlScale > 10 && xmlScale <= 400) {
    sheetScale = xmlScale / 100;
  } else {
    sheetScale = Math.min(1.0, printableW / Math.max(1, totalSheetW));
  }

  const sheetOffsetX = horizontalCentered
    ? Math.max(0, (printableW - totalSheetW * sheetScale) / 2)
    : 0;
  const sheetOffsetY = verticalCentered
    ? Math.max(0, (printableH - totalSheetH * sheetScale) / 2)
    : 0;

  const originX = marginLeftPt + sheetOffsetX;
  const originY = marginTopPt + sheetOffsetY;

  const drawings = await parseSheetDrawings(zip, ws, sheetPath, includeSignature);

  // Render crisp Retina A4 portrait canvas
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(A4_WIDTH_PT * dpiScale);
  canvas.height = Math.round(A4_HEIGHT_PT * dpiScale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Canvas 2D context is unavailable for sheet preview.');
  }

  ctx.fillStyle = '#FFFFFF';
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  ctx.save();
  ctx.scale(dpiScale, dpiScale);
  ctx.translate(originX, originY);
  ctx.scale(sheetScale, sheetScale);

  // 1. Cell fills
  for (let r = 0; r < maxRow; r++) {
    for (let c = 0; c < maxColCount; c++) {
      if (skipMap.has(`${r},${c}`)) continue;
      const cell = cells.get(`${r},${c}`);
      const xf = cell ? cellXfs[cell.xfId] : undefined;
      const fill = xf ? fills[xf.fillId] : '';
      if (!fill) continue;
      const rg = mergeMap.get(`${r},${c}`);
      const x = colX[c];
      const y = rowY[r];
      const w = rg
        ? (colX[Math.min(rg.c2 + 1, maxColCount)] ?? colX[maxColCount]) - colX[rg.c1]
        : colWidthsPt[c];
      const h = rg
        ? (rowY[Math.min(rg.r2 + 1, maxRow)] ?? rowY[maxRow]) - rowY[rg.r1]
        : rowY[r + 1] - rowY[r];
      ctx.fillStyle = fill;
      ctx.fillRect(x, y, w, h);
    }
  }

  // 2. Shared-edge borders (merges keep exterior borders from ALL edge cells; precedence matches Excel)
  const getBorder = (r: number, c: number): ParsedBorder | undefined => {
    if (r < 0 || c < 0 || r >= maxRow || c >= maxColCount) return undefined;
    const cell = cells.get(`${r},${c}`);
    if (!cell) return undefined;
    const xf = cellXfs[cell.xfId];
    return xf ? borders[xf.borderId] : undefined;
  };
  const sameMerge = (r1: number, c1: number, r2: number, c2: number): boolean => {
    const a = mergeIdMap.get(`${r1},${c1}`);
    const b = mergeIdMap.get(`${r2},${c2}`);
    return Boolean(a && b && a === b);
  };

  // Horizontal grid edges (between row r-1 and row r)
  for (let r = 0; r <= maxRow; r++) {
    for (let c = 0; c < maxColCount; c++) {
      if (r > 0 && r < maxRow && sameMerge(r - 1, c, r, c)) continue;
      const side = pickStrongerBorder(getBorder(r - 1, c)?.bottom, getBorder(r, c)?.top);
      if (side) drawBorderSide(ctx, colX[c], rowY[r], colX[c + 1], rowY[r], side);
    }
  }

  // Vertical grid edges (between col c-1 and col c)
  for (let r = 0; r < maxRow; r++) {
    for (let c = 0; c <= maxColCount; c++) {
      if (c > 0 && c < maxColCount && sameMerge(r, c - 1, r, c)) continue;
      const side = pickStrongerBorder(getBorder(r, c - 1)?.right, getBorder(r, c)?.left);
      if (side) drawBorderSide(ctx, colX[c], rowY[r], colX[c], rowY[r + 1], side);
    }
  }

  // 3. Embedded template drawings anchored via OOXML drawing*.xml
  for (const d of drawings) {
    const img = await loadImage(d.src);
    if (!img) continue;
    const x1 = (colX[d.from.col] ?? 0) + d.from.colOffEmu / EMU_PER_PT;
    const y1 = (rowY[d.from.row] ?? 0) + d.from.rowOffEmu / EMU_PER_PT;
    let w = 0;
    let h = 0;
    if (d.to) {
      const x2 = (colX[d.to.col] ?? colX[maxColCount]) + d.to.colOffEmu / EMU_PER_PT;
      const y2 = (rowY[d.to.row] ?? rowY[maxRow]) + d.to.rowOffEmu / EMU_PER_PT;
      w = Math.max(1, x2 - x1);
      h = Math.max(1, y2 - y1);
    } else {
      w = Math.max(1, (d.extCxEmu || 0) / EMU_PER_PT);
      h = Math.max(1, (d.extCyEmu || 0) / EMU_PER_PT);
    }
    if (d.crop) {
      const sx = d.crop.l * img.width;
      const sy = d.crop.t * img.height;
      const sw = Math.max(1, img.width * (1 - d.crop.l - d.crop.r));
      const sh = Math.max(1, img.height * (1 - d.crop.t - d.crop.b));
      ctx.drawImage(img, sx, sy, sw, sh, x1, y1, w, h);
    } else {
      ctx.drawImage(img, x1, y1, w, h);
    }
  }

  // 4. Cell text with rich-text runs
  for (let r = 0; r < maxRow; r++) {
    for (let c = 0; c < maxColCount; c++) {
      if (skipMap.has(`${r},${c}`)) continue;
      const cell = cells.get(`${r},${c}`);
      if (!cell || cell.runs.length === 0) continue;
      const xf = cellXfs[cell.xfId];
      const baseFont: ParsedFont = (xf ? fonts[xf.fontId] : null) ?? {
        name: 'Calibri',
        sizePt: 11,
        bold: false,
        italic: false,
        underline: false,
        color: '#000000',
      };
      const rg = mergeMap.get(`${r},${c}`);
      const x = colX[c];
      const y = rowY[r];
      const w = rg
        ? (colX[Math.min(rg.c2 + 1, maxColCount)] ?? colX[maxColCount]) - colX[rg.c1]
        : colWidthsPt[c];
      const h = rg
        ? (rowY[Math.min(rg.r2 + 1, maxRow)] ?? rowY[maxRow]) - rowY[rg.r1]
        : rowY[r + 1] - rowY[r];

      // Allow unmerged non-wrapped text to overflow empty neighboring cells like Excel
      let clipX = x;
      let clipW = w;
      const effHAlign = xf?.hAlign === 'justify' ? 'left' : xf?.hAlign || (cell.isNumeric ? 'right' : 'left');
      const isCellEmpty = (rowIdx: number, colIdx: number) => {
        const neighbor = cells.get(`${rowIdx},${colIdx}`);
        return !neighbor || neighbor.runs.length === 0;
      };
      if (!rg && !xf?.wrapText) {
        if (effHAlign === 'left' || effHAlign === 'center') {
          for (let nc = c + 1; nc < maxColCount; nc++) {
            if (!isCellEmpty(r, nc)) break;
            clipW += colWidthsPt[nc];
          }
        }
        if (effHAlign === 'right' || effHAlign === 'center') {
          for (let pc = c - 1; pc >= 0; pc--) {
            if (!isCellEmpty(r, pc)) break;
            clipX -= colWidthsPt[pc];
            clipW += colWidthsPt[pc];
          }
        }
      }

      const padX = 2.5 + (xf?.indent ? xf.indent * 6 : 0);
      const padY = 1.2;
      const vAlign = xf?.vAlign || 'bottom';
      const maxWrapW = Math.max(10, (xf?.wrapText ? w : clipW) - padX * 2);

      // Fit text cleanly when fallback fonts (e.g. Liberation Sans/DejaVu Sans) are slightly wider than Calibri
      let fontScale = 1;
      let lines: StyledToken[][] = [];
      let lineMetrics: { lineW: number; lineH: number; maxSz: number }[] = [];
      let totalTextH = 0;

      for (let attempt = 0; attempt < 10; attempt++) {
        lines = layoutRichLines(
          ctx,
          cell.runs,
          baseFont,
          maxWrapW,
          Boolean(xf?.wrapText),
          fontScale
        );
        lineMetrics = lines.map((line) => {
          const lineW = line.reduce((sum, t) => sum + t.width, 0);
          const maxSz = line.reduce((m, t) => Math.max(m, t.font.sizePt * fontScale), baseFont.sizePt * fontScale);
          return { lineW, lineH: maxSz * 1.18, maxSz };
        });
        totalTextH = lineMetrics.reduce((sum, m) => sum + m.lineH, 0);
        const maxLineW = lineMetrics.reduce((m, lm) => Math.max(m, lm.lineW), 0);

        const fitsH = totalTextH <= h - padY * 0.5;
        const fitsW = maxLineW <= Math.max(10, clipW - padX);
        if (fitsH && fitsW) break;
        if (fontScale <= 0.72) break;
        fontScale = Math.max(0.72, fontScale - 0.04);
      }

      let cursorY = y + h - totalTextH - padY;
      if (vAlign === 'top') cursorY = y + padY;
      else if (vAlign === 'center') cursorY = y + (h - totalTextH) / 2;

      ctx.save();
      ctx.beginPath();
      ctx.rect(clipX - 1, y - 1, clipW + 2, h + 2);
      ctx.clip();
      ctx.textBaseline = 'alphabetic';

      lines.forEach((line, li) => {
        const { lineW, lineH, maxSz } = lineMetrics[li];
        let tx = x + padX;
        if (effHAlign === 'center') tx = x + (w - lineW) / 2;
        else if (effHAlign === 'right') tx = x + w - lineW - padX;
        const baselineY = cursorY + maxSz * 0.92;

        for (const tok of line) {
          ctx.font = buildCanvasFont(tok.font, fontScale);
          ctx.fillStyle = tok.font.color || '#000000';
          ctx.fillText(tok.text, tx, baselineY);
          if (tok.font.underline && tok.text.trim()) {
            ctx.fillRect(tx, baselineY + 1.0, tok.width, 0.6);
          }
          tx += tok.width;
        }
        cursorY += lineH;
      });
      ctx.restore();
    }
  }

  ctx.restore();

  // Exact anchor coordinates matching ooxmlFiller.ts
  const anchorXPt = originX + colX[0] * sheetScale;
  const anchorYPt = originY + (rowY[anchorRowZero] ?? rowY[rowY.length - 1]) * sheetScale;

  return {
    canvas,
    imageDataUrl: canvas.toDataURL('image/png'),
    pageWidthPt: A4_WIDTH_PT,
    pageHeightPt: A4_HEIGHT_PT,
    anchorXPt,
    anchorYPt,
    sheetScale,
  };
}

export interface SheetPagePreview {
  pageNumber: number;
  sheetName: string;
  imageDataUrl: string;
  pageWidthPt: number;
  pageHeightPt: number;
  anchorXPt: number;
  anchorYPt: number;
  sheetScale: number;
  isSignatureTarget: boolean;
}

/**
 * Renders all template sheets matching the exported PDF page order.
 * Leaves the dynamic signature excluded so SignaturePositionModal overlays it live on the target page.
 */
export async function renderOoxmlAllSheetPreviews(params: {
  xlsxBytes: Uint8Array;
  mode: 'ser' | 'wer';
}): Promise<SheetPagePreview[]> {
  const { xlsxBytes, mode } = params;
  const zip = await JSZip.loadAsync(xlsxBytes);

  const specs =
    mode === 'ser'
      ? [
          {
            sheetName: 'Annex C-2 Significant Event Report',
            sheetPath: 'xl/worksheets/sheet2.xml',
            maxColCount: 7,
            minRowCount: 36,
            maxRowCap: 40,
            anchorRowZero: 31,
            isSignatureTarget: true,
          },
        ]
      : [
          {
            sheetName: 'Outage State',
            sheetPath: 'xl/worksheets/sheet1.xml',
            maxColCount: 10,
            minRowCount: 36,
            maxRowCap: 40,
            anchorRowZero: 0,
            isSignatureTarget: false,
          },
          {
            sheetName: 'Derated State',
            sheetPath: 'xl/worksheets/sheet2.xml',
            maxColCount: 14,
            minRowCount: 56,
            maxRowCap: 56,
            anchorRowZero: 0,
            isSignatureTarget: false,
          },
          {
            sheetName: 'Reserve Shutdown State',
            sheetPath: 'xl/worksheets/sheet3.xml',
            maxColCount: 8,
            minRowCount: 48,
            maxRowCap: 48,
            anchorRowZero: 0,
            isSignatureTarget: false,
          },
          {
            sheetName: 'Weekly Actual Generation',
            sheetPath: 'xl/worksheets/sheet4.xml',
            maxColCount: 6,
            minRowCount: 20,
            maxRowCap: 24,
            anchorRowZero: 16,
            isSignatureTarget: true,
          },
        ];

  const pages: SheetPagePreview[] = [];
  for (let i = 0; i < specs.length; i++) {
    const spec = specs[i];
    const rendered = await renderWorksheetToCanvas({
      zip,
      sheetPath: spec.sheetPath,
      maxColCount: spec.maxColCount,
      minRowCount: spec.minRowCount,
      maxRowCap: spec.maxRowCap,
      anchorRowZero: spec.anchorRowZero,
      includeSignature: false,
      dpiScale: 2,
    });
    pages.push({
      pageNumber: i + 1,
      sheetName: spec.sheetName,
      imageDataUrl: rendered.imageDataUrl,
      pageWidthPt: rendered.pageWidthPt,
      pageHeightPt: rendered.pageHeightPt,
      anchorXPt: rendered.anchorXPt,
      anchorYPt: rendered.anchorYPt,
      sheetScale: rendered.sheetScale,
      isSignatureTarget: spec.isSignatureTarget,
    });
  }
  return pages;
}

/**
 * Instant client-side OOXML worksheet preview matching the actual SER / WER template layout.
 * Leaves the signature layer excluded because SignaturePositionModal overlays the draggable image live.
 */
export async function renderOoxmlSheetPreview(params: {
  xlsxBytes: Uint8Array;
  mode: 'ser' | 'wer';
}): Promise<ExcelPreviewResponse> {
  const { xlsxBytes, mode } = params;
  const zip = await JSZip.loadAsync(xlsxBytes);
  const rendered = await renderWorksheetToCanvas({
    zip,
    sheetPath: mode === 'ser' ? 'xl/worksheets/sheet2.xml' : 'xl/worksheets/sheet4.xml',
    maxColCount: mode === 'ser' ? 7 : 6,
    minRowCount: mode === 'ser' ? 36 : 20,
    maxRowCap: mode === 'ser' ? 40 : 24,
    anchorRowZero: mode === 'ser' ? 31 : 16,
    includeSignature: false,
    dpiScale: 2,
  });

  return {
    imageDataUrl: rendered.imageDataUrl,
    pageWidthPt: rendered.pageWidthPt,
    pageHeightPt: rendered.pageHeightPt,
    anchorXPt: rendered.anchorXPt,
    anchorYPt: rendered.anchorYPt,
    sheetScale: rendered.sheetScale,
    pageCount: mode === 'ser' ? 1 : 4,
    renderedPage: mode === 'ser' ? 1 : 4,
  };
}

export interface WorkbookPageAnchor {
  pageNumber: number;
  pageWidthPt: number;
  pageHeightPt: number;
  anchorXPt: number;
  anchorYPt: number;
  isSignatureTarget: boolean;
}

export async function renderOoxmlWorkbookWithAnchors(params: {
  xlsxBytes: Uint8Array;
  mode: 'ser' | 'wer';
}): Promise<{ pdfBytes: Uint8Array; anchors: WorkbookPageAnchor[] }> {
  const { xlsxBytes, mode } = params;
  const zip = await JSZip.loadAsync(xlsxBytes);

  const sheets =
    mode === 'ser'
      ? [
          {
            sheetPath: 'xl/worksheets/sheet2.xml',
            maxColCount: 7,
            minRowCount: 36,
            maxRowCap: 40,
            anchorRowZero: 31,
            isSignatureTarget: true,
          },
        ]
      : [
          {
            sheetPath: 'xl/worksheets/sheet1.xml',
            maxColCount: 10,
            minRowCount: 36,
            maxRowCap: 40,
            anchorRowZero: 0,
            isSignatureTarget: false,
          },
          {
            sheetPath: 'xl/worksheets/sheet2.xml',
            maxColCount: 14,
            minRowCount: 56,
            maxRowCap: 56,
            anchorRowZero: 0,
            isSignatureTarget: false,
          },
          {
            sheetPath: 'xl/worksheets/sheet3.xml',
            maxColCount: 8,
            minRowCount: 48,
            maxRowCap: 48,
            anchorRowZero: 0,
            isSignatureTarget: false,
          },
          {
            sheetPath: 'xl/worksheets/sheet4.xml',
            maxColCount: 6,
            minRowCount: 20,
            maxRowCap: 24,
            anchorRowZero: 16,
            isSignatureTarget: true,
          },
        ];

  const doc = new jsPDF({
    orientation: 'portrait',
    unit: 'pt',
    format: [A4_WIDTH_PT, A4_HEIGHT_PT],
    compress: true,
  });

  const anchors: WorkbookPageAnchor[] = [];
  for (let i = 0; i < sheets.length; i++) {
    const spec = sheets[i];
    const rendered = await renderWorksheetToCanvas({
      zip,
      sheetPath: spec.sheetPath,
      maxColCount: spec.maxColCount,
      minRowCount: spec.minRowCount,
      maxRowCap: spec.maxRowCap,
      anchorRowZero: spec.anchorRowZero,
      includeSignature: true,
      dpiScale: 3,
    });
    if (i > 0) {
      doc.addPage([A4_WIDTH_PT, A4_HEIGHT_PT], 'portrait');
    }
    doc.addImage(
      rendered.imageDataUrl,
      'PNG',
      0,
      0,
      A4_WIDTH_PT,
      A4_HEIGHT_PT,
      undefined,
      'FAST'
    );
    anchors.push({
      pageNumber: i + 1,
      pageWidthPt: rendered.pageWidthPt,
      pageHeightPt: rendered.pageHeightPt,
      anchorXPt: rendered.anchorXPt,
      anchorYPt: rendered.anchorYPt,
      isSignatureTarget: spec.isSignatureTarget,
    });
  }

  return {
    pdfBytes: new Uint8Array(doc.output('arraybuffer')),
    anchors,
  };
}

/**
 * Browser fallback PDF exporter that renders the actual filled Excel template worksheets
 * (including embedded logos and e-signatures) into an A4 PDF when neither LibreOffice nor
 * Microsoft Excel is available on the server host.
 */
export async function renderOoxmlWorkbookToPdfBytes(params: {
  xlsxBytes: Uint8Array;
  mode: 'ser' | 'wer';
}): Promise<Uint8Array> {
  const { pdfBytes } = await renderOoxmlWorkbookWithAnchors(params);
  return pdfBytes;
}
