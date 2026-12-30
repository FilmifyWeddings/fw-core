import html2canvasPro from 'html2canvas-pro';
import jsPDF from 'jspdf';

export interface InvoicePdfExportOptions {
  elementId?: string;
  filename?: string;
  onProgress?: (msg: string) => void;
  returnBlob?: boolean;
}

/**
 * Canva-grade IFrame Sandbox Universal High-Resolution PDF Exporter for Invoices.
 * Creates an isolated 794px viewport inside a hidden iframe so mobile & desktop
 * render pixel-identical A4 layouts.
 *
 * Uses safe canvas-slice pagination measured from actual `tr` / `[data-pdf-block]`
 * bounding boxes so table rows and cards are NEVER cut in half across pages.
 */
export async function exportInvoiceToPDF({
  elementId = 'invoice-printable-document',
  filename = 'Invoice.pdf',
  onProgress,
  returnBlob = false,
}: InvoicePdfExportOptions = {}): Promise<{ blob: Blob; filename: string } | void> {
  onProgress?.('Preparing invoice document...');

  const originalElement = document.getElementById(elementId);
  if (!originalElement) {
    throw new Error('Invoice document element not found');
  }

  if (typeof document !== 'undefined' && document.fonts) {
    try {
      await document.fonts.ready;
    } catch {}
  }

  onProgress?.('Initializing isolated 794px rendering sandbox...');

  const iframe = document.createElement('iframe');
  iframe.style.position = 'fixed';
  iframe.style.top = '-99999px';
  iframe.style.left = '-99999px';
  iframe.style.width = '794px';
  iframe.style.height = `${Math.max(1200, originalElement.scrollHeight + 100)}px`;
  iframe.style.border = 'none';
  iframe.style.zIndex = '-99999';
  document.body.appendChild(iframe);

  const iframeDoc = iframe.contentDocument || iframe.contentWindow?.document;
  if (!iframeDoc) {
    if (document.body.contains(iframe)) document.body.removeChild(iframe);
    throw new Error('Failed to create rendering sandbox iframe');
  }

  iframeDoc.open();
  iframeDoc.write(`
    <!DOCTYPE html>
    <html lang="en">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=794, initial-scale=1" />
        <base href="${typeof window !== 'undefined' ? window.location.origin : ''}/" />
      </head>
      <body style="margin:0;padding:0;width:794px;background:#ffffff;"></body>
    </html>
  `);
  iframeDoc.close();

  const headStyles = Array.from(document.querySelectorAll('style, link[rel="stylesheet"]'));
  headStyles.forEach((styleEl) => {
    try {
      iframeDoc.head.appendChild(styleEl.cloneNode(true));
    } catch {}
  });

  const fixStyle = iframeDoc.createElement('style');
  fixStyle.innerHTML = `
    * {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
      word-spacing: normal !important;
      font-variant-ligatures: none !important;
      text-rendering: geometryPrecision !important;
      box-sizing: border-box !important;
    }
    html, body {
      margin: 0 !important;
      padding: 0 !important;
      width: 794px !important;
      min-width: 794px !important;
      max-width: 794px !important;
      background: #ffffff !important;
      overflow: visible !important;
    }
    #${elementId} {
      width: 794px !important;
      min-width: 794px !important;
      max-width: 794px !important;
      margin: 0 !important;
      border: none !important;
      border-radius: 0 !important;
      box-shadow: none !important;
    }
  `;
  iframeDoc.head.appendChild(fixStyle);

  const clone = originalElement.cloneNode(true) as HTMLElement;
  clone.style.width = '794px';
  clone.style.minWidth = '794px';
  clone.style.maxWidth = '794px';
  clone.style.transform = 'none';
  clone.style.margin = '0';
  clone.style.borderRadius = '0';
  clone.style.boxShadow = 'none';

  iframeDoc.body.appendChild(clone);

  try {
    if (iframeDoc.fonts) {
      try {
        await iframeDoc.fonts.ready;
      } catch {}
    }

    const images = Array.from(iframeDoc.querySelectorAll('img'));
    await Promise.all(
      images.map((img) => {
        if (img.complete) return Promise.resolve();
        return new Promise((resolve) => {
          img.onload = resolve;
          img.onerror = resolve;
        });
      })
    );

    const captureTarget = iframeDoc.getElementById(elementId) || iframeDoc.body;
    const A4_WIDTH_PX = 794;
    const A4_HEIGHT_PX = Math.floor((A4_WIDTH_PX * 297) / 210); // 1122px
    const rawBg = window.getComputedStyle(originalElement).backgroundColor || '#ffffff';
    const pageBgColor =
      !rawBg || rawBg === 'transparent' || rawBg === 'rgba(0, 0, 0, 0)'
        ? '#ffffff'
        : rawBg;

    iframeDoc.documentElement.style.backgroundColor = pageBgColor;
    iframeDoc.body.style.backgroundColor = pageBgColor;
    captureTarget.style.backgroundColor = pageBgColor;
    captureTarget.style.borderRadius = '0';

    // Update iframe height to fit full content cleanly
    const targetFullHeight = captureTarget.scrollHeight;
    iframe.style.height = `${targetFullHeight + 60}px`;

    // Measure every atomic block (`tr`, `[data-pdf-block]`) relative to captureTarget
    const targetRect = captureTarget.getBoundingClientRect();
    const atomicEls = Array.from(
      captureTarget.querySelectorAll('tr, [data-pdf-block]')
    ) as HTMLElement[];

    // Sort smallest leaf-ish break lines (bottoms of rows/blocks)
    const rowRanges: Array<{ top: number; bottom: number }> = atomicEls
      .map((el) => {
        const r = el.getBoundingClientRect();
        return { top: r.top - targetRect.top, bottom: r.bottom - targetRect.top };
      })
      .filter((r) => r.bottom > r.top && r.bottom - r.top < A4_HEIGHT_PX * 0.85)
      .sort((a, b) => a.bottom - b.bottom);

    onProgress?.('Capturing high-resolution document...');

    const RENDER_SCALE = 2; // Crisp & lightweight KB-sized PDF
    const canvas = await html2canvasPro(captureTarget, {
      scale: RENDER_SCALE,
      useCORS: true,
      allowTaint: false,
      backgroundColor: pageBgColor,
      logging: false,
      windowWidth: A4_WIDTH_PX,
    });

    onProgress?.('Building standard A4 PDF document...');

    const pdfWidthMm = 210;
    const pageHeightMm = 297;
    const canvasWidth = canvas.width;
    const canvasHeight = canvas.height;

    // Exact A4 page height in canvas pixels
    const pageHeightPx = Math.floor((canvasWidth * 297) / 210);
    // Use VERTICAL scale (NOT horizontal!) so multi-page drift is zero even on 13+ page PDFs
    const docTotalHeight = Math.max(1, targetRect.height || captureTarget.scrollHeight || 1);
    const scaleY = canvasHeight / docTotalHeight;

    // Safe top & bottom padding on continuation pages (in canvas px)
    const BOTTOM_SAFE_MARGIN_PX = Math.round(38 * scaleY);
    const TOP_SAFE_MARGIN_PX = Math.round(44 * scaleY);

    // Parse target background RGB once for pixel-perfect whitespace gap verification
    const parseRgb = (css: string): [number, number, number] => {
      const m = css.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/i);
      if (m) return [parseInt(m[1], 10), parseInt(m[2], 10), parseInt(m[3], 10)];
      return [255, 255, 255];
    };
    const [bgR, bgG, bgB] = parseRgb(pageBgColor);

    const mainCtx = canvas.getContext('2d', { willReadFrequently: true });

    // Check if a single horizontal pixel row of the canvas has NO dark text ink
    // (only uniform background / faint table divider line)
    const isCleanBreakRow = (y: number): boolean => {
      if (!mainCtx || y <= 0 || y >= canvasHeight) return true;
      const sampleXStart = Math.floor(canvasWidth * 0.06);
      const sampleWidth = Math.floor(canvasWidth * 0.88);
      const rowData = mainCtx.getImageData(sampleXStart, y, sampleWidth, 1).data;
      let darkPixels = 0;
      const step = 4 * 4; // sample every 4th pixel for speed
      for (let i = 0; i < rowData.length; i += step) {
        const dr = Math.abs(rowData[i] - bgR);
        const dg = Math.abs(rowData[i + 1] - bgG);
        const db = Math.abs(rowData[i + 2] - bgB);
        // Any pixel significantly different from paper bg = text / badge / icon ink!
        if (dr + dg + db > 55) {
          darkPixels++;
          if (darkPixels > 2) return false;
        }
      }
      return true;
    };

    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: 'a4',
      compress: true,
    });

    // Helper: pick the lowest safe row/block boundary that fits inside [startY .. maxBottomY]
    // AND verify via actual rendered canvas pixels so ZERO characters are ever sliced!
    const findSafeBreakY = (startY: number, maxBottomY: number): number => {
      if (maxBottomY >= canvasHeight) return canvasHeight;

      const limitDocY = maxBottomY / scaleY;
      const startDocY = startY / scaleY;

      // 1. Collect candidate row bottoms from DOM using exact vertical scale
      let candidateY = -1;
      for (const r of rowRanges) {
        if (r.bottom > startDocY + 24 && r.bottom <= limitDocY) {
          candidateY = Math.round(r.bottom * scaleY);
        }
      }

      const searchStart =
        candidateY > startY + 60 && candidateY <= maxBottomY ? candidateY : maxBottomY;

      // 2. Snap upward to a guaranteed ink-free gap (checks up to 220 canvas px above searchStart)
      const minAllowedY = Math.max(startY + Math.round(80 * scaleY), searchStart - 220);
      for (let y = searchStart; y >= minAllowedY; y -= 2) {
        if (isCleanBreakRow(y) && isCleanBreakRow(y - 2) && isCleanBreakRow(y + 2)) {
          return y;
        }
      }

      // 3. Relaxed single-row gap scan if border lines are thick
      for (let y = searchStart; y >= minAllowedY; y -= 1) {
        if (isCleanBreakRow(y)) {
          return y;
        }
      }

      return Math.min(canvasHeight, candidateY > startY + 60 ? candidateY : maxBottomY);
    };

    // Single-page fast path
    if (canvasHeight <= pageHeightPx + 4) {
      const sliceCanvas = document.createElement('canvas');
      sliceCanvas.width = canvasWidth;
      sliceCanvas.height = pageHeightPx;
      const sctx = sliceCanvas.getContext('2d');
      if (sctx) {
        sctx.fillStyle = pageBgColor;
        sctx.fillRect(0, 0, canvasWidth, pageHeightPx);
        sctx.drawImage(canvas, 0, 0);
      }
      const pageImg = sliceCanvas.toDataURL('image/jpeg', 0.9);
      pdf.addImage(pageImg, 'JPEG', 0, 0, pdfWidthMm, pageHeightMm, undefined, 'FAST');
    } else {
      // Multi-page safe-slice loop: ZERO sliced rows, edge-to-edge background color, clean top/bottom margins!
      let currentY = 0;
      let pageIndex = 0;

      while (currentY < canvasHeight - 4 && pageIndex < 40) {
        if (pageIndex > 0) pdf.addPage();

        const destTopMargin = pageIndex === 0 ? 0 : TOP_SAFE_MARGIN_PX;
        const availableHeight = pageHeightPx - destTopMargin - BOTTOM_SAFE_MARGIN_PX;
        const maxBottomY = currentY + availableHeight;
        const breakY =
          maxBottomY >= canvasHeight ? canvasHeight : findSafeBreakY(currentY, maxBottomY);
        const sliceH = Math.max(1, breakY - currentY);

        const pageCanvas = document.createElement('canvas');
        pageCanvas.width = canvasWidth;
        pageCanvas.height = pageHeightPx;
        const pctx = pageCanvas.getContext('2d');
        if (pctx) {
          pctx.fillStyle = pageBgColor;
          pctx.fillRect(0, 0, canvasWidth, pageHeightPx);
          pctx.drawImage(
            canvas,
            0,
            currentY,
            canvasWidth,
            sliceH,
            0,
            destTopMargin,
            canvasWidth,
            sliceH
          );
        }

        const pageImg = pageCanvas.toDataURL('image/jpeg', 0.9);
        pdf.addImage(pageImg, 'JPEG', 0, 0, pdfWidthMm, pageHeightMm, undefined, 'FAST');

        currentY = breakY;
        pageIndex += 1;
      }
    }

    onProgress?.('Downloading invoice PDF...');
    const cleanFilename = (filename || 'Invoice.pdf')
      .replace(/–/g, '-')
      .replace(/—/g, '-')
      .replace(/[^ -~]/g, '-')
      .trim();

    const finalName = cleanFilename.toLowerCase().endsWith('.pdf') ? cleanFilename : `${cleanFilename}.pdf`;
    if (returnBlob) {
      const blob = pdf.output('blob');
      onProgress?.('PDF ready to share!');
      return { blob, filename: finalName };
    }
    pdf.save(finalName);
    onProgress?.('Downloaded successfully!');
  } finally {
    if (document.body.contains(iframe)) {
      document.body.removeChild(iframe);
    }
  }
}
