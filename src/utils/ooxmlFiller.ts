import JSZip from 'jszip';
import { ScannedSerEvent, SerFormData, UnitSpec, WerDayRow } from '../types/wesm';
import {
  formatLongDate,
  formatMmDdYyyy,
  parseLocalIsoDate,
} from './dateHelpers';

/* ============================================================================
 * Template Loader & Memory Cache
 * ============================================================================ */
const templateCache = new Map<string, Uint8Array>();

export async function loadBundledTemplate(
  fileName: 'wesm_template.xlsm' | 'ser_template.xlsx' | 'wer_template.xlsx'
): Promise<Uint8Array> {
  const cached = templateCache.get(fileName);
  if (cached) return cached;

  const url = `/templates/${fileName}`;
  const resp = await fetch(url);
  if (!resp.ok) {
    throw new Error(`Unable to load bundled template "${fileName}" (HTTP ${resp.status}).`);
  }
  const buf = new Uint8Array(await resp.arrayBuffer());
  templateCache.set(fileName, buf);
  return buf;
}

/* ============================================================================
 * Excel Serial Date / Time Helpers (Timezone-Safe Local Calendar Math)
 * ============================================================================ */
const EXCEL_EPOCH_UTC_MS = Date.UTC(1899, 11, 30, 0, 0, 0, 0);
const MS_PER_DAY = 86_400_000;

export function dateToExcelSerial(dt: Date): number {
  const utc = Date.UTC(dt.getFullYear(), dt.getMonth(), dt.getDate(), 0, 0, 0, 0);
  return Math.round((utc - EXCEL_EPOCH_UTC_MS) / MS_PER_DAY);
}

export function dateTimeToExcelSerial(dt: Date): number {
  const utc = Date.UTC(
    dt.getFullYear(),
    dt.getMonth(),
    dt.getDate(),
    dt.getHours(),
    dt.getMinutes(),
    dt.getSeconds(),
    0
  );
  return (utc - EXCEL_EPOCH_UTC_MS) / MS_PER_DAY;
}

function tryParseMmDdYyyyToSerial(raw: string): number | null {
  const trimmed = raw.trim();
  const ymd = trimmed.match(/^(\d{4})-(\d{1,2})-(\d{1,2})$/);
  if (ymd) {
    return dateToExcelSerial(
      new Date(parseInt(ymd[1], 10), parseInt(ymd[2], 10) - 1, parseInt(ymd[3], 10))
    );
  }
  const m = trimmed.match(/^(\d{1,2})[/-](\d{1,2})[/-](\d{2,4})$/);
  if (!m) return null;
  const month = parseInt(m[1], 10);
  const day = parseInt(m[2], 10);
  let year = parseInt(m[3], 10);
  if (year < 100) year += 2000;
  if (month < 1 || month > 12 || day < 1 || day > 31) return null;
  return dateToExcelSerial(new Date(year, month - 1, day));
}

function tryParseTimeToSerial(raw: string): number | null {
  const m = raw.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?$/i);
  if (!m) return null;
  let hh = parseInt(m[1], 10);
  const mm = parseInt(m[2], 10);
  const ss = m[3] ? parseInt(m[3], 10) : 0;
  const ampm = m[4]?.toUpperCase();
  if (ampm === 'PM' && hh < 12) hh += 12;
  if (ampm === 'AM' && hh === 12) hh = 0;
  if (hh < 0 || hh > 23 || mm < 0 || mm > 59 || ss < 0 || ss > 59) return null;
  return (hh * 3600 + mm * 60 + ss) / 86_400;
}

/* ============================================================================
 * Pure-TS OOXML Cell & Package Editing Utilities
 * ============================================================================ */
function stripInvalidXmlChars(text: string): string {
  // Remove XML 1.0 disallowed control characters except \t, \n, \r
  let out = '';
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (
      code === 0x09 ||
      code === 0x0a ||
      code === 0x0d ||
      (code >= 0x20 && code <= 0xd7ff) ||
      (code >= 0xe000 && code <= 0xfffd)
    ) {
      out += text[i];
    }
  }
  return out;
}

export function escapeXml(text: string): string {
  return stripInvalidXmlChars(text)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function escapeSheetFormulaName(name: string): string {
  return name.replace(/'/g, "''");
}

function colToNumber(col: string): number {
  let num = 0;
  for (let i = 0; i < col.length; i++) {
    num = num * 26 + (col.charCodeAt(i) - 64);
  }
  return num;
}

function parseCellCoord(coord: string): { col: string; colNum: number; rowNum: number } {
  const m = coord.toUpperCase().match(/^([A-Z]+)(\d+)$/);
  if (!m) throw new Error(`Invalid cell coordinate: ${coord}`);
  return {
    col: m[1],
    colNum: colToNumber(m[1]),
    rowNum: parseInt(m[2], 10),
  };
}

type CellValuePayload =
  | { kind: 'inlineStr'; value: string; styleId?: string }
  | { kind: 'number'; value: number; styleId?: string }
  | { kind: 'formulaNumeric'; formula: string; cachedValue?: number; styleId?: string };

function buildCellElement(coord: string, payload: CellValuePayload, existingAttrs: string): string {
  // Preserve existing s="..." unless explicitly overridden
  const existingStyleMatch = existingAttrs.match(/\bs="([^"]*)"/);
  const styleId = payload.styleId ?? existingStyleMatch?.[1];
  const sAttr = styleId !== undefined && styleId !== '' ? ` s="${styleId}"` : '';

  if (payload.kind === 'inlineStr') {
    const clean = payload.value.replace(/\r\n/g, '\n');
    const needsPreserve = /^\s|\s$|\n/.test(clean);
    const spaceAttr = needsPreserve ? ' xml:space="preserve"' : '';
    return `<c r="${coord}"${sAttr} t="inlineStr"><is><t${spaceAttr}>${escapeXml(clean)}</t></is></c>`;
  }

  if (payload.kind === 'number') {
    const numVal = Number.isFinite(payload.value) ? payload.value : 0;
    return `<c r="${coord}"${sAttr}><v>${numVal}</v></c>`;
  }

  // formulaNumeric
  const vTag =
    payload.cachedValue !== undefined && Number.isFinite(payload.cachedValue)
      ? `<v>${payload.cachedValue}</v>`
      : '';
  return `<c r="${coord}"${sAttr}><f>${escapeXml(payload.formula)}</f>${vTag}</c>`;
}

interface XmlElementSpan {
  start: number;
  end: number;
  attrs: string;
  inner: string | null; // null if self-closing
}

function scanTagEnd(xml: string, openTagStart: number): { gtIdx: number; selfClosing: boolean } {
  let inQuote: '"' | "'" | null = null;
  for (let i = openTagStart; i < xml.length; i++) {
    const ch = xml[i];
    if (inQuote) {
      if (ch === inQuote) inQuote = null;
    } else {
      if (ch === '"' || ch === "'") {
        inQuote = ch;
      } else if (ch === '>') {
        const selfClosing = i > openTagStart && xml[i - 1] === '/';
        return { gtIdx: i, selfClosing };
      }
    }
  }
  throw new Error('Malformed XML: unclosed tag');
}

function scanTopLevelElements(container: string, tagName: string): XmlElementSpan[] {
  const spans: XmlElementSpan[] = [];
  const openToken = `<${tagName}`;
  const closeToken = `</${tagName}>`;
  let pos = 0;

  while (pos < container.length) {
    const idx = container.indexOf(openToken, pos);
    if (idx < 0) break;
    const afterName = container[idx + openToken.length];
    if (afterName !== ' ' && afterName !== '\t' && afterName !== '\n' && afterName !== '\r' && afterName !== '>' && afterName !== '/') {
      pos = idx + openToken.length;
      continue;
    }
    const { gtIdx, selfClosing } = scanTagEnd(container, idx + openToken.length);
    const attrsEnd = selfClosing ? gtIdx - 1 : gtIdx;
    const attrs = container.slice(idx + openToken.length, attrsEnd);
    if (selfClosing) {
      spans.push({ start: idx, end: gtIdx + 1, attrs, inner: null });
      pos = gtIdx + 1;
    } else {
      const closeIdx = container.indexOf(closeToken, gtIdx + 1);
      if (closeIdx < 0) throw new Error(`Malformed XML: missing ${closeToken}`);
      const inner = container.slice(gtIdx + 1, closeIdx);
      const end = closeIdx + closeToken.length;
      spans.push({ start: idx, end, attrs, inner });
      pos = end;
    }
  }
  return spans;
}

function upsertCellInRowInner(
  rowInner: string,
  coord: string,
  colNum: number,
  payload: CellValuePayload
): string {
  const cells = scanTopLevelElements(rowInner, 'c');

  for (const cell of cells) {
    const rMatch = cell.attrs.match(/\br="([^"]+)"/);
    if (rMatch?.[1].toUpperCase() === coord) {
      const newCellXml = buildCellElement(coord, payload, cell.attrs);
      return rowInner.slice(0, cell.start) + newCellXml + rowInner.slice(cell.end);
    }
  }

  // Insert in ascending column order among existing <c r="..."> elements
  const newCellXml = buildCellElement(coord, payload, '');
  for (const cell of cells) {
    const rMatch = cell.attrs.match(/\br="([A-Z]+)\d+"/i);
    if (rMatch && colToNumber(rMatch[1].toUpperCase()) > colNum) {
      return rowInner.slice(0, cell.start) + newCellXml + rowInner.slice(cell.start);
    }
  }
  return rowInner + newCellXml;
}

export function setWorksheetCell(
  sheetXml: string,
  coord: string,
  payload: CellValuePayload
): string {
  const { colNum, rowNum } = parseCellCoord(coord);

  // Normalize self-closing <sheetData/> if present
  const xml = sheetXml.replace(/<sheetData\s*\/>/, '<sheetData></sheetData>');
  const sheetDataStart = xml.indexOf('<sheetData');
  const sheetDataOpenEnd = xml.indexOf('>', sheetDataStart) + 1;
  const sheetDataEnd = xml.indexOf('</sheetData>', sheetDataOpenEnd);
  if (sheetDataStart < 0 || sheetDataEnd < 0) {
    throw new Error('Invalid worksheet XML: missing <sheetData>');
  }

  const sdInner = xml.slice(sheetDataOpenEnd, sheetDataEnd);
  const rows = scanTopLevelElements(sdInner, 'row');

  for (const row of rows) {
    const rMatch = row.attrs.match(/\br="(\d+)"/);
    if (rMatch && parseInt(rMatch[1], 10) === rowNum) {
      const updatedInner = upsertCellInRowInner(row.inner ?? '', coord, colNum, payload);
      const replacement = `<row${row.attrs}>${updatedInner}</row>`;
      const newSdInner = sdInner.slice(0, row.start) + replacement + sdInner.slice(row.end);
      return xml.slice(0, sheetDataOpenEnd) + newSdInner + xml.slice(sheetDataEnd);
    }
  }

  // Row doesn't exist — create <row r="${rowNum}"> in ascending row order
  const newCellXml = buildCellElement(coord, payload, '');
  const newRowXml = `<row r="${rowNum}">${newCellXml}</row>`;

  let insertOffset = sdInner.length;
  for (const row of rows) {
    const rMatch = row.attrs.match(/\br="(\d+)"/);
    if (rMatch && parseInt(rMatch[1], 10) > rowNum) {
      insertOffset = row.start;
      break;
    }
  }

  const newSdInner = sdInner.slice(0, insertOffset) + newRowXml + sdInner.slice(insertOffset);
  return xml.slice(0, sheetDataOpenEnd) + newSdInner + xml.slice(sheetDataEnd);
}

/**
 * Updates cached value (or clears stale cache) on an existing formula cell while preserving <f ...>
 */
function updateFormulaCellCache(
  sheetXml: string,
  coord: string,
  cachedValue: number | null,
  styleId?: string
): string {
  const sheetDataStart = sheetXml.indexOf('<sheetData');
  if (sheetDataStart < 0) return sheetXml;
  const sheetDataOpenEnd = sheetXml.indexOf('>', sheetDataStart) + 1;
  const sheetDataEnd = sheetXml.indexOf('</sheetData>', sheetDataOpenEnd);
  if (sheetDataEnd < 0) return sheetXml;

  const { rowNum } = parseCellCoord(coord);
  const sdInner = sheetXml.slice(sheetDataOpenEnd, sheetDataEnd);
  const rows = scanTopLevelElements(sdInner, 'row');

  for (const row of rows) {
    const rMatch = row.attrs.match(/\br="(\d+)"/);
    if (!rMatch || parseInt(rMatch[1], 10) !== rowNum || row.inner === null) continue;
    const cells = scanTopLevelElements(row.inner, 'c');
    for (const cell of cells) {
      const cMatch = cell.attrs.match(/\br="([^"]+)"/);
      if (cMatch?.[1].toUpperCase() === coord && cell.inner !== null) {
        let attrs = cell.attrs.replace(/\s+\bt="[^"]*"/g, '');
        if (styleId) {
          attrs = /\bs="[^"]*"/.test(attrs)
            ? attrs.replace(/\bs="[^"]*"/, `s="${styleId}"`)
            : `${attrs} s="${styleId}"`;
        }
        let inner = cell.inner.replace(/<v\b[^>]*>[\s\S]*?<\/v>|<v\s*\/>/g, '');
        if (cachedValue !== null && Number.isFinite(cachedValue)) {
          inner += `<v>${cachedValue}</v>`;
        }
        const updatedCell = `<c${attrs}>${inner}</c>`;
        const updatedRowInner =
          row.inner.slice(0, cell.start) + updatedCell + row.inner.slice(cell.end);
        const updatedRow = `<row${row.attrs}>${updatedRowInner}</row>`;
        const newSdInner = sdInner.slice(0, row.start) + updatedRow + sdInner.slice(row.end);
        return (
          sheetXml.slice(0, sheetDataOpenEnd) + newSdInner + sheetXml.slice(sheetDataEnd)
        );
      }
    }
  }
  return sheetXml;
}

function clearWorksheetCellToEmpty(sheetXml: string, coord: string, styleId?: string): string {
  const { colNum, rowNum } = parseCellCoord(coord);
  const sheetDataStart = sheetXml.indexOf('<sheetData');
  if (sheetDataStart < 0) return sheetXml;
  const sheetDataOpenEnd = sheetXml.indexOf('>', sheetDataStart) + 1;
  const sheetDataEnd = sheetXml.indexOf('</sheetData>', sheetDataOpenEnd);
  if (sheetDataEnd < 0) return sheetXml;

  const sdInner = sheetXml.slice(sheetDataOpenEnd, sheetDataEnd);
  const rows = scanTopLevelElements(sdInner, 'row');
  for (const row of rows) {
    const rMatch = row.attrs.match(/\br="(\d+)"/);
    if (!rMatch || parseInt(rMatch[1], 10) !== rowNum || row.inner === null) continue;
    const cells = scanTopLevelElements(row.inner, 'c');
    for (const cell of cells) {
      const cMatch = cell.attrs.match(/\br="([^"]+)"/);
      if (cMatch?.[1].toUpperCase() === coord) {
        const existingStyleMatch = cell.attrs.match(/\bs="([^"]*)"/);
        const resolvedStyle = styleId ?? existingStyleMatch?.[1];
        const sAttr = resolvedStyle ? ` s="${resolvedStyle}"` : '';
        const newCell = `<c r="${coord}"${sAttr}/>`;
        const updatedRowInner = row.inner.slice(0, cell.start) + newCell + row.inner.slice(cell.end);
        const updatedRow = `<row${row.attrs}>${updatedRowInner}</row>`;
        const newSdInner = sdInner.slice(0, row.start) + updatedRow + sdInner.slice(row.end);
        return sheetXml.slice(0, sheetDataOpenEnd) + newSdInner + sheetXml.slice(sheetDataEnd);
      }
    }
    const sAttr = styleId ? ` s="${styleId}"` : '';
    const newCell = `<c r="${coord}"${sAttr}/>`;
    let insertAt = row.inner.length;
    for (const cell of cells) {
      const cMatch = cell.attrs.match(/\br="([A-Z]+)\d+"/i);
      if (cMatch && colToNumber(cMatch[1].toUpperCase()) > colNum) {
        insertAt = cell.start;
        break;
      }
    }
    const updatedRowInner = row.inner.slice(0, insertAt) + newCell + row.inner.slice(insertAt);
    const updatedRow = `<row${row.attrs}>${updatedRowInner}</row>`;
    const newSdInner = sdInner.slice(0, row.start) + updatedRow + sdInner.slice(row.end);
    return sheetXml.slice(0, sheetDataOpenEnd) + newSdInner + sheetXml.slice(sheetDataEnd);
  }
  return sheetXml;
}

function setFullCalcOnLoad(workbookXml: string): string {
  if (/<calcPr\b[^>]*\/>/.test(workbookXml)) {
    return workbookXml.replace(/<calcPr\b([^>]*)\/>/, (_m, attrs: string) => {
      const cleaned = attrs.replace(/\s+fullCalcOnLoad="[^"]*"/g, '');
      return `<calcPr${cleaned} fullCalcOnLoad="1"/>`;
    });
  }
  if (/<calcPr\b[^>]*>/.test(workbookXml)) {
    return workbookXml.replace(/<calcPr\b([^>]*)>/, (_m, attrs: string) => {
      const cleaned = attrs.replace(/\s+fullCalcOnLoad="[^"]*"/g, '');
      return `<calcPr${cleaned} fullCalcOnLoad="1">`;
    });
  }
  return workbookXml.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>');
}

function removeCalcChain(zip: JSZip): void {
  zip.remove('xl/calcChain.xml');
}

function stripCalcChainAndUpdateWorkbookRels(relsXml: string): string {
  return relsXml.replace(/<Relationship\b[^>]*calcChain\.xml"[^>]*\/>/g, '');
}

function stripCalcChainFromContentTypes(ctXml: string): string {
  return ctXml.replace(/<Override\b[^>]*PartName="\/xl\/calcChain\.xml"[^>]*\/>/g, '');
}

/* ============================================================================
 * OPTION 1: WESM Daily Logsheet Template Filler
 * ============================================================================ */
export async function buildLogsheetFromTemplate(params: {
  startIso: string;
  endIso: string;
}): Promise<{ bytes: Uint8Array; sheetCount: number; sheetNames: string[] }> {
  const tplBytes = await loadBundledTemplate('wesm_template.xlsm');
  const zip = await JSZip.loadAsync(tplBytes);

  const templateSheetXml = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
  const templateSheetRels = await zip.file('xl/worksheets/_rels/sheet1.xml.rels')?.async('string');
  const workbookXml = await zip.file('xl/workbook.xml')?.async('string');
  const workbookRelsXml = await zip.file('xl/_rels/workbook.xml.rels')?.async('string');
  const contentTypesXml = await zip.file('[Content_Types].xml')?.async('string');

  if (!templateSheetXml || !workbookXml || !workbookRelsXml || !contentTypesXml) {
    throw new Error('WESM Logsheet template archive is missing required OOXML parts.');
  }

  const d1 = parseLocalIsoDate(params.startIso);
  const d2 = parseLocalIsoDate(params.endIso);
  const sheetNames: string[] = [];
  const cur = new Date(d1.getTime());

  let count = 0;
  while (cur <= d2 && count < 366) {
    const longDate = formatLongDate(cur);
    const tabName = longDate.slice(0, 31);
    sheetNames.push(tabName);
    cur.setDate(cur.getDate() + 1);
    count++;
  }

  if (sheetNames.length === 0) {
    throw new Error('End Date cannot be earlier than Start Date.');
  }

  // Remove old sheet1 & vbaProject
  zip.remove('xl/worksheets/sheet1.xml');
  zip.remove('xl/worksheets/_rels/sheet1.xml.rels');
  zip.remove('xl/vbaProject.bin');
  removeCalcChain(zip);

  // Create cloned worksheet files & rels for each date
  for (let i = 0; i < sheetNames.length; i++) {
    const idx = i + 1;
    let sheetXml = templateSheetXml;
    if (i > 0) {
      sheetXml = sheetXml.replace(/\s+tabSelected="1"/g, '');
    }
    sheetXml = setWorksheetCell(sheetXml, 'A6', {
      kind: 'inlineStr',
      value: `Date: ${sheetNames[i]}`,
      styleId: '23',
    });
    zip.file(`xl/worksheets/sheet${idx}.xml`, sheetXml);
    if (templateSheetRels) {
      zip.file(`xl/worksheets/_rels/sheet${idx}.xml.rels`, templateSheetRels);
    }
  }

  // Build updated xl/_rels/workbook.xml.rels
  let relsCleaned = workbookRelsXml
    .replace(/<Relationship\b[^>]*Target="worksheets\/sheet\d+\.xml"[^>]*\/>/g, '')
    .replace(/<Relationship\b[^>]*vbaProject\.bin"[^>]*\/>/g, '');
  relsCleaned = stripCalcChainAndUpdateWorkbookRels(relsCleaned);

  // Find max numeric rId currently remaining so new sheet rIds never collide
  let maxRid = 10;
  const ridMatches = relsCleaned.matchAll(/\bId="rId(\d+)"/g);
  for (const m of ridMatches) {
    const n = parseInt(m[1], 10);
    if (n > maxRid) maxRid = n;
  }

  const sheetRels: string[] = [];
  const sheetXmlEntries: string[] = [];
  const printAreaEntries: string[] = [];
  const sheetContentTypeOverrides: string[] = [];

  for (let i = 0; i < sheetNames.length; i++) {
    const idx = i + 1;
    const rId = `rId${maxRid + idx}`;
    const safeName = escapeXml(sheetNames[i]);
    const formulaName = escapeSheetFormulaName(sheetNames[i]);

    sheetRels.push(
      `<Relationship Id="${rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${idx}.xml"/>`
    );
    sheetXmlEntries.push(`<sheet name="${safeName}" sheetId="${idx}" r:id="${rId}"/>`);
    printAreaEntries.push(
      `<definedName name="_xlnm.Print_Area" localSheetId="${i}">&apos;${escapeXml(formulaName)}&apos;!$A$1:$M$81</definedName>`
    );
    sheetContentTypeOverrides.push(
      `<Override PartName="/xl/worksheets/sheet${idx}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`
    );
  }

  relsCleaned = relsCleaned.replace('</Relationships>', `${sheetRels.join('')}</Relationships>`);
  zip.file('xl/_rels/workbook.xml.rels', relsCleaned);

  // Update xl/workbook.xml
  let updatedWbXml = workbookXml
    .replace(/<sheets>[\s\S]*?<\/sheets>/, `<sheets>${sheetXmlEntries.join('')}</sheets>`)
    .replace(
      /<definedNames>[\s\S]*?<\/definedNames>/,
      `<definedNames>${printAreaEntries.join('')}</definedNames>`
    )
    .replace(/<workbookView\b([^>]*)\/>/, (_m, attrs: string) => {
      const cleaned = attrs
        .replace(/\s+activeTab="[^"]*"/g, '')
        .replace(/\s+firstSheet="[^"]*"/g, '');
      return `<workbookView${cleaned} firstSheet="0" activeTab="0"/>`;
    });
  updatedWbXml = setFullCalcOnLoad(updatedWbXml);
  zip.file('xl/workbook.xml', updatedWbXml);

  // Update [Content_Types].xml (convert .xlsm main contentType -> .xlsx main contentType)
  let updatedCtXml = contentTypesXml
    .replace(
      'application/vnd.ms-excel.sheet.macroEnabled.main+xml',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml'
    )
    .replace(/<Override\b[^>]*PartName="\/xl\/vbaProject\.bin"[^>]*\/>/g, '')
    .replace(/<Override\b[^>]*PartName="\/xl\/worksheets\/sheet\d+\.xml"[^>]*\/>/g, '');
  updatedCtXml = stripCalcChainFromContentTypes(updatedCtXml);
  updatedCtXml = updatedCtXml.replace(
    '</Types>',
    `${sheetContentTypeOverrides.join('')}</Types>`
  );
  zip.file('[Content_Types].xml', updatedCtXml);

  const bytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return { bytes, sheetCount: sheetNames.length, sheetNames };
}

/* ============================================================================
 * OPTION 2: Significant Event Report (SER) Template Filler (3 Single-Sheet Files)
 * ============================================================================ */
async function isolateSingleSheetWorkbook(params: {
  sourceZip: JSZip;
  keepSheetPath: string; // e.g. 'xl/worksheets/sheet2.xml'
  keepSheetName: string; // e.g. 'Event'
  keepSheetId: string;   // e.g. '2'
  keepExtraFiles: Set<string>; // e.g. drawing + media + printerSettings
}): Promise<Uint8Array> {
  const { sourceZip, keepSheetPath, keepSheetName, keepSheetId, keepExtraFiles } = params;
  const outZip = new JSZip();

  const keepRelsPath = keepSheetPath.replace(
    /xl\/worksheets\/(sheet\d+\.xml)$/,
    'xl/worksheets/_rels/$1.rels'
  );
  const keepTargetRel = keepSheetPath.replace(/^xl\//, ''); // 'worksheets/sheet2.xml'

  for (const [path, entry] of Object.entries(sourceZip.files)) {
    if (entry.dir) continue;
    if (path.startsWith('xl/externalLinks/')) continue;
    if (path === 'xl/calcChain.xml') continue;
    if (path.startsWith('xl/worksheets/') && path !== keepSheetPath && path !== keepRelsPath) {
      continue;
    }
    if (
      (path.startsWith('xl/drawings/') ||
        path.startsWith('xl/media/') ||
        path.startsWith('xl/printerSettings/')) &&
      !keepExtraFiles.has(path)
    ) {
      continue;
    }

    const content = await entry.async('uint8array');
    outZip.file(path, content);
  }

  // Update xl/workbook.xml
  const wbXml = await sourceZip.file('xl/workbook.xml')?.async('string');
  const wbRelsXml = await sourceZip.file('xl/_rels/workbook.xml.rels')?.async('string');
  const ctXml = await sourceZip.file('[Content_Types].xml')?.async('string');
  if (!wbXml || !wbRelsXml || !ctXml) {
    throw new Error('SER template missing required workbook metadata.');
  }

  const keptRid = 'rId1';
  let newWbXml = wbXml
    .replace(
      /<sheets>[\s\S]*?<\/sheets>/,
      `<sheets><sheet name="${escapeXml(keepSheetName)}" sheetId="${keepSheetId}" r:id="${keptRid}"/></sheets>`
    )
    .replace(/<externalReferences>[\s\S]*?<\/externalReferences>/g, '')
    .replace(/<definedNames>[\s\S]*?<\/definedNames>/g, '')
    .replace(/<workbookView\b([^>]*)\/>/, (_m, attrs: string) => {
      const cleaned = attrs
        .replace(/\s+firstSheet="[^"]*"/g, '')
        .replace(/\s+activeTab="[^"]*"/g, '');
      return `<workbookView${cleaned} firstSheet="0" activeTab="0"/>`;
    });
  newWbXml = setFullCalcOnLoad(newWbXml);
  outZip.file('xl/workbook.xml', newWbXml);

  // Update xl/_rels/workbook.xml.rels (keep styles, theme, sharedStrings, and kept worksheet)
  const keptRelationships: string[] = [
    `<Relationship Id="${keptRid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${keepTargetRel}"/>`,
  ];
  const relMatches = wbRelsXml.matchAll(/<Relationship\b[^>]*\/>/g);
  let ridCounter = 2;
  for (const m of relMatches) {
    const tag = m[0];
    if (
      tag.includes('/styles"') ||
      tag.includes('/theme"') ||
      tag.includes('/sharedStrings"')
    ) {
      keptRelationships.push(tag.replace(/\bId="rId\d+"/, `Id="rId${ridCounter++}"`));
    }
  }
  const newWbRels = wbRelsXml.replace(
    /<Relationships\b([^>]*)>[\s\S]*?<\/Relationships>/,
    `<Relationships$1>${keptRelationships.join('')}</Relationships>`
  );
  outZip.file('xl/_rels/workbook.xml.rels', newWbRels);

  // Update [Content_Types].xml to remove Overrides pointing to deleted files
  const allFilePartNames = new Set(
    Object.keys(outZip.files).map((p) => (p.startsWith('/') ? p : `/${p}`))
  );
  const newCtXml = ctXml.replace(/<Override\b[^>]*PartName="([^"]+)"[^>]*\/>/g, (tag, part) => {
    return allFilePartNames.has(part) ? tag : '';
  });
  outZip.file('[Content_Types].xml', newCtXml);

  return outZip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

export async function buildSerWorkbooksFromTemplate(params: {
  unit: UnitSpec;
  data: SerFormData;
  startDt: Date;
  endDt: Date | null;
}): Promise<{ annexBytes: Uint8Array; serBytes: Uint8Array; resumptionBytes: Uint8Array | null }> {
  const { unit, data, startDt, endDt } = params;
  const tplBytes = await loadBundledTemplate('ser_template.xlsx');
  const zip = await JSZip.loadAsync(tplBytes);

  const sDateStr = formatMmDdYyyy(startDt);
  const sTimeStr = `${String(data.startHour).padStart(2, '0')}:${String(data.startMinute).padStart(2, '0')}`;
  const hasEnd = endDt !== null && data.endHour !== null && data.endMinute !== null;
  const eDateStr = hasEnd ? formatMmDdYyyy(endDt) : '';
  const eTimeStr = hasEnd
    ? `${String(data.endHour).padStart(2, '0')}:${String(data.endMinute).padStart(2, '0')}`
    : '';
  const startSerial = dateTimeToExcelSerial(startDt);
  const endSerial = hasEnd ? dateTimeToExcelSerial(endDt) : null;
  const durationHours = hasEnd
    ? Math.max(0, (endDt.getTime() - startDt.getTime()) / 3_600_000)
    : 0;

  // 1. Update "Event" (xl/worksheets/sheet2.xml)
  let eventXml = await zip.file('xl/worksheets/sheet2.xml')?.async('string');
  if (!eventXml) throw new Error('SER template missing "Event" worksheet (sheet2.xml).');

  eventXml = setWorksheetCell(eventXml, 'B8', {
    kind: 'number',
    value: parseInt(unit.uNum, 10) || 1,
  });
  eventXml = setWorksheetCell(eventXml, 'B12', {
    kind: 'inlineStr',
    value: data.eventType,
  });
  eventXml = setWorksheetCell(eventXml, 'B14', {
    kind: 'number',
    value: parseInt(data.causeCode, 10) || 0,
  });
  eventXml = setWorksheetCell(eventXml, 'B15', {
    kind: 'inlineStr',
    value: sDateStr,
  });
  eventXml = setWorksheetCell(eventXml, 'B17', {
    kind: 'inlineStr',
    value: sTimeStr,
  });
  if (hasEnd) {
    eventXml = setWorksheetCell(eventXml, 'B19', {
      kind: 'inlineStr',
      value: eDateStr,
    });
    eventXml = setWorksheetCell(eventXml, 'B21', {
      kind: 'inlineStr',
      value: eTimeStr,
    });
  } else {
    eventXml = clearWorksheetCellToEmpty(eventXml, 'B19');
    eventXml = clearWorksheetCellToEmpty(eventXml, 'B21');
  }
  eventXml = setWorksheetCell(eventXml, 'B23', {
    kind: 'inlineStr',
    value: data.summary,
  });
  eventXml = setWorksheetCell(eventXml, 'B26', {
    kind: 'number',
    value: parseInt(unit.cap, 10) || 30,
  });
  // Drop dataValidations pointing to Reference definedNames that won't exist in isolated Annex C-2
  eventXml = eventXml.replace(/<dataValidations\b[^>]*>[\s\S]*?<\/dataValidations>/g, '');
  zip.file('xl/worksheets/sheet2.xml', eventXml);

  const includeResumption = hasEnd || Boolean(data.includeResumptionInInitial);

  // 2. Update "Sheet1" (xl/worksheets/sheet3.xml) and optionally "Sheet2" (xl/worksheets/sheet4.xml)
  const targetSheets = includeResumption
    ? (['xl/worksheets/sheet3.xml', 'xl/worksheets/sheet4.xml'] as const)
    : (['xl/worksheets/sheet3.xml'] as const);

  for (const sheetPath of targetSheets) {
    let shXml = await zip.file(sheetPath)?.async('string');
    if (!shXml) throw new Error(`SER template missing worksheet "${sheetPath}".`);

    shXml = setWorksheetCell(shXml, 'C2', { kind: 'inlineStr', value: unit.fac });
    shXml = setWorksheetCell(shXml, 'D2', { kind: 'inlineStr', value: unit.tot });
    shXml = setWorksheetCell(shXml, 'E2', { kind: 'number', value: startSerial });
    shXml = setWorksheetCell(shXml, 'F2', { kind: 'inlineStr', value: data.summary });
    if (endSerial !== null) {
      shXml = setWorksheetCell(shXml, 'G2', { kind: 'number', value: endSerial });
    } else {
      shXml = clearWorksheetCellToEmpty(shXml, 'G2');
    }

    if (sheetPath === 'xl/worksheets/sheet4.xml') {
      shXml = updateFormulaCellCache(
        shXml,
        'H2',
        hasEnd ? Number(durationHours.toFixed(6)) : null
      );
    }
    zip.file(sheetPath, shXml);
  }

  // 3. Split cleanly into single-sheet workbooks matching PS1 output
  const annexBytes = await isolateSingleSheetWorkbook({
    sourceZip: zip,
    keepSheetPath: 'xl/worksheets/sheet2.xml',
    keepSheetName: 'Event',
    keepSheetId: '2',
    keepExtraFiles: new Set([
      'xl/drawings/drawing2.xml',
      'xl/drawings/_rels/drawing2.xml.rels',
      'xl/media/image2.png',
      'xl/printerSettings/printerSettings2.bin',
    ]),
  });

  const serBytes = await isolateSingleSheetWorkbook({
    sourceZip: zip,
    keepSheetPath: 'xl/worksheets/sheet3.xml',
    keepSheetName: 'Sheet1',
    keepSheetId: '7',
    keepExtraFiles: new Set(['xl/printerSettings/printerSettings3.bin']),
  });

  const resumptionBytes = includeResumption
    ? await isolateSingleSheetWorkbook({
        sourceZip: zip,
        keepSheetPath: 'xl/worksheets/sheet4.xml',
        keepSheetName: 'Sheet2',
        keepSheetId: '8',
        keepExtraFiles: new Set(['xl/printerSettings/printerSettings4.bin']),
      })
    : null;

  return { annexBytes, serBytes, resumptionBytes };
}

/* ============================================================================
 * OPTION 3: Weekly Event Report (WER) Template Filler
 * ============================================================================ */
function cloneXfWithCenteredAlignment(xfXml: string): string {
  const alignTag = '<alignment horizontal="center" vertical="center" wrapText="1"/>';
  if (xfXml.endsWith('/>')) {
    const open = xfXml.slice(0, -2);
    const withApply = /\bapplyAlignment="1"/.test(open) ? open : `${open} applyAlignment="1"`;
    return `${withApply}>${alignTag}</xf>`;
  }
  const openEnd = xfXml.indexOf('>');
  if (openEnd < 0) return xfXml;
  let openTag = xfXml.slice(0, openEnd);
  if (!/\bapplyAlignment="1"/.test(openTag)) {
    openTag = openTag.replace(/\s+applyAlignment="[^"]*"/, '') + ' applyAlignment="1"';
  }
  let inner = xfXml.slice(openEnd + 1, xfXml.lastIndexOf('</xf>'));
  if (/<alignment\b[^>]*\/>/.test(inner)) {
    inner = inner.replace(/<alignment\b[^>]*\/>/, alignTag);
  } else if (/<alignment\b[^>]*>[\s\S]*?<\/alignment>/.test(inner)) {
    inner = inner.replace(/<alignment\b[^>]*>[\s\S]*?<\/alignment>/, alignTag);
  } else {
    inner = `${alignTag}${inner}`;
  }
  return `${openTag}>${inner}</xf>`;
}

function ensureCenteredWerStyles(stylesXml: string): {
  stylesXml: string;
  outageUnitXfId: string;
  outageDateXfId: string;
  outageTimeXfId: string;
  outageDurationXfId: string;
  outageTextXfId: string;
  outageNoXfId: string;
  genNoXfId: string;
  genDateXfId: string;
  genMwhXfId: string;
} {
  const xfMatch = stylesXml.match(/<cellXfs\b([^>]*)>([\s\S]*?)<\/cellXfs>/);
  if (!xfMatch) {
    return {
      stylesXml,
      outageUnitXfId: '40',
      outageDateXfId: '20',
      outageTimeXfId: '29',
      outageDurationXfId: '28',
      outageTextXfId: '27',
      outageNoXfId: '31',
      genNoXfId: '8',
      genDateXfId: '10',
      genMwhXfId: '9',
    };
  }

  const existingXfs =
    xfMatch[2].match(/<xf\b[^>]*?(?:\/>|>[\s\S]*?<\/xf>)/g) ?? [];
  const addedXfs: string[] = [];

  const cloneBySourceIndex = (srcIdx: number): string => {
    const src = existingXfs[srcIdx];
    if (!src) return String(srcIdx);
    const newIdx = existingXfs.length + addedXfs.length;
    addedXfs.push(cloneXfWithCenteredAlignment(src));
    return String(newIdx);
  };

  const outageUnitXfId = cloneBySourceIndex(40);
  const outageDateXfId = cloneBySourceIndex(20);
  const outageTimeXfId = cloneBySourceIndex(29);
  const outageDurationXfId = cloneBySourceIndex(28);
  const outageTextXfId = cloneBySourceIndex(27);
  const outageNoXfId = cloneBySourceIndex(31);
  const genNoXfId = cloneBySourceIndex(8);
  const genDateXfId = cloneBySourceIndex(10);
  const genMwhXfId = cloneBySourceIndex(9);

  const totalCount = existingXfs.length + addedXfs.length;
  const newAttrs = xfMatch[1].replace(/\bcount="\d+"/, `count="${totalCount}"`);
  const updatedStylesXml = stylesXml.replace(
    xfMatch[0],
    `<cellXfs${newAttrs}>${xfMatch[2]}${addedXfs.join('')}</cellXfs>`
  );

  return {
    stylesXml: updatedStylesXml,
    outageUnitXfId,
    outageDateXfId,
    outageTimeXfId,
    outageDurationXfId,
    outageTextXfId,
    outageNoXfId,
    genNoXfId,
    genDateXfId,
    genMwhXfId,
  };
}

export async function buildWerFromTemplate(params: {
  unitLabel: string; // '1(30MW)' or '2(16MW)'
  unitEvents: ScannedSerEvent[];
  rows: WerDayRow[];
  unitKey: 'Unit 1' | 'Unit 2';
}): Promise<Uint8Array> {
  const { unitLabel, unitEvents, rows, unitKey } = params;
  const tplBytes = await loadBundledTemplate('wer_template.xlsx');
  const zip = await JSZip.loadAsync(tplBytes);

  // 0. Ensure horizontally + vertically centered wrapText styles in xl/styles.xml
  const rawStylesXml = await zip.file('xl/styles.xml')?.async('string');
  const werStyles = ensureCenteredWerStyles(rawStylesXml || '');
  if (rawStylesXml) {
    zip.file('xl/styles.xml', werStyles.stylesXml);
  }

  // 1. Update "Outage State" (xl/worksheets/sheet1.xml)
  let outageXml = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
  if (!outageXml) throw new Error('WER template missing "Outage State" worksheet.');

  outageXml = setWorksheetCell(outageXml, 'D7', {
    kind: 'inlineStr',
    value: unitLabel,
    styleId: werStyles.outageUnitXfId,
  });

  if (unitEvents.length === 0) {
    outageXml = clearWorksheetCellToEmpty(outageXml, 'A14', werStyles.outageNoXfId);
  }

  unitEvents.forEach((ev, idx) => {
    const r = 14 + idx;
    const dOutSerial = tryParseMmDdYyyyToSerial(ev.dateOut);
    const tOutSerial = tryParseTimeToSerial(ev.timeOut);
    const dInSerial = tryParseMmDdYyyyToSerial(ev.dateIn);
    const tInSerial = tryParseTimeToSerial(ev.timeIn);

    outageXml = setWorksheetCell(outageXml!, `A${r}`, {
      kind: 'number',
      value: idx + 1,
      styleId: werStyles.outageNoXfId,
    });
    outageXml = setWorksheetCell(
      outageXml!,
      `B${r}`,
      dOutSerial !== null
        ? { kind: 'number', value: dOutSerial, styleId: werStyles.outageDateXfId }
        : { kind: 'inlineStr', value: ev.dateOut, styleId: werStyles.outageDateXfId }
    );
    outageXml = setWorksheetCell(
      outageXml!,
      `C${r}`,
      tOutSerial !== null
        ? { kind: 'number', value: tOutSerial, styleId: werStyles.outageTimeXfId }
        : { kind: 'inlineStr', value: ev.timeOut, styleId: werStyles.outageTimeXfId }
    );
    outageXml = setWorksheetCell(
      outageXml!,
      `D${r}`,
      dInSerial !== null
        ? { kind: 'number', value: dInSerial, styleId: werStyles.outageDateXfId }
        : { kind: 'inlineStr', value: ev.dateIn, styleId: werStyles.outageDateXfId }
    );
    outageXml = setWorksheetCell(
      outageXml!,
      `E${r}`,
      tInSerial !== null
        ? { kind: 'number', value: tInSerial, styleId: werStyles.outageTimeXfId }
        : { kind: 'inlineStr', value: ev.timeIn, styleId: werStyles.outageTimeXfId }
    );

    const computedHours =
      dOutSerial !== null && tOutSerial !== null && dInSerial !== null && tInSerial !== null
        ? ((dInSerial + tInSerial) - (dOutSerial + tOutSerial)) * 24
        : null;
    outageXml = updateFormulaCellCache(
      outageXml!,
      `F${r}`,
      computedHours,
      werStyles.outageDurationXfId
    );

    outageXml = setWorksheetCell(outageXml!, `G${r}`, {
      kind: 'inlineStr',
      value: ev.classification,
      styleId: werStyles.outageTextXfId,
    });
    outageXml = setWorksheetCell(outageXml!, `H${r}`, {
      kind: 'inlineStr',
      value: ev.causeCode ?? '',
      styleId: werStyles.outageTextXfId,
    });
    outageXml = setWorksheetCell(outageXml!, `I${r}`, {
      kind: 'inlineStr',
      value: ev.remarks,
      styleId: werStyles.outageTextXfId,
    });

    // PS1 AutoFit row height parity so wrapped Remarks / Classification never clip
    const estimateLines = (txt: string, charsPerLine: number) =>
      txt
        .split(/\r?\n/)
        .reduce((acc, part) => acc + Math.max(1, Math.ceil(part.trim().length / charsPerLine)), 0);
    const maxLines = Math.max(
      estimateLines(ev.remarks || '', 38),
      estimateLines(ev.classification || '', 16)
    );
    const autoHeightPt = Math.max(18, maxLines * 14.5 + 6);
    outageXml = setRowHeight(outageXml!, r, autoHeightPt);
  });

  // Ensure F14..F36 unused formula rows also drop t="str" and keep centered alignment
  for (let r = 14 + unitEvents.length; r <= 36; r++) {
    outageXml = updateFormulaCellCache(outageXml, `F${r}`, null, werStyles.outageDurationXfId);
  }
  zip.file('xl/worksheets/sheet1.xml', outageXml);

  // 2. Update "Weekly Actual Generation" (xl/worksheets/sheet4.xml) rows 5..11
  let genXml = await zip.file('xl/worksheets/sheet4.xml')?.async('string');
  if (!genXml) throw new Error('WER template missing "Weekly Actual Generation" worksheet.');

  rows.slice(0, 7).forEach((row, idx) => {
    const cr = 5 + idx;
    const dt = parseLocalIsoDate(row.isoDate);
    const val = parseFloat(unitKey === 'Unit 1' ? row.unit1Mwh : row.unit2Mwh) || 0;

    genXml = setWorksheetCell(genXml!, `A${cr}`, {
      kind: 'number',
      value: idx + 1,
      styleId: werStyles.genNoXfId,
    });
    genXml = setWorksheetCell(genXml!, `B${cr}`, {
      kind: 'number',
      value: dateToExcelSerial(dt),
      styleId: werStyles.genDateXfId,
    });
    genXml = setWorksheetCell(genXml!, `C${cr}`, {
      kind: 'number',
      value: val,
      styleId: werStyles.genMwhXfId,
    });
  });
  zip.file('xl/worksheets/sheet4.xml', genXml);

  // 3. Clean calcChain so Excel recalculates SEQUENCE() & IF() cleanly without repair warnings
  removeCalcChain(zip);

  const wbXml = await zip.file('xl/workbook.xml')?.async('string');
  const wbRels = await zip.file('xl/_rels/workbook.xml.rels')?.async('string');
  const ctXml = await zip.file('[Content_Types].xml')?.async('string');

  if (wbXml) zip.file('xl/workbook.xml', setFullCalcOnLoad(wbXml));
  if (wbRels) zip.file('xl/_rels/workbook.xml.rels', stripCalcChainAndUpdateWorkbookRels(wbRels));
  if (ctXml) zip.file('[Content_Types].xml', stripCalcChainFromContentTypes(ctXml));

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

/* ============================================================================
 * LibreOffice PDF Export Preparation & OOXML Signature Embedding
 * ============================================================================ */
function dataUrlToUint8Array(dataUrl: string): Uint8Array | null {
  if (!dataUrl || !dataUrl.trim()) return null;
  const b64 = dataUrl.includes(',') ? dataUrl.split(',').pop() || '' : dataUrl;
  if (!b64) return null;
  const binary = atob(b64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes.length > 8 ? bytes : null;
}

function appendCalibri12LeftStyles(stylesXml: string): {
  stylesXml: string;
  regularXfId: string;
  boldXfId: string;
} {
  let xml = stylesXml;

  // 1. Add Calibri 12pt regular & bold fonts
  const fontsMatch = xml.match(/<fonts\b([^>]*)>([\s\S]*?)<\/fonts>/);
  let regFontId = 0;
  let boldFontId = 0;
  if (fontsMatch) {
    const existingFonts = fontsMatch[2].match(/<font\b[\s\S]*?<\/font>/g) ?? [];
    regFontId = existingFonts.length;
    boldFontId = existingFonts.length + 1;
    const newFontsCount = existingFonts.length + 2;
    const addedFonts =
      `<font><sz val="12"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>` +
      `<font><b/><sz val="12"/><color rgb="FF000000"/><name val="Calibri"/><family val="2"/></font>`;
    const updatedAttrs = fontsMatch[1].replace(/\bcount="\d+"/, `count="${newFontsCount}"`);
    xml = xml.replace(
      fontsMatch[0],
      `<fonts${updatedAttrs}>${fontsMatch[2]}${addedFonts}</fonts>`
    );
  }

  // 2. Add two cellXfs (Calibri 12pt left-aligned, Calibri 12pt bold left-aligned)
  const xfsMatch = xml.match(/<cellXfs\b([^>]*)>([\s\S]*?)<\/cellXfs>/);
  let regXfIdx = 2;
  let boldXfIdx = 2;
  if (xfsMatch) {
    const existingXfs =
      xfsMatch[2].match(/<xf\b[^>]*\/>|<xf\b[^>]*>[\s\S]*?<\/xf>/g) ?? [];
    regXfIdx = existingXfs.length;
    boldXfIdx = existingXfs.length + 1;
    const newXfsCount = existingXfs.length + 2;
    const addedXfs =
      `<xf numFmtId="0" fontId="${regFontId}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>` +
      `<xf numFmtId="0" fontId="${boldFontId}" fillId="0" borderId="0" xfId="0" applyFont="1" applyAlignment="1"><alignment horizontal="left" vertical="center"/></xf>`;
    const updatedAttrs = xfsMatch[1].replace(/\bcount="\d+"/, `count="${newXfsCount}"`);
    xml = xml.replace(
      xfsMatch[0],
      `<cellXfs${updatedAttrs}>${xfsMatch[2]}${addedXfs}</cellXfs>`
    );
  }

  return {
    stylesXml: xml,
    regularXfId: String(regXfIdx),
    boldXfId: String(boldXfIdx),
  };
}

function setRowHeight(sheetXml: string, rowNum: number, heightPt: number): string {
  const rowRe = new RegExp(`<row\\b([^>]*\\br="${rowNum}"[^>]*)>`);
  return sheetXml.replace(rowRe, (_m, attrs: string) => {
    const cleaned = attrs
      .replace(/\s+ht="[^"]*"/g, '')
      .replace(/\s+customHeight="[^"]*"/g, '');
    return `<row${cleaned} ht="${heightPt}" customHeight="1">`;
  });
}

function resolveAnchorRowAndOffset(
  sheetXml: string,
  baseRowZeroIdx: number,
  offsetPt: number
): { rowZeroIdx: number; rowOffEmu: number } {
  const defMatch = sheetXml.match(/<sheetFormatPr\b[^>]*\bdefaultRowHeight="([0-9.]+)"/);
  const defaultH = defMatch ? parseFloat(defMatch[1]) || 15 : 15;

  const rowHeights = new Map<number, number>();
  for (const m of sheetXml.matchAll(/<row\b[^>]*\br="(\d+)"([^>]*)>/g)) {
    const r = parseInt(m[1], 10);
    const htMatch = m[2].match(/\bht="([0-9.]+)"/);
    rowHeights.set(r, htMatch ? parseFloat(htMatch[1]) || defaultH : defaultH);
  }
  const getH = (oneBasedRow: number) => rowHeights.get(oneBasedRow) ?? defaultH;

  let curZero = baseRowZeroIdx;
  let remPt = offsetPt;

  while (remPt < 0 && curZero > 0) {
    curZero -= 1;
    remPt += getH(curZero + 1);
  }
  while (remPt > getH(curZero + 1) && curZero < 65) {
    remPt -= getH(curZero + 1);
    curZero += 1;
  }

  // LibreOffice 7.4 can skip oneCellAnchor if colOff/rowOff === 0; avoid exact 0 while preserving negative offsets
  const rawRowOff = Math.round(remPt * 12700);
  return {
    rowZeroIdx: Math.max(0, curZero),
    rowOffEmu: rawRowOff === 0 ? 1270 : rawRowOff,
  };
}

function buildOneCellSigAnchorXml(params: {
  id: number;
  rId: string;
  colZeroIdx: number;
  colOffEmu: number;
  rowZeroIdx: number;
  rowOffEmu: number;
  cxEmu: number;
  cyEmu: number;
}): string {
  const { id, rId, colZeroIdx, colOffEmu, rowZeroIdx, rowOffEmu, cxEmu, cyEmu } = params;
  return (
    `<xdr:oneCellAnchor>` +
    `<xdr:from><xdr:col>${colZeroIdx}</xdr:col><xdr:colOff>${colOffEmu}</xdr:colOff>` +
    `<xdr:row>${rowZeroIdx}</xdr:row><xdr:rowOff>${rowOffEmu}</xdr:rowOff></xdr:from>` +
    `<xdr:ext cx="${cxEmu}" cy="${cyEmu}"/>` +
    `<xdr:pic><xdr:nvPicPr><xdr:cNvPr id="${id}" name="Signature"/><xdr:cNvPicPr/></xdr:nvPicPr>` +
    `<xdr:blipFill><a:blip xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" r:embed="${rId}"/><a:stretch><a:fillRect/></a:stretch></xdr:blipFill>` +
    `<xdr:spPr><xdr:xfrm><a:off x="0" y="0"/><a:ext cx="${cxEmu}" cy="${cyEmu}"/></xdr:xfrm>` +
    `<a:prstGeom prst="rect"><a:avLst/></a:prstGeom></xdr:spPr></xdr:pic>` +
    `<xdr:clientData/>` +
    `</xdr:oneCellAnchor>`
  );
}

/**
 * Prepares the SER Annex C-2 single-sheet workbook for LibreOffice PDF export (matching PS1 Run-Option2):
 * - Adds "Prepared by:" signatory block at rows 32..36 (Calibri 12pt, 17pt row height)
 * - Enables fitToPage="1" (fitToWidth="1", fitToHeight="1")
 * - Optionally embeds the transparent signature PNG in xl/drawings/drawing2.xml
 */
export async function prepareSerExcelForPdf(params: {
  annexBytes: Uint8Array;
  cleanSigDataUrl?: string;
  sigPos?: { relX: number; relY: number; ptW: number; ptH: number };
  sheetScale?: number;
}): Promise<Uint8Array> {
  const { annexBytes, cleanSigDataUrl, sigPos, sheetScale = 1.0 } = params;
  const zip = await JSZip.loadAsync(annexBytes);

  const stylesXml = await zip.file('xl/styles.xml')?.async('string');
  let sheetXml = await zip.file('xl/worksheets/sheet2.xml')?.async('string');
  if (!stylesXml || !sheetXml) {
    throw new Error('Annex C-2 workbook is missing styles or worksheet data.');
  }

  // 1. Add Calibri 12pt left-aligned styles
  const { stylesXml: updatedStyles, regularXfId, boldXfId } =
    appendCalibri12LeftStyles(stylesXml);
  zip.file('xl/styles.xml', updatedStyles);

  // 2. Unmerge any merged cells on rows 32..36 (e.g. B32:G32) and update count
  sheetXml = sheetXml.replace(/<mergeCell ref="[^"]*(?:32|33|34|35|36)[^"]*"\s*\/>/g, '');
  const mcMatch = sheetXml.match(/<mergeCells\b[^>]*>([\s\S]*?)<\/mergeCells>/);
  if (mcMatch) {
    const remaining = (mcMatch[1].match(/<mergeCell\b/g) ?? []).length;
    if (remaining === 0) {
      sheetXml = sheetXml.replace(mcMatch[0], '');
    } else {
      sheetXml = sheetXml.replace(
        /<mergeCells\b([^>]*)>/,
        (_m, attrs: string) => `<mergeCells${attrs.replace(/\bcount="\d+"/, `count="${remaining}"`)}>`
      );
    }
  }

  // 3. Populate Prepared by block (rows 32..36) with 17pt height
  for (const r of [32, 33, 34, 35, 36]) {
    sheetXml = setRowHeight(sheetXml, r, 17);
    for (const col of ['A', 'B', 'C', 'D']) {
      sheetXml = setWorksheetCell(sheetXml, `${col}${r}`, {
        kind: 'inlineStr',
        value: '',
        styleId: regularXfId,
      });
    }
  }

  sheetXml = setWorksheetCell(sheetXml, 'A32', {
    kind: 'inlineStr',
    value: 'Prepared by:',
    styleId: regularXfId,
  });
  sheetXml = setWorksheetCell(sheetXml, 'A34', {
    kind: 'inlineStr',
    value: 'Hernane M. Bocol, Jr.',
    styleId: boldXfId,
  });
  sheetXml = setWorksheetCell(sheetXml, 'A35', {
    kind: 'inlineStr',
    value: 'Powerplant Manager, URC-WESM',
    styleId: regularXfId,
  });
  sheetXml = setWorksheetCell(sheetXml, 'A36', {
    kind: 'inlineStr',
    value: 'KBFPP',
    styleId: regularXfId,
  });

  // 4. Enable Fit-To-Page (1 page wide x 1 page tall) matching PS1 FitToPagesWide=1, FitToPagesTall=1
  if (/<sheetPr\b[^>]*\/>/.test(sheetXml)) {
    sheetXml = sheetXml.replace(
      /<sheetPr\b([^>]*)\/>/,
      '<sheetPr$1><pageSetUpPr fitToPage="1"/></sheetPr>'
    );
  } else if (/<sheetPr\b[^>]*>/.test(sheetXml) && !sheetXml.includes('fitToPage=')) {
    sheetXml = sheetXml.replace(
      /<sheetPr\b([^>]*)>/,
      '<sheetPr$1><pageSetUpPr fitToPage="1"/>'
    );
  }

  sheetXml = sheetXml.replace(/<pageSetup\b([^>]*)\/>/, (_m, attrs: string) => {
    const cleaned = attrs
      .replace(/\s+fitToWidth="[^"]*"/g, '')
      .replace(/\s+fitToHeight="[^"]*"/g, '')
      .replace(/\s+scale="[^"]*"/g, '');
    return `<pageSetup${cleaned} fitToWidth="1" fitToHeight="1"/>`;
  });

  // 5. Embed transparent e-signature PNG into xl/drawings/drawing2.xml if attached
  const sigBytes = cleanSigDataUrl ? dataUrlToUint8Array(cleanSigDataUrl) : null;
  if (sigBytes && sigPos) {
    const scale = sheetScale > 0.3 && sheetScale <= 1.25 ? sheetScale : 1.0;
    const relXPt = sigPos.relX / scale;
    const relYPt = sigPos.relY / scale;
    const cxEmu = Math.max(12700, Math.round((sigPos.ptW / scale) * 12700));
    const cyEmu = Math.max(12700, Math.round((sigPos.ptH / scale) * 12700));
    const rawColOffEmu = Math.round(relXPt * 12700);
    const colOffEmu = rawColOffEmu === 0 ? 1270 : rawColOffEmu;
    const { rowZeroIdx, rowOffEmu } = resolveAnchorRowAndOffset(sheetXml, 31, relYPt);

    zip.file('xl/media/image_sig.png', sigBytes);

    const drawingXml = await zip.file('xl/drawings/drawing2.xml')?.async('string');
    const drawingRelsXml = await zip.file('xl/drawings/_rels/drawing2.xml.rels')?.async('string');
    if (drawingXml && drawingRelsXml) {
      const anchorXml = buildOneCellSigAnchorXml({
        id: 99,
        rId: 'rId99',
        colZeroIdx: 0,
        colOffEmu,
        rowZeroIdx,
        rowOffEmu,
        cxEmu,
        cyEmu,
      });
      zip.file('xl/drawings/drawing2.xml', drawingXml.replace('</xdr:wsDr>', `${anchorXml}</xdr:wsDr>`));
      zip.file(
        'xl/drawings/_rels/drawing2.xml.rels',
        drawingRelsXml.replace(
          '</Relationships>',
          `<Relationship Id="rId99" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image_sig.png"/></Relationships>`
        )
      );
    }
  }

  zip.file('xl/worksheets/sheet2.xml', sheetXml);

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

/**
 * Prepares a filled WER workbook for LibreOffice PDF export & live Page 4 preview:
 * - Resolves Excel 365 _xlfn.SEQUENCE array formulas into explicit row numbers (1..N) so LibreOffice never shows #NAME?
 * - Widens Outage State Col B (*Date out) from 10.125 to 12 so dates never render as ###
 * - Optionally embeds the transparent signature PNG onto sheet4 (Weekly Actual Generation)
 */
export async function prepareWerExcelForPdf(params: {
  werBytes: Uint8Array;
  unitEventsCount: number;
  genRowCount: number;
  cleanSigDataUrl?: string;
  sigPos?: { relX: number; relY: number; ptW: number; ptH: number };
  sheetScale?: number;
}): Promise<Uint8Array> {
  const {
    werBytes,
    unitEventsCount,
    genRowCount,
    cleanSigDataUrl,
    sigPos,
    sheetScale = 0.8999,
  } = params;

  const zip = await JSZip.loadAsync(werBytes);

  // 1. Outage State (sheet1.xml): fix col B width & _xlfn.SEQUENCE at A14
  let sheet1Xml = await zip.file('xl/worksheets/sheet1.xml')?.async('string');
  if (sheet1Xml) {
    sheet1Xml = sheet1Xml.replace(
      /<col min="2" max="2" width="[^"]+"/,
      '<col min="2" max="2" width="12"'
    );
    // Strip the dynamic array formula at A14 so LibreOffice won't evaluate _xlfn.SEQUENCE
    if (unitEventsCount === 0) {
      sheet1Xml = setWorksheetCell(sheet1Xml, 'A14', {
        kind: 'inlineStr',
        value: '',
      });
    } else {
      for (let i = 0; i < unitEventsCount; i++) {
        sheet1Xml = setWorksheetCell(sheet1Xml, `A${14 + i}`, {
          kind: 'number',
          value: i + 1,
        });
      }
    }
    zip.file('xl/worksheets/sheet1.xml', sheet1Xml);
  }

  // 2. Weekly Actual Generation (sheet4.xml): resolve _xlfn.SEQUENCE at A5..A11 and embed e-signature
  let sheet4Xml = await zip.file('xl/worksheets/sheet4.xml')?.async('string');
  if (sheet4Xml) {
    if (genRowCount === 0) {
      sheet4Xml = setWorksheetCell(sheet4Xml, 'A5', {
        kind: 'inlineStr',
        value: '',
      });
    } else {
      for (let i = 0; i < genRowCount; i++) {
        sheet4Xml = setWorksheetCell(sheet4Xml, `A${5 + i}`, {
          kind: 'number',
          value: i + 1,
        });
      }
    }

    const sigBytes = cleanSigDataUrl ? dataUrlToUint8Array(cleanSigDataUrl) : null;
    if (sigBytes && sigPos) {
      const scale = sheetScale > 0.3 && sheetScale <= 1.25 ? sheetScale : 0.8999;
      const relXPt = sigPos.relX / scale;
      const relYPt = sigPos.relY / scale;
      const cxEmu = Math.max(12700, Math.round((sigPos.ptW / scale) * 12700));
      const cyEmu = Math.max(12700, Math.round((sigPos.ptH / scale) * 12700));
      const rawColOffEmu = Math.round(relXPt * 12700);
      const colOffEmu = rawColOffEmu === 0 ? 1270 : rawColOffEmu;
      // Base anchor on Row 17 (0-indexed row 16) just above HERNANE M. BOCOL Jr.
      const { rowZeroIdx, rowOffEmu } = resolveAnchorRowAndOffset(sheet4Xml, 16, relYPt);

      zip.file('xl/media/image_sig.png', sigBytes);
      const anchorXml = buildOneCellSigAnchorXml({
        id: 1,
        rId: 'rId1',
        colZeroIdx: 0,
        colOffEmu,
        rowZeroIdx,
        rowOffEmu,
        cxEmu,
        cyEmu,
      });

      const drawingXml =
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
        `<xdr:wsDr xmlns:xdr="http://schemas.openxmlformats.org/drawingml/2006/spreadsheetDrawing" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">` +
        `${anchorXml}</xdr:wsDr>`;
      zip.file('xl/drawings/drawing2.xml', drawingXml);
      zip.file(
        'xl/drawings/_rels/drawing2.xml.rels',
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>` +
          `<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">` +
          `<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/image_sig.png"/>` +
          `</Relationships>`
      );

      const sheet4Rels =
        (await zip.file('xl/worksheets/_rels/sheet4.xml.rels')?.async('string')) ??
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"></Relationships>`;
      if (!sheet4Rels.includes('../drawings/drawing2.xml')) {
        zip.file(
          'xl/worksheets/_rels/sheet4.xml.rels',
          sheet4Rels.replace(
            '</Relationships>',
            `<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/drawing" Target="../drawings/drawing2.xml"/></Relationships>`
          )
        );
      }

      if (!sheet4Xml.includes('<drawing ')) {
        sheet4Xml = sheet4Xml.replace('</worksheet>', `<drawing r:id="rId2"/></worksheet>`);
      }

      const ctXml = await zip.file('[Content_Types].xml')?.async('string');
      if (ctXml && !ctXml.includes('/xl/drawings/drawing2.xml')) {
        zip.file(
          '[Content_Types].xml',
          ctXml.replace(
            '</Types>',
            `<Override PartName="/xl/drawings/drawing2.xml" ContentType="application/vnd.openxmlformats-officedocument.drawing+xml"/></Types>`
          )
        );
      }
    }

    zip.file('xl/worksheets/sheet4.xml', sheet4Xml);
  }

  return zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
}

