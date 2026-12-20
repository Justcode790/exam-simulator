/**
 * Turns extracted PDF lines into structured papers, sections and questions.
 *
 * Everything here is rule-based and deliberately conservative: when a rule is
 * unsure it records a warning and lowers the question's confidence instead of
 * guessing, so the review screen can surface it for a human to fix.
 */

/* ------------------------------------------------------------------ *
 * Section detection
 * ------------------------------------------------------------------ */

// Order matters: 'General Intelligence' must be tested before bare 'General'.
const SECTION_PATTERNS = [
  { key: 'reasoning', name: 'General Intelligence & Reasoning', re: /general\s*intelligence|reasoning/i },
  { key: 'quant', name: 'Quantitative Aptitude', re: /quantitative|numerical\s*apt|mathematic/i },
  { key: 'english', name: 'English Language', re: /english/i },
  { key: 'gk', name: 'General Awareness', re: /general\s*awareness|general\s*knowledge|^\s*general\s*$|^\s*awareness\s*$/i },
];

const SECTION_DEFAULTS = {
  reasoning: { durationMin: 15, marksPerQuestion: 2, negativeMark: 0.5 },
  gk: { durationMin: 15, marksPerQuestion: 2, negativeMark: 0.5 },
  quant: { durationMin: 15, marksPerQuestion: 2, negativeMark: 0.5 },
  english: { durationMin: 15, marksPerQuestion: 2, negativeMark: 0.5 },
  general: { durationMin: 60, marksPerQuestion: 2, negativeMark: 0.5 },
};

/**
 * An explicitly written section heading, for files people type themselves:
 *   ## Quantitative Aptitude
 *   [Quantitative Aptitude]
 *   Section: Quantitative Aptitude
 * Any name works, not just the four an SSC paper uses.
 */
const EXPLICIT_SECTION_RE = /^(?:#{1,4}\s+|\[\s*|section\s*[:\-]\s*)([A-Za-z][^\[\]]{2,48}?)\s*\]?$/i;

const slug = (name) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';

/** A short line that names a section, e.g. "QUANTITATIVE APTITUDE". */
function detectSectionHeader(text) {
  const t = text.trim();

  const explicit = t.match(EXPLICIT_SECTION_RE);
  if (explicit) {
    const name = explicit[1].trim();
    // Reuse a standard key when the name is one of the familiar sections, so
    // the usual marking defaults apply.
    const known = SECTION_PATTERNS.find((sp) => sp.re.test(name));
    return known ? { ...known } : { key: slug(name), name };
  }

  if (!t || t.length > 55) return null;
  if (/^\d/.test(t)) return null;
  // Headers are set in capitals in virtually every paper.
  const letters = t.replace(/[^A-Za-z]/g, '');
  if (!letters) return null;
  const upperRatio = (t.match(/[A-Z]/g) || []).length / letters.length;
  if (upperRatio < 0.8) return null;

  for (const s of SECTION_PATTERNS) {
    if (s.re.test(t)) return s;
  }
  return null;
}

/* ------------------------------------------------------------------ *
 * Line classification
 * ------------------------------------------------------------------ */

const Q_START_RE = /^0*(\d{1,3})\s*[.)\]]\s*(.*)$/;
const ANS_RE = /^(?:ans|answer|correct\s*(?:ans|option))\s*[:.\-]?\s*\(?\s*([A-Da-d1-4])\s*\)?/i;
const SOL_RE = /^(?:sol|solution|explanation|exp)\s*[:.\-]/i;
const OPTION_LINE_RE = /^\(?\s*([A-Da-d1-4])\s*[).\]]/;
const PAPER_HEADER_RE = /held\s*on|shift\s*[-:]?\s*\d|\bset\s*[-:]?\s*\d+\b/i;

const KEY_MAP = { a: 'a', b: 'b', c: 'c', d: 'd', 1: 'a', 2: 'b', 3: 'c', 4: 'd' };
const normaliseKey = (raw) => KEY_MAP[String(raw).toLowerCase()] || null;

/** Strip page numbers, watermarks and other furniture. */
function isNoise(text) {
  const t = text.trim();
  if (!t) return true;
  if (/^\d{1,3}$/.test(t)) return true;                 // bare page number
  if (/^page\s*\d+/i.test(t)) return true;
  if (/^(www\.|https?:\/\/)/i.test(t)) return true;
  if (/^[-_=.•*\s]+$/.test(t)) return true;
  return false;
}

/* ------------------------------------------------------------------ *
 * Option parsing
 * ------------------------------------------------------------------ */

/**
 * Locate option markers inside a run of text items, approximating each
 * marker's x by interpolating within its item.
 */
function findMarkers(items) {
  const markers = [];
  for (const it of items) {
    const re = /\(\s*([A-Da-d1-4])\s*\)/g;
    let m;
    while ((m = re.exec(it.str)) !== null) {
      const frac = it.str.length ? m.index / it.str.length : 0;
      markers.push({
        key: normaliseKey(m[1]),
        x: it.x + (it.width || 0) * frac,
        y: it.y,
      });
    }
  }
  return markers.filter((m) => m.key);
}

/** Order items the way a reader would: top to bottom, then left to right. */
function readingOrder(items) {
  return [...items].sort((a, b) => (Math.abs(a.y - b.y) > 3.2 ? b.y - a.y : a.x - b.x));
}

function itemsToText(items) {
  let out = '';
  let prevEnd = null;
  let prevY = null;
  for (const it of readingOrder(items)) {
    if (prevY !== null && Math.abs(it.y - prevY) > 3.2) {
      out += ' ';
      prevEnd = null;
    }
    if (prevEnd !== null && it.x - prevEnd > 1.0) out += ' ';
    out += it.str;
    prevEnd = it.x + (it.width || 0);
    prevY = it.y;
  }
  return out.replace(/\s+/g, ' ').trim();
}

/** Cut a text run into options at its (A)/(B)/(C)/(D) markers. */
function splitByMarkers(text) {
  const re = /\(\s*([A-Da-d1-4])\s*\)/g;
  const hits = [];
  let m;
  while ((m = re.exec(text)) !== null) {
    const key = normaliseKey(m[1]);
    if (key) hits.push({ key, start: m.index, end: m.index + m[0].length });
  }
  if (!hits.length) return [];

  const out = [];
  for (let i = 0; i < hits.length; i++) {
    const to = i + 1 < hits.length ? hits[i + 1].start : text.length;
    out.push({ key: hits[i].key, text: text.slice(hits[i].end, to).trim() });
  }
  return out;
}

/**
 * Parse options from lines that carry no coordinates.
 *
 * This is the path for plain-text uploads and for OCR output, where each
 * option already sits on its own line. Markers are matched at the start of a
 * line only, so an "(A)" mentioned mid-sentence cannot split an option, and a
 * line without a marker is treated as the previous option wrapping over.
 *
 * A leading "*" marks the correct answer, a common convention in text question
 * banks, and is reported back so it can stand in for a missing "Ans:" line.
 */
function parseOptionLines(lines) {
  const MARKER = /^\s*(\*\s*)?\(?\s*([A-Da-d1-4])\s*[).\]]\s*(.*)$/;
  const out = [];
  let markedAnswer = null;

  for (const line of lines) {
    const text = (typeof line === 'string' ? line : line.text).trim();
    if (!text) continue;

    const m = text.match(MARKER);
    if (m) {
      const key = normaliseKey(m[2]);
      if (key && !out.some((o) => o.key === key)) {
        if (m[1]) markedAnswer = key;
        out.push({ key, text: (m[3] || '').trim() });
        continue;
      }
    }

    // No marker: a wrapped continuation of the option above.
    if (out.length) {
      const last = out[out.length - 1];
      last.text = `${last.text} ${text.replace(/^\*\s*/, '')}`.trim();
    }
  }

  const byKey = new Map(out.map((o) => [o.key, o.text]));
  const options = ['a', 'b', 'c', 'd']
    .filter((k) => byKey.has(k))
    .map((k) => ({ key: k, text: byKey.get(k) }));

  return { options: options.length ? options : out, markedAnswer };
}

/**
 * Parse an option block.
 *
 * Papers usually print options as a 2x2 grid — A and B share a baseline, then
 * C and D. Reading such a block line by line glues B's text onto A's. So when
 * the markers fall into two distinct x clusters we split the block down the
 * middle and read each half as its own stream: the left yields A then C, the
 * right yields B then D.
 */
function parseOptionBlock(lines) {
  const items = lines.flatMap((l) => l.items || []);

  // Plain text and OCR output have no coordinates, so there is no grid to
  // detect: read the lines directly instead.
  if (!items.length) {
    const { options, markedAnswer } = parseOptionLines(lines);
    return { options, layout: options.length ? 'lines' : 'none', markedAnswer };
  }

  const markers = findMarkers(items);
  if (markers.length < 2) {
    return { options: splitByMarkers(itemsToText(items)), layout: 'linear' };
  }

  const xs = markers.map((m) => m.x);
  const minX = Math.min(...xs);
  const maxX = Math.max(...xs);
  const blockWidth = Math.max(...items.map((i) => i.x + (i.width || 0))) - Math.min(...items.map((i) => i.x));

  // Two clusters of marker x => side-by-side grid.
  const isGrid = blockWidth > 0 && maxX - minX > blockWidth * 0.25;
  if (!isGrid) {
    return { options: splitByMarkers(itemsToText(items)), layout: 'stacked' };
  }

  const boundary = (minX + maxX) / 2;
  const left = items.filter((it) => it.x + (it.width || 0) / 2 < boundary);
  const right = items.filter((it) => it.x + (it.width || 0) / 2 >= boundary);

  const merged = [...splitByMarkers(itemsToText(left)), ...splitByMarkers(itemsToText(right))];

  // Keep the first occurrence of each key, in a,b,c,d order.
  const byKey = new Map();
  for (const o of merged) if (!byKey.has(o.key)) byKey.set(o.key, o.text);
  const options = ['a', 'b', 'c', 'd']
    .filter((k) => byKey.has(k))
    .map((k) => ({ key: k, text: byKey.get(k) }));

  return { options, layout: 'grid' };
}

/* ------------------------------------------------------------------ *
 * Answer keys printed as a separate table
 * ------------------------------------------------------------------ */

/** A line that is nothing but the words introducing an answer key. */
const KEY_BLOCK_HEADER_RE =
  /^(?:answers?|answer\s*keys?|keys?|solutions?)\s*(?:\([^)]*\))?\s*[:.\-]?\s*$/i;

/** A line that is one "number -> option" pair and nothing else, e.g. "76. A". */
const PURE_KEY_LINE_RE = /^\s*(\d{1,3})\s*[-.):\]]\s*\(?\s*([A-Da-d1-4])\s*\)?\s*$/;

const KEY_PAIR_RE = /\b(\d{1,3})\s*[-.:)]\s*\(?\s*([A-Da-d1-4])\s*\)?(?![\w])/g;

/**
 * Is this line a run of "number - option" pairs rather than prose?
 *
 * Judged by how much of the line the pairs account for, not by how many there
 * are: a key can be as short as "7-B 8-B", while a sentence mentioning
 * "1947-B" should never be mistaken for one.
 */
function looksLikeAnswerKeyLine(text) {
  const t = text.trim();

  // A line of options is never a key, however much it resembles one:
  // sentence-ordering questions have options such as "(A) 2-1-4-3-5".
  // Only a letter marker rules a line out, since a key is itself commonly
  // written "1. (a) 2. (c)".
  if (/^\(?\s*[A-Da-d]\s*[).\]]/.test(t)) return null;

  const pairs = [...t.matchAll(KEY_PAIR_RE)];
  if (!pairs.length) return null;

  // A key lists its questions in ascending order; a sequence of steps does not.
  const numbers = pairs.map((m) => parseInt(m[1], 10));
  const ascending = numbers.every((n, i) => i === 0 || n > numbers[i - 1]);
  if (!ascending) return null;

  const matchedChars = pairs.reduce((n, m) => n + m[0].replace(/\s/g, '').length, 0);
  const lineChars = t.replace(/\s/g, '').length;
  const coverage = lineChars ? matchedChars / lineChars : 0;

  // Two pairs are enough when they account for nearly the whole line, but a
  // single pair never is: "3.14)" would otherwise read as question 3, answer 1.
  if (pairs.length >= 3 || (pairs.length >= 2 && coverage >= 0.6)) return pairs;
  return null;
}

/**
 * Find answer keys written one per line:
 *
 *   ANSWER KEY
 *   01. D
 *   02. B
 *
 * A single such line is indistinguishable from a question whose text is
 * missing, so only a run of them counts. The lines are reported back so the
 * question walker can skip them instead of reading them as more options.
 *
 * @returns {{map: Map<number,string>, skip: Set<number>}}
 */
function extractPerLineKeys(lines) {
  const map = new Map();
  const skip = new Set();
  const MIN_RUN = 5;

  let run = [];
  const flush = () => {
    if (run.length >= MIN_RUN) {
      for (const entry of run) {
        if (!map.has(entry.number)) map.set(entry.number, entry.key);
        skip.add(entry.index);
      }
    }
    run = [];
  };

  lines.forEach((line, index) => {
    const text = line.text.trim();

    const m = text.match(PURE_KEY_LINE_RE);
    if (m) {
      const key = normaliseKey(m[2]);
      const number = parseInt(m[1], 10);
      if (key && number >= 1 && number <= 500) {
        run.push({ index, number, key });
        return;
      }
    }

    // A heading sitting inside the block should not break the run.
    if (KEY_BLOCK_HEADER_RE.test(text)) return;
    flush();
  });
  flush();

  return { map, skip };
}

/**
 * Some papers list answers only in a block at the end, as "1-(a) 2-(c) 3-(b)".
 * Returns a Map of question number -> option key.
 */
export function extractAnswerKeyMap(lines) {
  const map = new Map();

  for (const line of lines) {
    const text = typeof line === 'string' ? line : line.text;
    const pairs = looksLikeAnswerKeyLine(text);
    if (!pairs) continue;
    for (const p of pairs) {
      const n = parseInt(p[1], 10);
      const key = normaliseKey(p[2]);
      if (n >= 1 && n <= 500 && key && !map.has(n)) map.set(n, key);
    }
  }
  return map;
}

/* ------------------------------------------------------------------ *
 * Main parse
 * ------------------------------------------------------------------ */

/**
 * Non-verbal reasoning questions - mirror images, figure matching, dice, Venn
 * diagrams - carry their content as artwork, which never reaches the text
 * layer. They come through with a blank stem, blank options, or both, so they
 * are labelled as picture questions rather than reported as a failure to read
 * the PDF. There is no way to tell one of these apart from a genuine parse
 * failure with certainty, so the wording says "probably".
 */
function describePicture(rawText, stem, options) {
  const optionsBlank = options.length === 0 || options.every((o) => !o.text);
  const stemBlank = !stem;
  const figureWords =
    /DIAGRAM_OR_GEOMETRIC|\bfigures?\b|\bimages?\b|mirror|water\s*image|\bdice\b|paper\s*fold|embed/i.test(
      `${rawText} ${stem}`
    );

  if (stemBlank && optionsBlank) {
    return { pictureBased: true, note: 'Probably a picture-based question: neither the question nor its options are in the PDF text.' };
  }
  if (optionsBlank && (figureWords || options.length)) {
    return { pictureBased: true, note: 'Probably a picture-based question: the options are figures, so they came out blank.' };
  }
  if (stemBlank) {
    return { pictureBased: true, note: 'Probably a picture-based question: the question itself is a figure, so only its options came through.' };
  }
  return { pictureBased: false, note: null };
}

function finaliseQuestion(raw, source = 'pdf') {
  const stem = raw.stemLines.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim();
  const { options, layout, markedAnswer } = parseOptionBlock(raw.optionLines);
  const answer = raw.answer || markedAnswer || null;
  const solution = raw.solutionLines.map((l) => l.text).join(' ').replace(/\s+/g, ' ').trim();

  const rawText = [...raw.stemLines, ...raw.optionLines].map((l) => l.text).join('\n');

  // Only a PDF can hide its content in artwork. In a text file a blank stem or
  // blank options is simply a malformed entry, so say that instead.
  const { pictureBased, note } =
    source === 'pdf' ? describePicture(rawText, stem, options) : { pictureBased: false, note: null };

  const warnings = [];
  if (pictureBased) {
    warnings.push(note);
  } else {
    if (!stem) warnings.push('Question text is empty');
    else if (stem.length < 10) warnings.push('Question text looks truncated');
    if (options.length !== 4) warnings.push(`Found ${options.length} options instead of 4`);
    if (options.some((o) => !o.text)) warnings.push('One or more options are empty');
  }
  if (!answer) warnings.push('No answer key found for this question');
  if (answer && options.length && !options.some((o) => o.key === answer)) {
    warnings.push(`Answer "${answer.toUpperCase()}" does not match any option`);
  }

  return {
    number: raw.number,
    stem,
    options,
    correctOption: answer,
    solution,
    warnings,
    confidence: Math.max(0.1, 1 - warnings.length * 0.25),
    optionLayout: layout,
    pictureBased,
    rawText,
    startIndex: raw.startIndex,
  };
}

/**
 * Collect every line that could begin a question, then note whether each is
 * followed by option markers before the next candidate.
 *
 * Papers routinely number lists inside a question ("1. M % N means ..."), and
 * those look identical to a question start on their own. Requiring options to
 * follow is what separates a real question from a numbered clause, and it is
 * the gate every out-of-sequence acceptance has to pass.
 */
function findCandidates(lines) {
  const candidates = [];
  lines.forEach((line, index) => {
    const m = line.text.trim().match(Q_START_RE);
    if (!m) return;
    candidates.push({ index, number: parseInt(m[1], 10), rest: m[2] || '' });
  });

  const countEvidence = (from, to) => {
    let markers = 0;
    let hasAnswer = false;
    for (let j = from; j < to; j++) {
      const text = lines[j].text.trim();
      if (ANS_RE.test(text)) hasAnswer = true;
      const found = text.match(/\(\s*[A-Da-d1-4]\s*\)|^\s*\*?\s*[A-Da-d1-4]\s*[).\]]\s+\S/g);
      if (found) markers += found.length;
    }
    return markers >= 2 || hasAnswer;
  };

  const MAX_LOOKAHEAD = 60;

  candidates.forEach((cand, i) => {
    const nextIndex = i + 1 < candidates.length ? candidates[i + 1].index : lines.length;

    // Tight: only as far as the very next candidate. Used for risky,
    // out-of-sequence starts, where a false positive is costly.
    cand.looksComplete = countEvidence(cand.index, nextIndex);

    // Extended: as far as the next candidate that continues the numbering.
    // A question often contains a numbered list of its own, which would
    // otherwise cut the window short and hide the question's real options.
    let boundary = null;
    for (let k = i + 1; k < candidates.length; k++) {
      if (candidates[k].number === cand.number + 1) {
        boundary = candidates[k].index;
        break;
      }
      if (candidates[k].number > cand.number && boundary === null) boundary = candidates[k].index;
    }
    if (boundary === null) boundary = lines.length;
    boundary = Math.min(boundary, cand.index + MAX_LOOKAHEAD);

    cand.looksCompleteInSequence = countEvidence(cand.index, Math.max(boundary, nextIndex));
  });

  return candidates;
}

/**
 * @param {Array} pages - output of extractPdfText, or of readTextPaper
 * @param {object} [opts]
 * @param {'pdf'|'text'} [opts.source] - shapes the wording of warnings
 * @returns {{papers: Array, notes: string[]}}
 */
export function parseDocument(pages, { source = 'pdf' } = {}) {
  const notes = [];

  // Flatten to one ordered stream, remembering which page each line came from.
  const lines = [];
  for (const page of pages) {
    for (const l of page.lines) lines.push({ ...l, pageNum: page.pageNum });
  }

  const answerKeyMap = extractAnswerKeyMap(lines);
  const perLine = extractPerLineKeys(lines);
  for (const [n, k] of perLine.map) if (!answerKeyMap.has(n)) answerKeyMap.set(n, k);
  const keyLineIndexes = perLine.skip;

  if (answerKeyMap.size) {
    notes.push(`Found a separate answer key covering ${answerKeyMap.size} questions.`);
  }

  const candidates = findCandidates(lines);
  const candidateByIndex = new Map(candidates.map((c) => [c.index, c]));

  // Lines that announce a new paper, e.g. "SSC CGL 2026 (HELD ON: 10 OCT 2026 SHIFT 1)".
  const headers = [];
  lines.forEach((line, index) => {
    const text = line.text.trim();
    if (text.length < 90 && PAPER_HEADER_RE.test(text)) headers.push({ index, text });
  });
  // A PDF holding one set has no such header, or only the one on its title page.
  const useHeaders = headers.length >= 2;


  const sectionMarks = [];
  const papers = [];
  let paper = null;
  let question = null;
  let expected = 1;
  let headerCursor = 0;
  let mode = 'stem';

  const startPaper = (index) => {
    // Name the paper after the most recent header line above its first question.
    let title = null;
    for (let h = headers.length - 1; h >= 0; h--) {
      if (headers[h].index <= index) {
        title = headers[h].text;
        break;
      }
    }
    paper = { title, questions: [], startIndex: index };
    papers.push(paper);
    expected = 1;
  };

  const closeQuestion = () => {
    if (question && paper) paper.questions.push(finaliseQuestion(question, source));
    question = null;
  };

  lines.forEach((line, index) => {
    const text = line.text.trim();
    if (isNoise(text)) return;
    if (keyLineIndexes.has(index)) return; // part of the answer key block

    // An answer key at the foot of the paper ends the last question; without
    // this its lines would be read as more option text.
    if (KEY_BLOCK_HEADER_RE.test(text) || looksLikeAnswerKeyLine(text)) {
      closeQuestion();
      return;
    }

    const section = detectSectionHeader(text);
    if (section) {
      sectionMarks.push({ ...section, index });
      return;
    }

    const cand = candidateByIndex.get(index);
    if (cand) {
      const n = cand.number;

      // A header line we have not passed yet means the next question opens a
      // new paper, whatever its number.
      let headerPending = false;
      while (useHeaders && headerCursor < headers.length && headers[headerCursor].index <= index) {
        headerCursor++;
        headerPending = true;
      }
      const startsNewPaper = headerPending && paper !== null && paper.questions.length > 0;

      let accept = false;
      let rollover = false;

      // Options (or an answer) must follow, whatever the number says. Papers
      // and transcriptions carry numbered prose of their own - an
      // "Instructions:" list, or a numbered clause inside a question - and
      // those read as question 1, 2, 3 without this check.
      if (!cand.looksComplete && !cand.looksCompleteInSequence) {
        // fall through to body text
      } else if (startsNewPaper && cand.looksComplete) {
        accept = true;
        rollover = true;
      } else if (n === expected) {
        accept = cand.looksCompleteInSequence;
      } else if (!useHeaders && n === 1 && expected > 40 && cand.looksComplete) {
        // No headers to go by: a reset back to 1 marks the next set.
        accept = true;
        rollover = true;
      } else if (n > expected && n <= expected + 5 && paper && paper.questions.length && cand.looksComplete) {
        accept = true;
        notes.push(`Questions ${expected}-${n - 1} could not be read and were skipped.`);
      }

      if (accept) {
        closeQuestion();
        if (!paper || rollover) startPaper(index);
        question = {
          number: n,
          stemLines: cand.rest ? [{ text: cand.rest, items: line.items }] : [],
          optionLines: [],
          solutionLines: [],
          answer: null,
          startIndex: index,
        };
        mode = 'stem';
        expected = n + 1;
        return;
      }
      // Otherwise fall through: this is body text, not a question start.
    }

    if (!question) return;

    const am = text.match(ANS_RE);
    if (am) {
      question.answer = normaliseKey(am[1]);
      mode = 'solution';
      return;
    }

    if (SOL_RE.test(text)) {
      mode = 'solution';
      question.solutionLines.push({ text: text.replace(SOL_RE, '').trim(), items: line.items });
      return;
    }

    if (mode === 'solution') {
      question.solutionLines.push(line);
      return;
    }

    if (OPTION_LINE_RE.test(text)) {
      mode = 'options';
      question.optionLines.push(line);
      return;
    }

    if (mode === 'options') question.optionLines.push(line);
    else question.stemLines.push(line);
  });

  closeQuestion();

  // Fill in answers from a separate key block where no inline answer was found.
  for (const p of papers) {
    for (const q of p.questions) {
      if (!q.correctOption && answerKeyMap.has(q.number)) {
        q.correctOption = answerKeyMap.get(q.number);
        q.warnings = q.warnings.filter((w) => w !== 'No answer key found for this question');
        q.confidence = Math.max(0.1, 1 - q.warnings.length * 0.25);
      }
    }
  }

  const kept = papers.filter((p) => p.questions.length);
  assignSections(kept, sectionMarks);
  if (kept.length > 1) notes.unshift(`Found ${kept.length} separate papers in this file.`);

  return { papers: kept, notes: [...new Set(notes)] };
}

/**
 * Attach section banners to papers and map every question to a section.
 *
 * A banner is owned by the first question that follows it, which keeps a
 * banner printed just above a paper's opening question with the right paper.
 */
function assignSections(papers, sectionMarks) {
  const singleSection = (paper) => {
    for (const q of paper.questions) q.sectionKey = 'general';
    paper.sections = [
      { key: 'general', name: 'All Questions', order: 0, ...SECTION_DEFAULTS.general },
    ];
  };

  // question startIndex -> paper, so a banner can find who it belongs to.
  const ordered = papers
    .flatMap((p) => p.questions.map((q) => ({ q, paper: p })))
    .sort((a, b) => a.q.startIndex - b.q.startIndex);

  const boundsByPaper = new Map(papers.map((p) => [p, []]));
  for (const mark of sectionMarks) {
    const next = ordered.find((o) => o.q.startIndex > mark.index);
    if (!next) continue;
    const bounds = boundsByPaper.get(next.paper);
    if (!bounds) continue;

    const last = bounds[bounds.length - 1];
    // A banner split across two lines, or two banners naming the same section.
    if (last && (last.key === mark.key || last.from === next.q.number)) {
      last.key = mark.key;
      last.name = mark.name;
      last.from = Math.min(last.from, next.q.number);
      continue;
    }
    bounds.push({ key: mark.key, name: mark.name, from: next.q.number });
  }

  for (const paper of papers) {
    const bounds = (boundsByPaper.get(paper) || []).sort((a, b) => a.from - b.from);
    if (!bounds.length) {
      singleSection(paper);
      continue;
    }

    for (const q of paper.questions) {
      let key = null;
      for (const b of bounds) if (q.number >= b.from) key = b.key;
      // Questions printed before the first banner form their own opening block.
      q.sectionKey = key || 'unsorted';
    }

    const sections = [];
    if (paper.questions.some((q) => q.sectionKey === 'unsorted')) {
      sections.push({ key: 'unsorted', name: 'Section 1', order: 0, ...SECTION_DEFAULTS.general });
    }
    bounds.forEach((b) => {
      if (sections.some((s) => s.key === b.key)) return;
      sections.push({
        key: b.key,
        name: b.name,
        order: sections.length,
        ...(SECTION_DEFAULTS[b.key] || SECTION_DEFAULTS.general),
      });
    });
    paper.sections = sections;
  }
}
