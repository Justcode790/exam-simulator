import React from 'react';
import { Routes, Route, NavLink, useLocation } from 'react-router-dom';
import Library from './pages/Library.jsx';
import Upload from './pages/Upload.jsx';
import Review from './pages/Review.jsx';
import ExamHistory from './pages/ExamHistory.jsx';
import ExamSetup from './pages/ExamSetup.jsx';
import ExamRunner from './pages/ExamRunner.jsx';
import Result from './pages/Result.jsx';
import Progress from './pages/Progress.jsx';
import ThemeToggle from './components/ThemeToggle.jsx';
import { ThemeProvider } from './theme.js';

function Shell() {
  const { pathname } = useLocation();

  // The exam runner takes over the whole window, like the real thing.
  const fullscreen = /^\/attempt\/[^/]+\/take$/.test(pathname);

  return (
    <div className="app-shell">
      {!fullscreen && (
        <header className="topbar">
          <div className="brand">
            <span className="brand-mark">MT</span>
            Mock Test Studio
          </div>
          <nav className="topnav">
            <NavLink to="/" end>Papers</NavLink>
            <NavLink to="/upload">Upload PDF</NavLink>
            <NavLink to="/progress">My Progress</NavLink>
          </nav>
          <ThemeToggle />
        </header>
      )}

      <Routes>
        <Route path="/" element={<Library />} />
        <Route path="/upload" element={<Upload />} />
        <Route path="/exam/:examId/review" element={<Review />} />
        <Route path="/exam/:examId/history" element={<ExamHistory />} />
        <Route path="/exam/:examId/setup" element={<ExamSetup />} />
        <Route path="/attempt/:attemptId/take" element={<ExamRunner />} />
        <Route path="/attempt/:attemptId/result" element={<Result />} />
        <Route path="/progress" element={<Progress />} />
        <Route
          path="*"
          element={
            <main className="page">
              <div className="empty">
                <h3>Page not found</h3>
                <p>
                  <NavLink to="/">Back to your papers</NavLink>
                </p>
              </div>
            </main>
          }
        />
      </Routes>
    </div>
  );
}

export default function App() {
  return (
    <ThemeProvider>
      <Shell />
    </ThemeProvider>
  );
}
