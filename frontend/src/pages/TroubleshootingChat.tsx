import { FormEvent, useEffect, useState } from 'react';
import axios from 'axios';
import api from '../services/api';
import { useNavigate } from 'react-router-dom';
import TrafficForecast, { Forecast } from '../components/TrafficForecast';

interface Source { documentId: string; title: string; page: number; excerpt: string }
interface ChatSummary { _id: string; title: string }
interface Chat extends ChatSummary {
  turns: { question: string; mode: string; claims: { text: string; sources: number[] }[]; sources: Source[];
    ruleStatus?: string; ruleFindings?: { rule: string; message: string; evidence: string }[];
    logEvents?: { facility: string; severity: number; event: string; timestamp?: string; interface?: string }[];
    relatedIncidents?: { incidentId: string; title: string; resolution: string }[];
    workflow?: {
      trace: string[];
      intent: string;
      fault?: { category: string; basis?: string };
      recommendation?: string;
      missingInformation?: string;
      anomaly?: { anomalous: boolean; modelVersion: string; abnormalMetrics: { metric: string; observed: number; baseline: number }[] };
      telemetryFault?: { category: string; probability: number; modelVersion: string; trainingDataset: string };
      forecast?: Forecast;
      logPredictions?: { line: number; selected: string;
        models: Record<string, { category: string; probability: number | null }> }[];
      verification?: { detail: string };
    } }[];
}

export default function TroubleshootingChat() {
  const navigate = useNavigate();
  const [history, setHistory] = useState<ChatSummary[]>([]);
  const [chat, setChat] = useState<Chat>();
  const [question, setQuestion] = useState('');
  const [log, setLog] = useState('');
  const [afterLog, setAfterLog] = useState('');
  const [telemetryText, setTelemetryText] = useState('');
  const [preview, setPreview] = useState<{ title: string; page: number; content: string }>();
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState('');

  const refresh = async () => setHistory((await api.get<ChatSummary[]>('/chats')).data);
  useEffect(() => {
    refresh().catch(() => setError('Could not load your chats.')).finally(() => setBusy(false));
  }, []);

  async function run(action: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await action(); }
    catch (err) {
      const response = axios.isAxiosError(err) ? err.response : undefined;
      setError(response?.data?.error || (response?.status === 404 ? 'This conversation or source page is unavailable.' : 'Request failed. Try again.'));
    } finally { setBusy(false); }
  }

  async function open(id: string) {
    const { data } = await api.get<Chat>('/chats/' + id);
    setChat(data);
    setPreview(undefined);
    setQuestion('');
    setLog('');
    setAfterLog('');
    setTelemetryText('');
  }

  function send(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!chat || !question.trim()) return;
    const generate = new FormData(event.currentTarget).has('generate');
    let telemetry: unknown;
    if (telemetryText.trim()) {
      try { telemetry = JSON.parse(telemetryText); }
      catch { setError('Enter telemetry as valid JSON.'); return; }
    }
    void run(async () => {
      const { data } = await api.post<Chat>(`/chats/${chat._id}/turns`, { question, log, afterLog, telemetry, generate }, { timeout: 45_000 });
      setChat(data);
      setQuestion('');
      setLog('');
      setAfterLog('');
      setTelemetryText('');
      await refresh();
    });
  }

  const showSource = (source: Source) => run(async () => {
    const { data } = await api.get('/knowledge/documents/' + source.documentId, { params: { page: source.page } });
    setPreview(data);
  });

  return (
    <div className="mx-auto max-w-6xl space-y-5 p-4 text-slate-200 sm:p-8">
      <h1 className="text-2xl font-semibold">Troubleshooting Chat</h1>
      {error && <p role="alert" className="text-amber-300">{error}</p>}
      {busy && <p role="status" className="text-sm text-slate-400">Working…</p>}
      <div className="grid gap-4 md:grid-cols-[15rem_minmax(0,1fr)]">
        <aside className="card-elevated space-y-3 p-4">
          <button className="btn-primary" disabled={busy} onClick={() => void run(async () => {
            setChat((await api.post<Chat>('/chats')).data); setQuestion(''); setLog('');
            setAfterLog(''); setTelemetryText(''); setPreview(undefined); await refresh();
          })}>New conversation</button>
          <ul className="space-y-2">
            {history.map(item => <li key={item._id}>
              <button className="break-words text-left text-sm text-cyan-300" disabled={busy} aria-current={chat?._id === item._id ? 'true' : undefined}
                onClick={() => void run(() => open(item._id))}>{item.title}</button>
            </li>)}
          </ul>
        </aside>
        <section className="card-elevated min-w-0 space-y-5 p-5">
          {!chat ? <p>Start a conversation to ask about your uploaded PDFs.</p> : <>
            <header className="flex items-center justify-between gap-3">
              <h2 className="break-words font-semibold">{chat.title}</h2>
              <div className="flex flex-wrap gap-3">
              <button disabled={busy || !chat.turns.length} className="text-sm text-cyan-300" onClick={() => void run(async () => {
                const { data } = await api.post('/incidents', { chatId: chat._id });
                navigate('/incidents/' + data._id);
              })}>Create or open incident</button>
              <button disabled={busy} className="shrink-0 text-sm text-slate-400" onClick={() => {
                if (!window.confirm('Delete this conversation and its history?')) return;
                void run(async () => { await api.delete('/chats/' + chat._id); setChat(undefined); setPreview(undefined); await refresh(); });
              }}>Delete conversation</button>
              </div>
            </header>
            {chat.turns.map((turn, index) => <article key={index} className="space-y-2 border-t border-slate-800 pt-4">
              <h3 className="whitespace-pre-wrap break-words font-medium">{turn.question}</h3>
              {turn.mode === 'insufficient_evidence' && !turn.workflow && <p className="text-slate-400">I couldn’t find enough supporting text in your PDFs.</p>}
              {turn.workflow && <section className="space-y-2 text-sm text-slate-300">
                {turn.workflow.fault?.basis && <p>Likely fault · {turn.workflow.fault.category.replace(/_/g, ' ')}</p>}
                {turn.workflow.recommendation && <p>{turn.workflow.recommendation}</p>}
                {turn.workflow.verification && <p>{turn.workflow.verification.detail}</p>}
                {turn.workflow.missingInformation && <p className="text-amber-300">{turn.workflow.missingInformation}</p>}
                {turn.workflow.anomaly && <>
                  <p>{turn.workflow.anomaly.anomalous ? 'Anomaly detected' : 'No anomaly detected'} · {turn.workflow.anomaly.modelVersion}</p>
                  {!!turn.workflow.anomaly.abnormalMetrics.length && <p>Metrics elevated above the statistical baseline · {
                    turn.workflow.anomaly.abnormalMetrics.map(item => item.metric).join(', ')}</p>}
                </>}
                {turn.workflow.telemetryFault && <p>Telemetry prediction · {turn.workflow.telemetryFault.category.replace(/_/g, ' ')}
                  {' · '}{(turn.workflow.telemetryFault.probability * 100).toFixed(0)}% model probability
                  {' · '}{turn.workflow.telemetryFault.modelVersion} (trained on synthetic data)</p>}
                {turn.workflow.forecast && <TrafficForecast forecast={turn.workflow.forecast} />}
                {!!turn.workflow.logPredictions?.length && <details open>
                  <summary className="cursor-pointer font-medium">Network log classification</summary>
                  <ul className="mt-2 space-y-1">{turn.workflow.logPredictions.map(item =>
                    <li key={item.line}>Line {item.line} · {Object.entries(item.models).map(([name, result]) =>
                      <span key={name} className={name === item.selected ? 'mr-3 font-semibold' : 'mr-3 text-slate-400'}>
                        {name} · {result.category}{result.probability !== null && ` (${Math.round(result.probability * 100)}%)`}
                      </span>)}</li>)}</ul>
                </details>}
                {!!turn.workflow.trace.length && <details>
                  <summary className="cursor-pointer">Tools used</summary>
                  <ul className="ml-5 list-disc">{turn.workflow.trace.map((name, toolIndex) =>
                    <li key={toolIndex}>{name.replace(/_/g, ' ')}</li>)}</ul>
                </details>}
              </section>}
              {turn.ruleStatus === 'unavailable' && <p className="text-sm text-amber-300">The lab log checker was unavailable.</p>}
              {!!turn.logEvents?.length && <section>
                <h4 className="font-medium">Parsed Cisco syslog events</h4>
                <ul className="space-y-1 text-sm text-slate-300">{turn.logEvents.map((event, eventIndex) =>
                  <li key={eventIndex}>{event.facility}-{event.severity}-{event.event}
                    {event.interface ? ` · ${event.interface}` : ''}{event.timestamp ? ` · ${event.timestamp}` : ''}</li>)}</ul>
              </section>}
              {turn.ruleStatus === 'checked' && <section>
                <h4 className="font-medium">Rule findings from this log</h4>
                {turn.ruleFindings?.length ? <ul className="space-y-1 text-sm text-slate-300">
                  {turn.ruleFindings.map((finding, findingIndex) => <li key={findingIndex}>
                    {finding.message} <span className="text-slate-400">{finding.evidence}</span>
                  </li>)}
                </ul> : <p className="text-sm text-slate-400">No rule matched this log.</p>}
              </section>}
              {!!turn.relatedIncidents?.length && <section>
                <h4 className="font-medium">Related incidents you verified</h4>
                <ul className="space-y-1 text-sm">{turn.relatedIncidents.map(item => <li key={item.incidentId}>
                  <a className="text-cyan-300" href={'/incidents/' + item.incidentId}>{item.title}</a>
                  <p className="break-words text-slate-400">{item.resolution}</p>
                </li>)}</ul>
              </section>}
              {turn.claims.map((claim, claimIndex) => <p key={claimIndex}>{claim.text} {claim.sources.map(id =>
                <button key={id} type="button" disabled={busy} className="ml-1 text-cyan-300" onClick={() => void showSource(turn.sources[id - 1])}>[{id}]</button>
              )}</p>)}
              {turn.sources.length > 0 && <ol className="space-y-2 text-sm">
                {turn.sources.map((source, sourceIndex) => <li key={sourceIndex} className="border-l border-slate-700 pl-3">
                  <button disabled={busy} className="break-words text-left text-cyan-300" onClick={() => void showSource(source)}>
                    [{sourceIndex + 1}] {source.title} · Page {source.page}
                  </button>
                  <p className="whitespace-pre-wrap break-words text-slate-400">{source.excerpt}</p>
                </li>)}
              </ol>}
            </article>)}
            <form onSubmit={send} className="space-y-3">
              <label className="block text-sm">Question or follow-up
                <textarea className="mt-2 w-full rounded bg-slate-800 p-2" value={question} maxLength={500} required onChange={event => setQuestion(event.target.value)} />
              </label>
              <label className="block text-sm">Lab log (optional)
                <textarea className="mt-2 w-full rounded bg-slate-800 p-2" value={log} maxLength={20000} onChange={event => setLog(event.target.value)} />
              </label>
              <details className="space-y-3 text-sm">
                <summary className="cursor-pointer">Verification logs and telemetry</summary>
                <label className="block">After-fix status output
                  <textarea className="mt-2 w-full rounded bg-slate-800 p-2" value={afterLog} maxLength={20000}
                    onChange={event => setAfterLog(event.target.value)} />
                </label>
                <label className="block">Telemetry JSON with history and sample
                  <textarea className="mt-2 w-full rounded bg-slate-800 p-2" value={telemetryText} maxLength={100000}
                    onChange={event => setTelemetryText(event.target.value)} />
                </label>
              </details>
              <label className="block text-sm"><input type="checkbox" name="generate" className="mr-2" />Use AI with recent questions, matching excerpts, and rule findings</label>
              <button className="btn-primary" disabled={busy || !question.trim()}>Send</button>
            </form>
          </>}
        </section>
      </div>
      {preview && <section className="card-elevated space-y-3 p-5">
        <div className="flex justify-between gap-3"><h2 className="break-all font-semibold">{preview.title} · Page {preview.page}</h2>
          <button onClick={() => setPreview(undefined)}>Close</button></div>
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words text-sm">{preview.content}</pre>
      </section>}
    </div>
  );
}
