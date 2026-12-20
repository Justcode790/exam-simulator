import React, { useRef, useState } from 'react';
import { useNavigate, Link } from 'react-router-dom';
import { api } from '../api.js';

const SAMPLE = `## Quantitative Aptitude

1. What is 15% of 320?
(A) 42
(B) 48
(C) 52
(D) 56
Ans: B
Sol: 320 x 15/100 = 48.

2. A train 180 m long passes a pole in 12 seconds. What is its speed?
(A) 48 km/h
(B) 54 km/h
(C) 60 km/h
(D) 66 km/h
Ans: B

## English Language

3. Choose the correctly spelt word.
(A) Accomodate
(B) Accommodate
(C) Acommodate
(D) Acomodate
Ans: B

4. Select the synonym of ABUNDANT.
A) Scarce
B) Plentiful
C) Hidden
D) Narrow
Ans: B
`;

function downloadSample() {
  const blob = new Blob([SAMPLE], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'sample-questions.txt';
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

export default function Upload() {
  const [file, setFile] = useState(null);
  const [title, setTitle] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState(null);
  const [isOver, setIsOver] = useState(false);
  const [showFormat, setShowFormat] = useState(false);
  const inputRef = useRef(null);
  const navigate = useNavigate();

  const pick = (chosen) => {
    if (!chosen) return;
    if (!/\.(pdf|txt)$/i.test(chosen.name)) {
      setError('Please choose a PDF or a plain-text (.txt) file.');
      return;
    }
    setError('');
    setFile(chosen);
    if (!title) setTitle(chosen.name.replace(/\.(pdf|txt)$/i, ''));
  };

  const submit = async () => {
    if (!file) return;
    setBusy(true);
    setError('');
    setResult(null);
    try {
      const data = await api.uploadPaper(file, title);
      setResult(data);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="page">
      <div className="page-head">
        <h1>Upload a question paper</h1>
        <p>
          Drop in a question <strong>PDF</strong> — a single set or a bundle of several — or a
          plain-text <strong>.txt</strong> file you have typed yourself. Each paper found inside
          becomes its own mock test. Scanned PDF pages are read with OCR automatically.
        </p>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {!result && (
        <>
          <div
            className={`dropzone ${isOver ? 'is-over' : ''}`}
            onClick={() => inputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setIsOver(true);
            }}
            onDragLeave={() => setIsOver(false)}
            onDrop={(e) => {
              e.preventDefault();
              setIsOver(false);
              pick(e.dataTransfer.files?.[0]);
            }}
          >
            <h3>{file ? file.name : 'Drop a PDF or .txt file here'}</h3>
            <p className="muted">
              {file
                ? `${(file.size / 1024).toFixed(0)} KB — click to choose a different file`
                : 'or click to browse. PDF or .txt, up to 64 MB.'}
            </p>
            <input
              ref={inputRef}
              type="file"
              accept="application/pdf,.pdf,text/plain,.txt"
              hidden
              onChange={(e) => pick(e.target.files?.[0])}
            />
          </div>

          <div className="card" style={{ marginTop: 16 }}>
            <div className="row-between wrap">
              <div>
                <h3>Writing your own questions as a .txt file</h3>
                <p className="muted small" style={{ marginBottom: 0 }}>
                  Number each question, put each option on its own line, and give the answer.
                </p>
              </div>
              <div className="row">
                <button className="btn btn-sm" onClick={downloadSample}>Download a sample</button>
                <button className="btn btn-sm" onClick={() => setShowFormat((v) => !v)}>
                  {showFormat ? 'Hide format' : 'Show format'}
                </button>
              </div>
            </div>

            {showFormat && (
              <>
                <pre
                  className="mono small"
                  style={{
                    background: 'var(--surface-2)', border: '1px solid var(--border)',
                    borderRadius: 'var(--radius-sm)', padding: 14, overflowX: 'auto',
                    marginTop: 14, marginBottom: 14, lineHeight: 1.5,
                  }}
                >{`## Quantitative Aptitude

1. What is 15% of 320?
(A) 42
(B) 48
(C) 52
(D) 56
Ans: B
Sol: 320 x 15/100 = 48.`}</pre>

                <ul className="muted small" style={{ paddingLeft: 18, marginBottom: 0 }}>
                  <li>
                    <strong>Sections</strong> are optional. Write <code>## Name</code>,{' '}
                    <code>[Name]</code> or <code>Section: Name</code> — any name works, not just the
                    four an SSC paper uses. Without them the paper gets one section.
                  </li>
                  <li>
                    <strong>Options</strong> may be written <code>(A)</code>, <code>A)</code>,{' '}
                    <code>A.</code> or <code>1)</code>. An option that wraps onto the next line is
                    joined back on.
                  </li>
                  <li>
                    <strong>The answer</strong> can be an <code>Ans:</code> or{' '}
                    <code>Answer:</code> line, a <code>*</code> in front of the correct option, or a
                    key block at the end such as <code>1-A 2-C 3-B</code>.
                  </li>
                  <li>
                    <strong>Explanations</strong> are optional: start the line with{' '}
                    <code>Sol:</code> or <code>Explanation:</code>.
                  </li>
                  <li>
                    Several sets in one file? Separate them with a line containing{' '}
                    <code>Set 1</code>, <code>Set 2</code> and so on.
                  </li>
                </ul>
              </>
            )}
          </div>

          {file && (
            <div className="card" style={{ marginTop: 16 }}>
              <div className="field">
                <label htmlFor="title">Name for this paper</label>
                <input
                  id="title"
                  type="text"
                  value={title}
                  onChange={(e) => setTitle(e.target.value)}
                  placeholder="SSC CGL 2026 PYQ"
                />
                <div className="field-hint">
                  If the file holds several sets, each one is named after its own header.
                </div>
              </div>

              <div className="row">
                <button className="btn btn-primary" onClick={submit} disabled={busy}>
                  {busy && <span className="spinner" />}
                  {busy ? 'Reading the file…' : 'Read questions from this file'}
                </button>
                <button className="btn btn-ghost" onClick={() => setFile(null)} disabled={busy}>
                  Clear
                </button>
              </div>

              {busy && (
                <p className="faint" style={{ marginTop: 12, marginBottom: 0 }}>
                  Large papers take a few seconds. Scanned pages take longer, since each one has to
                  be read with OCR.
                </p>
              )}
            </div>
          )}
        </>
      )}

      {result && (
        <>
          <div className="alert alert-success">
            Read {result.report.detectedQuestions} questions across {result.exams.length}{' '}
            {result.exams.length === 1 ? 'paper' : 'papers'} from {result.report.pages} pages.
          </div>

          <div className="card">
            <div className="card-head">
              <h2>Papers created</h2>
              <Link className="btn btn-sm" to="/">All papers</Link>
            </div>

            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Paper</th>
                    <th className="num">Questions</th>
                    <th className="num">With answer key</th>
                    <th className="num">Need a look</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {result.exams.map((e) => (
                    <tr key={e.id}>
                      <td>
                        <strong>{e.title}</strong>
                        <div className="faint">{e.sections.join(' · ')}</div>
                      </td>
                      <td className="num mono">{e.questions}</td>
                      <td className="num mono">{e.withAnswers}</td>
                      <td className="num">
                        {e.needsReview ? (
                          <span className="badge badge-amber">{e.needsReview}</span>
                        ) : (
                          <span className="badge badge-green">clean</span>
                        )}
                      </td>
                      <td>
                        <div className="row">
                          <Link className="btn btn-sm" to={`/exam/${e.id}/review`}>Review</Link>
                          <Link className="btn btn-sm btn-primary" to={`/exam/${e.id}/setup`}>
                            Start
                          </Link>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          {result.report.notes?.length > 0 && (
            <div className="card">
              <h3>Notes from the reader</h3>
              <ul className="muted small" style={{ margin: '8px 0 0', paddingLeft: 20 }}>
                {result.report.notes.map((n, i) => (
                  <li key={i}>{n}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="row" style={{ marginTop: 18 }}>
            <button
              className="btn"
              onClick={() => {
                setResult(null);
                setFile(null);
                setTitle('');
              }}
            >
              Upload another file
            </button>
            {result.exams.length === 1 && (
              <button
                className="btn btn-primary"
                onClick={() => navigate(`/exam/${result.exams[0].id}/setup`)}
              >
                Set up this test
              </button>
            )}
          </div>
        </>
      )}
    </main>
  );
}
