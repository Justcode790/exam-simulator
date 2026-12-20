import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { api } from '../api.js';

export default function Library() {
  const [exams, setExams] = useState(null);
  const [attempts, setAttempts] = useState([]);
  const [error, setError] = useState('');

  const load = async () => {
    try {
      const [e, a] = await Promise.all([api.listExams(), api.listAttempts()]);
      setExams(e);
      setAttempts(a);
    } catch (err) {
      setError(err.message);
      setExams([]);
    }
  };

  useEffect(() => {
    load();
  }, []);

  const remove = async (id, title) => {
    if (!window.confirm(`Delete "${title}" and every attempt on it? This cannot be undone.`)) return;
    try {
      await api.deleteExam(id);
      load();
    } catch (err) {
      setError(err.message);
    }
  };

  const unfinished = attempts.filter((a) => a.status === 'in-progress');

  return (
    <main className="page">
      <div className="page-head row-between wrap">
        <div>
          <h1>Your papers</h1>
          <p>Pick a paper, set your own timer, and sit it like the real exam.</p>
        </div>
        <Link className="btn btn-primary" to="/upload">Upload a PDF</Link>
      </div>

      {error && <div className="alert alert-error">{error}</div>}

      {unfinished.length > 0 && (
        <div className="card" style={{ marginBottom: 16 }}>
          <h3>Unfinished attempts</h3>
          <p className="muted small">You left these part-way through. Pick up where you stopped.</p>
          {unfinished.map((a) => (
            <div key={a._id} className="row-between" style={{ paddingTop: 8 }}>
              <div>
                <strong>{a.exam?.title || 'Paper'}</strong>
                <div className="faint">Started {new Date(a.startedAt).toLocaleString()}</div>
              </div>
              <Link className="btn btn-sm btn-primary" to={`/attempt/${a._id}/take`}>Resume</Link>
            </div>
          ))}
        </div>
      )}

      {exams === null && (
        <div className="empty">
          <span className="spinner" />
          <p className="muted" style={{ marginTop: 10 }}>Loading your papers…</p>
        </div>
      )}

      {exams?.length === 0 && (
        <div className="card empty">
          <h3>No papers yet</h3>
          <p>Upload a question PDF and it becomes a timed mock test you can sit straight away.</p>
          <Link className="btn btn-primary" to="/upload">Upload your first PDF</Link>
        </div>
      )}

      {exams?.length > 0 && (
        <div className="grid grid-2">
          {exams.map((exam) => {
            const { stats, attemptStats } = exam;
            return (
              <div className="card" key={exam._id}>
                <div className="card-head">
                  <h3 style={{ lineHeight: 1.35 }}>{exam.title}</h3>
                </div>

                <div className="row wrap" style={{ gap: 6, marginBottom: 13 }}>
                  <span className="badge badge-blue">{stats.total} questions</span>
                  {stats.needsReview > 0 ? (
                    <span className="badge badge-amber">{stats.needsReview} need a look</span>
                  ) : (
                    <span className="badge badge-green">parsed cleanly</span>
                  )}
                  {stats.withAnswers < stats.total && (
                    <span className="badge badge-red">
                      {stats.total - stats.withAnswers} without a key
                    </span>
                  )}
                </div>

                {exam.sections?.length > 0 && (
                  <table style={{ marginBottom: 13 }}>
                    <tbody>
                      {exam.sections.map((s) => (
                        <tr key={s.key}>
                          <td style={{ border: 0, padding: '3px 0' }}>{s.name}</td>
                          <td className="num faint" style={{ border: 0, padding: '3px 0' }}>
                            {s.marksPerQuestion} marks · −{s.negativeMark}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                )}

                {attemptStats.attempts > 0 && (
                  <p className="small muted" style={{ marginBottom: 12 }}>
                    Taken {attemptStats.attempts}{' '}
                    {attemptStats.attempts === 1 ? 'time' : 'times'}
                    {attemptStats.best !== null && ` · best score ${attemptStats.best}`}
                  </p>
                )}

                <div className="row wrap">
                  <Link className="btn btn-primary" to={`/exam/${exam._id}/setup`}>Start test</Link>
                  <Link className="btn" to={`/exam/${exam._id}/review`}>
                    Review questions
                  </Link>
                  <div className="spacer" />
                  <button
                    className="btn btn-ghost btn-sm"
                    onClick={() => remove(exam._id, exam.title)}
                  >
                    Delete
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </main>
  );
}
