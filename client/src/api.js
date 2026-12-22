/*
 * Where the API lives.
 *
 * Unset (the default): '/api' — a relative path, so the browser asks whichever
 * origin served the page. That is the single-service setup, and no CORS is
 * involved because nothing is cross-origin.
 *
 * Set (client on Netlify, API on Render): the full origin of the API. Requests
 * are then genuinely cross-origin, and the API must name this site in its
 * CLIENT_ORIGIN for the browser to allow them.
 *
 * Vite inlines this at build time, so changing it means rebuilding.
 */
const API_URL = (import.meta.env.VITE_API_URL || '').trim().replace(/\/+$/, '');
const BASE = `${API_URL}/api`;

async function request(path, { method = 'GET', body, isForm } = {}) {
  const init = { method, headers: {} };
  if (body !== undefined) {
    if (isForm) init.body = body;
    else {
      init.headers['Content-Type'] = 'application/json';
      init.body = JSON.stringify(body);
    }
  }

  const res = await fetch(`${BASE}${path}`, init);
  const text = await res.text();

  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      /*
        Not JSON. Nearly always this means the request never reached the API:
        the client is asking its own origin for /api because it was built
        without VITE_API_URL, and the host answered with the app's index.html.
        Say that, rather than showing a page of HTML as an error message.
      */
      data = {
        error: /^\s*<(!doctype|html)/i.test(text)
          ? 'Got a web page instead of data from the API. If this site is deployed separately from the API, it was probably built without VITE_API_URL set — set it and deploy again.'
          : `The API returned something unreadable: ${text.slice(0, 120)}`,
      };
    }
  }

  if (!res.ok) throw new Error(data?.error || `Request failed (${res.status})`);
  return data;
}

export const api = {
  health: () => request('/health'),

  uploadPaper: (file, title) => {
    const form = new FormData();
    form.append('file', file);
    if (title) form.append('title', title);
    return request('/exams/upload', { method: 'POST', body: form, isForm: true });
  },

  listExams: () => request('/exams'),
  getExam: (id) => request(`/exams/${id}`),
  updateExam: (id, patch) => request(`/exams/${id}`, { method: 'PATCH', body: patch }),
  deleteExam: (id) => request(`/exams/${id}`, { method: 'DELETE' }),
  examHistory: (id) => request(`/exams/${id}/history`),

  updateQuestion: (id, patch) => request(`/questions/${id}`, { method: 'PATCH', body: patch }),
  deleteQuestion: (id) => request(`/questions/${id}`, { method: 'DELETE' }),

  startAttempt: (examId, config, candidateName) =>
    request('/attempts', { method: 'POST', body: { examId, config, candidateName } }),
  getAttempt: (id) => request(`/attempts/${id}`),
  saveAttempt: (id, patch) => request(`/attempts/${id}`, { method: 'PATCH', body: patch }),
  submitAttempt: (id, payload) => request(`/attempts/${id}/submit`, { method: 'POST', body: payload }),
  listAttempts: (examId) => request(`/attempts${examId ? `?examId=${examId}` : ''}`),
  deleteAttempt: (id) => request(`/attempts/${id}`, { method: 'DELETE' }),

  progress: () => request('/analytics/progress'),
};

/** mm:ss or h:mm:ss */
export function formatClock(milliseconds) {
  const total = Math.max(0, Math.floor(milliseconds / 1000));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  const pad = (n) => String(n).padStart(2, '0');
  return h ? `${h}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

/** "3m 20s" */
export function formatDuration(milliseconds) {
  const total = Math.round((milliseconds || 0) / 1000);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return m ? `${m}m ${s}s` : `${s}s`;
}
