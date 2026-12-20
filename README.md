# Mock Test Studio

Upload a question paper as a PDF and sit it as a timed mock test — section tabs, a question
palette, mark-for-review, auto-submit — then get a full breakdown of where your marks went.

Built for self-prep on exams like SSC CGL, but nothing in it is specific to one exam: it reads
whatever paper you give it, and you choose the clock and the marking scheme yourself.

---

## What it does

**Reads any question PDF.** One set or a bundle of several — a PDF holding seven shift papers
becomes seven separate mock tests. It handles the two-column layout these papers are printed in,
section banners that split a page mid-way, options laid out in a 2x2 grid, and answer keys printed
either inline (`Ans: C`) or as a table at the end. Pages with no selectable text are read with OCR.

**You set the rules before each attempt.** Total time or a separate clock per section, marks per
correct answer, negative marking, whether you can go back, whether to shuffle. The same paper can be
re-sat under a tighter limit.

**The exam screen behaves like the real one.** Save & Next, Clear Response, Mark for Review & Next,
a colour-coded palette, a clock that turns amber then red, auto-submit at zero, and a submit summary
before you confirm. Progress saves every 15 seconds, so a refresh will not cost you the attempt.

**The analysis is the point.** Per section and overall: score, accuracy, attempt rate, marks lost to
negative marking, time per question. Then the parts that actually change your next score:

- **Speed against accuracy** — every attempted question sorted into fast/slow against right/wrong.
  Slow-and-wrong is where your marks and your minutes both go.
- **Kinds of mistake** — careless errors, likely guesses, concept gaps, answers you changed to a
  wrong one, and questions you got right but overthought.
- **Where the time went** — minutes spent on wrong answers and on blanks, i.e. time that earned
  nothing.
- **What-if** — what the same paper would have scored had you skipped everything you got wrong.
- **Progress over attempts** — score, accuracy and attempt-rate trends, weakest sections averaged
  across every attempt, and the mistakes that keep repeating.

---

## Setup

You need **Node 18+** (Node 22 is what this was built on) and a **MongoDB** database.

### 1. Database

Create a free cluster at [MongoDB Atlas](https://www.mongodb.com/cloud/atlas), then
**Connect → Drivers** and copy the connection string.

### 2. Server

```bash
cd server
npm install
cp .env.example .env     # on Windows: copy .env.example .env
```

Open `server/.env` and paste your connection string into `MONGODB_URI`. Replace `<password>` with
your database user's password and keep `/mocktest` as the database name.

```bash
npm run dev
```

The API starts on <http://localhost:5000>. If the connection string is wrong it says so and stops
rather than starting half-working.

### 3. Client

In a second terminal:

```bash
cd client
npm install
npm run dev
```

Open <http://localhost:5173>.

---

## Using it

1. **Upload PDF** — drop the paper in. Reading a 700-question bundle takes a few seconds; scanned
   pages take longer because each one goes through OCR.
2. **Review questions** *(optional)* — the reader flags anything it was unsure about: a missing
   answer key, fewer than four options, options that wrapped across lines. Fix what matters and
   leave the rest; flagged questions still appear in the paper. You can also tag a question with a
   topic and a difficulty here, which unlocks the topic and difficulty breakdowns in the result.
3. **Start test** — set your time and marking, then begin.
4. **Sit the paper** — keyboard-free, same shape as the real interface.
5. **Result** — the full analysis, including a row per question you can click to see the correct
   answer and explanation.
6. **My Progress** — how you are moving across every attempt.

---

## Reading scanned PDFs

OCR uses `tesseract.js` and `@napi-rs/canvas`, both installed as optional dependencies. If they are
missing, text-based PDFs still work and scanned pages are skipped with a note.

For a bilingual paper, set the language packs in `server/.env`:

```
OCR_LANGS=eng+hin
```

---

## How the PDF reader works

Worth knowing, because it is where almost all the difficulty in this project lives.

1. **Text with coordinates.** `pdfjs-dist` gives every text run with an x/y position. Keeping the
   coordinates is what makes the rest possible.
2. **Find the gutter.** Text runs are bucketed across the page width to find the empty vertical band
   between the two columns. A few full-width lines are tolerated, since headers cross the middle.
3. **Split the page into bands.** A centred banner such as `GENERAL AWARENESS` divides a page into
   horizontal bands, each with its own pair of columns — papers change section mid-page and are laid
   out exactly this way. Each band is read left column then right column. A row that straddles the
   gutter counts as a banner only when its gap there is no wider than its own word spacing;
   otherwise it is two columns sharing a baseline.
4. **Find the questions.** Every line that could start a question is collected, then validated
   against the running number. Papers number lists *inside* a question ("1. M % N means ..."), which
   look identical to a question start, so anything out of sequence must also be followed by option
   markers before it is accepted.
5. **Parse the options.** When the `(A)`/`(B)` markers fall into two x clusters, the option block is
   a 2x2 grid; it gets split down the middle and each half read as its own stream, so B's text is
   not glued onto A's.
6. **Flag the doubtful.** Anything uncertain becomes a warning on the question rather than a guess,
   and surfaces in the review screen.

On the SSC CGL 2026 bundle used to build this, that reads **698 of 700 questions across 7 papers,
every one with its answer key, in about 4 seconds**. 652 need no correction at all, 19 are
figure-based questions it labels as such, and 27 have options that wrapped awkwardly and are worth a
glance in the review screen.

### Checking it yourself

```bash
cd server
npm run test:e2e -- "../ssc cgl pyq 2026.pdf"
```

That runs the whole stack — upload, parse, start an attempt, answer it, submit, analyse — against a
throwaway in-memory database, so your own data is untouched; the PDF it uploads is deleted again at
the end. It also checks that no answer key is ever sent to the browser while an attempt is running.

---

## Project layout

```
server/
  src/
    services/
      pdfText.js   layout-aware text extraction (columns, bands, banners)
      ocr.js       Tesseract fallback for scanned pages
      parser.js    lines -> papers, sections, questions, answer keys
      ingest.js    the upload pipeline
      result.js    scoring and the whole analysis
    routes/        exams, questions, attempts, analytics
    models/        Exam, Question, Attempt
client/
  src/
    pages/
      Upload.jsx      drop a PDF, see what was read
      Library.jsx     your papers
      Review.jsx      fix what the parser got wrong
      ExamSetup.jsx   set the clock and the marking
      ExamRunner.jsx  the exam environment
      Result.jsx      score and analysis
      Progress.jsx    trends across attempts
```

---

## Notes and limits

- There are no user accounts. Everything in the database is yours; run it locally.
- Questions that depend on a picture — mirror images, figure matching, dice, Venn diagrams — cannot
  be read, because their content is artwork rather than text. These are detected and labelled
  "figure-based" rather than reported as parse errors, and they are listed on their own tab in the
  review screen. Their answer keys are still recorded, so if you can work the question out from the
  original PDF it will be marked correctly.
- Diagrams, matrices and maths typeset as layout rather than characters can lose their shape in the
  stem. The review screen is there to fix the ones that matter.
- Sectional timing counts down only while that section is open. Close the tab mid-section and that
  section's clock pauses; the whole-paper clock keeps running, as in the real exam.
