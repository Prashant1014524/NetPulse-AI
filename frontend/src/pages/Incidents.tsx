import { FormEvent, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import axios from 'axios';
import api from '../services/api';

const statuses = {
  open: 'Open', investigating: 'Investigating', awaiting_information: 'Awaiting information', resolved: 'Resolved', closed: 'Closed',
};
type Status = keyof typeof statuses;
const next: Record<Status, Status[]> = {
  open: ['investigating'], investigating: ['awaiting_information', 'resolved'],
  awaiting_information: ['investigating', 'resolved'], resolved: ['closed', 'investigating'], closed: ['investigating'],
};
type Source = { documentId: string; title: string; page: number; excerpt: string };
type Claim = { text: string; sources: number[] };
type Resolution = { notes: string; evidence: string; verifiedAt: string };
type Summary = { _id: string; title: string; status: Status };
type Incident = Summary & {
  evidence?: { question: string; claims: Claim[]; sources: Source[] };
  suggestions: Claim[];
  resolution?: Resolution;
  timeline: { status: Status; at: string; resolution?: Resolution }[];
};

export default function Incidents() {
  const { id } = useParams();
  const [items, setItems] = useState<Summary[]>([]);
  const [incident, setIncident] = useState<Incident>();
  const [status, setStatus] = useState<Status | ''>('');
  const [preview, setPreview] = useState<{ title: string; page: number; content: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    const controller = new AbortController();
    const options = { signal: controller.signal };
    setIncident(undefined); setPreview(undefined); setStatus(''); setError('');
    setBusy(true);
    Promise.all([api.get<Summary[]>('/incidents', options),
      id ? api.get<Incident>('/incidents/' + id, options) : undefined])
      .then(([list, one]) => { if (!controller.signal.aborted) { setItems(list.data); setIncident(one?.data); } })
      .catch(() => { if (!controller.signal.aborted) setError('Could not open your incident.'); })
      .finally(() => { if (!controller.signal.aborted) setBusy(false); });
    return () => controller.abort();
  }, [id]);

  async function run(action: () => Promise<void>) {
    setBusy(true); setError('');
    try { await action(); }
    catch (err) { setError(axios.isAxiosError(err) ? err.response?.data?.error || 'Request failed.' : 'Request failed.'); }
    finally { setBusy(false); }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void run(async () => {
      const { data } = await api.patch<Incident>('/incidents/' + id + '/status', {
        status, notes: values.get('notes'), verificationEvidence: values.get('verification'), verified: values.has('verified'),
      });
      setIncident(data); setStatus('');
      setItems(current => current.map(item => item._id === data._id ? data : item));
    });
  }

  const sources = incident?.evidence?.sources || [];
  function showSource(source: Source) {
    return run(async () => setPreview((await api.get('/knowledge/documents/' + source.documentId, { params: { page: source.page } })).data));
  }
  function claims(entries: Claim[]) {
    return entries.map((claim, index) => <p className="break-words" key={index}>{claim.text} {claim.sources.map(number =>
      sources[number - 1] && <button key={number} disabled={busy} className="text-cyan-300"
        onClick={() => void showSource(sources[number - 1])}>[{number}]</button>
    )}</p>);
  }

  return <div className="mx-auto max-w-6xl space-y-5 p-4 text-slate-200 sm:p-8">
    <h1 className="text-2xl font-semibold">Incidents</h1>
    {error && <p role="alert" className="text-amber-300">{error}</p>}
    {busy && <p role="status" className="text-sm text-slate-400">Working…</p>}
    <div className="grid gap-4 md:grid-cols-[16rem_minmax(0,1fr)]">
      <aside className="card-elevated p-4">
        <h2 className="mb-3 font-semibold">Your incidents</h2>
        {items.length ? <ul className="space-y-3">{items.map(item => <li key={item._id}>
          <Link to={'/incidents/' + item._id} className="break-words text-cyan-300">{item.title}</Link>
          <p className="text-sm text-slate-400">{statuses[item.status]}</p>
        </li>)}</ul> : <p>Create an incident from <Link className="text-cyan-300" to="/chat">Troubleshooting Chat</Link>.</p>}
      </aside>
      {incident && <section key={incident._id} className="card-elevated min-w-0 space-y-5 p-5">
        <header><h2 className="break-words text-xl font-semibold">{incident.title}</h2><p>{statuses[incident.status]}</p></header>
        <section className="space-y-2">
          <h3 className="font-semibold">Chat evidence</h3>
          <p className="break-words">{incident.evidence?.question}</p>
          {incident.evidence?.claims.length ? <><p className="text-sm text-slate-400">AI findings from the chat</p>{claims(incident.evidence.claims)}</> : null}
          {sources.map((source, index) => <div key={index}>
            <button disabled={busy} className="break-words text-left text-cyan-300" onClick={() => void showSource(source)}>[{index + 1}] {source.title} · Page {source.page}</button>
            <p className="whitespace-pre-wrap break-words text-sm text-slate-400">{source.excerpt}</p>
          </div>)}
          {sources.length > 0 && <button disabled={busy} className="btn-secondary" onClick={() => void run(async () => {
            setIncident((await api.post<Incident>('/incidents/' + id + '/suggestions', {}, { timeout: 25_000 })).data);
          })}>Suggest verification checks with AI</button>}
          {incident.suggestions.length > 0 && <><h4 className="font-semibold">AI verification suggestions</h4>{claims(incident.suggestions)}</>}
        </section>
        <form onSubmit={save} className="space-y-3">
          <label className="block">Change status
            <select value={status} onChange={event => setStatus(event.target.value as Status | '')} className="ml-2 rounded bg-slate-800 p-2">
              <option value="">Choose status</option>
              {next[incident.status].map(value => <option value={value} key={value}>{statuses[value]}</option>)}
            </select>
          </label>
          {status === 'resolved' && <>
            <label className="block">Resolution notes<textarea name="notes" required maxLength={4000} className="block w-full rounded bg-slate-800 p-2" /></label>
            <label className="block">Verification evidence<textarea name="verification" required maxLength={4000} className="block w-full rounded bg-slate-800 p-2" /></label>
            <label className="block"><input name="verified" type="checkbox" required className="mr-2" />I verified the resolution</label>
          </>}
          <button className="btn-primary" disabled={busy || !status}>Save status</button>
        </form>
        {incident.resolution && <section className="space-y-2"><h3 className="font-semibold">Verified resolution</h3>
          <p className="whitespace-pre-wrap break-words">{incident.resolution.notes}</p>
          <p className="whitespace-pre-wrap break-words">{incident.resolution.evidence}</p>
        </section>}
        <section><h3 className="font-semibold">Timeline</h3><ol className="mt-2 space-y-2 text-sm">
          {incident.timeline.map((entry, index) => <li key={index}>
            {statuses[entry.status]} · {new Date(entry.at).toLocaleString()}
            {entry.resolution && <p className="whitespace-pre-wrap break-words text-slate-400">{entry.resolution.notes} · {entry.resolution.evidence}</p>}
          </li>)}
        </ol></section>
      </section>}
    </div>
    {preview && <section className="card-elevated space-y-2 p-5">
      <button className="float-right" onClick={() => setPreview(undefined)}>Close</button>
      <h2>{preview.title} · Page {preview.page}</h2>
      <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words">{preview.content}</pre>
    </section>}
  </div>;
}
