import { useState } from 'react';
import { Clapperboard } from 'lucide-react';

export default function Login({ login }: { login: (username: string, password: string) => Promise<string | undefined> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    setBusy(true);
    setError('');
    const message = await login(String(fields.get('username')), String(fields.get('password')));
    if (message) {
      setError(message);
      setBusy(false);
    }
  }

  return <main className="login-page">
    <form className="modal" onSubmit={submit}>
      <div className="modal-heading"><div><div className="brand-icon"><Clapperboard size={21}/></div><h1>Accedi a Serie Roulette</h1></div></div>
      <label className="field-label">NOME UTENTE<input name="username" autoComplete="username" maxLength={64} required autoFocus/></label>
      <label className="field-label">PASSWORD<input name="password" type="password" autoComplete="current-password" required/></label>
      {error && <p role="alert">{error}</p>}
      <div className="modal-actions"><button className="primary-button" disabled={busy}>{busy ? 'Accesso in corso…' : 'Accedi'}</button></div>
    </form>
  </main>;
}
