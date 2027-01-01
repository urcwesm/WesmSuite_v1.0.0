import * as XLSX from 'xlsx';
import JSZip from 'jszip';
import {
  ScannedSerEvent,
  SerFormData,
  SigPosition,
  UnitSpec,
  WerDayRow,
} from '../types/wesm';
import {
  addDaysIso,
  formatMmDdYyyy,
  formatMmDdYyyyCompact,
  formatUpperMonthDay,
  getMonthName,
  getShortMonthName,
  parseLocalIsoDate,
  toIsoDate,
} from './dateHelpers';
import {
  buildLogsheetFromTemplate,
  buildSerWorkbooksFromTemplate,
  buildWerFromTemplate,
  prepareSerExcelForPdf,
  prepareWerExcelForPdf,
} from './ooxmlFiller';
import {
  renderOoxmlAllSheetPreviews,
  renderOoxmlWorkbookWithAnchors,
  type SheetPagePreview,
  type WorkbookPageAnchor,
} from './ooxmlSheetPreview';
import {
  renderPdfBytesAllPages,
  stampSignatureOnPdfBytes,
} from './pdfPreviewClient';

export interface GeneratedFilePayload {
  fileName: string;
  fileType: 'xlsx' | 'pdf' | 'xml' | 'zip';
  blob: Blob;
  base64: string;
  sizeLabel: string;
}

function uint8ToBase64(bytes: Uint8Array): string {
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    const slice = bytes.subarray(i, i + chunk);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

export function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export function base64ToBlob(base64: string, mime: string): Blob {
  const bytes = base64ToUint8Array(base64);
  return new Blob([bytes.slice().buffer], { type: mime });
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${Math.max(1, Math.ceil(bytes / 1024))} KB`;
}

export function triggerBlobDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function bytesToXlsxPayload(bytes: Uint8Array, fileName: string): GeneratedFilePayload {
  const blob = new Blob([bytes.slice().buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  return {
    fileName,
    fileType: 'xlsx',
    blob,
    base64: uint8ToBase64(bytes),
    sizeLabel: formatFileSize(bytes.length),
  };
}

export interface ExcelPreviewResponse {
  imageDataUrl?: string;
  pdfBase64?: string;
  requestedPage?: number;
  mode?: 'ser' | 'wer';
  pageWidthPt: number;
  pageHeightPt: number;
  anchorXPt: number;
  anchorYPt: number;
  sheetScale: number;
  pageCount: number;
  renderedPage: number;
}

function bytesToPdfPayload(pdfBytes: Uint8Array, fileName: string): GeneratedFilePayload {
  const blob = new Blob([pdfBytes.slice().buffer], { type: 'application/pdf' });
  return {
    fileName,
    fileType: 'pdf',
    blob,
    base64: uint8ToBase64(pdfBytes),
    sizeLabel: formatFileSize(pdfBytes.length),
  };
}

export async function exportExcelBytesToCleanPdf(
  xlsxBytes: Uint8Array,
  pdfFileName: string,
  mode?: 'ser' | 'wer'
): Promise<{
  pdfBytes: Uint8Array;
  source: 'excel' | 'canvas';
  fallbackAnchors?: WorkbookPageAnchor[];
}> {
  try {
    const resp = await fetch('/api/export-excel-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        xlsxBase64: uint8ToBase64(xlsxBytes),
        fileName: pdfFileName,
      }),
    });
    if (resp.ok) {
      const pdfBytes = new Uint8Array(await resp.arrayBuffer());
      return { pdfBytes, source: 'excel' };
    }
    let errText = `HTTP ${resp.status}`;
    try {
      const data = (await resp.json()) as { error?: string };
      if (data?.error) errText = data.error;
    } catch {
      // keep HTTP status fallback
    }
    if (!mode) {
      throw new Error(`Excel PDF export failed (${errText})`);
    }
  } catch (err) {
    if (!mode) throw err;
  }

  const { pdfBytes, anchors } = await renderOoxmlWorkbookWithAnchors({ xlsxBytes, mode });
  return { pdfBytes, source: 'canvas', fallbackAnchors: anchors };
}

export async function buildAndRenderPreviewPages(params: {
  xlsxBytes: Uint8Array;
  mode: 'ser' | 'wer';
}): Promise<SheetPagePreview[]> {
  const { xlsxBytes, mode } = params;
  try {
    const resp = await fetch('/api/export-excel-pdf', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        xlsxBase64: uint8ToBase64(xlsxBytes),
        fileName: `preview_${mode}.pdf`,
      }),
    });
    if (resp.ok) {
      const pdfBytes = new Uint8Array(await resp.arrayBuffer());
      return await renderPdfBytesAllPages({ pdfBytes, mode });
    }
  } catch {
    // Fallback cleanly to instant OOXML canvas preview when host lacks LibreOffice/Excel
  }
  return renderOoxmlAllSheetPreviews({ xlsxBytes, mode });
}

export async function exportExcelBytesToPdf(
  xlsxBytes: Uint8Array,
  pdfFileName: string,
  mode?: 'ser' | 'wer'
): Promise<GeneratedFilePayload> {
  const { pdfBytes } = await exportExcelBytesToCleanPdf(xlsxBytes, pdfFileName, mode);
  return bytesToPdfPayload(pdfBytes, pdfFileName);
}

export async function renderExcelSheetPreview(params: {
  xlsxBytes: Uint8Array;
  page: number;
  mode: 'ser' | 'wer';
}): Promise<ExcelPreviewResponse> {
  const resp = await fetch('/api/render-excel-preview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      xlsxBase64: uint8ToBase64(params.xlsxBytes),
      page: params.page,
      mode: params.mode,
    }),
  });
  if (!resp.ok) {
    let errText = `HTTP ${resp.status}`;
    try {
      const data = (await resp.json()) as { error?: string };
      if (data?.error) errText = data.error;
    } catch {
      // keep HTTP status fallback
    }
    throw new Error(`Sheet preview render failed (${errText})`);
  }
  return (await resp.json()) as ExcelPreviewResponse;
}

export async function bundleFilesAsZip(
  files: GeneratedFilePayload[],
  zipName: string
): Promise<GeneratedFilePayload> {
  const zip = new JSZip();
  for (const f of files) {
    zip.file(f.fileName, f.blob);
  }
  const bytes = await zip.generateAsync({ type: 'uint8array' });
  const blob = new Blob([bytes.slice().buffer], { type: 'application/zip' });
  return {
    fileName: zipName,
    fileType: 'zip',
    blob,
    base64: uint8ToBase64(bytes),
    sizeLabel: formatFileSize(bytes.length),
  };
}

/**
 * Converts near-white pixels (R>225, G>225, B>225) to transparent PNG matching Get-TransparentSig
 */
export async function makeTransparentSignature(dataUrl: string): Promise<string> {
  if (!dataUrl || typeof Image === 'undefined') return '';
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(dataUrl);
        return;
      }
      ctx.drawImage(img, 0, 0);
      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
      const data = imgData.data;
      for (let i = 0; i < data.length; i += 4) {
        if (data[i] > 225 && data[i + 1] > 225 && data[i + 2] > 225) {
          data[i + 3] = 0;
        }
      }
      ctx.putImageData(imgData, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => resolve(dataUrl);
    img.src = dataUrl;
  });
}

/* ============================================================================
 * OPTION 1: WESM Daily Logsheet Multi-Sheet Workbook Generator (Original Template)
 * ============================================================================ */
export async function generateLogsheetWorkbook(
  startIso: string,
  endIso: string,
  customName: string
): Promise<{ payload: GeneratedFilePayload; sheetCount: number }> {
  const d1 = parseLocalIsoDate(startIso);
  const d2 = parseLocalIsoDate(endIso);

  const m1 = formatUpperMonthDay(d1);
  const m2 = formatUpperMonthDay(d2);
  const yr = d2.getFullYear();
  const baseName = customName.trim()
    ? customName.trim().replace(/\.(xlsx|xlsm)$/i, '')
    : `${m1} TO ${m2}(${yr})`;
  const fileName = `${baseName}.xlsx`;

  const { bytes, sheetCount } = await buildLogsheetFromTemplate({
    startIso,
    endIso,
  });

  return { payload: bytesToXlsxPayload(bytes, fileName), sheetCount };
}

/* ============================================================================
 * OPTION 2: Significant Event Report (SER) Excel & PDF Generator
 * ============================================================================ */
export function getUnitSpecs(selection: SerFormData['unitSelection']): UnitSpec[] {
  if (selection === 'unit1') {
    return [{ uNum: '1', cap: '30', fac: 'UNIT 1', tot: '30MW', uLbl: 'Unit 1' }];
  }
  if (selection === 'unit2') {
    return [{ uNum: '2', cap: '16', fac: 'UNIT 2', tot: '16MW', uLbl: 'Unit 2' }];
  }
  return [
    { uNum: '1', cap: '30', fac: 'UNIT 1', tot: '30MW', uLbl: 'Unit 1' },
    { uNum: '2', cap: '16', fac: 'UNIT 2', tot: '16MW', uLbl: 'Unit 2' },
  ];
}

export async function generateSerPackage(
  data: SerFormData
): Promise<GeneratedFilePayload[]> {
  const units = getUnitSpecs(data.unitSelection);
  const startDt = parseLocalIsoDate(data.startDate);
  startDt.setHours(data.startHour, data.startMinute, 0, 0);

  const isPreFinal =
    !data.endDate.trim() ||
    data.endHour === null ||
    data.endMinute === null ||
    data.stage === 'prefinal';

  let endDt: Date | null = null;
  if (!isPreFinal && data.endHour !== null && data.endMinute !== null) {
    endDt = parseLocalIsoDate(data.endDate);
    endDt.setHours(data.endHour, data.endMinute, 0, 0);
  }

  const fDS = formatMmDdYyyyCompact(startDt);

  const cleanSig =
    !isPreFinal && data.sigDataUrl ? await makeTransparentSignature(data.sigDataUrl) : '';
  const outputs: GeneratedFilePayload[] = [];

  for (const u of units) {
    const { annexBytes, serBytes, resumptionBytes } = await buildSerWorkbooksFromTemplate({
      unit: u,
      data,
      startDt,
      endDt,
    });

    outputs.push(
      bytesToXlsxPayload(annexBytes, `Annex C-2 Significant Event Report_${fDS}_${u.uLbl}.xlsx`)
    );
    outputs.push(
      bytesToXlsxPayload(serBytes, `Significant Event Report_${fDS}_${u.uLbl}.xlsx`)
    );

    if (resumptionBytes) {
      outputs.push(
        bytesToXlsxPayload(resumptionBytes, `Significant Event Report_Resumption _${fDS}_${u.uLbl}.xlsx`)
      );
    }

    if (!isPreFinal) {
      const annexPdfReady = await prepareSerExcelForPdf({ annexBytes });
      const pdfFileName = `Annex C-2 Significant Event Report_${fDS}_${u.uLbl}.pdf`;
      const unitSigPos = u.uNum === '1' ? data.sigPos : (data.sigPos2 ?? data.sigPos);
      const cleanPdf = await exportExcelBytesToCleanPdf(annexPdfReady, pdfFileName, 'ser');
      const finalPdfBytes = cleanSig
        ? await stampSignatureOnPdfBytes({
            pdfBytes: cleanPdf.pdfBytes,
            mode: 'ser',
            cleanSigDataUrl: cleanSig,
            sigPos: unitSigPos,
            fallbackAnchors: cleanPdf.fallbackAnchors,
          })
        : cleanPdf.pdfBytes;

      outputs.push(bytesToPdfPayload(finalPdfBytes, pdfFileName));
    }
  }

  return outputs;
}

/* ============================================================================
 * OPTION 3: PowerExport Parser, SER Scanner, & WER Excel/PDF Generator
 * ============================================================================ */
export interface PowerExportParseResult {
  validSheets: number;
  dayMap: Record<string, { v1: number; v2: number }>;
  incompleteDates: string[];
  missingDates: string[];
  errorMessage?: string;
}

function tryParseSheetDate(tabName: string, refYear: number): Date | null {
  const clean = tabName.trim();
  const hasExplicitYear = /\b\d{4}\b/.test(clean);
  if (hasExplicitYear) {
    const tryExplicit = Date.parse(clean);
    if (!Number.isNaN(tryExplicit)) {
      const dt = new Date(tryExplicit);
      return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
    }
  }
  const tryWithYear = Date.parse(`${clean}, ${refYear}`);
  if (!Number.isNaN(tryWithYear)) {
    const dt = new Date(tryWithYear);
    return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  }
  const tryRaw = Date.parse(clean);
  if (!Number.isNaN(tryRaw)) {
    const dt = new Date(tryRaw);
    return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  }
  return null;
}

export function parsePowerExportBuffer(
  buf: ArrayBuffer | Uint8Array,
  startIso: string
): PowerExportParseResult {
  const arr = buf instanceof Uint8Array ? buf : new Uint8Array(buf);
  const wb = XLSX.read(arr, { type: 'array', cellStyles: true });
  const dStart = parseLocalIsoDate(startIso);
  const dEnd = parseLocalIsoDate(addDaysIso(startIso, 6));

  let validSheets = 0;
  const dayMap: Record<string, { v1: number; v2: number }> = {};
  const incompleteDates: string[] = [];

  for (const sheetName of wb.SheetNames) {
    const ws = wb.Sheets[sheetName];
    if (!ws) continue;
    const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, {
      header: 1,
      range: 0,
      defval: null,
    });
    if (!aoa || aoa.length < 34) continue;

    // PowerExport template uses 1-based rows 6/7 cols F(5)/H(7), row 34 col A(0) = TOTAL
    const r6f = String(aoa[5]?.[5] ?? '');
    const r6h = String(aoa[5]?.[7] ?? '');
    const r7f = String(aoa[6]?.[5] ?? '');
    const r7h = String(aoa[6]?.[7] ?? '');
    const r34a = String(aoa[33]?.[0] ?? '').trim();

    const hasCols =
      (r6f.includes('16') && r6h.includes('30')) ||
      (r7f.toLowerCase().includes('generated') && r7h.toLowerCase().includes('generated'));
    const hasTotal = /^tot/i.test(r34a);

    if (!hasCols || !hasTotal) continue;
    validSheets++;

    const tabDate = tryParseSheetDate(sheetName, dStart.getFullYear());
    if (!tabDate || tabDate < dStart || tabDate > dEnd) continue;

    const rawV1 = String(aoa[33]?.[7] ?? '0').replace(/,/g, '');
    const rawV2 = String(aoa[33]?.[5] ?? '0').replace(/,/g, '');
    const v1 = Number.isFinite(parseFloat(rawV1)) ? Math.round(parseFloat(rawV1) * 100) / 100 : 0;
    const v2 = Number.isFinite(parseFloat(rawV2)) ? Math.round(parseFloat(rawV2) * 100) / 100 : 0;

    dayMap[toIsoDate(tabDate)] = { v1, v2 };

    // Check rows 10..33 (0-based 9..32) cols E(4), G(6), I(8) for null/empty or red font
    let isIncomplete = false;
    for (let r = 9; r <= 32; r++) {
      if (aoa[r]?.[4] == null || aoa[r]?.[6] == null || aoa[r]?.[8] == null) {
        isIncomplete = true;
        break;
      }
    }
    if (!isIncomplete) {
      const checkCells = ['F34', 'H34', 'E33', 'G33', 'I33', 'E25', 'I25'];
      for (const addr of checkCells) {
        const cell = ws[addr] as { s?: { font?: { color?: { rgb?: string } } } } | undefined;
        const rgb = cell?.s?.font?.color?.rgb || '';
        if (rgb.length >= 6) {
          const rVal = parseInt(rgb.slice(-6, -4), 16);
          const gVal = parseInt(rgb.slice(-4, -2), 16);
          if (rVal > 150 && gVal < 80) {
            isIncomplete = true;
            break;
          }
        }
      }
    }
    if (isIncomplete) {
      const label = formatMmDdYyyy(tabDate);
      if (!incompleteDates.includes(label)) incompleteDates.push(label);
    }
  }

  if (validSheets === 0) {
    return {
      validSheets: 0,
      dayMap: {},
      incompleteDates: [],
      missingDates: [],
      errorMessage:
        'Invalid template: could not verify 16MW/30MW columns (F/H) and TOTAL row (A34).',
    };
  }

  const missingDates: string[] = [];
  for (let i = 0; i < 7; i++) {
    const iso = addDaysIso(startIso, i);
    if (!dayMap[iso]) {
      missingDates.push(formatMmDdYyyy(parseLocalIsoDate(iso)));
    }
  }

  return { validSheets, dayMap, incompleteDates, missingDates };
}

export async function parsePowerExportFile(
  file: File,
  startIso: string
): Promise<PowerExportParseResult> {
  const buf = await file.arrayBuffer();
  return parsePowerExportBuffer(buf, startIso);
}

export type ScanSerInputItem =
  | File
  | { name: string; relativePath?: string; base64: string };

export interface WerScanDaySpec {
  monthFull: string;
  monthShort: string;
  dateTokens: string[];
  slashDate: string;
}

export function buildWerScanDaySpecs(startIso: string): WerScanDaySpec[] {
  const specs: WerScanDaySpec[] = [];
  for (let i = 0; i < 7; i++) {
    const dt = parseLocalIsoDate(addDaysIso(startIso, i));
    const mm = String(dt.getMonth() + 1).padStart(2, '0');
    const mNoPad = String(dt.getMonth() + 1);
    const dd = String(dt.getDate()).padStart(2, '0');
    const yyyy = String(dt.getFullYear());
    const ds8 = `${mm}${dd}${yyyy}`;
    const ds7 = `${mNoPad}${dd}${yyyy}`;
    specs.push({
      monthFull: getMonthName(dt),
      monthShort: getShortMonthName(dt),
      dateTokens: ds7 !== ds8 ? [ds8, ds7] : [ds8],
      slashDate: formatMmDdYyyy(dt),
    });
  }
  return specs;
}

const KNOWN_MONTH_SEGMENTS = [
  'january', 'jan', 'february', 'feb', 'march', 'mar', 'april', 'apr',
  'may', 'june', 'jun', 'july', 'jul', 'august', 'aug',
  'september', 'sep', 'sept', 'october', 'oct', 'november', 'nov', 'december', 'dec',
];

function isAnyKnownMonthSegment(seg: string): boolean {
  const lower = seg.trim().toLowerCase();
  if (!lower) return false;
  return KNOWN_MONTH_SEGMENTS.some((tok) =>
    tok.length <= 4 ? lower === tok : lower === tok || lower.includes(tok)
  );
}

function isMonthSegmentMatch(seg: string, monthFull: string, monthShort: string): boolean {
  const lower = seg.trim().toLowerCase();
  const mf = monthFull.trim().toLowerCase();
  const ms = monthShort.trim().toLowerCase();
  if (!lower || !mf) return false;
  return lower === mf || (Boolean(ms) && lower === ms) || lower.includes(mf);
}

function isDateSegmentMatch(seg: string, dateTokens: string[]): boolean {
  const trimmed = seg.trim();
  if (!trimmed) return false;
  return dateTokens.some(
    (tok) => trimmed === tok || new RegExp(`^${tok}(?:\\D|$)`).test(trimmed)
  );
}

const SHORT_MONTH_MAP: Record<string, number> = {
  jan: 1, january: 1, feb: 2, february: 2, mar: 3, march: 3, apr: 4, april: 4,
  may: 5, jun: 6, june: 6, jul: 7, july: 7, aug: 8, august: 8,
  sep: 9, sept: 9, september: 9, oct: 10, october: 10, nov: 11, november: 11, dec: 12, december: 12,
};

function normalizeExtractedDate(displayText: string, rawVal: unknown): string {
  if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal > 20000 && rawVal < 80000) {
    const epochUtc = Date.UTC(1899, 11, 30, 0, 0, 0, 0);
    const dt = new Date(epochUtc + Math.floor(rawVal) * 86_400_000);
    const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
    const dd = String(dt.getUTCDate()).padStart(2, '0');
    return `${mm}/${dd}/${dt.getUTCFullYear()}`;
  }
  const s = displayText.trim();
  if (!s) return '';
  // Strip optional trailing time portion (e.g. "12/15/2026 08:30 AM")
  const datePart = s.split(/\s+\d{1,2}:\d{2}/)[0].trim();
  const mdy = datePart.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (mdy) {
    const mm = mdy[1].padStart(2, '0');
    const dd = mdy[2].padStart(2, '0');
    const yyyy = mdy[3].length === 2 ? `20${mdy[3]}` : mdy[3];
    return `${mm}/${dd}/${yyyy}`;
  }
  const ymd = datePart.match(/^(\d{4})[/-](\d{1,2})[/-](\d{1,2})$/);
  if (ymd) {
    return `${ymd[2].padStart(2, '0')}/${ymd[3].padStart(2, '0')}/${ymd[1]}`;
  }
  const dMonY = datePart.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s,](\d{2,4})$/);
  if (dMonY && SHORT_MONTH_MAP[dMonY[2].toLowerCase()]) {
    const mm = String(SHORT_MONTH_MAP[dMonY[2].toLowerCase()]).padStart(2, '0');
    const dd = dMonY[1].padStart(2, '0');
    const yyyy = dMonY[3].length === 2 ? `20${dMonY[3]}` : dMonY[3];
    return `${mm}/${dd}/${yyyy}`;
  }
  const monDY = datePart.match(/^([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2,4})$/);
  if (monDY && SHORT_MONTH_MAP[monDY[1].toLowerCase()]) {
    const mm = String(SHORT_MONTH_MAP[monDY[1].toLowerCase()]).padStart(2, '0');
    const dd = monDY[2].padStart(2, '0');
    const yyyy = monDY[3].length === 2 ? `20${monDY[3]}` : monDY[3];
    return `${mm}/${dd}/${yyyy}`;
  }
  return s;
}

function normalizeExtractedTime(displayText: string, rawVal: unknown): string {
  if (typeof rawVal === 'number' && Number.isFinite(rawVal) && rawVal >= 0) {
    const frac = rawVal >= 1 ? rawVal - Math.floor(rawVal) : rawVal;
    const isPureExcelTime = rawVal < 1 || (rawVal > 20000 && rawVal < 80000 && frac > 0);
    if (isPureExcelTime) {
      const totalMins = Math.round(frac * 1440) % 1440;
      const hh = Math.floor(totalMins / 60);
      const mm = totalMins % 60;
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
  }
  const s = displayText.trim();
  if (!s) return '';
  if (/^12:00\s*NN$/i.test(s)) return '12:00';
  if (/^12:00\s*MN$/i.test(s)) return '00:00';
  // Extract time component even if preceded by date or followed by "H"/"HRS"
  const tm = s.match(/(\d{1,2}):(\d{2})(?::\d{2})?\s*(AM|PM|H|HRS?)?/i);
  if (tm) {
    let hh = parseInt(tm[1], 10);
    const mm = parseInt(tm[2], 10);
    const suffix = tm[3]?.toUpperCase();
    if (suffix === 'PM' && hh < 12) hh += 12;
    if (suffix === 'AM' && hh === 12) hh = 0;
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
  }
  const hhmm = s.match(/^(\d{2})(\d{2})\s*H?$/i);
  if (hhmm) {
    const hh = parseInt(hhmm[1], 10);
    const mm = parseInt(hhmm[2], 10);
    if (hh >= 0 && hh <= 23 && mm >= 0 && mm <= 59) {
      return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
    }
  }
  return s;
}

export async function scanSerExcelFiles(
  files: ScanSerInputItem[],
  startIso: string
): Promise<ScannedSerEvent[]> {
  const daySpecs = buildWerScanDaySpecs(startIso);
  const validDateTokens = new Set<string>(daySpecs.flatMap((d) => d.dateTokens));
  const validSlashDates = new Set<string>(daySpecs.map((d) => d.slashDate));

  const excelCandidates = files.filter((item) => {
    const name = item.name || '';
    if (name.startsWith('~$')) return false;
    if (!/\.(xlsx|xlsm|xls)$/i.test(name)) return false;
    if (/^(WER\s|WESM_Daily|PowerExport|SER_|Resumption_)/i.test(name)) return false;
    return true;
  });

  const filteredCandidates = excelCandidates.filter((item) => {
    const name = item.name;
    const rel =
      'webkitRelativePath' in item
        ? String((item as File).webkitRelativePath || '')
        : String(item.relativePath || '');
    const isAnnexFile = /^Annex\s*C-2\s*Significant\s*Event\s*Report_/i.test(name);
    if (!isAnnexFile) return false;

    const unitMatch = name.match(
      /^Annex\s*C-2\s*Significant\s*Event\s*Report_(\d{7,8})_Unit\s*([12])/i
    );

    const dirSegments = rel
      .replace(/\\/g, '/')
      .split('/')
      .slice(0, -1)
      .filter(Boolean);

    if (dirSegments.length > 0) {
      // Must match one of the 7 days starting from Start Date via Month -> Date folder hierarchy
      const matchedDay = daySpecs.some((day) => {
        const dateDirIdx = dirSegments.findIndex((seg) => isDateSegmentMatch(seg, day.dateTokens));
        const nameHasToken = unitMatch
          ? day.dateTokens.includes(unitMatch[1])
          : day.dateTokens.some((tok) => name.includes(tok));

        if (dateDirIdx < 0) return false;
        const priorSegments = dirSegments.slice(0, dateDirIdx);
        // If there are intermediate folder levels before the date folder (e.g. Root/Month/Date), ensure Month matches (mmmm/MMMM/Mmmm/MMM)
        if (dateDirIdx >= 2) {
          if (!priorSegments.some((seg) => isMonthSegmentMatch(seg, day.monthFull, day.monthShort))) {
            return false;
          }
        } else if (
          dateDirIdx === 1 &&
          isAnyKnownMonthSegment(priorSegments[0]) &&
          !isMonthSegmentMatch(priorSegments[0], day.monthFull, day.monthShort)
        ) {
          return false;
        }
        return nameHasToken || isAnnexFile;
      });
      if (!matchedDay) return false;
    }

    if (unitMatch) {
      return validDateTokens.has(unitMatch[1]);
    }
    return Array.from(validDateTokens).some(
      (tok) => name.includes(tok) || rel.includes(tok)
    );
  });

  const events: ScannedSerEvent[] = [];
  const seenKeys = new Set<string>();

  for (const item of filteredCandidates) {
    let buf: ArrayBuffer;
    if (item instanceof File) {
      buf = await item.arrayBuffer();
    } else {
      const bin = atob(item.base64);
      const bytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
      buf = bytes.buffer;
    }

    const wb = XLSX.read(buf, { type: 'array' });

    const orderedSheetNames = [
      ...wb.SheetNames.filter((sn) => /^event$/i.test(sn.trim())),
      ...wb.SheetNames.filter((sn) => !/^event$/i.test(sn.trim())),
    ];

    const isKnownSerLabel = (txt: string) =>
      /^(Name of Plant|Unit No|Type of Plant|Location|TYPE OF EVENT|CAUSE CODE|START DATE|START TIME|END DATE|END TIME|EVENT SUMMARY|CORRECTIVE ACTIONS|GROSS MAXIMUM)/i.test(
        txt.trim()
      );

    const findFieldCell = (...labels: string[]): { display: string; raw: unknown } => {
      for (const lbl of labels) {
        for (const sn of orderedSheetNames) {
          const ws = wb.Sheets[sn];
          if (!ws) continue;
          const aoaDisp = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, {
            header: 1,
            defval: null,
            raw: false,
          });
          const aoaRaw = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, {
            header: 1,
            defval: null,
            raw: true,
          });
          for (let r = 0; r < aoaDisp.length; r++) {
            for (let c = 0; c < (aoaDisp[r]?.length || 0); c++) {
              const val = String(aoaDisp[r][c] ?? '');
              if (val.toLowerCase().includes(lbl.toLowerCase())) {
                const rowLen = aoaDisp[r]?.length || 0;
                for (let offset = 1; offset <= 4 && c + offset < rowLen; offset++) {
                  const rightDisp = String(aoaDisp[r]?.[c + offset] ?? '').trim();
                  const rightRaw = aoaRaw[r]?.[c + offset] ?? null;
                  if (rightDisp || rightRaw !== null) {
                    return { display: rightDisp, raw: rightRaw };
                  }
                }
                const belowDisp = String(aoaDisp[r + 1]?.[c] ?? '').trim();
                const belowRaw = aoaRaw[r + 1]?.[c] ?? null;
                if ((belowDisp || belowRaw !== null) && !isKnownSerLabel(belowDisp)) {
                  return { display: belowDisp, raw: belowRaw };
                }
              }
            }
          }
        }
      }
      return { display: '', raw: null };
    };

    const unitRaw = findFieldCell('Unit No.', 'UNIT NO').display;
    const typeRaw = findFieldCell('TYPE OF EVENT', 'OUTAGE CLASSIFICATION').display;
    const sDateCell = findFieldCell('START DATE OF EVENT', 'START DATE');
    const sTimeCell = findFieldCell('START TIME OF EVENT', 'START TIME');
    const eDateCell = findFieldCell('END DATE OF EVENT', 'END DATE');
    const eTimeCell = findFieldCell('END TIME OF EVENT', 'END TIME');
    const causeCode = findFieldCell('CAUSE CODE').display;
    const remarks = findFieldCell('EVENT SUMMARY', 'DETAILED REASON').display;

    const startDate = normalizeExtractedDate(sDateCell.display, sDateCell.raw);
    const startTime = normalizeExtractedTime(sTimeCell.display, sTimeCell.raw);
    const endDate = normalizeExtractedDate(eDateCell.display, eDateCell.raw);
    const endTime = normalizeExtractedTime(eTimeCell.display, eTimeCell.raw);

    if (!startDate && !typeRaw && !unitRaw) continue;

    // Date range verification (matches PS1 7-day window starting from Start Date)
    const compactStart = startDate.replace(/\D/g, '');
    const fileHasDate =
      validSlashDates.has(startDate.trim()) ||
      Array.from(validDateTokens).some((d) => item.name.includes(d) || compactStart === d);
    if (!fileHasDate) continue;

    const classification = /Outside Management|OMC/i.test(typeRaw)
      ? 'Outside Management Control'
      : /Planned|GOMP/i.test(typeRaw)
        ? 'Planned Outage'
        : 'Forced Outage';

    const unit: 'Unit 1' | 'Unit 2' =
      /\b2\b|16\s*MW|Unit\s*2/i.test(unitRaw) || /Unit\s*2/i.test(item.name) ? 'Unit 2' : 'Unit 1';

    const dedupeKey = `${unit}|${item.name}|${startDate}|${startTime}`;
    if (seenKeys.has(dedupeKey)) continue;
    seenKeys.add(dedupeKey);

    events.push({
      fileName: item.name,
      unit,
      dateOut: startDate,
      timeOut: startTime,
      dateIn: endDate,
      timeIn: endTime,
      classification,
      causeCode,
      remarks,
    });
  }

  const toSortTimestamp = (dateStr: string, timeStr: string): number => {
    const m = dateStr.match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/);
    if (!m) return Number.MAX_SAFE_INTEGER;
    const t = timeStr.match(/^(\d{1,2}):(\d{2})$/);
    const hh = t ? parseInt(t[1], 10) : 0;
    const mm = t ? parseInt(t[2], 10) : 0;
    return Date.UTC(parseInt(m[3], 10), parseInt(m[1], 10) - 1, parseInt(m[2], 10), hh, mm);
  };

  events.sort((a, b) => {
    if (a.unit !== b.unit) return a.unit.localeCompare(b.unit);
    const tsA = toSortTimestamp(a.dateOut, a.timeOut);
    const tsB = toSortTimestamp(b.dateOut, b.timeOut);
    if (tsA !== tsB) return tsA - tsB;
    return a.fileName.localeCompare(b.fileName);
  });

  return events;
}

export async function generateWerPackage(params: {
  startIso: string;
  weekNo: string;
  rows: WerDayRow[];
  scannedEvents: ScannedSerEvent[];
  sigDataUrl: string;
  sigPos: SigPosition;
  sigPos2?: SigPosition;
}): Promise<GeneratedFilePayload[]> {
  const { startIso, weekNo, rows, scannedEvents, sigDataUrl, sigPos, sigPos2 } = params;
  const startDt = parseLocalIsoDate(startIso);
  const yr = startDt.getFullYear();
  const cleanSig = sigDataUrl ? await makeTransparentSignature(sigDataUrl) : '';

  const units: { tag: string; label: string; unitKey: 'Unit 1' | 'Unit 2' }[] = [
    { tag: 'Unit01', label: '1(30MW)', unitKey: 'Unit 1' },
    { tag: 'Unit02', label: '2(16MW)', unitKey: 'Unit 2' },
  ];

  const outputs: GeneratedFilePayload[] = [];

  for (const u of units) {
    const unitEvents = scannedEvents.filter((e) => e.unit === u.unitKey);
    const werBytes = await buildWerFromTemplate({
      unitLabel: u.label,
      unitEvents,
      rows,
      unitKey: u.unitKey,
    });

    const baseFile = `WER ${yr} URC ${u.tag} Week${weekNo}`;
    outputs.push(bytesToXlsxPayload(werBytes, `${baseFile}.xlsx`));

    const werPdfReady = await prepareWerExcelForPdf({
      werBytes,
      unitEventsCount: unitEvents.length,
      genRowCount: Math.min(rows.length, 7),
    });

    const unitSigPos = u.unitKey === 'Unit 1' ? sigPos : (sigPos2 ?? sigPos);
    const pdfFileName = `${baseFile}.pdf`;
    const cleanPdf = await exportExcelBytesToCleanPdf(werPdfReady, pdfFileName, 'wer');
    const finalPdfBytes = cleanSig
      ? await stampSignatureOnPdfBytes({
          pdfBytes: cleanPdf.pdfBytes,
          mode: 'wer',
          cleanSigDataUrl: cleanSig,
          sigPos: unitSigPos,
          fallbackAnchors: cleanPdf.fallbackAnchors,
        })
      : cleanPdf.pdfBytes;

    outputs.push(bytesToPdfPayload(finalPdfBytes, pdfFileName));
  }

  return outputs;
}

/* ============================================================================
 * OPTION 4: 24x12 Interval Compression & NMMS Forecast XML Generator
 * ============================================================================ */
export interface NominationBlock {
  startIdx: number; // 0..287
  endIdx: number;   // 0..287
  startTime: string;
  endTime: string;
  mw: number;
  intervalCount: number;
}

export function intervalIndexToLabel(idx: number): string {
  const hour = Math.floor(idx / 12); // 0..23
  const minStep = (idx % 12) * 5 + 5; // 5..60
  if (minStep === 60) {
    const nextHour = hour + 1;
    return `${String(nextHour).padStart(2, '0')}:00`;
  }
  return `${String(hour).padStart(2, '0')}:${String(minStep).padStart(2, '0')}`;
}

export function compressNominationGrid(grid: number[][]): NominationBlock[] {
  const flat: number[] = [];
  for (let h = 0; h < 24; h++) {
    for (let m = 0; m < 12; m++) {
      const val = Number.isFinite(grid[h]?.[m]) ? Math.round(grid[h][m] * 100) / 100 : 0;
      flat.push(val);
    }
  }
  const blocks: NominationBlock[] = [];
  let startIdx = 0;
  for (let i = 1; i <= flat.length; i++) {
    if (i === flat.length || flat[i] !== flat[startIdx]) {
      blocks.push({
        startIdx,
        endIdx: i - 1,
        startTime: intervalIndexToLabel(startIdx),
        endTime: intervalIndexToLabel(i - 1),
        mw: flat[startIdx],
        intervalCount: i - startIdx,
      });
      startIdx = i;
    }
  }
  return blocks;
}

export function generateNmmsForecastXml(params: {
  mode: 'daily' | 'dayAhead';
  targetDateIso: string;
  resourceName: string;
  grid: number[][];
}): { payload: GeneratedFilePayload; xmlText: string; blocks: NominationBlock[] } {
  const { mode, targetDateIso, resourceName, grid } = params;
  const blocks = compressNominationGrid(grid);
  const dt = parseLocalIsoDate(targetDateIso);
  const compactDate = formatMmDdYyyyCompact(dt);
  const tag = mode === 'daily' ? 'DAILY' : 'DAP';
  const fileName = `URC_NMMS_${tag}_${compactDate}.xml`;

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<NMMSNominationForecast xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">',
    '  <Header>',
    `    <ResourceName>${resourceName}</ResourceName>`,
    `    <MarketType>${mode === 'daily' ? 'RTD_INTRADAY' : 'DAY_AHEAD_PROJECTION'}</MarketType>`,
    `    <DeliveryDate>${targetDateIso}</DeliveryDate>`,
    `    <GeneratedAt>${new Date().toISOString()}</GeneratedAt>`,
    `    <TotalBlocks>${blocks.length}</TotalBlocks>`,
    '  </Header>',
    '  <ScheduleBlocks>',
  ];

  blocks.forEach((b, idx) => {
    lines.push(`    <Block sequence="${idx + 1}">`);
    lines.push(`      <StartInterval>${b.startTime}</StartInterval>`);
    lines.push(`      <EndInterval>${b.endTime}</EndInterval>`);
    lines.push(`      <IntervalCount>${b.intervalCount}</IntervalCount>`);
    lines.push(`      <ProjectedMW>${b.mw.toFixed(2)}</ProjectedMW>`);
    lines.push('    </Block>');
  });

  lines.push('  </ScheduleBlocks>');
  lines.push('</NMMSNominationForecast>');

  const xmlText = lines.join('\n');
  const encoder = new TextEncoder();
  const bytes = encoder.encode(xmlText);
  const blob = new Blob([bytes], { type: 'application/xml;charset=utf-8' });

  return {
    xmlText,
    blocks,
    payload: {
      fileName,
      fileType: 'xml',
      blob,
      base64: uint8ToBase64(bytes),
      sizeLabel: formatFileSize(bytes.length),
    },
  };
}
