import { useEffect, useState } from 'react';
import { CartesianGrid, Legend, Line, LineChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import TrafficForecast, { Forecast } from '../components/TrafficForecast';

interface Sample {
  timestamp: string;
  cpuPercent: number;
  bandwidthPercent: number;
  latencyMs: number;
  packetLossPercent: number;
  scenario: 'normal' | 'congestion' | 'cpu_spike' | 'packet_loss';
  anomalous: boolean;
  modelVersion?: string;
  detectors?: Record<string, { anomalous: boolean; score: number }>;
  fault?: { category: string; probability: number; modelVersion: string };
}

interface Evaluation {
  samples: { test: number };
  selectedAnomaly: string;
  selectedClassifier: string;
  anomaly: Record<string, { test: { f1: number; precision: number; recall: number } }>;
  classification: Record<string, { test: { macroF1: number; accuracy: number } }>;
}

interface ForecastDemo {
  forecast: Forecast;
  evaluation: { testWindows: number; models: Record<string, { test: { mae: number; rmse: number } }> };
}

const minute = (timestamp: string) => timestamp.slice(11, 16);
const displayName = (name: string) => name.replace(/_/g, ' ');
const percentage = (value: number) => `${(value * 100).toFixed(1)}%`;

export default function Monitoring() {
  const [samples, setSamples] = useState<Sample[]>([]);
  const [seed, setSeed] = useState(42);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);
  const [detector, setDetector] = useState('');
  const [evaluation, setEvaluation] = useState<Evaluation>();
  const [forecastDemo, setForecastDemo] = useState<ForecastDemo>();
  const [forecastError, setForecastError] = useState(false);
  const [forecastLoading, setForecastLoading] = useState(false);

  useEffect(() => {
    const request = new AbortController();
    fetch(`/api/monitoring/simulation?seed=${seed}`, { signal: request.signal })
      .then((response) => {
        if (!response.ok) throw new Error('Simulation unavailable');
        return response.json() as Promise<Sample[]>;
      })
      .then((data) => { if (!request.signal.aborted) setSamples(data); })
      .catch(() => { if (!request.signal.aborted) setError(true); })
      .finally(() => { if (!request.signal.aborted) setLoading(false); });
    return () => request.abort();
  }, [seed]);

  const defaultDetector = samples[0]?.modelVersion;
  useEffect(() => {
    if (!defaultDetector) return;
    const request = new AbortController();
    fetch('/api/monitoring/models', { signal: request.signal })
      .then(response => response.ok ? response.json() as Promise<Evaluation> : undefined)
      .then(data => { if (!request.signal.aborted) setEvaluation(data); })
      .catch(() => { if (!request.signal.aborted) setEvaluation(undefined); });
    return () => request.abort();
  }, [defaultDetector]);
  const activeDetector = detector || defaultDetector || '';
  const anomalies = samples.filter(sample => sample.detectors?.[activeDetector]?.anomalous ?? sample.anomalous);

  async function loadForecast() {
    setForecastLoading(true);
    setForecastError(false);
    try {
      const response = await fetch('/api/monitoring/forecast');
      if (!response.ok) throw new Error('Forecast unavailable');
      setForecastDemo(await response.json() as ForecastDemo);
    } catch { setForecastError(true); }
    finally { setForecastLoading(false); }
  }
  return (
    <div className="mx-auto max-w-6xl space-y-6 p-4 sm:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-slate-100">Network Monitoring</h1>
          <p className="mt-2 text-sm text-slate-400">Simulated telemetry for one lab device, sampled every minute.</p>
        </div>
        <button className="btn-primary" type="button" disabled={loading} onClick={() => {
          setLoading(true);
          setError(false);
          setSeed((value) => (value + 1) % 1_000_000);
        }}>Generate simulation</button>
      </header>
      {loading ? <p role="status" className="text-slate-400">Generating simulated telemetry…</p> : error ? (
        <p role="alert" className="text-amber-300">Simulation unavailable. Generate a new run to try again.</p>
      ) : (
        <>
          <section className="card-elevated p-4 sm:p-6" aria-label="Simulated CPU and bandwidth utilization chart">
            <h2 className="mb-4 font-semibold text-slate-200">CPU and bandwidth utilization</h2>
            <div className="h-72">
              <ResponsiveContainer width="100%" height="100%">
                <LineChart data={samples}>
                  <CartesianGrid stroke="#243247" strokeDasharray="3 3" />
                  <XAxis dataKey="timestamp" tickFormatter={minute} stroke="#94a3b8" minTickGap={35} />
                  <YAxis domain={[0, 100]} unit="%" stroke="#94a3b8" />
                  <Tooltip labelFormatter={(label) => `${minute(String(label))} UTC`} contentStyle={{ background: '#111827' }} />
                  <Legend />
                  <Line dataKey="cpuPercent" name="CPU" stroke="#22d3ee" dot={false} isAnimationActive={false} />
                  <Line dataKey="bandwidthPercent" name="Bandwidth" stroke="#a78bfa" dot={false} isAnimationActive={false} />
                </LineChart>
              </ResponsiveContainer>
            </div>
          </section>
          <section className="card-elevated overflow-auto p-4 sm:p-6">
            {defaultDetector && <label className="mb-3 flex flex-wrap items-center gap-2 text-sm">
              Anomaly detector
              <select value={activeDetector} onChange={event => setDetector(event.target.value)} className="rounded bg-slate-800 p-1">
                {Object.keys(samples[0]?.detectors || {}).map(name => <option key={name} value={name}>{name}</option>)}
              </select>
            </label>}
            <h2 className="mb-4 font-semibold text-slate-200">Detected anomalies ({anomalies.length})</h2>
            {anomalies.length ? (
              <table className="w-full text-left text-sm text-slate-300">
                <thead><tr className="text-slate-400">
                  <th scope="col">Time (UTC)</th><th scope="col">Simulated event</th>
                  {defaultDetector && <th scope="col">Model prediction</th>}
                  <th scope="col">Latency</th><th scope="col">Packet loss</th>
                </tr></thead>
                <tbody>{anomalies.map((sample) => (
                  <tr key={sample.timestamp} className="border-t border-slate-800">
                    <td className="py-2">{minute(sample.timestamp)}</td><td>{displayName(sample.scenario)}</td>
                    {sample.fault && <td>{displayName(sample.fault.category)} · {percentage(sample.fault.probability)}</td>}
                    <td>{sample.latencyMs.toFixed(1)} ms</td><td>{sample.packetLossPercent.toFixed(2)}%</td>
                  </tr>
                ))}</tbody>
              </table>
            ) : <p className="text-slate-400">No anomalies detected in this simulation.</p>}
          </section>
          {evaluation && <section className="card-elevated p-4 text-sm text-slate-300 sm:p-6">
            <h2 className="mb-2 font-semibold text-slate-200">Model performance on synthetic data</h2>
            <p className="mb-3">Held-out test set · {evaluation.samples.test} readings</p>
            <div className="grid gap-5 sm:grid-cols-2">
              <ul className="space-y-1" aria-label="Anomaly detection benchmark">
                {Object.entries(evaluation.anomaly).map(([name, { test }]) =>
                  <li key={name}>{name}{name === evaluation.selectedAnomaly ? ' (default)' : ''} · F1 {percentage(test.f1)}</li>)}
              </ul>
              <ul className="space-y-1" aria-label="Fault classification benchmark">
                {Object.entries(evaluation.classification).map(([name, { test }]) =>
                  <li key={name}>{name}{name === evaluation.selectedClassifier ? ' (active)' : ''} · Macro F1 {percentage(test.macroF1)}</li>)}
              </ul>
            </div>
          </section>}
          {defaultDetector && <section className="card-elevated space-y-3 p-4 text-sm text-slate-300 sm:p-6">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="font-semibold text-slate-200">Traffic forecasting</h2>
              <button type="button" className="btn-primary" disabled={forecastLoading} onClick={() => void loadForecast()}>
                {forecastLoading ? 'Forecasting…' : 'Run synthetic example'}
              </button>
            </div>
            {forecastError && <p role="alert" className="text-amber-300">Forecast unavailable. Try again.</p>}
            {forecastDemo && <>
              <TrafficForecast forecast={forecastDemo.forecast} />
              <p>Held-out synthetic test · {forecastDemo.evaluation.testWindows} windows · errors in percentage points</p>
              <ul className="space-y-1">{Object.entries(forecastDemo.evaluation.models).map(([name, { test }]) =>
                <li key={name}>{name} · MAE {test.mae.toFixed(2)} · RMSE {test.rmse.toFixed(2)}</li>)}</ul>
            </>}
          </section>}
        </>
      )}
    </div>
  );
}
