import { useEffect, useMemo, useRef, useState, type CSSProperties, type DragEvent, type FormEvent, type PointerEvent as RPointerEvent, type ReactNode, type ChangeEvent } from 'react';
import { api, fileToSquare, useResource } from '../lib.ts';
import { Avatar, Count, Logo, Money, Skeleton, avatarUrl, setAvatars, useAvatar, useToast } from '../ui.tsx';
import { useApp } from '../App.tsx';
import { APP, HOUSE } from '../brand.ts';
import { QrIcon, QrLogin } from './QrLogin.tsx';
import { MeshField } from './MeshField.tsx';
import { MyCard } from './LoginCards.tsx';
import { PushSwitch } from './Notes.tsx';

function Shell({ children }: { children: ReactNode }) {
  return <div className="auth login-bg"><MeshField /><div className="card view login-card">{children}</div></div>;
}

function Wordmark({ text }: { text: string }) {
  return <h1 className="login-word" aria-label={text}>{[...text].map((ch, i) => <span key={i} style={{ '--i': i } as CSSProperties} aria-hidden="true">{ch}</span>)}</h1>;
}

export function Login({ onDone }: { onDone: () => void }) {
  const [u, setU] = useState(''); const [p, setP] = useState(''); const [show, setShow] = useState(false);
  const [err, setErr] = useState(() => { try { const m = sessionStorage.getItem('mesh.qr') ?? ''; sessionStorage.removeItem('mesh.qr'); return m; } catch { return ''; } });
  const [busy, setBusy] = useState(false); const [shake, setShake] = useState(0); const [ok, setOk] = useState(false);
  const card = useRef<HTMLFormElement>(null);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true); setErr('');
    try { await api('/api/login', 'POST', { username: u, password: p }); setOk(true); setTimeout(onDone, 650); }
    catch (x) { setErr((x as Error).message); setShake(n => n + 1); setBusy(false); }
  };
  // the card tilts a little toward the pointer
  const tilt = (e: RPointerEvent) => {
    const el = card.current; if (!el || e.pointerType !== 'mouse') return;
    const r = el.getBoundingClientRect(), x = (e.clientX - r.left) / r.width - 0.5, y = (e.clientY - r.top) / r.height - 0.5;
    el.style.setProperty('--rx', `${(-y * 5).toFixed(2)}deg`); el.style.setProperty('--ry', `${(x * 6).toFixed(2)}deg`);
    el.style.setProperty('--mx', `${((x + 0.5) * 100).toFixed(1)}%`); el.style.setProperty('--my', `${((y + 0.5) * 100).toFixed(1)}%`);
  };
  const untilt = () => { const el = card.current; if (el) { el.style.setProperty('--rx', '0deg'); el.style.setProperty('--ry', '0deg'); } };
  const now = new Date();
  return (
    <div className={'login' + (ok ? ' in' : '')}>
      <MeshField />
      <div className="login-glow" aria-hidden="true" />
      <div className="login-wrap">
        <aside className="login-brand">
          <span className="login-tag"><i />{HOUSE} · Dhaka</span>
          <Wordmark text={APP} />
          <p className="login-lead">Meals, bazar and bills for the whole house, live from the sheet.</p>
          <ul className="login-facts">
            <li style={{ '--i': 0 } as CSSProperties}><b>{now.toLocaleDateString('en-GB', { weekday: 'long' })}</b><span>{now.toLocaleDateString('en-GB', { day: 'numeric', month: 'long' })}</span></li>
            <li style={{ '--i': 1 } as CSSProperties}><b>Live</b><span>Synced with Google Sheets</span></li>
            <li style={{ '--i': 2 } as CSSProperties}><b>QR</b><span>Scan from a logged-in PC</span></li>
          </ul>
        </aside>
        <div className="login-side" onPointerMove={tilt} onPointerLeave={untilt}>
          <form ref={card} key={shake} className={'login-card' + (shake ? ' shake' : '') + (ok ? ' ok' : '')} onSubmit={submit}>
            <span className="login-border" aria-hidden="true" />
            <span className="login-sheen" aria-hidden="true" />
            <div className="login-top"><Logo size={48} /><div><h2>Welcome back</h2><p className="muted small">Log in with the name your admin gave you.</p></div></div>
            <label className={'fl' + (u ? ' has' : '')}>
              <input id="login-user" autoComplete="username" autoCapitalize="none" value={u} onChange={e => setU(e.target.value)} required placeholder=" " />
              <span>Username</span><i className="fl-line" />
            </label>
            <label className={'fl' + (p ? ' has' : '')}>
              <input id="login-pass" type={show ? 'text' : 'password'} autoComplete="current-password" autoCapitalize="none" autoCorrect="off" spellCheck={false} value={p} onChange={e => setP(e.target.value)} required placeholder=" " />
              <span>Password</span><i className="fl-line" />
              <button type="button" className="fl-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide password' : 'Show password'}>{show ? 'Hide' : 'Show'}</button>
            </label>
            <div className="login-err" role="alert" aria-live="assertive">{err && <span key={err}>{err}</span>}</div>
            <button className="login-go" disabled={busy}>
              <span className="login-go-t">{ok ? 'Opening' : busy ? 'Checking…' : 'Log in'}</span>
              <svg viewBox="0 0 24 24" className="login-go-a" aria-hidden="true"><path d="M5 12h13M13 6l6 6-6 6" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" /></svg>
              <span className="login-go-shine" aria-hidden="true" />
            </button>
            <p className="login-hint muted small">On a phone? Ask anyone logged in on the PC to open <b>My account → Show QR code</b> and scan it.</p>
          </form>
        </div>
      </div>
      <div className="login-out" aria-hidden="true" />
    </div>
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

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
const I = {
  camera: <svg viewBox="0 0 24 24" {...S}><path d="M4 8.5A1.5 1.5 0 0 1 5.5 7h2l1.4-2h6.2L16.5 7h2A1.5 1.5 0 0 1 20 8.5v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 17.5z" /><circle cx="12" cy="13" r="3.4" /></svg>,
  trash: <svg viewBox="0 0 24 24" {...S}><path d="M5 7h14M10 7V5h4v2M7 7l1 12h8l1-12" /></svg>,
  lock: <svg viewBox="0 0 24 24" {...S}><rect x="5" y="10.5" width="14" height="9.5" rx="2" /><path d="M8 10.5V8a4 4 0 0 1 8 0v2.5" /></svg>,
  eye: <svg viewBox="0 0 24 24" {...S}><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12z" /><circle cx="12" cy="12" r="2.8" /></svg>,
  eyeOff: <svg viewBox="0 0 24 24" {...S}><path d="M4 4l16 16M10 6a9.6 9.6 0 0 1 2-.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.6 3.4M6.6 7.6C4 9.4 2.5 12 2.5 12S6 18.5 12 18.5c1.5 0 2.8-.4 4-1" /></svg>,
  check: <svg viewBox="0 0 24 24" {...S}><path d="M5 12.5l4.5 4.5L19 7.5" /></svg>,
  meal: <svg viewBox="0 0 24 24" {...S}><path d="M4 13h16a8 8 0 0 1-16 0zM9 9c0-1.5 1-1.5 1-3M13 9c0-1.5 1-1.5 1-3" /></svg>,
  bag: <svg viewBox="0 0 24 24" {...S}><path d="M5 8h14l-1 12H6zM9 8V6a3 3 0 0 1 6 0v2" /></svg>,
  cash: <svg viewBox="0 0 24 24" {...S}><rect x="3" y="6.5" width="18" height="11" rx="2" /><circle cx="12" cy="12" r="2.5" /></svg>,
  user: <svg viewBox="0 0 24 24" {...S}><circle cx="12" cy="8.5" r="3.5" /><path d="M5 19.5a7 7 0 0 1 14 0" /></svg>,
  dot: <svg viewBox="0 0 24 24" {...S}><circle cx="12" cy="12" r="3" /></svg>,
  out: <svg viewBox="0 0 24 24" {...S}><path d="M14 5h4a1 1 0 0 1 1 1v12a1 1 0 0 1-1 1h-4M10 16l-4-4 4-4M6 12h10" /></svg>,
  phone: <svg viewBox="0 0 24 24" {...S}><rect x="7" y="3" width="10" height="18" rx="2.5" /><path d="M11 18h2" /></svg>,
};

export function Account({ onLogout, forced, onChanged }: { onLogout: () => void; forced: boolean; onChanged: () => void }) {
  const { me } = useApp();
  const name = me.member || me.display;
  return (
    <div className="acct view">
      <ProfileHero name={name} forced={forced} onChanged={onChanged} />
      <div className="acct-grid">
        <div className="acct-col">
          <PasswordCard forced={forced} onChanged={onChanged} />
          <PhoneCard />
          <section className="card acct-card acct-device" style={{ '--i': 2 } as CSSProperties}>
            <div className="acct-card-h"><span className="acct-ic">{I.phone}</span><div><h2>This device</h2><p className="muted small">Logged in for 60 days</p></div></div>
            <PushSwitch />
            <p className="muted">On a phone, use “Add to Home Screen” from the browser menu to open {APP} like an app.</p>
            <button className="btn ghost acct-out" onClick={onLogout}>{I.out}Log out</button>
          </section>
        </div>
        <Changes />
      </div>
    </div>
  );
}

function PhoneCard() {
  const { boot } = useApp();
  const [open, setOpen] = useState(false);
  const [card, setCard] = useState(false);
  return (
    <section className="card acct-card acct-phone" style={{ '--i': 1.5 } as CSSProperties}>
      <div className="acct-card-h"><span className="acct-ic">{QrIcon}</span><div><h2>Log in on your phone</h2><p className="muted small">Scan a code, no typing</p></div></div>
      <div className="acct-phone-art" aria-hidden="true"><span className="p-phone"><i /></span><span className="p-beam" /><span className="p-qr">{QrIcon}</span></div>
      <div className="acct-phone-btns">
        <button className="btn" onClick={() => setOpen(true)}>{QrIcon}One-time code</button>
        <button className="btn ghost" onClick={() => setCard(true)}>My login card</button>
      </div>
      <QrLogin open={open} onClose={() => setOpen(false)} />
      <MyCard open={card} onClose={() => setCard(false)} avatars={boot.avatars ?? {}} />
    </section>
  );
}

function HeroStats({ name }: { name: string }) {
  const { month, boot } = useApp();
  if (!month || !name) return null;
  const mine = month.settle.find(r => r.name.toLowerCase() === name.toLowerCase());
  const meal = month.summary.find(r => r.name.toLowerCase() === name.toLowerCase());
  if (!mine) return null;
  const owe = mine.total > 0.5, back = mine.total < -0.5;
  const mgr = boot.settings.manager || 'the manager';
  return (
    <div className="acct-hstats" aria-label={`${month.title} at a glance`}>
      <span className="acct-hstats-t">{month.title}</span>
      <div className="acct-hstats-g">
        <div style={{ '--i': 0 } as CSSProperties}><span>Meals</span><b><Count value={mine.meals} d={mine.meals % 1 ? 1 : 0} /></b></div>
        <div style={{ '--i': 1 } as CSSProperties}><span>Meal cost</span><b><Money value={meal?.mealCost ?? 0} /></b></div>
        <div style={{ '--i': 2 } as CSSProperties}><span>Bazar paid</span><b><Money value={mine.bazar} /></b></div>
        <div style={{ '--i': 3 } as CSSProperties} className={'acct-hstats-due' + (owe ? ' owe' : back ? ' back' : '')}>
          <span>{owe ? `Send to ${mgr}` : back ? 'You get back' : 'Balance'}</span><b>{owe || back ? <Money value={Math.abs(mine.total)} /> : 'Settled'}</b>
        </div>
      </div>
    </div>
  );
}

function ProfileHero({ name, forced, onChanged }: { name: string; forced: boolean; onChanged: () => void }) {
  const { me } = useApp();
  const toast = useToast();
  const v = useAvatar(name);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<'' | 'up' | 'rm'>('');
  const [drag, setDrag] = useState(false);
  const [preview, setPreview] = useState('');
  const [pop, setPop] = useState(0);

  const upload = async (file: File | undefined) => {
    if (!file || busy) return;
    try {
      const data = await fileToSquare(file);
      setPreview(data); setBusy('up');
      const r = await api<{ avatars: Record<string, number> }>('/api/avatar', 'POST', { data });
      setAvatars(r.avatars); setPop(x => x + 1); toast('Profile photo updated'); onChanged();
    } catch (e) { toast((e as Error).message); }
    finally { setBusy(''); setPreview(''); if (input.current) input.current.value = ''; }
  };
  const remove = async () => {
    setBusy('rm');
    try { const r = await api<{ avatars: Record<string, number> }>('/api/avatar', 'DELETE'); setAvatars(r.avatars); toast('Photo removed'); onChanged(); }
    catch (e) { toast((e as Error).message); } finally { setBusy(''); }
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files?.[0]); };

  return (
    <section className={'acct-hero' + (drag ? ' drag' : '')} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
      onPointerMove={e => { const r = e.currentTarget.getBoundingClientRect(); e.currentTarget.style.setProperty('--hx', `${e.clientX - r.left}px`); e.currentTarget.style.setProperty('--hy', `${e.clientY - r.top}px`); }}>
      <div className="acct-hero-bg" aria-hidden="true">
        {(preview || v) ? <span className="acct-hero-ph" key={preview || v} style={{ backgroundImage: `url("${preview || avatarUrl(name, v)}")` }} /> : <span className="acct-hero-ph none" />}
        <span className="acct-hero-dots" /><span className="acct-hero-spot" />
      </div>
      <button type="button" className={'acct-photo' + (busy === 'up' ? ' busy' : '')} onClick={() => input.current?.click()} aria-label={v ? 'Change profile photo' : 'Add a profile photo'}>
        <span className="acct-ring" aria-hidden="true" />
        <span className="acct-photo-in" key={pop}>
          {preview ? <span className="av xl has-img"><img src={preview} alt="" /></span> : <Avatar name={name} size="xl" />}
        </span>
        <span className="acct-cam" aria-hidden="true">{I.camera}</span>
      </button>
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp" hidden onChange={e => upload(e.target.files?.[0])} />
      <div className="acct-id">
        <span className="acct-kicker"><i />{me.role === 'admin' ? 'Admin' : 'Member'} of {HOUSE}</span>
        <h1>{me.display}</h1>
        <p className="acct-handle">@{me.username}{me.member && me.member !== me.display ? <> · <span>{me.member}</span> in the sheet</> : null}</p>
        {forced
          ? <p className="acct-alert">{I.lock}Pick your own password below before you start.</p>
          : <div className="acct-actions">
              <button className="btn sm" onClick={() => input.current?.click()} disabled={!!busy}>{I.camera}{busy === 'up' ? 'Uploading…' : v ? 'Change photo' : 'Add photo'}</button>
              {!!v && <button className="btn sm ghost" onClick={remove} disabled={!!busy}>{I.trash}{busy === 'rm' ? 'Removing…' : 'Remove'}</button>}
              <span className="muted small acct-drop">or drop a photo here</span>
            </div>}
      </div>
      <HeroStats name={name} />
    </section>
  );
}

function strength(p: string) {
  if (!p) return 0;
  let s = p.length >= 6 ? 1 : 0;
  if (p.length >= 10) s++;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  return Math.max(p.length ? 1 : 0, Math.min(4, s));
}
const STRENGTH = ['', 'Weak', 'Okay', 'Good', 'Strong'];

function PasswordCard({ forced, onChanged }: { forced: boolean; onChanged: () => void }) {
  const toast = useToast();
  const [cur, setCur] = useState(''); const [next, setNext] = useState(''); const [err, setErr] = useState('');
  const [show, setShow] = useState(false); const [busy, setBusy] = useState(false); const [done, setDone] = useState(false);
  const st = strength(next);
  const submit = async (e: FormEvent) => {
    e.preventDefault(); setErr(''); setBusy(true);
    try { await api('/api/password', 'POST', { current: cur, next }); toast('Password changed'); setCur(''); setNext(''); setDone(true); setTimeout(() => setDone(false), 2400); onChanged(); }
    catch (x) { setErr((x as Error).message); } finally { setBusy(false); }
  };
  return (
    <section className={'card acct-card' + (forced ? ' acct-focus' : '')} style={{ '--i': 1 } as CSSProperties}>
      <div className="acct-card-h"><span className="acct-ic">{I.lock}</span><div><h2>Change password</h2><p className="muted small">At least 6 characters</p></div></div>
      <form className="form" onSubmit={submit}>
        <label className="f">{forced ? 'Password your admin gave you' : 'Current password'}
          <span className="pw"><input id="pw-cur" type={show ? 'text' : 'password'} autoComplete={forced ? 'off' : 'current-password'} autoCapitalize="none" value={cur} onChange={e => setCur(e.target.value)} required /></span>
        </label>
        <label className="f">New password
          <span className="pw"><input id="pw-next" type={show ? 'text' : 'password'} autoComplete="new-password" value={next} onChange={e => setNext(e.target.value)} required minLength={6} />
            <button type="button" className="pw-eye acct-eye" onClick={() => setShow(!show)} aria-label={show ? 'Hide passwords' : 'Show passwords'}>{show ? I.eyeOff : I.eye}</button></span>
        </label>
        <div className={'acct-meter s' + st} aria-live="polite"><span><i /><i /><i /><i /></span><b>{next ? STRENGTH[st] : ' '}</b></div>
        <div className="hint bad" role="alert">{err}</div>
        <button className={'btn acct-save' + (done ? ' done' : '')} disabled={busy}>
          <span className="acct-save-t">{busy ? 'Saving…' : 'Save new password'}</span>
          <span className="acct-save-ok" aria-hidden="true">{I.check}Saved</span>
        </button>
      </form>
    </section>
  );
}

type Change = { at: string; who: string; action: string; detail: string };
type Kind = 'meals' | 'bazar' | 'money' | 'account' | 'other';
const KINDS: { id: 'all' | Kind; label: string }[] = [{ id: 'all', label: 'All' }, { id: 'meals', label: 'Meals' }, { id: 'bazar', label: 'Bazar' }, { id: 'money', label: 'Money' }, { id: 'account', label: 'Account' }];
const kindOf = (a: string): Kind =>
  /meal|guest/i.test(a) ? 'meals'
  : /bazar|item|slip/i.test(a) ? 'bazar'
  : /pay|paid|due|bkash|claim|bill|money|refund/i.test(a) ? 'money'
  : /login|password|account|key|photo|user|admin/i.test(a) ? 'account' : 'other';
const KIND_ICON: Record<Kind, ReactNode> = { meals: I.meal, bazar: I.bag, money: I.cash, account: I.user, other: I.dot };
const dayLabel = (iso: string) => {
  const d = new Date(iso + 'T00:00:00'), t = new Date(); t.setHours(0, 0, 0, 0);
  const diff = Math.round((t.getTime() - d.getTime()) / 86400000);
  return diff === 0 ? 'Today' : diff === 1 ? 'Yesterday' : d.toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
};
function Detail({ text }: { text: string }) {
  const m = /^(\d{4})-(\d{2})-(\d{2})\s+(.*)$/.exec(text);
  if (!m) return text ? <span className="acct-chip">{text}</span> : null;
  const date = new Date(`${m[1]}-${m[2]}-${m[3]}T00:00:00`).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' });
  return <><span className="acct-chip soft">{date}</span>{m[4].split(/,\s*/).filter(Boolean).map((x, i) => <span key={i} className="acct-chip">{x.replace(/=/, ' = ')}</span>)}</>;
}

/** Every change that touched your numbers: who did it and when. */
function Changes() {
  const { me, version } = useApp();
  const list = useResource<Change[]>('/api/changes', 0);
  useEffect(() => { if (version) list.reload(); }, [version]);
  const [kind, setKind] = useState<'all' | Kind>('all');
  const [limit, setLimit] = useState(30);
  const isMe = (w: string) => w === (me.member || me.display) || w === me.display;
  const all = list.data ?? [];
  const shown = useMemo(() => all.filter(c => kind === 'all' || kindOf(c.action) === kind), [all, kind]);
  const groups = useMemo(() => {
    const out: { day: string; items: Change[] }[] = [];
    for (const c of shown.slice(0, limit)) {
      const d = c.at.slice(0, 10);
      if (out.at(-1)?.day !== d) out.push({ day: d, items: [] });
      out.at(-1)!.items.push(c);
    }
    return out;
  }, [shown, limit]);
  const mine = all.filter(c => isMe(c.who)).length;
  const today = new Date().toLocaleDateString('en-CA');
  const todayCount = all.filter(c => c.at.startsWith(today)).length;
  const idx = KINDS.findIndex(k => k.id === kind);
  let n = 0;

  return (
    <section className="card acct-card acct-tl" style={{ '--i': 3 } as CSSProperties}>
      <div className="acct-tl-h">
        <div><h2>Changes to your numbers</h2><p className="muted small">Every edit that touched {me.member || 'your name'}, with who made it.</p></div>
        <div className="acct-stats">
          <div><b><Count value={all.length} /></b><span>Total</span></div>
          <div><b><Count value={mine} /></b><span>By you</span></div>
          <div><b><Count value={todayCount} /></b><span>Today</span></div>
        </div>
      </div>
      <div className="acct-seg" role="tablist" style={{ '--n': KINDS.length, '--x': idx } as CSSProperties}>
        <span className="acct-seg-pill" aria-hidden="true" />
        {KINDS.map(k => <button key={k.id} role="tab" aria-selected={kind === k.id} onClick={() => { setKind(k.id); setLimit(30); }}>{k.label}</button>)}
      </div>
      {!list.data ? <Skeleton h={220} /> : groups.length ? (
        <div className="acct-days" key={kind}>
          {groups.map(g => (
            <div className="acct-day" key={g.day}>
              <h3><span>{dayLabel(g.day)}</span><em>{g.items.length}</em></h3>
              <ol>
                {g.items.map((c, i) => {
                  const k = kindOf(c.action), mineRow = isMe(c.who);
                  return (
                    <li key={g.day + i} className={'k-' + k + (mineRow ? ' me' : '')} style={{ '--i': Math.min(n++, 14) } as CSSProperties}>
                      <span className="acct-node" aria-hidden="true"><Avatar name={c.who} size="sm" /><span className="acct-kind">{KIND_ICON[k]}</span></span>
                      <div className="acct-ev">
                        <div className="acct-ev-t"><span className="acct-ev-x"><b>{mineRow ? 'You' : c.who}</b> {c.action}</span><time>{c.at.slice(11, 16)}</time></div>
                        {c.detail && <div className="acct-ev-d"><Detail text={c.detail} /></div>}
                      </div>
                    </li>
                  );
                })}
              </ol>
            </div>
          ))}
          {shown.length > limit && <button className="btn ghost sm acct-more" onClick={() => setLimit(l => l + 30)}>Show older ({shown.length - limit})</button>}
        </div>
      ) : <div className="acct-empty">{I.dot}<p>{kind === 'all' ? 'No changes yet.' : `No ${KINDS[idx].label.toLowerCase()} changes yet.`}</p></div>}
    </section>
  );
}
