/**
 * Upload pipeline: PDF bytes in, structured papers out.
 *
 * Text extraction runs first. Any page that comes back with almost no text is
 * treated as a scan and sent through OCR, so a mixed PDF - typed pages plus
 * photographed ones - still comes through whole.
 */
import { extractPdfText } from './pdfText.js';
import { ocrPages, isOcrAvailable } from './ocr.js';
import { parseDocument } from './parser.js';
import { readTextPaper } from './textPaper.js';

const MIN_CHARS_PER_PAGE = 60; // below this a page is assumed to be an image

export async function ingestPdf(buffer, { ocrLangs = 'eng' } = {}) {
  const notes = [];
  const { pages, numPages } = await extractPdfText(buffer);

  const scanned = pages.filter((p) => p.charCount < MIN_CHARS_PER_PAGE).map((p) => p.pageNum);
  let usedOcr = false;

  if (scanned.length) {
    if (await isOcrAvailable()) {
      notes.push(`${scanned.length} page(s) had no selectable text and were read with OCR.`);
      usedOcr = true;
      try {
        const ocrText = await ocrPages(buffer, scanned, ocrLangs);
        for (const page of pages) {
          const lines = ocrText.get(page.pageNum);
          if (!lines) continue;
          // OCR gives no coordinates, so these lines carry no items; the option
          // parser falls back to reading them as a single run.
          page.lines = lines.map((text) => ({ text, items: [], y: 0, col: 'full' }));
          page.charCount = lines.join('').length;
          page.ocr = true;
        }
      } catch (err) {
        usedOcr = false;
        notes.push(`OCR failed: ${err.message}`);
      }
    } else {
      notes.push(
        `${scanned.length} page(s) appear to be scanned images, but OCR is not installed, so they were skipped.`
      );
    }
  }

  const { papers, notes: parseNotes } = parseDocument(pages, { source: 'pdf' });

  return {
    papers,
    report: {
      pages: numPages,
      usedOcr,
      detectedQuestions: papers.reduce((n, p) => n + p.questions.length, 0),
      answersFound: papers.reduce(
        (n, p) => n + p.questions.filter((q) => q.correctOption).length,
        0
      ),
      notes: [...notes, ...parseNotes],
    },
  };
}

/**
 * The same pipeline for a plain-text paper. There is nothing to OCR and no
 * layout to untangle, so this is just read-then-parse.
 */
export async function ingestText(content) {
  const { pages, lineCount } = readTextPaper(content);
  const { papers, notes } = parseDocument(pages, { source: 'text' });

  return {
    papers,
    report: {
      pages: 1,
      lines: lineCount,
      usedOcr: false,
      detectedQuestions: papers.reduce((n, p) => n + p.questions.length, 0),
      answersFound: papers.reduce(
        (n, p) => n + p.questions.filter((q) => q.correctOption).length,
        0
      ),
      notes,
    },
  };
}
