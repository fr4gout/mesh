import { useEffect, useState, type FormEvent, type ReactNode, type ChangeEvent } from 'react';
import { api, useResource } from '../lib.ts';
import { Logo, Skeleton, useToast } from '../ui.tsx';
import { useApp } from '../App.tsx';
import { APP, HOUSE } from '../brand.ts';

function Shell({ children }: { children: ReactNode }) {
  return <div className="auth"><div className="card view"><Logo size={56} />{children}</div></div>;
}

export function Login({ onDone }: { onDone: () => void }) {
  const [u, setU] = useState(''); const [p, setP] = useState(''); const [err, setErr] = useState(''); const [busy, setBusy] = useState(false); const [show, setShow] = useState(false);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await api('/api/login', 'POST', { username: u, password: p }); onDone(); } catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <Shell>
      <h1>{APP}</h1>
      <p className="muted" style={{ marginBottom: 20 }}>{HOUSE}'s meals, bazar and bills. Log in with the name your admin gave you.</p>
      <form className="form" onSubmit={submit}>
        <label className="f">Username<input id="login-user" autoComplete="username" autoCapitalize="none" value={u} onChange={e => setU(e.target.value)} required /></label>
        <label className="f">Password<span className="pw"><input id="login-pass" type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={p} onChange={e => setP(e.target.value)} required /><button type="button" className="pw-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button></span></label>
        <div className="hint bad" role="alert">{err}</div>
        <button className="btn" disabled={busy}>{busy ? 'Opening…' : 'Log in'}</button>
      </form>
    </Shell>
  );
}

export function Setup({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ username: '', display: '', member: '', password: '' }); const [err, setErr] = useState('');
  const set = (k: keyof typeof f) => (e: ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  const submit = async (e: FormEvent) => { e.preventDefault(); try { await api('/api/setup', 'POST', f); onDone(); } catch (x) { setErr((x as Error).message); } };
  return (
    <Shell>
      <h1>First time here</h1>
      <p className="muted" style={{ marginBottom: 18 }}>Create the first admin login. You can add OHI and everyone else after this.</p>
      <form className="form" onSubmit={submit}>
        <div className="row">
          <label className="f">Username<input id="setup-user" autoCapitalize="none" value={f.username} onChange={set('username')} required placeholder="nabil" /></label>
          <label className="f">Your name<input id="setup-display" value={f.display} onChange={set('display')} required placeholder="Nabil" /></label>
        </div>
        <label className="f">Your name in the sheet<input id="setup-member" value={f.member} onChange={set('member')} placeholder="Nabil" /></label>
        <label className="f">Password (6+ characters)<input id="setup-pass" type="password" autoComplete="new-password" value={f.password} onChange={set('password')} required minLength={6} /></label>
        <div className="hint bad" role="alert">{err}</div>
        <button className="btn">Create admin and open</button>
      </form>
    </Shell>
  );
}

export function Account({ onLogout, forced, onChanged }: { onLogout: () => void; forced: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [cur, setCur] = useState(''); const [next, setNext] = useState(''); const [err, setErr] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr('');
    try { await api('/api/password', 'POST', { current: cur, next }); toast('Password changed'); setCur(''); setNext(''); onChanged(); } catch (x) { setErr((x as Error).message); }
  };
  return (
    <>
      <div className="head"><div><h1>My account</h1>{forced && <p className="sub">Pick your own password before you start.</p>}</div></div>
      <div className="grid">
        <section className="card">
          <h2 style={{ marginBottom: 14 }}>Change password</h2>
          <form className="form" onSubmit={submit}>
            <label className="f">{forced ? 'Password your admin gave you' : 'Current password'}<input id="pw-cur" type="password" autoComplete={forced ? 'off' : 'current-password'} autoCapitalize="none" value={cur} onChange={e => setCur(e.target.value)} required /></label>
            <label className="f">New password (6+ characters)<input id="pw-next" type="password" autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} required minLength={6} /></label>
            <div className="hint bad" role="alert">{err}</div>
            <button className="btn">Save new password</button>
          </form>
        </section>
        <Changes />
        <section className="card">
          <h2 style={{ marginBottom: 10 }}>This device</h2>
          <p className="muted" style={{ marginBottom: 14 }}>You stay logged in on this phone or PC for 60 days. On a phone, use “Add to Home Screen” from the browser menu to open it like an app.</p>
          <button className="btn ghost" onClick={onLogout}>Log out</button>
        </section>
      </div>
    </>
  );
}

/** Every change that touched your numbers: who did it and when. */
function Changes() {
  const { me, version } = useApp();
  const list = useResource<{ at: string; who: string; action: string; detail: string }[]>('/api/changes', 0);
  useEffect(() => { if (version) list.reload(); }, [version]);
  return (
    <section className="card span">
      <h2 style={{ marginBottom: 4 }}>Changes to your numbers</h2>
      <p className="muted small" style={{ marginBottom: 12 }}>Every edit that touched {me.member || 'your name'}: meals, bazar, payments and fixes, with who made it.</p>
      {!list.data ? <Skeleton h={120} /> : list.data.length ? <ul className="changes">{list.data.map((c, i) => (
        <li key={i}><span className="ch-at">{c.at.slice(5, 16).replace(' ', ', ')}</span><span><b>{c.who === (me.member || me.display) || c.who === me.display ? 'You' : c.who}</b> {c.action}</span><span className="muted small">{c.detail}</span></li>))}</ul>
        : <p className="empty">No changes yet.</p>}
    </section>
  );
}
