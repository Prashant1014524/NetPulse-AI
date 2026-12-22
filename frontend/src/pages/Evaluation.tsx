import React, { useEffect, useMemo, useState } from 'react';
import { BarChart, Bar, XAxis, YAxis, Tooltip, ResponsiveContainer, Cell, PieChart, Pie } from 'recharts';
import { BarChart3, CheckCircle2, ShieldAlert, Cpu, Layers, FileText } from 'lucide-react';
import type { LucideIcon } from 'lucide-react';
import { getAuditLogs, getCases, getDashboardStats, getEvaluation } from '../services/api';
import type { AuditLog, DashboardStats, EvaluationData, NetworkCase } from '../types';

const SEVERITY_COLORS: Record<string, string> = {
  critical: '#f43f5e', high: '#f97316', medium: '#eab308', low: '#06b6d4',
};
const DECISION_COLORS: Record<string, string> = {
  Approved: '#10b981', Corrected: '#f59e0b', Rejected: '#ef4444',
};

interface MetricCardProps {
  label: string;
  value: string;
  accent: string;
  icon: LucideIcon;
}

const Evaluation: React.FC = () => {
  const [stats, setStats] = useState<DashboardStats | null>(null);
  const [evaluation, setEvaluation] = useState<EvaluationData | null>(null);
  const [cases, setCases] = useState<NetworkCase[]>([]);
  const [audit, setAudit] = useState<AuditLog[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    Promise.all([getDashboardStats(), getEvaluation(), getCases(), getAuditLogs()])
      .then(([dashboardData, evaluationData, caseData, auditData]) => {
        setStats(dashboardData);
        setEvaluation(evaluationData);
        setCases(caseData);
        setAudit(auditData);
      })
      .finally(() => setLoading(false));
  }, []);

  const categoryData = useMemo(() => Object.entries(stats?.categoryBreakdown || {}).map(([name, value]) => ({ name, value })), [stats]);
  const severityData = useMemo(() => Object.entries(stats?.severityBreakdown || {}).map(([name, value]) => ({ name, value })), [stats]);
  const osiData = useMemo(() => {
    const counts: Record<string, number> = {};
    cases.forEach((networkCase) => {
      counts[networkCase.osiLayer] = (counts[networkCase.osiLayer] || 0) + 1;
    });
    return Object.entries(counts).map(([name, value]) => ({ name, value }));
  }, [cases]);

  const totalReviews = evaluation?.totalReviews ?? 0;
  const reviewedCases = evaluation?.reviewedCases ?? 0;
  const decisions = evaluation?.decisionCounts ?? { approved: 0, corrected: 0, rejected: 0 };
  const approvalShare = totalReviews ? `${Math.round((decisions.approved / totalReviews) * 100)}%` : '—';
  const evidenceCoverage = cases.length
    ? `${Math.round((cases.filter((item) => item.showOutput.trim() && item.expectedFault.trim()).length / cases.length) * 100)}%`
    : '—';
  const decisionData = [
    { category: 'Approved', value: decisions.approved, color: DECISION_COLORS.Approved },
    { category: 'Corrected', value: decisions.corrected, color: DECISION_COLORS.Corrected },
    { category: 'Rejected', value: decisions.rejected, color: DECISION_COLORS.Rejected },
  ];

  return (
    <div className="p-8 max-w-[1400px] mx-auto">
      <div className="mb-8">
        <div className="flex items-center gap-3 mb-2">
          <div className="w-10 h-10 rounded-xl bg-blue-500/10 border border-blue-500/20 flex items-center justify-center">
            <BarChart3 className="w-5 h-5 text-blue-400" />
          </div>
          <div>
            <h1 className="text-2xl font-bold text-white tracking-tight">Review Outcomes &amp; Evaluation</h1>
            <p className="text-sm text-slate-400">Counts are computed from the case library and saved human reviews.</p>
          </div>
        </div>
      </div>

      <div className="grid grid-cols-2 lg:grid-cols-5 gap-4 mb-8">
        <MetricCard label="Practice cases" value={`${stats?.totalCases ?? cases.length}`} accent="blue" icon={FileText} />
        <MetricCard label="Cases with evidence" value={evidenceCoverage} accent="cyan" icon={Cpu} />
        <MetricCard label="Cases reviewed" value={`${reviewedCases} / ${stats?.totalCases ?? cases.length}`} accent="emerald" icon={CheckCircle2} />
        <MetricCard label="Review actions" value={`${totalReviews}`} accent="violet" icon={Layers} />
        <MetricCard label="Approval share" value={approvalShare} accent="amber" icon={ShieldAlert} />
      </div>

      <div className="card-elevated px-5 py-4 mb-8 border border-amber-500/20">
        <p className="text-sm text-slate-300">
          {loading ? 'Loading review data…' : 'Diagnostic accuracy is not reported: this project does not include a labeled benchmark dataset. Approval share describes reviewer choices, not model correctness.'}
        </p>
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 mb-8">
        <ChartPanel title="Recorded review decisions">
          {totalReviews === 0 ? <EmptyChart text="No saved review decisions yet." /> : <div className="h-64 flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={decisionData} cx="50%" cy="50%" innerRadius={55} outerRadius={90} paddingAngle={4} dataKey="value" stroke="none">
                  {decisionData.map((entry) => <Cell key={entry.category} fill={entry.color} />)}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: '#0f1729', borderColor: '#1a2a4a', borderRadius: 8, fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
            <div className="ml-4 space-y-3">
              {decisionData.map((entry) => <div key={entry.category} className="flex items-center gap-2 text-xs text-slate-300"><span className="w-2.5 h-2.5 rounded-full" style={{ backgroundColor: entry.color }} />{entry.category}<strong>{entry.value}</strong></div>)}
            </div>
          </div>}
        </ChartPanel>

        <ChartPanel title="Cases by network category">
          {categoryData.length === 0 ? <EmptyChart text="No case category data is available." /> : <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={categoryData} layout="vertical" margin={{ left: 110, right: 20, top: 5, bottom: 5 }}>
                <XAxis type="number" stroke="#334155" tick={{ fill: '#64748b', fontSize: 11 }} />
                <YAxis type="category" dataKey="name" stroke="#334155" tick={{ fill: '#94a3b8', fontSize: 11 }} width={105} />
                <Tooltip contentStyle={{ backgroundColor: '#0f1729', borderColor: '#1a2a4a', borderRadius: 8, fontSize: 12 }} />
                <Bar dataKey="value" fill="#06b6d4" radius={[0, 4, 4, 0]} barSize={16} />
              </BarChart>
            </ResponsiveContainer>
          </div>}
        </ChartPanel>

        <ChartPanel title="Cases by OSI layer">
          {osiData.length === 0 ? <EmptyChart text="No OSI layer data is available." /> : <div className="h-64">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={osiData} margin={{ left: 0, right: 20, top: 5, bottom: 5 }}>
                <XAxis dataKey="name" stroke="#334155" tick={{ fill: '#94a3b8', fontSize: 10 }} />
                <YAxis stroke="#334155" tick={{ fill: '#64748b', fontSize: 11 }} />
                <Tooltip contentStyle={{ backgroundColor: '#0f1729', borderColor: '#1a2a4a', borderRadius: 8, fontSize: 12 }} />
                <Bar dataKey="value" fill="#8b5cf6" radius={[4, 4, 0, 0]} barSize={24} />
              </BarChart>
            </ResponsiveContainer>
          </div>}
        </ChartPanel>

        <ChartPanel title="Case severity distribution">
          {severityData.length === 0 ? <EmptyChart text="No severity data is available." /> : <div className="h-64 flex items-center justify-center">
            <ResponsiveContainer width="100%" height="100%">
              <PieChart>
                <Pie data={severityData} cx="50%" cy="50%" innerRadius={55} outerRadius={90} paddingAngle={4} dataKey="value" stroke="none">
                  {severityData.map((entry) => <Cell key={entry.name} fill={SEVERITY_COLORS[entry.name.toLowerCase()] || '#64748b'} />)}
                </Pie>
                <Tooltip contentStyle={{ backgroundColor: '#0f1729', borderColor: '#1a2a4a', borderRadius: 8, fontSize: 12 }} />
              </PieChart>
            </ResponsiveContainer>
          </div>}
        </ChartPanel>
      </div>

      <ChartPanel title={`Recent audit records (${audit.length})`}>
        {audit.length === 0 ? <EmptyChart text="Review decisions will appear here after a case is reviewed." /> : <div className="overflow-x-auto">
          <table className="w-full text-sm text-left text-slate-300">
            <thead className="text-xs uppercase text-slate-500 border-b border-slate-700"><tr><th className="py-3">Case</th><th>Decision</th><th>Reviewer note</th><th>Time</th></tr></thead>
            <tbody>{audit.slice(0, 12).map((entry, index) => <tr key={entry._id || `${entry.caseId}-${entry.createdAt}-${index}`} className="border-b border-slate-800"><td className="py-3">{entry.caseId}</td><td className="capitalize">{entry.decision || entry.action || '—'}</td><td>{entry.reviewerNotes || entry.correctedDiagnosis || entry.details || '—'}</td><td>{entry.createdAt ? new Date(entry.createdAt).toLocaleString() : '—'}</td></tr>)}</tbody>
          </table>
        </div>}
      </ChartPanel>
    </div>
  );
};

const ChartPanel: React.FC<React.PropsWithChildren<{ title: string }>> = ({ title, children }) => (
  <section className="card-elevated p-6">
    <h3 className="text-sm font-semibold text-slate-300 uppercase tracking-wider mb-5">{title}</h3>
    {children}
  </section>
);

const EmptyChart: React.FC<{ text: string }> = ({ text }) => (
  <div className="h-64 flex items-center justify-center text-sm text-slate-500">{text}</div>
);

const MetricCard: React.FC<MetricCardProps> = ({ label, value, accent, icon: Icon }) => {
  const accents: Record<string, string> = {
    blue: 'text-blue-400 bg-blue-500/10 border-blue-500/20',
    cyan: 'text-cyan-400 bg-cyan-500/10 border-cyan-500/20',
    emerald: 'text-emerald-400 bg-emerald-500/10 border-emerald-500/20',
    violet: 'text-violet-400 bg-violet-500/10 border-violet-500/20',
    amber: 'text-amber-400 bg-amber-500/10 border-amber-500/20',
  };
  const classes = accents[accent] || accents.blue;
  return (
    <div className="card-elevated p-5 flex flex-col gap-3">
      <div className={`w-9 h-9 rounded-lg border flex items-center justify-center ${classes}`}><Icon className="w-4 h-4" /></div>
      <div><div className="text-2xl font-bold text-white tracking-tight">{value}</div><div className="text-[11px] text-slate-500 mt-1 leading-tight">{label}</div></div>
    </div>
  );
};

export default Evaluation;
