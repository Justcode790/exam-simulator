import React, { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, ResponsiveContainer, Legend,
  BarChart, Bar,
} from 'recharts';
import { api } from '../api.js';
import { useChartTheme } from '../theme.js';

export default function Progress() {
  const [data, setData] = useState(null);
  const [error, setError] = useState('');
  const chart = useChartTheme();

  useEffect(() => {
    api.progress().then(setData).catch((err) => setError(err.message));
  }, []);

  if (error) return <main className="page"><div className="alert alert-error">{error}</div></main>;
  if (!data) return <main className="page"><div className="empty"><span className="spinner" /></div></main>;

  if (!data.attempts) {
    return (
      <main className="page">
        <div className="card empty">
          <h3>No finished attempts yet</h3>
          <p>Sit a paper and your scores will start building a trend here.</p>
          <Link className="btn btn-primary" to="/">Pick a paper</Link>
        </div>
      </main>
    );
  }

  const { timeline, sections, recurringMistakes, averages, best, improvement } = data;

  return (
    <main className="page page-wide">
      <div className="page-head">
        <h1>My progress</h1>
        <p>Across {data.attempts} submitted {data.attempts === 1 ? 'attempt' : 'attempts'}.</p>
      </div>

      <div className="grid grid-4" style={{ marginBottom: 16 }}>
        <div className="stat stat-blue">
          <div className="stat-label">Average score</div>
          <div className="stat-value">{averages.percentage}%</div>
        </div>
        <div className="stat stat-green">
          <div className="stat-label">Average accuracy</div>
          <div className="stat-value">{averages.accuracy}%</div>
        </div>
        <div className="stat">
          <div className="stat-label">Best</div>
          <div className="stat-value">{best?.percentage ?? 0}%</div>
          <div className="stat-sub">{best?.examTitle?.slice(0, 34)}</div>
        </div>
        <div className={`stat ${improvement >= 0 ? 'stat-green' : 'stat-red'}`}>
          <div className="stat-label">Change since first</div>
          <div className="stat-value">{improvement > 0 ? '+' : ''}{improvement}%</div>
        </div>
      </div>

      <div className="card">
        <h2>Score over time</h2>
        <div style={{ height: 300 }}>
          <ResponsiveContainer width="100%" height="100%">
            <LineChart data={timeline} margin={{ top: 10, right: 12, left: -18, bottom: 4 }}>
              <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} />
              <XAxis dataKey="index" tick={{ fontSize: 11, fill: chart.axis }} />
              <YAxis tick={{ fontSize: 11, fill: chart.axis }} unit="%" domain={[0, 100]} />
              <Tooltip
                contentStyle={chart.tooltipStyle}
                labelFormatter={(i) => timeline[i - 1]?.examTitle || `Attempt ${i}`}
              />
              <Legend wrapperStyle={{ fontSize: 12 }} />
              <Line type="monotone" dataKey="percentage" name="Score %" stroke={chart.primary} strokeWidth={2.2} dot={{ r: 3.5 }} />
              <Line type="monotone" dataKey="accuracy" name="Accuracy %" stroke={chart.green} strokeWidth={2.2} dot={{ r: 3.5 }} />
              <Line type="monotone" dataKey="attemptRate" name="Attempted %" stroke={chart.amber} strokeWidth={1.8} strokeDasharray="4 3" dot={false} />
            </LineChart>
          </ResponsiveContainer>
        </div>
      </div>

      <div className="grid grid-2">
        <div className="card">
          <h2>Sections, averaged</h2>
          <p className="muted small">Weakest first. "Change" compares your latest attempt with your first.</p>
          <div style={{ height: 250 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={sections} layout="vertical" margin={{ top: 4, right: 14, left: 8, bottom: 4 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={chart.grid} horizontal={false} />
                <XAxis
                  type="number"
                  domain={[Math.min(0, ...sections.map((x) => x.avgScoreRate)), 100]}
                  unit="%"
                  tick={{ fontSize: 11, fill: chart.axis }}
                />
                <YAxis
                  type="category" dataKey="name" width={130} tick={{ fontSize: 11, fill: chart.axis }}
                  tickFormatter={(v) => (v.length > 20 ? `${v.slice(0, 19)}…` : v)}
                />
                <Tooltip contentStyle={chart.tooltipStyle} />
                <Bar dataKey="avgScoreRate" name="Marks earned %" fill={chart.primary} radius={[0, 4, 4, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>

          <table style={{ marginTop: 10 }}>
            <thead>
              <tr><th>Section</th><th className="num">Avg marks</th><th className="num">Avg accuracy</th><th className="num">Change</th></tr>
            </thead>
            <tbody>
              {sections.map((s) => (
                <tr key={s.key}>
                  <td>{s.name}</td>
                  <td className="num mono">{s.avgScoreRate}%</td>
                  <td className="num mono">{s.avgAccuracy}%</td>
                  <td className="num mono" style={{ color: s.trend >= 0 ? 'var(--green)' : 'var(--red)' }}>
                    {s.trend > 0 ? '+' : ''}{s.trend}%
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="card">
          <h2>Mistakes that keep repeating</h2>
          {recurringMistakes.length === 0 ? (
            <p className="muted">Nothing recurring yet.</p>
          ) : (
            recurringMistakes.map((m) => (
              <div key={m.name} style={{ paddingBottom: 11, marginBottom: 11, borderBottom: '1px solid var(--border)' }}>
                <div className="row-between">
                  <strong>{m.name}</strong>
                  <span className="badge badge-red">{m.count} times · −{m.marksLost.toFixed(1)} marks</span>
                </div>
                <div className="faint small" style={{ marginTop: 3 }}>{m.advice}</div>
              </div>
            ))
          )}
        </div>
      </div>

      <div className="card">
        <h2>Attempt history</h2>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>#</th><th>Paper</th><th>When</th>
                <th className="num">Score</th><th className="num">%</th>
                <th className="num">Accuracy</th><th className="num">Attempted</th>
                <th className="num">Negatives</th><th />
              </tr>
            </thead>
            <tbody>
              {[...timeline].reverse().map((t) => (
                <tr key={t.attemptId}>
                  <td className="mono">{t.index}</td>
                  <td>{t.examTitle}</td>
                  <td className="small muted">{new Date(t.submittedAt).toLocaleDateString()}</td>
                  <td className="num mono">{t.score}/{t.maxScore}</td>
                  <td className="num mono">{t.percentage}%</td>
                  <td className="num mono">{t.accuracy}%</td>
                  <td className="num mono">{t.attemptRate}%</td>
                  <td className="num mono">−{t.negativeMarks}</td>
                  <td><Link className="btn btn-sm" to={`/attempt/${t.attemptId}/result`}>Open</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </main>
  );
}
