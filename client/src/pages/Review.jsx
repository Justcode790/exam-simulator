import React, { useEffect, useMemo, useState } from 'react';
import { useParams, Link } from 'react-router-dom';
import { api } from '../api.js';

const KEYS = ['a', 'b', 'c', 'd'];

function QuestionEditor({ question, sections, onSaved, onDeleted }) {
  const [draft, setDraft] = useState(() => ({
    stem: question.stem || '',
    options: KEYS.map((k) => ({
      key: k,
      text: question.options?.find((o) => o.key === k)?.text || '',
    })),
    correctOption: question.correctOption || '',
    solution: question.solution || '',
    topic: question.topic || '',
    difficulty: question.difficulty || '',
    sectionKey: question.sectionKey || '',
  }));
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [error, setError] = useState('');

  const flagged = question.warnings?.length > 0;

  const save = async (extra = {}) => {
    setBusy(true);
    setError('');
    try {
      const saved = await api.updateQuestion(question._id, {
        ...draft,
        options: draft.options.filter((o) => o.text.trim()),
        correctOption: draft.correctOption || null,
        ...extra,
      });
      onSaved(saved);
      setOpen(false);
    } catch (err) {
      setError(err.message);
    } finally {
      setBusy(false);
    }
  };

  const remove = async () => {
    if (!window.confirm(`Delete question ${question.number}?`)) return;
    setBusy(true);
    try {
      await api.deleteQuestion(question._id);
      onDeleted(question._id);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  };

  return (
    <div className={`review-item ${flagged ? 'flagged' : question.isVerified ? 'verified' : ''}`}>
      <div className="row-between wrap" style={{ marginBottom: 8 }}>
        <div className="row wrap" style={{ gap: 7 }}>
          <strong>Q{question.number}</strong>
          <span className="badge">{question.sectionKey}</span>
          {question.correctOption ? (
            <span className="badge badge-green">key: {question.correctOption.toUpperCase()}</span>
          ) : (
            <span className="badge badge-red">no key</span>
          )}
          {question.pictureBased && <span className="badge badge-purple">figure</span>}
          {question.isVerified && <span className="badge badge-blue">checked</span>}
        </div>
        <div className="row">
          <button className="btn btn-sm" onClick={() => setOpen((v) => !v)}>
            {open ? 'Close' : 'Edit'}
          </button>
          {!question.isVerified && !flagged && (
            <button className="btn btn-sm" disabled={busy} onClick={() => save({ isVerified: true })}>
              Mark checked
            </button>
          )}
        </div>
      </div>

      {flagged && (
        <div
          className={`alert ${question.pictureBased ? 'alert-info' : 'alert-warn'}`}
          style={{ marginBottom: 9, padding: '8px 12px' }}
        >
          {question.warnings.join(' · ')}
          {question.pictureBased && (
            <div style={{ marginTop: 4 }}>
              Nothing to fix unless you want to type the figure out yourself — the answer key is
              still recorded, so it will be marked correctly if you can work it out from the
              original PDF.
            </div>
          )}
        </div>
      )}

      {error && <div className="alert alert-error" style={{ padding: '8px 12px' }}>{error}</div>}

      {!open ? (
        <>
          <p style={{ whiteSpace: 'pre-wrap', marginBottom: 8 }}>
            {question.stem || <span className="faint">(no question text)</span>}
          </p>
          <div className="small muted">
            {question.options?.length ? (
              question.options.map((o) => (
                <div key={o.key} style={{ color: o.key === question.correctOption ? 'var(--green)' : undefined }}>
                  <strong>{o.key})</strong> {o.text || <span className="faint">(empty)</span>}
                </div>
              ))
            ) : (
              <span className="faint">(no options)</span>
            )}
          </div>
        </>
      ) : (
        <>
          <div className="field">
            <label>Question text</label>
            <textarea
              value={draft.stem}
              onChange={(e) => setDraft({ ...draft, stem: e.target.value })}
              rows={4}
            />
          </div>

          <label>Options — tick the correct one</label>
          {draft.options.map((o, i) => (
            <div className="option-edit-row" key={o.key}>
              <div className="key-cell">{o.key})</div>
              <textarea
                rows={1}
                value={o.text}
                onChange={(e) => {
                  const options = [...draft.options];
                  options[i] = { ...o, text: e.target.value };
                  setDraft({ ...draft, options });
                }}
              />
              <button
                type="button"
                className={`btn btn-sm ${draft.correctOption === o.key ? 'btn-success' : ''}`}
                onClick={() => setDraft({ ...draft, correctOption: o.key })}
              >
                {draft.correctOption === o.key ? 'Answer' : 'Set'}
              </button>
            </div>
          ))}

          <div className="grid grid-3" style={{ gap: 12, marginTop: 14 }}>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Section</label>
              <select
                value={draft.sectionKey}
                onChange={(e) => setDraft({ ...draft, sectionKey: e.target.value })}
              >
                {sections.map((s) => (
                  <option key={s.key} value={s.key}>{s.name}</option>
                ))}
              </select>
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Topic (optional)</label>
              <input
                type="text"
                value={draft.topic}
                placeholder="e.g. Percentages"
                onChange={(e) => setDraft({ ...draft, topic: e.target.value })}
              />
            </div>
            <div className="field" style={{ marginBottom: 0 }}>
              <label>Difficulty (optional)</label>
              <select
                value={draft.difficulty}
                onChange={(e) => setDraft({ ...draft, difficulty: e.target.value })}
              >
                <option value="">—</option>
                <option value="easy">Easy</option>
                <option value="medium">Medium</option>
                <option value="hard">Hard</option>
              </select>
            </div>
          </div>

          <div className="field" style={{ marginTop: 14 }}>
            <label>Explanation (optional)</label>
            <textarea
              rows={2}
              value={draft.solution}
              onChange={(e) => setDraft({ ...draft, solution: e.target.value })}
            />
          </div>

          <div className="row">
            <button className="btn btn-primary" disabled={busy} onClick={() => save({ isVerified: true })}>
              {busy && <span className="spinner" />} Save
            </button>
            <button className="btn" disabled={busy} onClick={() => setOpen(false)}>Cancel</button>
            <div className="spacer" />
            <button className="btn btn-ghost btn-sm" disabled={busy} onClick={remove}>Delete</button>
          </div>
        </>
      )}
    </div>
  );
}

export default function Review() {
  const { examId } = useParams();
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState('flagged');

  useEffect(() => {
    api.getExam(examId).then(setData).catch((err) => setError(err.message));
  }, [examId]);

  const questions = data?.questions || [];
  const sections = data?.exam?.sections || [];

  const pictureCount = questions.filter((q) => q.pictureBased).length;
  const flaggedCount = questions.filter((q) => q.warnings?.length && !q.pictureBased).length;

  const shown = useMemo(() => {
    if (filter === 'flagged') return questions.filter((q) => q.warnings?.length && !q.pictureBased);
    if (filter === 'figures') return questions.filter((q) => q.pictureBased);
    if (filter === 'nokey') return questions.filter((q) => !q.correctOption);
    return questions;
  }, [questions, filter]);

  const onSaved = (saved) =>
    setData((prev) => ({
      ...prev,
      questions: prev.questions.map((q) => (q._id === saved._id ? { ...q, ...saved } : q)),
    }));

  const onDeleted = (id) =>
    setData((prev) => ({ ...prev, questions: prev.questions.filter((q) => q._id !== id) }));

  if (error) {
    return (
      <main className="page">
        <div className="alert alert-error">{error}</div>
        <Link className="btn" to="/">Back to papers</Link>
      </main>
    );
  }

  if (!data) {
    return <main className="page"><div className="empty"><span className="spinner" /></div></main>;
  }

  return (
    <main className="page">
      <div className="page-head row-between wrap">
        <div>
          <h1>Review questions</h1>
          <p>{data.exam.title}</p>
        </div>
        <Link className="btn btn-primary" to={`/exam/${examId}/setup`}>Start the test</Link>
      </div>

      <div className="card" style={{ marginBottom: 16 }}>
        <div className="row-between wrap">
          <div className="row wrap" style={{ gap: 7 }}>
            <span className="badge badge-blue">{questions.length} questions</span>
            {flaggedCount > 0 ? (
              <span className="badge badge-amber">{flaggedCount} to look at</span>
            ) : (
              <span className="badge badge-green">nothing flagged</span>
            )}
            {pictureCount > 0 && (
              <span className="badge badge-purple">{pictureCount} figure-based</span>
            )}
          </div>
          <div className="segmented">
            <button aria-pressed={filter === 'flagged'} onClick={() => setFilter('flagged')}>
              Flagged ({flaggedCount})
            </button>
            <button aria-pressed={filter === 'nokey'} onClick={() => setFilter('nokey')}>
              Missing key
            </button>
            <button aria-pressed={filter === 'figures'} onClick={() => setFilter('figures')}>
              Figures ({pictureCount})
            </button>
            <button aria-pressed={filter === 'all'} onClick={() => setFilter('all')}>
              All
            </button>
          </div>
        </div>
        <p className="faint small" style={{ marginTop: 10, marginBottom: 0 }}>
          The reader flags anything it was unsure about. Fixing these is optional — flagged questions
          still appear in the paper. Figure-based questions are listed separately: their content is
          artwork, so there is nothing in the PDF text to recover.
        </p>
      </div>

      {shown.length === 0 ? (
        <div className="card empty">
          <h3>Nothing to fix here</h3>
          <p>Every question in this view came through cleanly.</p>
          <Link className="btn btn-primary" to={`/exam/${examId}/setup`}>Start the test</Link>
        </div>
      ) : (
        shown.map((q) => (
          <QuestionEditor
            key={q._id}
            question={q}
            sections={sections.length ? sections : [{ key: q.sectionKey, name: q.sectionKey }]}
            onSaved={onSaved}
            onDeleted={onDeleted}
          />
        ))
      )}
    </main>
  );
}
