# Mock Test Studio

Upload a question paper — as a PDF or a plain-text file — and sit it as a timed mock test — section tabs, a question
palette, mark-for-review, auto-submit — then get a full breakdown of where your marks went.

Built for self-prep on exams like SSC CGL, but nothing in it is specific to one exam: it reads
whatever paper you give it, and you choose the clock and the marking scheme yourself.

---

## What it does

**Reads any question PDF.** One set or a bundle of several — a PDF holding seven shift papers
becomes seven separate mock tests. It handles the two-column layout these papers are printed in,
section banners that split a page mid-way, options laid out in a 2x2 grid, and answer keys printed
either inline (`Ans: C`) or as a table at the end. Pages with no selectable text are read with OCR.

**Or a plain-text `.txt` file**, for papers you have typed up or transcribed yourself. Number each
question, put each option on its own line, give the answer, and that is the whole format — see
[Writing a .txt paper](#writing-a-txt-paper) below.

**You set the rules before each attempt.** Total time or a separate clock per section, marks per
correct answer, negative marking, whether you can go back, whether to shuffle. The same paper can be
re-sat under a tighter limit.

**The exam screen behaves like the real one.** Save & Next, Clear Response, Mark for Review & Next,
a colour-coded palette, a clock that turns amber then red, auto-submit at zero, and a submit summary
before you confirm. Progress saves every 15 seconds, so a refresh will not cost you the attempt.

**Day and night themes.** It follows your operating system until you pick a side, then remembers
your choice. The toggle sits in the top bar and inside the exam screen, so you can switch during a
late-night paper without leaving it.

**Each paper keeps its own record.** Once you have sat a paper, its card gains a **History &
marks** option: every sitting with the marks, what changed since the attempt before, accuracy, time
and marks lost to negative marking — plus a level built from those attempts. XP comes from the
score, accuracy, finishing the paper, staying clear of negative marking and beating your own best,
so re-sitting a paper you have already seen still moves you up, as long as you do it better. There
are twelve milestones to clear per paper, from a first sitting to the 90 club.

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

## Try it without setting anything up

If you just want to look around first, this runs the whole app against a temporary in-memory
database. Nothing is saved, and no Atlas account is needed:

```bash
npm install --prefix server
npm run build
npm run demo -- "./ssc cgl pyq 2026.pdf"
```

Then open <http://localhost:5050>. Leave off the file to start with an empty library.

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

> From the repository root, `npm run dev:server` and `npm run dev:client` do the same thing.

---

## Using it

1. **Upload** — drop in a PDF or a `.txt`. Reading a 700-question PDF takes a few seconds; a `.txt`
   is near-instant; scanned pages take longer because each one goes through OCR.
2. **Review questions** *(optional)* — the reader flags anything it was unsure about: a missing
   answer key, fewer than four options, options that wrapped across lines. Fix what matters and
   leave the rest; flagged questions still appear in the paper. You can also tag a question with a
   topic and a difficulty here, which unlocks the topic and difficulty breakdowns in the result.
3. **Start test** — set your time and marking, then begin.
4. **Sit the paper** — keyboard-free, same shape as the real interface.
5. **Result** — the full analysis, including a row per question you can click to see the correct
   answer and explanation.
6. **History & marks** — on the card of any paper you have sat: every attempt on that one paper,
   how the marks moved, and the level it has earned you.
7. **My Progress** — how you are moving across every attempt, all papers together.

The **Day/Night** button in the top bar switches the theme, and there is one inside the exam screen
too. Until you press it the app follows your operating system.

---

## Writing a .txt paper

The format is the one these papers are already printed in, so text copied straight out of a PDF
usually works unchanged. There is a **Download a sample** button on the upload screen.

```
## Quantitative Aptitude

1. What is 15% of 320?
(A) 42
(B) 48
(C) 52
(D) 56
Ans: B
Sol: 320 x 15/100 = 48.
```

- **Sections** are optional. Write `## Name`, `[Name]` or `Section: Name` — any name works, not just
  the four an SSC paper uses. An all-capitals line naming a familiar section is picked up too.
  Without any, the paper gets a single section.
- **Options** may be written `(A)`, `A)`, `A.` or `1)`. Numeric options map onto A–D. An option that
  wraps onto the next line is joined back on.
- **The answer** can be given three ways: an `Ans:` / `Answer:` line, a `*` in front of the correct
  option, or a key block at the end — either `1-A 2-C 3-B` on one line or `01. D` one per line, under
  a heading such as `ANSWER KEY`.
- **Explanations** are optional: start the line with `Sol:` or `Explanation:`.
- **Several sets in one file?** Separate them with a line containing `Set 1`, `Set 2`, or a header
  line like `(HELD ON: 10 OCT 2026 SHIFT 1)`.
- Anything else in the file — a title, an `Instructions:` list, page furniture — is ignored. A
  numbered line only counts as a question when options actually follow it.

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

On the SSC CGL 2026 bundle used to build this, that reads **698 of 700 questions across 7 papers in
under 2 seconds, 695 of them with an answer key**. 652 need no correction at all, 19 are figure-based
questions it labels as such, and 27 have options that wrapped awkwardly and are worth a glance in the
review screen.

The three without a key are honest gaps. An earlier version reported all 698 as keyed, but those last
few came from misreading a sentence-ordering option — `(A) 2-1-4-3-5` reads convincingly as "question
2, answer 1" — and a fabricated key is worse than a missing one, because it marks a correct answer
wrong. An option line is now never treated as a key, and a key's numbers must ascend.

A plain-text transcription of one shift from the same bundle reads **100 of 100 questions with all
100 answers, in about a tenth of a second**, including an answer key written one per line at the end
and an `Instructions:` list at the top that is correctly ignored.

### Checking it yourself

```bash
npm run test:e2e -- "ssc cgl pyq 2026.pdf" "SSC_CGL_2026_10_Oct_Shift_1_Practice_Test.txt"
```

Give it any number of papers, PDF or `.txt`. Each is uploaded, parsed, sat as an attempt, submitted
and analysed, against a throwaway in-memory database — your own data is untouched, and the files it
uploads are deleted again at the end. It checks the marks add up, every section is reported, and no
answer key is ever sent to the browser while an attempt is running.

There is a second, narrower test for the text format alone, covering every option and answer style
it accepts, and a third that checks the production build:

```bash
npm run test:text
```

```bash
npm run test:prod
```

```bash
npm run test:cors
```

> `npm run build` installs the server with `--omit=dev`, which prunes the test tooling. If you run a
> production build locally and then want to run the tests again, reinstall with
> `npm install --prefix server`.

---

## Deploying

Two shapes are supported. The repository is set up for the first.

### Client on Netlify, API on Render (what the configs do now)

[`netlify.toml`](netlify.toml) builds and publishes the client; [`render.yaml`](render.yaml) runs
the API alone. The two are on different origins, so the browser applies CORS and both ends have to
agree.

**1. Deploy the API to Render.** New → Blueprint, point it at the repository. Set these in the
dashboard (both are `sync: false`, so they never enter the repository):

| Variable | Value |
|---|---|
| `MONGODB_URI` | your Atlas connection string |
| `CLIENT_ORIGIN` | your Netlify URL, e.g. `https://mock-test-studio.netlify.app` — **no trailing slash** |

You will not know the Netlify URL yet. Deploy Render first, come back and set `CLIENT_ORIGIN` once
Netlify has given you one.

**2. Deploy the client to Netlify.** Add the site from the same repository; it reads
`netlify.toml`, so the build settings are already right. Set one environment variable under
*Site configuration → Environment variables*:

| Variable | Value |
|---|---|
| `VITE_API_URL` | your Render URL, e.g. `https://mock-test-studio-api.onrender.com` — **no trailing slash** |

> **Vite inlines this at build time, and Netlify does not rebuild when you change an environment
> variable.** Setting `VITE_API_URL` on an already-deployed site changes nothing until you deploy
> again: *Deploys → Trigger deploy → Clear cache and deploy site*. A site built before the variable
> existed falls back to a relative `/api` and asks Netlify for the API instead of Render.
>
> To check which one is live, look for your Render host in the deployed bundle:
>
> ```bash
> curl -s https://<your-site>.netlify.app/ | grep -oE '/assets/[^"]+\.js'
> curl -s https://<your-site>.netlify.app/assets/<that-file> | grep -c onrender
> ```
>
> `0` means the variable was not set for that build.

**3. In Atlas, Network Access → allow `0.0.0.0/0`.** Render's free plan has no fixed outbound IP
addresses, so there is nothing narrower to allow-list. Keep a strong database password, because this
opens the cluster to anyone holding the credentials.

#### How the two halves find each other

- The client calls `` `${VITE_API_URL}/api` ``. Unset, that collapses to `/api` — a relative path —
  which is what makes the single-service setup below work with no code change.
- The server allows the origins in `CLIENT_ORIGIN`, comma-separated if there is more than one.
- **Netlify deploy previews work too.** Every branch and PR gets its own URL of the form
  `https://<prefix>--<site>.netlify.app`. Those are allowed automatically — but only for a site
  already named in `CLIENT_ORIGIN`, so nobody else's Netlify site is let in.
- Writes are JSON `POST`/`PATCH` requests, which are not "simple" requests, so the browser sends an
  `OPTIONS` preflight first. The server answers it. If you ever see writes fail while reads work,
  that preflight is the thing to look at.

`npm run test:cors` checks all of the above against a throwaway database, including that a lookalike
domain is refused.

#### Deep links on Netlify

[`client/public/_redirects`](client/public/_redirects) sends every path to `index.html` with a
`200`. Without it, opening or refreshing `/attempt/<id>/result` asks Netlify for a file that does not
exist and gets a 404. Anything in `client/public` is copied into the build as-is, so the rule travels
with the deploy rather than living in the dashboard.

One rule sits in front of that catch-all:

```
/api/*    /api-not-configured.json   404
```

`/api` is not this site's to serve — the API is on Render. A request only reaches Netlify when the
build had no `VITE_API_URL`. Without this rule the catch-all would answer with `index.html` and a
`200`, the client would try to parse a web page as JSON, and the error on screen would point
anywhere but the real cause. Instead you get a 404 whose body says exactly what is wrong. The client
recognises an HTML response too, and says the same thing.

### One service serving both (simpler, no CORS at all)

If you would rather have a single deployment, change `buildCommand` in `render.yaml` to
`npm run build`, leave `CLIENT_ORIGIN` unset, and do not deploy to Netlify.

`npm run build` then runs three steps:

```
npm install --prefix server --omit=dev     # runtime deps only
npm install --prefix client --include=dev  # Vite is a dev dependency and is needed to build
npm run build --prefix client              # emits client/dist
```

`npm start` runs `node server/src/index.js`, which finds `client/dist` and serves it. Because the
page and the API are then on one origin, nothing is cross-origin and no CORS headers are sent or
needed.

In that mode the server also:

- serves `client/dist/assets` with a one-year immutable cache, because Vite puts a content hash in
  every asset filename;
- serves `index.html` with no lasting cache, so a browser picks up a new build immediately after a
  deploy rather than holding on to a stale shell;
- returns `index.html` for any non-`/api` path, which is the server-side equivalent of the
  `_redirects` file above.

`npm run test:prod` boots the server exactly this way and checks each of those behaviours.

> Running `npm run build` locally installs the server with `--omit=dev`, which prunes the test
> tooling. Reinstall with `npm install --prefix server` to get it back.

### Things to know about Render's free plan

- **It sleeps.** After about 15 minutes of no traffic the service spins down, and the next request
  takes roughly a minute while it starts again. With the split setup the Netlify side stays instant,
  so the page loads immediately and then waits on the API — which looks like a hang. Not a problem
  for personal practice, but do not panic at the first slow load.
- **512 MB of memory.** Parsing a large PDF is fine. OCR on a scanned paper is memory-hungry and may
  fail there; it degrades gracefully, reporting which pages it could not read rather than crashing.
- **The disk is wiped on every deploy.** This does not matter: an upload is parsed into the database
  and the file is deleted straight afterwards. Your papers live in Atlas.
- **There is no login.** Anyone with the URL can see your papers, sit them, and upload more. That is
  fine for a private link you do not share, but do not treat the URL as a secret worth relying on.
  If you want it locked down, put access control in front of it or add authentication.

---

## Project layout

```
render.yaml      the API on Render
netlify.toml     the client on Netlify
package.json     root scripts: build, start, dev:*, test:*
server/
  src/
    services/
      pdfText.js   layout-aware text extraction (columns, bands, banners)
      textPaper.js reads a .txt paper into the same shape
      ocr.js       Tesseract fallback for scanned pages
      parser.js    lines -> papers, sections, questions, answer keys
      ingest.js    the upload pipeline
      result.js    scoring and the whole analysis
      levels.js    XP, levels and milestones from a paper's attempts
    routes/        exams, questions, attempts, analytics
    models/        Exam, Question, Attempt
client/
  public/
    _redirects      SPA fallback, plus a loud 404 for /api if VITE_API_URL is missing
    api-not-configured.json
  .env.example      VITE_API_URL, when the API is hosted separately
  src/
    theme.js        day/night tokens, and the chart palette for each
    pages/
      Upload.jsx      drop a PDF or .txt, see what was read
      Library.jsx     your papers
      Review.jsx      fix what the parser got wrong
      ExamSetup.jsx   set the clock and the marking
      ExamRunner.jsx  the exam environment
      Result.jsx      score and analysis
      ExamHistory.jsx one paper's attempts, marks and level
      Progress.jsx    trends across attempts
```

---

## Notes and limits

- There are no user accounts. Everything in the database is yours. That is fine locally; see the
  deployment notes above before putting it on the public internet.
- Questions that depend on a picture — mirror images, figure matching, dice, Venn diagrams — cannot
  be read, because their content is artwork rather than text. These are detected and labelled
  "figure-based" rather than reported as parse errors, and they are listed on their own tab in the
  review screen. Their answer keys are still recorded, so if you can work the question out from the
  original PDF it will be marked correctly.
- Diagrams, matrices and maths typeset as layout rather than characters can lose their shape in the
  stem. The review screen is there to fix the ones that matter.
- Sectional timing counts down only while that section is open. Close the tab mid-section and that
  section's clock pauses; the whole-paper clock keeps running, as in the real exam.
