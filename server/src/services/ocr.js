/**
 * OCR fallback for scanned PDFs.
 *
 * Pages that carry no selectable text are rendered to a bitmap and read with
 * Tesseract. This is far slower than text extraction, so it only runs on the
 * pages that need it.
 */

let canvasMod = null;
let tesseractMod = null;

async function loadCanvas() {
  if (canvasMod === null) {
    try {
      canvasMod = await import('@napi-rs/canvas');
    } catch {
      canvasMod = false;
    }
  }
  return canvasMod;
}

async function loadTesseract() {
  if (tesseractMod === null) {
    try {
      tesseractMod = await import('tesseract.js');
    } catch {
      tesseractMod = false;
    }
  }
  return tesseractMod;
}

export async function isOcrAvailable() {
  return Boolean((await loadCanvas()) && (await loadTesseract()));
}

/**
 * Render one PDF page to a PNG buffer.
 * @param {import('pdfjs-dist').PDFPageProxy} page
 * @param {number} scale - 2 keeps small print legible to Tesseract.
 */
async function renderPageToPng(page, scale = 2) {
  const canvas = await loadCanvas();
  if (!canvas) throw new Error('@napi-rs/canvas is not installed');

  const viewport = page.getViewport({ scale });
  const surface = canvas.createCanvas(Math.ceil(viewport.width), Math.ceil(viewport.height));
  const ctx = surface.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, surface.width, surface.height);

  await page.render({ canvasContext: ctx, viewport }).promise;
  return surface.encode('png');
}

/**
 * OCR the given pages of a PDF.
 *
 * @param {Buffer} buffer - the PDF
 * @param {number[]} pageNumbers - 1-based pages to read
 * @param {string} langs - Tesseract language packs, e.g. 'eng' or 'eng+hin'
 * @returns {Promise<Map<number, string[]>>} page number -> lines of text
 */
export async function ocrPages(buffer, pageNumbers, langs = 'eng') {
  const results = new Map();
  if (!pageNumbers.length) return results;

  const canvas = await loadCanvas();
  const tesseract = await loadTesseract();
  if (!canvas || !tesseract) {
    throw new Error(
      'OCR needs the optional packages tesseract.js and @napi-rs/canvas. Run: npm install tesseract.js @napi-rs/canvas'
    );
  }

  const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true,
  }).promise;

  const worker = await tesseract.createWorker(langs);
  try {
    for (const pageNum of pageNumbers) {
      const page = await doc.getPage(pageNum);
      const png = await renderPageToPng(page);
      page.cleanup();

      const { data } = await worker.recognize(png);
      const lines = String(data.text || '')
        .split('\n')
        .map((l) => l.replace(/\s+/g, ' ').trim())
        .filter(Boolean);
      results.set(pageNum, lines);
    }
  } finally {
    await worker.terminate();
    await doc.destroy();
  }

  return results;
}
