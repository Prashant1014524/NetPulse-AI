import { FormEvent, ReactNode, useEffect, useState } from 'react';
import api from '../services/api';

export default function AccountGate({ children }: { children: ReactNode }) {
  const [account, setAccount] = useState<string>();
  const [checking, setChecking] = useState(true);
  const [register, setRegister] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    api.get('/auth/me').then(({ data }) => setAccount(data.email)).catch(() => {})
      .finally(() => setChecking(false));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    try {
      const { data } = await api.post(register ? '/auth/register' : '/auth/login', {
        email: values.get('email'), password: values.get('password'),
      });
      setAccount(data.email);
    } catch {
      setError(register ? 'Could not create the account. Check the email or try signing in.' : 'Could not sign in. Check your credentials and try again.');
    } finally {
      setBusy(false);
    }
  }

  if (checking) return <p role="status" className="p-8 text-slate-300">Checking your session…</p>;
  if (account) return (
    <div className="flex h-screen flex-col">
      <header className="flex items-center justify-end gap-4 px-5 py-2 text-sm text-slate-300">
        <span>{account}</span>
        <button className="btn-secondary" type="button" onClick={async () => {
          try { await api.post('/auth/logout'); setAccount(undefined); setError(''); }
          catch { setError('Could not sign out. Try again.'); }
        }}>Sign out</button>
        {error && <span role="alert">{error}</span>}
      </header>
      {children}
    </div>
  );
  return (
    <main className="mx-auto mt-20 max-w-md p-6">
      <form onSubmit={submit} className="card-elevated space-y-4 p-6">
        <h1 className="text-xl font-semibold text-white">{register ? 'Create a NetPulse account' : 'Sign in to NetPulse'}</h1>
        <label className="block text-sm text-slate-300">Email
          <input className="mt-1 w-full rounded bg-slate-800 p-2" name="email" type="email" autoComplete="username" required />
        </label>
        <label className="block text-sm text-slate-300">Password
          <input className="mt-1 w-full rounded bg-slate-800 p-2" name="password" type="password" minLength={12} maxLength={128} autoComplete={register ? 'new-password' : 'current-password'} required />
        </label>
        {error && <p role="alert" className="text-sm text-amber-300">{error}</p>}
        <button className="btn-primary" disabled={busy}>{register ? 'Create account' : 'Sign in'}</button>
        <button className="block text-sm text-blue-400" type="button" onClick={() => { setRegister(!register); setError(''); }}>
          {register ? 'Already have an account? Sign in' : 'Create an account'}
        </button>
      </form>
    </main>
  );
}
