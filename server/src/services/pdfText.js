/**
 * Extracts text from a PDF with layout awareness.
 *
 * Previous-year papers are almost always printed in two columns. Naive text
 * extraction reads straight across the page and interleaves the two columns,
 * which shreds every question. So we detect the vertical gutter and read the
 * left column top-to-bottom before the right one.
 */

let pdfjsPromise = null;
function getPdfjs() {
  if (!pdfjsPromise) pdfjsPromise = import('pdfjs-dist/legacy/build/pdf.mjs');
  return pdfjsPromise;
}

const LINE_TOLERANCE = 3.2; // points: items within this y-distance share a baseline

function normaliseItems(items) {
  const out = [];
  for (const it of items) {
    if (!it.str || !it.str.trim()) continue;
    out.push({
      x: it.transform[4],
      y: it.transform[5],
      width: it.width || 0,
      str: it.str,
    });
  }
  return out;
}

/** Group text items that share a baseline into rows, ordered top-to-bottom. */
function itemsToRows(items) {
  const rows = [];
  for (const it of items) {
    let row = rows.find((r) => Math.abs(r.y - it.y) <= LINE_TOLERANCE);
    if (!row) {
      row = { y: it.y, items: [] };
      rows.push(row);
    }
    row.items.push(it);
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x);
  rows.sort((a, b) => b.y - a.y); // PDF origin is bottom-left
  return rows;
}

/** Join a row's items, inserting a space where there is a visible horizontal gap. */
function rowToText(row) {
  let out = '';
  let prevEnd = null;
  for (const it of row.items) {
    if (prevEnd !== null) {
      const gap = it.x - prevEnd;
      if (gap > 1.0 && !/\s$/.test(out) && !/^\s/.test(it.str)) out += ' ';
    }
    out += it.str;
    prevEnd = it.x + it.width;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/**
 * Find the vertical gutter between two columns.
 *
 * Returns the empty band itself rather than a single split point: a column's
 * text often pokes a little way into the gutter, and testing against the whole
 * band keeps that from being mistaken for full-width text.
 *
 * A handful of full-width lines (page headings, section banners) legitimately
 * cross the middle of the page, so a bucket counts as part of the gutter when
 * only a few lines touch it rather than none at all.
 */
function findGutter(rows, pageWidth) {
  if (rows.length < 10) return null;

  const BUCKETS = 200;
  const bucketWidth = pageWidth / BUCKETS;
  const touchedBy = Array.from({ length: BUCKETS }, () => new Set());

  rows.forEach((row, rowIdx) => {
    for (const it of row.items) {
      const from = Math.max(0, Math.floor(it.x / bucketWidth));
      const to = Math.min(BUCKETS - 1, Math.floor((it.x + it.width) / bucketWidth));
      for (let b = from; b <= to; b++) touchedBy[b].add(rowIdx);
    }
  });

  // Tolerate a few crossing rows: headings and banners, not body text.
  const tolerance = Math.max(1, Math.floor(rows.length * 0.12));

  const lo = Math.floor(BUCKETS * 0.36);
  const hi = Math.ceil(BUCKETS * 0.64);

  let best = null;
  let runStart = null;
  for (let b = lo; b <= hi + 1; b++) {
    const isGutter = b <= hi && touchedBy[b].size <= tolerance;
    if (isGutter) {
      if (runStart === null) runStart = b;
    } else if (runStart !== null) {
      const len = b - runStart;
      if (!best || len > best.len) best = { start: runStart, len };
      runStart = null;
    }
  }

  if (!best || best.len < 3) return null;

  const band = {
    start: best.start * bucketWidth,          // left column's right edge
    end: (best.start + best.len) * bucketWidth, // right column's left edge
  };
  band.center = (band.start + band.end) / 2;

  // Require substantial content on both sides, else this is a one-column page.
  let left = 0;
  let right = 0;
  for (const row of rows) {
    for (const it of row.items) {
      if (it.x + it.width / 2 < band.center) left++;
      else right++;
    }
  }
  if (left < 15 || right < 15) return null;

  return band;
}

/**
 * Decide whether a row that straddles the gutter is genuinely full-width text
 * (a page header or a section banner) rather than two columns sharing a
 * baseline.
 *
 * Full-width text runs continuously across the gutter, so any gap it has there
 * is just word spacing. Two columns sharing a baseline are separated by the
 * whole gutter.
 */
function isFullWidthRow(row, band) {
  const minX = Math.min(...row.items.map((i) => i.x));
  const maxX = Math.max(...row.items.map((i) => i.x + (i.width || 0)));
  if (minX > band.start || maxX < band.end) return false; // does not straddle

  // A single text run covering the whole gutter is unambiguous.
  if (row.items.some((it) => it.x <= band.start && it.x + (it.width || 0) >= band.end)) {
    return true;
  }

  const sorted = [...row.items].sort((a, b) => a.x - b.x);
  const gaps = [];
  let widestCrossingGap = 0;
  for (let i = 1; i < sorted.length; i++) {
    const prevEnd = sorted[i - 1].x + (sorted[i - 1].width || 0);
    const gap = sorted[i].x - prevEnd;
    if (gap > 0) gaps.push(gap);
    const crossesGutter = prevEnd < band.end && sorted[i].x > band.start;
    if (crossesGutter && gap > widestCrossingGap) widestCrossingGap = gap;
  }
  if (!gaps.length) return true;

  // Compare the gutter-crossing gap with this row's own word spacing. Running
  // text keeps word-sized gaps across the gutter; two columns are held apart by
  // far more. The detected gutter band can be wider than the true gap between
  // columns, so its width makes a poor yardstick on its own.
  gaps.sort((a, b) => a - b);
  const medianGap = gaps[Math.floor(gaps.length / 2)];
  return widestCrossingGap <= Math.max(6, medianGap * 2.5) && widestCrossingGap <= 14;
}

/**
 * Read a page in column order.
 *
 * Full-width banners divide a page into horizontal bands, and each band
 * carries its own pair of columns. A paper that changes section mid-page is
 * laid out exactly this way, so the bands are read one after another --
 * left column then right column within each -- rather than collecting every
 * banner, then every left-hand row, then every right-hand row.
 */
function rowsToOrderedText(rows, pageWidth) {
  const band = findGutter(rows, pageWidth);
  if (!band) {
    return rows
      .map((row) => ({ text: rowToText(row), items: row.items, y: row.y, col: 'full' }))
      .filter((l) => l.text);
  }

  const lines = [];
  const push = (row, col) => {
    const text = rowToText(row);
    if (text) lines.push({ text, items: row.items, y: row.y, col });
  };

  let segment = [];
  const flushSegment = () => {
    if (!segment.length) return;
    const leftItems = [];
    const rightItems = [];
    for (const row of segment) {
      for (const it of row.items) {
        if (it.x + (it.width || 0) / 2 < band.center) leftItems.push(it);
        else rightItems.push(it);
      }
    }
    for (const row of itemsToRows(leftItems)) push(row, 'left');
    for (const row of itemsToRows(rightItems)) push(row, 'right');
    segment = [];
  };

  for (const row of rows) {
    if (isFullWidthRow(row, band)) {
      flushSegment();      // everything above this banner, in column order
      push(row, 'full');   // then the banner that introduces what follows
    } else {
      segment.push(row);
    }
  }
  flushSegment();

  return lines;
}

/**
 * @param {Buffer} buffer
 * @returns {Promise<{pages: Page[], numPages: number}>} where each Page has
 *   `lines`, an array of `{ text, items, y, col }` in reading order.
 */
export async function extractPdfText(buffer) {
  const pdfjs = await getPdfjs();

  const doc = await pdfjs.getDocument({
    data: new Uint8Array(buffer),
    useSystemFonts: true,
    isEvalSupported: false,
    disableFontFace: true,
  }).promise;

  const numPages = doc.numPages;
  const pages = [];

  for (let p = 1; p <= numPages; p++) {
    const page = await doc.getPage(p);
    const viewport = page.getViewport({ scale: 1 });
    const content = await page.getTextContent();
    const items = normaliseItems(content.items);
    const rows = itemsToRows(items);
    const twoColumn = findGutter(rows, viewport.width) !== null;
    const lines = rowsToOrderedText(rows, viewport.width);
    pages.push({
      pageNum: p,
      lines,
      charCount: lines.reduce((n, l) => n + l.text.length, 0),
      twoColumn,
    });
    page.cleanup();
  }

  await doc.destroy();
  return { pages, numPages };
}
