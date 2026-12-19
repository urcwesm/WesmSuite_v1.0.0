import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type { ExcelPreviewResponse } from './wesmGenerators';

let workerConfigured = false;

function ensureWorker() {
  if (workerConfigured) return;
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
  workerConfigured = true;
}

function base64ToUint8(b64: string): Uint8Array {
  const binary = atob(b64);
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
    // Convert PDF bottom-left origin to top-left origin matching poppler bbox coordinates
    return {
      xMin: tx,
      yMin: Math.max(0, pageHeightPt - ty - h),
    };
  }
  return null;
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

    let sheetScale = params.mode === 'ser' ? 1.0 : 0.8999;
    let anchorXPt = params.mode === 'ser' ? 63.6 : 50.4;
    let anchorYPt = params.mode === 'ser' ? 708.5 : 337.5;

    try {
      const textContent = await page.getTextContent();
      const items = textContent.items || [];
      if (params.mode === 'ser') {
        const prepared = findTextAnchor(items, pageHeightPt, 'Prepared');
        if (prepared) {
          anchorXPt = prepared.xMin - 1.0 * sheetScale;
          anchorYPt = prepared.yMin - 0.3 * sheetScale;
        }
      } else {
        const authentic = findTextAnchor(items, pageHeightPt, 'authentic');
        if (authentic) {
          anchorXPt = authentic.xMin - 0.91;
        }
        const hernane = findTextAnchor(items, pageHeightPt, 'HERNANE');
        if (hernane) {
          anchorYPt = hernane.yMin - 32.23 * sheetScale;
        }
      }
    } catch {
      // Keep default calibrated anchors if text extraction is unavailable
    }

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
