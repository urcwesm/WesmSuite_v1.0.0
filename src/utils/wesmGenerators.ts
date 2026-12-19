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
import { renderOoxmlWorkbookToPdfBytes } from './ooxmlSheetPreview';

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

export function base64ToBlob(base64: string, mime: string): Blob {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mime });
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

export async function exportExcelBytesToPdf(
  xlsxBytes: Uint8Array,
  pdfFileName: string,
  mode?: 'ser' | 'wer'
): Promise<GeneratedFilePayload> {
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
      const blob = new Blob([pdfBytes.slice().buffer], { type: 'application/pdf' });
      return {
        fileName: pdfFileName,
        fileType: 'pdf',
        blob,
        base64: uint8ToBase64(pdfBytes),
        sizeLabel: formatFileSize(pdfBytes.length),
      };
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

  // Automatic fallback when LibreOffice / Microsoft Excel is unavailable (e.g. cloud web host):
  // render the actual filled Excel template XML directly into a crisp A4 PDF in the browser.
  const fallbackPdfBytes = await renderOoxmlWorkbookToPdfBytes({ xlsxBytes, mode });
  const blob = new Blob([fallbackPdfBytes.slice().buffer], { type: 'application/pdf' });
  return {
    fileName: pdfFileName,
    fileType: 'pdf',
    blob,
    base64: uint8ToBase64(fallbackPdfBytes),
    sizeLabel: formatFileSize(fallbackPdfBytes.length),
  };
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
  const endDt = parseLocalIsoDate(data.endDate);
  endDt.setHours(data.endHour, data.endMinute, 0, 0);

  const fDS = formatMmDdYyyyCompact(startDt);

  const cleanSig = data.sigDataUrl ? await makeTransparentSignature(data.sigDataUrl) : '';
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
    outputs.push(
      bytesToXlsxPayload(resumptionBytes, `Significant Event Report_Resumption _${fDS}_${u.uLbl}.xlsx`)
    );

    const annexPdfReady = await prepareSerExcelForPdf({
      annexBytes,
      cleanSigDataUrl: cleanSig,
      sigPos: data.sigPos,
    });

    outputs.push(
      await exportExcelBytesToPdf(
        annexPdfReady,
        `Annex C-2 Significant Event Report_${fDS}_${u.uLbl}.pdf`,
        'ser'
      )
    );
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
  const try1 = Date.parse(clean);
  if (!Number.isNaN(try1)) {
    const dt = new Date(try1);
    return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  }
  const try2 = Date.parse(`${clean}, ${refYear}`);
  if (!Number.isNaN(try2)) {
    const dt = new Date(try2);
    return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate());
  }
  return null;
}

export async function parsePowerExportFile(
  file: File,
  startIso: string
): Promise<PowerExportParseResult> {
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellStyles: true });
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

export async function scanSerExcelFiles(
  files: File[],
  startIso: string
): Promise<ScannedSerEvent[]> {
  const validCompactDates = new Set<string>();
  for (let i = 0; i < 7; i++) {
    validCompactDates.add(formatMmDdYyyyCompact(parseLocalIsoDate(addDaysIso(startIso, i))));
  }

  const events: ScannedSerEvent[] = [];

  for (const file of files) {
    if (!/\.xlsx?$/i.test(file.name)) continue;
    // Match Annex C-2 pattern if named as such, or inspect any SER workbook
    const buf = await file.arrayBuffer();
    const wb = XLSX.read(buf, { type: 'array' });

    const findField = (lbl: string): string => {
      for (const sn of wb.SheetNames) {
        const ws = wb.Sheets[sn];
        const aoa = XLSX.utils.sheet_to_json<(string | number | null)[]>(ws, {
          header: 1,
          defval: null,
        });
        for (let r = 0; r < aoa.length; r++) {
          for (let c = 0; c < (aoa[r]?.length || 0); c++) {
            const val = String(aoa[r][c] ?? '');
            if (val.toLowerCase().includes(lbl.toLowerCase())) {
              const right = String(aoa[r]?.[c + 1] ?? '').trim();
              if (right) return right;
              const below = String(aoa[r + 1]?.[c] ?? '').trim();
              if (below) return below;
            }
          }
        }
      }
      return '';
    };

    const unitRaw = findField('Unit No.');
    const typeRaw = findField('TYPE OF EVENT');
    const startDate = findField('START DATE OF EVENT');
    const startTime = findField('START TIME OF EVENT');
    const endDate = findField('END DATE OF EVENT');
    const endTime = findField('END TIME OF EVENT');
    const causeCode = findField('CAUSE CODE');
    const remarks = findField('EVENT SUMMARY');

    if (!startDate && !typeRaw && !unitRaw) continue;

    // Optional date range match if filename or startDate has MMddyyyy / MM/dd/yyyy
    const compactStart = startDate.replace(/\D/g, '');
    const fileHasDate = Array.from(validCompactDates).some(
      (d) => file.name.includes(d) || compactStart === d
    );
    if (!fileHasDate && compactStart.length === 8) continue;

    const classification = /Outside Management|OMC/i.test(typeRaw)
      ? 'Outside Management Control'
      : /Planned|GOMP/i.test(typeRaw)
        ? 'Planned Outage'
        : 'Forced Outage';

    const unit: 'Unit 1' | 'Unit 2' = /2|16/.test(unitRaw) || /Unit 2/i.test(file.name)
      ? 'Unit 2'
      : 'Unit 1';

    events.push({
      fileName: file.name,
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

  return events;
}

export async function generateWerPackage(params: {
  startIso: string;
  weekNo: string;
  rows: WerDayRow[];
  scannedEvents: ScannedSerEvent[];
  sigDataUrl: string;
  sigPos: SigPosition;
}): Promise<GeneratedFilePayload[]> {
  const { startIso, weekNo, rows, scannedEvents, sigDataUrl, sigPos } = params;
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
      cleanSigDataUrl: cleanSig,
      sigPos,
    });

    outputs.push(await exportExcelBytesToPdf(werPdfReady, `${baseFile}.pdf`, 'wer'));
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
