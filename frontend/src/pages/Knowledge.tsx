import { FormEvent, useEffect, useState } from 'react';
import axios from 'axios';
import api from '../services/api';

type Document = { _id: string; title: string };
type Source = { documentId: string; title: string; excerpt: string; page?: number; retrieval?: 'hybrid' };
type Answer = { sources: Source[]; mode?: 'generated' | 'extractive'; claims?: { text: string; sources: number[] }[] };

export default function Knowledge() {
  const [documents, setDocuments] = useState<Document[]>([]);
  const [preview, setPreview] = useState<(Document & { content: string; page?: number })>();
  const [answer, setAnswer] = useState<Answer>();
  const sources = answer?.sources;
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(true);
  const refresh = async () => setDocuments((await api.get<Document[]>('/knowledge/documents')).data);
  useEffect(() => {
    refresh().catch(() => setError('Could not load your documents.')).finally(() => setBusy(false));
  }, []);

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setError('');
    try { await operation(); }
    catch (err) {
      setError(axios.isAxiosError(err) && typeof err.response?.data?.error === 'string'
        ? err.response.data.error : err instanceof Error && !axios.isAxiosError(err) ? err.message : 'Request failed. Try again.');
    } finally { setBusy(false); }
  }

  function upload(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    void run(async () => {
      const file = data.get('file') as File;
      if (/\.pdf$/i.test(file.name)) {
        if (file.size > 180_000) throw new Error('Choose a PDF up to 180 KB.');
        const bytes = new Uint8Array(await file.arrayBuffer());
        const pdfBase64 = btoa(Array.from(bytes, byte => String.fromCharCode(byte)).join(''));
        await api.post('/knowledge/documents', { title: file.name, pdfBase64 }, { timeout: 15_000 });
        form.reset();
        await refresh();
        return;
      }
      if (!/\.(txt|md|json)$/i.test(file.name) || file.size > 60_000) throw new Error('Choose a TXT, Markdown or JSON file up to 60 KB.');
      const content = await file.text();
      if (/\.json$/i.test(file.name)) {
        try { JSON.parse(content); } catch { throw new Error('The file contains invalid JSON.'); }
      }
      await api.post('/knowledge/documents', { title: file.name, content });
      form.reset();
      await refresh();
    });
  }

  function ask(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const data = new FormData(event.currentTarget);
    setAnswer(undefined);
    void run(async () => setAnswer((await api.post<Answer>('/knowledge/answer', {
      question: data.get('question'), generate: data.has('generate'),
    }, { timeout: 25_000 })).data));
  }

  const open = (id: string, page?: number) => run(async () => {
    setPreview((await api.get('/knowledge/documents/' + id, { params: { page } })).data);
  });

  return (
    <div className="mx-auto max-w-5xl space-y-6 p-4 sm:p-8 text-slate-200">
      <h1 className="text-2xl font-semibold">Knowledge Base</h1>
      {error && <p role="alert" className="text-amber-300">{error}</p>}
      {busy && <p role="status" className="text-sm text-slate-400">Working…</p>}
      <section className="card-elevated p-6 space-y-4">
        <h2 className="font-semibold">Your documents</h2>
        <form onSubmit={upload} className="flex flex-wrap items-end gap-3">
          <label className="text-sm">PDF up to 180 KB, or TXT, Markdown or JSON up to 60 KB
            <input className="block mt-2" name="file" type="file" accept=".pdf,.txt,.md,.json" required />
          </label>
          <button className="btn-primary" disabled={busy}>Upload document</button>
        </form>
        {!documents.length && <p className="text-sm text-slate-400">Upload a document to start.</p>}
        <ul className="divide-y divide-slate-800">
          {documents.map(doc => <li key={doc._id} className="flex items-center justify-between gap-3 py-2">
            <button disabled={busy} onClick={() => void open(doc._id)} className="break-all text-left text-cyan-300">{doc.title}</button>
            <button disabled={busy} onClick={() => {
              if (!window.confirm('Delete this document?')) return;
              void run(async () => {
                await api.delete('/knowledge/documents/' + doc._id);
                setPreview(undefined);
                setAnswer(undefined);
                await refresh();
              });
            }} className="text-sm text-slate-400" aria-label={'Delete ' + doc.title}>Delete</button>
          </li>)}
        </ul>
      </section>
      <section className="card-elevated p-6 space-y-4">
        <h2 className="font-semibold">Ask your documents</h2>
        <form onSubmit={ask} className="space-y-3">
          <label className="block text-sm">Question<input name="question" maxLength={500} required className="mt-2 w-full rounded bg-slate-800 p-2" /></label>
          <label className="block text-sm"><input type="checkbox" name="generate" className="mr-2" />Generate with AI using the selected excerpts and the configured model provider</label>
          <button className="btn-primary" disabled={busy}>Find answer</button>
        </form>
        {answer?.mode === 'extractive' && <p className="text-sm text-slate-400">AI generation unavailable. Showing matching passages.</p>}
        {sources?.some(source => source.retrieval === 'hybrid') && <p className="text-sm text-slate-400">Sources matched by keywords and meaning</p>}
        {answer?.claims?.map((claim, index) => (
          <p key={index}>{claim.text} {claim.sources.map(id => {
            const source = answer.sources[id - 1];
            return <button key={id} className="ml-1 text-cyan-300" disabled={busy}
              onClick={() => void open(source.documentId, source.page)} aria-label={`Open source ${id}`}>[{id}]</button>;
          })}</p>
        ))}
        {sources && (sources.length ? <ol className="space-y-4">{sources.map((source, index) =>
          <li key={index} className="border-l border-cyan-700 pl-4">
            <blockquote className="whitespace-pre-wrap break-words">{source.excerpt}</blockquote>
            <button disabled={busy} className="text-sm text-cyan-300" onClick={() => void open(source.documentId, source.page)}>Source {index + 1} · {source.title}{source.page ? ` · Page ${source.page}` : ''}</button>
          </li>)}</ol> : <p>No supporting passage found in your documents.</p>)}
      </section>
      {preview && <section className="card-elevated p-6 space-y-3">
        <div className="flex justify-between gap-4"><h2 className="break-all font-semibold">{preview.title}{preview.page ? ` · Page ${preview.page}` : ''}</h2><button onClick={() => setPreview(undefined)}>Close</button></div>
        <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words text-sm">{preview.content}</pre>
      </section>}
    </div>
  );
}
