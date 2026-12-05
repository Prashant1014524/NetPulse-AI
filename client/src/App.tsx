import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Sidebar from './components/Sidebar';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Cases = lazy(() => import('./pages/Cases'));
const CaseDetail = lazy(() => import('./pages/CaseDetail'));
const ResponsibleAI = lazy(() => import('./pages/ResponsibleAI'));
const Evaluation = lazy(() => import('./pages/Evaluation'));
const LiveTroubleshooter = lazy(() => import('./pages/LiveTroubleshooter'));
const LabSimulator = lazy(() => import('./pages/LabSimulator'));

function App() {
  return (
    <Router>
      <div className="flex h-screen overflow-hidden bg-[#060a13]">
        <Sidebar />
        <main className="flex-1 overflow-y-auto overflow-x-hidden">
          <Suspense fallback={<div role="status" className="p-8 text-sm text-slate-400">Loading workspace…</div>}>
            <Routes>
              <Route path="/" element={<Navigate to="/dashboard" replace />} />
              <Route path="/dashboard" element={<Dashboard />} />
              <Route path="/cases" element={<Cases />} />
              <Route path="/cases/:id" element={<CaseDetail />} />
              <Route path="/troubleshooter" element={<LiveTroubleshooter />} />
              <Route path="/lab" element={<LabSimulator />} />
              <Route path="/responsible-ai" element={<ResponsibleAI />} />
              <Route path="/evaluation" element={<Evaluation />} />
            </Routes>
          </Suspense>
        </main>
      </div>
    </Router>
  );
}

export default App;
