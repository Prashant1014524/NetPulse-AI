import { lazy, Suspense } from 'react';
import { BrowserRouter as Router, Routes, Route, Navigate } from 'react-router-dom';
import Sidebar from './components/Sidebar';
import AccountGate from './components/AccountGate';

const Dashboard = lazy(() => import('./pages/Dashboard'));
const Cases = lazy(() => import('./pages/Cases'));
const CaseDetail = lazy(() => import('./pages/CaseDetail'));
const ResponsibleAI = lazy(() => import('./pages/ResponsibleAI'));
const Evaluation = lazy(() => import('./pages/Evaluation'));
const LiveTroubleshooter = lazy(() => import('./pages/LiveTroubleshooter'));
const LabSimulator = lazy(() => import('./pages/LabSimulator'));
const Monitoring = lazy(() => import('./pages/Monitoring'));
const Knowledge = lazy(() => import('./pages/Knowledge'));
const TroubleshootingChat = lazy(() => import('./pages/TroubleshootingChat'));
const Incidents = lazy(() => import('./pages/Incidents'));

function App() {
  return (
    <Router>
      <AccountGate>
      <div className="flex min-h-0 flex-1 overflow-hidden bg-[#060a13]">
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
              <Route path="/monitoring" element={<Monitoring />} />
              <Route path="/knowledge" element={<Knowledge />} />
              <Route path="/chat" element={<TroubleshootingChat />} />
              <Route path="/incidents/:id?" element={<Incidents />} />
              <Route path="/responsible-ai" element={<ResponsibleAI />} />
              <Route path="/evaluation" element={<Evaluation />} />
            </Routes>
          </Suspense>
        </main>
      </div>
      </AccountGate>
    </Router>
  );
}

export default App;
