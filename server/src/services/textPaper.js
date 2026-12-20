/**
 * Reads a question paper written as plain text.
 *
 * The expected shape is the same one these papers are printed in, so a file
 * copied out of a PDF usually works unchanged:
 *
 *   ## General Awareness            <- optional section heading
 *   1. Which river is the longest?
 *   (A) Ganga
 *   (B) Godavari
 *   (C) Narmada
 *   (D) Krishna
 *   Ans: A
 *   Sol: The Ganga is the longest river in India.
 *
 * Options may be written "(A)", "A)", "A." or "1)". The answer may be given on
 * an "Ans:"/"Answer:" line, by putting "*" in front of the correct option, or
 * as a key block at the end such as "1-A 2-C 3-B".
 *
 * The output deliberately matches extractPdfText so that the same parser
 * handles both: lines carry no coordinates, which puts the option parser on its
 * line-by-line path.
 */

/** Characters that survive a copy-paste out of a PDF but confuse matching. */
function tidy(line) {
  return line
    .replace(/\u00a0/g, ' ')          // non-breaking space
    .replace(/[\u2018\u2019]/g, "'")  // curly single quotes
    .replace(/[\u201c\u201d]/g, '"')  // curly double quotes
    .replace(/\u2013|\u2014/g, '-')   // en/em dash
    .replace(/\s+$/, '');
}

/**
 * @param {string} content - the file's text
 * @returns {{pages: Array, numPages: number, lineCount: number}}
 */
export function readTextPaper(content) {
  const text = String(content).replace(/^\uFEFF/, ''); // strip a UTF-8 BOM

  const lines = text
    .split(/\r\n|\r|\n/)
    .map(tidy)
    .filter((l) => l.trim().length > 0)
    .map((t) => ({ text: t, items: [], y: 0, col: 'full' }));

  return {
    pages: [
      {
        pageNum: 1,
        lines,
        charCount: lines.reduce((n, l) => n + l.text.length, 0),
        twoColumn: false,
      },
    ],
    numPages: 1,
    lineCount: lines.length,
  };
}
