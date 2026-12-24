import * as pdfjsLib from 'pdfjs-dist/legacy/build/pdf.mjs';
import pdfWorkerUrl from 'pdfjs-dist/legacy/build/pdf.worker.min.mjs?url';
import { PDFDocument } from 'pdf-lib';
import type { SigPosition } from '../types/wesm';
import type { ExcelPreviewResponse } from './wesmGenerators';
import type { SheetPagePreview, WorkbookPageAnchor } from './ooxmlSheetPreview';

let workerConfigured = false;

function ensureWorker() {
  if (workerConfigured) return;
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  workerConfigured = true;
}

function base64ToUint8(b64: string): Uint8Array {
  const clean = b64.includes(',') ? b64.split(',').pop() || '' : b64;
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

interface TextAnchor {
  xMin: number;
  yMin: number;
}

function findTextAnchor(
  items: unknown[],
  pageHeightPt: number,
  targetWord: string
): TextAnchor | null {
  const needle = targetWord.toLowerCase();
  for (const raw of items) {
    if (!raw || typeof raw !== 'object') continue;
    const item = raw as { str?: string; transform?: number[]; height?: number };
    if (typeof item.str !== 'string' || !Array.isArray(item.transform) || item.transform.length < 6) {
      continue;
    }
    if (!item.str.toLowerCase().includes(needle)) continue;
    const tx = Number(item.transform[4]) || 0;
    const ty = Number(item.transform[5]) || 0;
    const h = Number(item.height) || Math.abs(Number(item.transform[3]) || 10);
    // Convert PDF bottom-left origin to top-left viewport origin
    return {
      xMin: tx,
      yMin: Math.max(0, pageHeightPt - ty - h),
    };
  }
  return null;
}

const WER_SHEET_NAMES = [
  'Outage State',
  'Derated State',
  'Reserve Shutdown State',
  'Weekly Actual Generation',
];

function computeCalibratedPageAnchor(params: {
  items: unknown[];
  pageHeightPt: number;
  mode: 'ser' | 'wer';
  fallback?: WorkbookPageAnchor;
}): { anchorXPt: number; anchorYPt: number; sheetScale: number } {
  const { items, pageHeightPt, mode, fallback } = params;
  const sheetScale = mode === 'ser' ? 1.0 : 0.8999;
  let anchorXPt = fallback?.anchorXPt ?? (mode === 'ser' ? 63.6 : 50.4);
  let anchorYPt = fallback?.anchorYPt ?? (mode === 'ser' ? 708.5 : 337.5);

  if (mode === 'ser') {
    const prepared = findTextAnchor(items, pageHeightPt, 'Prepared');
    if (prepared) {
      anchorXPt = prepared.xMin - 2.5 * sheetScale;
      anchorYPt = prepared.yMin - 1.5 * sheetScale;
    }
  } else {
    const authentic = findTextAnchor(items, pageHeightPt, 'authentic');
    if (authentic) {
      anchorXPt = authentic.xMin - 0.91;
    }
    for (const raw of items) {
      if (!raw || typeof raw !== 'object') continue;
      const item = raw as { str?: string; transform?: number[]; width?: number; height?: number };
      if (typeof item.str !== 'string' || !Array.isArray(item.transform) || item.transform.length < 6) continue;
      const lower = item.str.toLowerCase();
      if (lower.includes('hernane')) {
        const tx = Number(item.transform[4]) || 0;
        const ty = Number(item.transform[5]) || 0;
        const h = Number(item.height) || Math.abs(Number(item.transform[3]) || 10);
        const yMin = Math.max(0, pageHeightPt - ty - h);
        anchorYPt = yMin - 31.8 * sheetScale;
        if (lower.includes('bocol') && Number(item.width) > 20) {
          anchorXPt = tx + Number(item.width) / 2 - 210.26 * sheetScale;
        }
        break;
      }
    }
  }

  return { anchorXPt, anchorYPt, sheetScale };
}

/**
 * Renders ALL pages of a PDF byte buffer to crisp PNG previews and resolves the exact
 * signature target anchor coordinates matching stampSignatureOnPdfBytes 1:1.
 */
export async function renderPdfBytesAllPages(params: {
  pdfBytes: Uint8Array;
  mode: 'ser' | 'wer';
  fallbackAnchors?: WorkbookPageAnchor[];
}): Promise<SheetPagePreview[]> {
  ensureWorker();

  const loadingTask = pdfjsLib.getDocument({ data: params.pdfBytes.slice() });
  const pdf = await loadingTask.promise;

  try {
    const pageCount = Math.max(1, pdf.numPages);
    const sigPageNumber = params.mode === 'ser' ? 1 : pageCount;
    const pages: SheetPagePreview[] = [];

    for (let pageNum = 1; pageNum <= pageCount; pageNum++) {
      const page = await pdf.getPage(pageNum);
      const vp1 = page.getViewport({ scale: 1 });
      const pageWidthPt = vp1.width;
      const pageHeightPt = vp1.height;

      const renderScale = 2;
      const vp = page.getViewport({ scale: renderScale });
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(vp.width));
      canvas.height = Math.max(1, Math.round(vp.height));
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        throw new Error('Canvas 2D context is unavailable for PDF preview.');
      }

      await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
      const imageDataUrl = canvas.toDataURL('image/png');

      const isSignatureTarget = pageNum === sigPageNumber;
      const fb = params.fallbackAnchors?.[pageNum - 1];
      let anchorXPt = fb?.anchorXPt ?? 0;
      let anchorYPt = fb?.anchorYPt ?? 0;
      let sheetScale = params.mode === 'ser' ? 1.0 : 0.8999;

      if (isSignatureTarget) {
        try {
          const textContent = await page.getTextContent();
          const cal = computeCalibratedPageAnchor({
            items: textContent.items || [],
            pageHeightPt,
            mode: params.mode,
            fallback: fb,
          });
          anchorXPt = cal.anchorXPt;
          anchorYPt = cal.anchorYPt;
          sheetScale = cal.sheetScale;
        } catch {
          // Keep fallback calibrated anchor
        }
      }

      const sheetName =
        params.mode === 'ser'
          ? 'Annex C-2 Significant Event Report'
          : WER_SHEET_NAMES[pageNum - 1] ?? `Sheet ${pageNum}`;

      pages.push({
        pageNumber: pageNum,
        sheetName,
        imageDataUrl,
        pageWidthPt,
        pageHeightPt,
        anchorXPt,
        anchorYPt,
        sheetScale,
        isSignatureTarget,
      });
    }

    return pages;
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}

/**
 * Stamps the transparent e-Signature PNG directly onto the target PDF page using exact
 * viewport-to-PDF point conversion so generated PDFs match the drag preview to 0.1pt
 * (even when dragged outside table borders or into margins).
 */
export async function stampSignatureOnPdfBytes(params: {
  pdfBytes: Uint8Array;
  mode: 'ser' | 'wer';
  cleanSigDataUrl: string;
  sigPos: SigPosition;
  fallbackAnchors?: WorkbookPageAnchor[];
}): Promise<Uint8Array> {
  const { pdfBytes, mode, cleanSigDataUrl, sigPos, fallbackAnchors } = params;
  if (!cleanSigDataUrl || !cleanSigDataUrl.trim()) {
    return pdfBytes;
  }

  ensureWorker();
  const sigBytes = base64ToUint8(cleanSigDataUrl);
  if (sigBytes.length <= 8) return pdfBytes;

  // Measure target page viewport & exact anchor identically to renderPdfBytesAllPages
  const loadingTask = pdfjsLib.getDocument({ data: pdfBytes.slice() });
  const pdfJsDoc = await loadingTask.promise;

  let targetPageIdx = 0;
  let pdfX = 0;
  let pdfY = 0;
  let drawW = sigPos.ptW;
  let drawH = sigPos.ptH;

  try {
    const pageCount = Math.max(1, pdfJsDoc.numPages);
    const sigPageNum = mode === 'ser' ? 1 : pageCount;
    targetPageIdx = sigPageNum - 1;

    const page = await pdfJsDoc.getPage(sigPageNum);
    const vp1 = page.getViewport({ scale: 1 });
    const fb =
      fallbackAnchors?.find((a) => a.isSignatureTarget) ??
      fallbackAnchors?.[targetPageIdx];

    let items: unknown[] = [];
    try {
      const tc = await page.getTextContent();
      items = tc.items || [];
    } catch {
      items = [];
    }

    const { anchorXPt, anchorYPt } = computeCalibratedPageAnchor({
      items,
      pageHeightPt: vp1.height,
      mode,
      fallback: fb,
    });

    const leftTopPt = anchorXPt + sigPos.relX;
    const topEdgePt = anchorYPt + sigPos.relY;

    // Convert viewport rectangle (top-left origin) -> PDF user space (bottom-left origin)
    const pBottomLeft = vp1.convertToPdfPoint(leftTopPt, topEdgePt + sigPos.ptH);
    const pTopRight = vp1.convertToPdfPoint(leftTopPt + sigPos.ptW, topEdgePt);

    pdfX = Math.min(Number(pBottomLeft[0]), Number(pTopRight[0]));
    pdfY = Math.min(Number(pBottomLeft[1]), Number(pTopRight[1]));
    drawW = Math.max(1, Math.abs(Number(pTopRight[0]) - Number(pBottomLeft[0])));
    drawH = Math.max(1, Math.abs(Number(pTopRight[1]) - Number(pBottomLeft[1])));
  } finally {
    await loadingTask.destroy().catch(() => {});
  }

  const pdfDoc = await PDFDocument.load(pdfBytes);
  const pages = pdfDoc.getPages();
  const targetPage = pages[Math.min(targetPageIdx, Math.max(0, pages.length - 1))];
  if (!targetPage) return pdfBytes;

  const isPng =
    sigBytes.length >= 4 &&
    sigBytes[0] === 0x89 &&
    sigBytes[1] === 0x50 &&
    sigBytes[2] === 0x4e &&
    sigBytes[3] === 0x47;
  const embeddedImg = isPng
    ? await pdfDoc.embedPng(sigBytes)
    : await pdfDoc.embedJpg(sigBytes);

  targetPage.drawImage(embeddedImg, {
    x: pdfX,
    y: pdfY,
    width: drawW,
    height: drawH,
  });

  const stamped = await pdfDoc.save();
  return new Uint8Array(stamped);
}

/**
 * Renders a single PDF page to a crisp PNG data URL entirely inside the browser/Electron
 * (zero external poppler dependency on Windows).
 */
export async function renderPdfBase64Preview(params: {
  pdfBase64: string;
  requestedPage: number;
  mode: 'ser' | 'wer';
}): Promise<ExcelPreviewResponse> {
  ensureWorker();

  const data = base64ToUint8(params.pdfBase64);
  const loadingTask = pdfjsLib.getDocument({ data });
  const pdf = await loadingTask.promise;

  try {
    const pageCount = Math.max(1, pdf.numPages);
    const renderedPage = Math.min(Math.max(1, params.requestedPage), pageCount);
    const page = await pdf.getPage(renderedPage);

    const vp1 = page.getViewport({ scale: 1 });
    const pageWidthPt = vp1.width;
    const pageHeightPt = vp1.height;

    const renderScale = 2; // 144 DPI crisp preview matching server pdftoppm -r 144
    const vp = page.getViewport({ scale: renderScale });

    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(vp.width));
    canvas.height = Math.max(1, Math.round(vp.height));
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas 2D context is unavailable for PDF preview.');
    }

    await page.render({ canvas, canvasContext: ctx, viewport: vp }).promise;
    const imageDataUrl = canvas.toDataURL('image/png');

    let items: unknown[] = [];
    try {
      const textContent = await page.getTextContent();
      items = textContent.items || [];
    } catch {
      items = [];
    }

    const { anchorXPt, anchorYPt, sheetScale } = computeCalibratedPageAnchor({
      items,
      pageHeightPt,
      mode: params.mode,
    });

    return {
      imageDataUrl,
      pageWidthPt,
      pageHeightPt,
      anchorXPt,
      anchorYPt,
      sheetScale,
      pageCount,
      renderedPage,
    };
  } finally {
    await loadingTask.destroy().catch(() => {});
  }
}
