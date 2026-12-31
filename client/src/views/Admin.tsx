import { useState, type FormEvent } from 'react';
import { useApp } from '../App.tsx';
import { api, monthNow, tk, useResource, type Closes, type UserRow } from '../lib.ts';
import { Avatar, Card, ConfirmButton, Icon, Select, Skeleton, useToast } from '../ui.tsx';
import { GoogleSetup, type GoogleStatus } from './Google.tsx';
import { QrIcon, QrLogin } from './QrLogin.tsx';
import { LoginCards } from './LoginCards.tsx';

export function Admin() {
  const [tab, setTab] = useState<'people' | 'cards' | 'house' | 'pc' | 'google' | 'log'>('people');
  const { boot } = useApp();
  return (
    <>
      <div className="head"><div><h1>Admin</h1><p className="sub">Logins, house settings and backups</p></div></div>
      <div className="chips" style={{ marginBottom: 16 }} role="tablist">
        {([['people', 'People & logins'], ['cards', 'Login cards'], ['house', 'House settings'], ['pc', 'Phones & backups'], ['google', 'Google'], ['log', 'Activity']] as const).map(([k, l]) =>
          <button key={k} role="tab" className="chip" aria-pressed={tab === k} onClick={() => setTab(k)}>{l}</button>)}
      </div>
      <div key={tab} className="view">{tab === 'people' ? <People /> : tab === 'cards' ? <LoginCards avatars={boot.avatars ?? {}} /> : tab === 'house' ? <House /> : tab === 'pc' ? <ThisPc /> : tab === 'google' ? <GoogleTab /> : <Log />}</div>
    </>
  );
}

// Phones capitalise and autocorrect normal text boxes ("rifat123" becomes "Rifat123"), and browsers
// autofill the admin's own saved login. Usernames and passwords typed here must stay exactly as typed.
const PLAIN = { autoCapitalize: 'none', autoCorrect: 'off', spellCheck: false, autoComplete: 'off', 'data-lpignore': 'true' } as const;
const creds = (m: { username: string; password: string }, url?: string) =>
  `Mesh login (New House)\n${url ? `Open: ${url}\n` : ''}Username: ${m.username}\nPassword: ${m.password}`;

function People() {
  const { me, boot, month, title: openTitle } = useApp();
  const toast = useToast();
  const users = useResource<UserRow[]>('/api/users', 0);
  const sheetNames = boot.settings.members.map(m => m.name).filter(Boolean);
  const [f, setF] = useState({ username: '', display: '', member: '', role: 'member', password: '' });
  const [reset, setReset] = useState<Record<number, string>>({});
  const [qrFor, setQrFor] = useState<UserRow | null>(null);
  const [made, setMade] = useState<{ who: string; username: string; password: string } | null>(null);
  if (!users.data) return <Skeleton h={300} />;
  const add = async (e: FormEvent) => {
    e.preventDefault();
    try { await api('/api/users', 'POST', f); setMade({ who: f.display || f.username, username: f.username.trim(), password: f.password.trim() }); toast(`Login made for ${f.display || f.username}`); setF({ username: '', display: '', member: '', role: 'member', password: '' }); users.reload(); }
    catch (x) { toast((x as Error).message, true); }
  };
  const patch = async (u: UserRow, body: object, msg: string) => { try { await api(`/api/users/${u.id}`, 'PATCH', body); toast(msg); if ('password' in body) setMade({ who: u.display, username: u.username, password: String((body as { password: string }).password).trim() }); users.reload(); } catch (x) { toast((x as Error).message, true); } };
  const del = async (u: UserRow) => { try { await api(`/api/users/${u.id}`, 'DELETE'); toast(`${u.display} removed`); users.reload(); } catch (x) { toast((x as Error).message, true); } };
  return (
    <div className="bz">
      <section className="bz-form">
        <h2>Add a housemate</h2>
        <form className="form" onSubmit={add}>
          <div className="row">
            <label className="f">Username<input id="nu-user" {...PLAIN} value={f.username} onChange={e => setF({ ...f, username: e.target.value })} required placeholder="rifat" /></label>
            <label className="f">Display name<input id="nu-display" value={f.display} onChange={e => setF({ ...f, display: e.target.value })} placeholder="Rifat vai" /></label>
          </div>
          <div className="row">
            <label className="f">Name in the sheet<Select id="nu-member" value={f.member} onChange={v => setF({ ...f, member: v })} options={[{ value: '', label: 'none' }, ...sheetNames]} /></label>
            <label className="f">Role<Select id="nu-role" value={f.role} onChange={v => setF({ ...f, role: v })} options={[{ value: 'member', label: 'Member' }, { value: 'admin', label: 'Admin' }]} /></label>
          </div>
          <label className="f">First password<input id="nu-pass" {...PLAIN} value={f.password} onChange={e => setF({ ...f, password: e.target.value })} required minLength={6} placeholder="6 or more characters" /></label>
          <button className="btn wide"><Icon.plus />Add login</button>
          <p className="muted small">They pick their own password the first time they log in.</p>
        </form>
        <dl className="roles">
          <div><dt>Member</dt><dd>Sees everything. Changes only their own meals, adds bazar, their own payments and items, in the open month.</dd></div>
          <div><dt>Admin</dt><dd>Everything: any month, edit or delete entries, dues, bills, rates, members, logins and backups.</dd></div>
        </dl>
      </section>

      <section className="bz-list">
        {made && <div className="made">
          <div className="plain-h"><h2>Send this to {made.who}</h2><button className="btn ghost sm" onClick={() => setMade(null)}>Done</button></div>
          <p className="muted small" style={{ marginBottom: 10 }}>Exactly as typed. Small and capital letters matter.</p>
          <div className="email-box"><code style={{ whiteSpace: 'pre-wrap' }}>{creds(made, boot.lan?.[0])}</code>
            <button className="btn ghost sm" onClick={() => navigator.clipboard?.writeText(creds(made, boot.lan?.[0])).then(() => toast('Copied. Paste it in Messenger or WhatsApp.'), () => toast('Select the text and copy it', true))}>Copy</button></div>
        </div>}
        <div className="plain-h"><h2>Who can open the app</h2><span className="muted small">{users.data.length} logins</span></div>
        <ul className="users">{users.data.map(u => (
          <li key={u.id} className={'user' + (u.id === me.id ? ' me' : '')}>
            <Avatar name={u.member || u.display} size="lg" />
            <div className="user-mid">
              <div className="pay-n"><b>{u.display}</b>{u.id === me.id && <em className="you">you</em>}<span className="badge">{u.role}</span></div>
              <div className="muted small">@{u.username}{u.mustChange ? ', hasn’t picked a password yet' : ''}</div>
              {u.member && month && openTitle === boot.open && !month.members.some(n => n.toLowerCase() === u.member.toLowerCase()) && <div className="hint bad small">“{u.member}” isn't in {boot.open} yet. Add them in House settings → Add someone.</div>}
              <div className="user-link"><span className="muted small">Sheet name</span>
                <Select className="inline" ariaLabel={`Sheet name for ${u.display}`} value={u.member} onChange={v => patch(u, { member: v }, 'Linked')} options={[{ value: '', label: 'none' }, ...[...new Set([...sheetNames, u.member].filter(Boolean))]]} /></div>
            </div>
            <div className="user-acts">
              <div className="user-pw"><input {...PLAIN} aria-label={`New password for ${u.display}`} placeholder="new password" value={reset[u.id] ?? ''} onChange={e => setReset({ ...reset, [u.id]: e.target.value })} />
                <button className="btn ghost sm" disabled={(reset[u.id] ?? '').length < 6} onClick={() => { patch(u, { password: reset[u.id] }, 'Password reset'); setReset({ ...reset, [u.id]: '' }); }}>Reset</button></div>
              {u.id !== me.id && <div className="user-row-b">
                <button className="btn ghost sm qr-btn" onClick={() => setQrFor(u)}>{QrIcon}QR login</button>
                <button className="btn ghost sm" onClick={() => patch(u, { role: u.role === 'admin' ? 'member' : 'admin' }, u.role === 'admin' ? 'Now a member' : 'Now an admin')}>{u.role === 'admin' ? 'Make member' : 'Make admin'}</button>
                <ConfirmButton onConfirm={() => del(u)}>Remove</ConfirmButton></div>}
            </div>
          </li>))}</ul>
        <QrLogin open={!!qrFor} onClose={() => setQrFor(null)} userId={qrFor?.id} who={qrFor?.display} />
      </section>
    </div>
  );
}

const clock = (min: number) => { const h = ((min / 60) % 24 + 24) % 24; return `${h % 12 || 12}:00 ${h < 12 ? 'am' : 'pm'}`; };
const hours = (from: number, to: number) => Array.from({ length: (to - from) / 60 + 1 }, (_, i) => from + i * 60);
/** After these times members can't change a meal, and waiting meals approve themselves. */
function ClosingTimes() {
  const { extras, reloadExtras } = useApp();
  const toast = useToast();
  const [edit, setEdit] = useState<Closes | null>(null);
  if (!extras) return null;
  const v = edit ?? extras.closes;
  const save = async () => { try { await api('/api/settings/closes', 'PUT', v); await reloadExtras(); setEdit(null); toast('Closing times saved'); } catch (x) { toast((x as Error).message, true); } };
  return (
    <Card title="Meal closing times">
      <p className="muted small" style={{ marginBottom: 12 }}>After closing, members can't change that meal, and waiting meals approve themselves. Admins can always change meals. Times are Bangladesh time.</p>
      <div className="form">
        <div className="row">
          <label className="f">Lunch closes<Select id="cl-l" value={String(v.l)} onChange={x => setEdit({ ...v, l: Number(x) })} options={hours(-360, 600).map(m => ({ value: String(m), label: m < 0 ? `${clock(m)}, day before` : m === 0 ? '12 midnight' : `${clock(m)}, same day` }))} /></label>
          <label className="f">Dinner closes<Select id="cl-d" value={String(v.d)} onChange={x => setEdit({ ...v, d: Number(x) })} options={hours(720, 1260).map(m => ({ value: String(m), label: `${clock(m)}, same day` }))} /></label>
        </div>
        <button className="btn" disabled={!edit} onClick={save}>Save times</button>
      </div>
      <p className="muted small" style={{ marginTop: 10 }}>Lunch on the 1st stays open until at least 10:00 am, because the new month is often started that morning.</p>
    </Card>
  );
}

function House() {
  const { boot, reloadBoot } = useApp();
  const toast = useToast();
  const s = boot.settings;
  const [g, setG] = useState({ manager: s.manager, managerFull: s.managerFull, bkash: String(+(s.bkash * 100).toFixed(3)) });
  const last = s.rates[s.rates.length - 1];
  const [r, setR] = useState({ from: monthNow(1), rent: String(last?.rent ?? ''), utility: String(last?.utility ?? ''), electricity: String(last?.electricity ?? ''), net: String(last?.net ?? ''), khala: String(last?.khala ?? ''), full: String(last?.full ?? 4), mealOnly: String(last?.mealOnly ?? 2), note: '' });
  const [mem, setMem] = useState(() => Array.from({ length: 8 }, (_, i) => ({ name: s.members[i]?.name ?? '', pays: s.members[i]?.pays || (i < 4 ? 'Rent + meals + bills' : 'Meals + khala') })));
  const [nm, setNm] = useState(monthNow(1));
  const { title: openTitle, month, reloadMonth } = useApp();
  const [add, setAdd] = useState({ name: '', kind: 'meal' });
  const [adding, setAdding] = useState(false);
  const addMember = async () => {
    setAdding(true);
    try {
      await api('/api/months/member', 'POST', { title: boot.open, name: add.name, kind: add.kind });
      toast(`${add.name.trim()} is in ${boot.open} now`);
      setMem(prev => { const i = prev.findIndex(x => !x.name); if (i < 0 || prev.some(x => x.name.toLowerCase() === add.name.trim().toLowerCase())) return prev; const n = [...prev]; n[i] = { name: add.name.trim(), pays: add.kind === 'full' ? 'Rent + meals + bills' : 'Meals + khala' }; return n; });
      setAdd({ name: '', kind: 'meal' });
      await Promise.all([reloadBoot(), reloadMonth()]);
    } catch (x) { toast((x as Error).message, true); } finally { setAdding(false); }
  };
  const inOpen = openTitle === boot.open ? month?.members ?? [] : [];
  const save = async (path: string, body: object, msg: string) => { try { await api(path, path === '/api/months' ? 'POST' : 'PUT', body); toast(msg); await reloadBoot(); } catch (x) { toast((x as Error).message, true); } };
  return (
    <div className="grid">
      <Card title={`Add someone to ${boot.open}`} className="span add-mem">
        <p className="muted small" style={{ marginBottom: 12 }}>For someone joining this month. Mesh puts them in the next free slot of the {boot.open} tab and makes every part of the sheet count them: meal chart, bazar payments, khala (and rent, electricity, net if they pay rent), the boarder count for this month in Settings, and who pays whom. They're also added to the members for new months. Bills are not split by days: use their Due on the bill to give a discount for a late join.</p>
        {inOpen.length > 0 && <p className="add-mem-now"><span className="muted small">In {boot.open} now</span>{inOpen.map(n => <span key={n} className="chip-s">{n}</span>)}</p>}
        <div className="row">
          <label className="f">Name in the sheet<input id="am-name" value={add.name} onChange={e => setAdd({ ...add, name: e.target.value })} placeholder="e.g. Tanvir" autoCapitalize="words" /></label>
          <label className="f">Pays<Select id="am-kind" value={add.kind} onChange={v => setAdd({ ...add, kind: v })} options={[{ value: 'meal', label: 'Meals + khala' }, { value: 'full', label: 'Rent + meals + bills' }]} /></label>
          <button className="btn" style={{ alignSelf: 'end' }} disabled={!add.name.trim() || adding} onClick={addMember}>{adding ? 'Adding…' : `Add to ${boot.open}`}</button>
        </div>
        <p className="muted small" style={{ marginTop: 10 }}>To let them log in, also add them in People &amp; logins with the same sheet name.</p>
      </Card>
      <Card title="Start a new month" className="margin ruled">
        <p className="muted small" style={{ marginBottom: 12 }}>Copies the TEMPLATE tab in the sheet, names it like “January 2027” and fills in the dates. Members and rates come from below.</p>
        <div className="row"><label className="f">Month<input id="nm-month" type="month" value={nm} onChange={e => setNm(e.target.value)} /></label>
          <button className="btn" style={{ alignSelf: 'end' }} onClick={() => save('/api/months', { key: nm }, 'Month started in the sheet')}>Start month</button></div>
      </Card>
      <Card title="Manager & bKash">
        <div className="form">
          <div className="row">
            <label className="f">Manager (name in sheet)<input id="hs-mgr" value={g.manager} onChange={e => setG({ ...g, manager: e.target.value })} /></label>
            <label className="f">Full name<input id="hs-full" value={g.managerFull} onChange={e => setG({ ...g, managerFull: e.target.value })} /></label>
          </div>
          <label className="f">bKash cash-out charge (%)<input id="hs-bk" inputMode="decimal" value={g.bkash} onChange={e => setG({ ...g, bkash: e.target.value })} /></label>
          <button className="btn" onClick={() => save('/api/settings/general', { manager: g.manager, managerFull: g.managerFull, bkash: Number(g.bkash) / 100 }, 'Saved to Settings')}>Save</button>
        </div>
      </Card>
      <ClosingTimes />
      <Card title="Rates" className="span">
        <p className="muted small" style={{ marginBottom: 10 }}>A month uses the newest row on or before it. Add a row when something changes so old months never move.</p>
        <div className="scroll"><table className="stack">
          <thead><tr><th>From</th><th>Rent</th><th>Utility</th><th>Electricity</th><th>Net</th><th>Khala/head</th><th>Full</th><th>Meal-only</th></tr></thead>
          <tbody>{s.rates.map(x => <tr key={x.from}><td>{x.from}</td><td>{tk(x.rent)}</td><td>{tk(x.utility)}</td><td>{tk(x.electricity)}</td><td>{tk(x.net)}</td><td>{tk(x.khala)}</td><td>{x.full}</td><td>{x.mealOnly}</td></tr>)}</tbody>
        </table></div>
        <div className="form" style={{ marginTop: 14 }}>
          <div className="row">
            <label className="f">From month<input id="rt-from" type="month" value={r.from} onChange={e => setR({ ...r, from: e.target.value })} /></label>
            {(['rent', 'utility', 'electricity', 'net', 'khala', 'full', 'mealOnly'] as const).map(k => <label className="f" key={k}>{k === 'mealOnly' ? 'Meal-only' : k === 'full' ? 'Full boarders' : k[0].toUpperCase() + k.slice(1)}<input id={'rt-' + k} inputMode="decimal" value={r[k]} onChange={e => setR({ ...r, [k]: e.target.value })} /></label>)}
          </div>
          <button className="btn ghost" onClick={() => save('/api/settings/rate', r, 'Rate row saved')}>Add or replace this row</button>
        </div>
      </Card>
      <Card title="Members for new months" className="span margin">
        <p className="muted small" style={{ marginBottom: 10 }}>Used when a new month is started. Each person's “Pays” decides whether they get rent, electricity and net. If you change the number of full or meal-only boarders here, also change the counts in Rates. To add someone to the current month, use “Add someone” above.</p>
        <div className="form">{mem.map((m, i) => (
          <div className="row" key={i}>
            <label className="f">Slot {i + 1}<input id={'mb-' + i} value={m.name} onChange={e => setMem(mem.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)))} placeholder="empty" /></label>
            <label className="f">Pays<Select id={'mbp-' + i} value={m.pays} onChange={v => setMem(mem.map((x, j) => (j === i ? { ...x, pays: v } : x)))} options={['Rent + meals + bills', 'Meals + khala']} /></label>
          </div>))}
          <button className="btn" onClick={() => save('/api/settings/members', { members: mem }, 'Members saved')}>Save members</button>
        </div>
      </Card>
    </div>
  );
}

function ThisPc() {
  const { boot } = useApp();
  const toast = useToast();
  const backups = useResource<{ file: string; size: number }[]>('/api/backups', 0);
  const make = async () => { try { const r = await api<{ file: string }>('/api/backups', 'POST'); toast(`Saved ${r.file}`); backups.reload(); } catch (x) { toast((x as Error).message, true); } };
  return (
    <div className="grid">
      <Card title={boot.online ? 'Open anywhere' : 'Open on phones'} className="margin ruled">
        <p className="muted" style={{ marginBottom: 12 }}>{boot.online ? 'Mesh is online. Any phone or PC, on any internet, opens:' : 'Phones on the same Wi-Fi as this PC open:'}</p>
        {boot.lan.length ? boot.lan.map(a => <p key={a} className="fig" style={{ fontSize: 'clamp(20px,4vw,28px)', margin: '6px 0', overflowWrap: 'anywhere' }}>{a}</p>) : <p className="muted">No Wi-Fi address found on this PC.</p>}
        <p className="muted small" style={{ marginTop: 12 }}>{boot.online ? 'Add it to the home screen from the browser menu to open Mesh like an app.' : 'The PC must be on with the app running. If a phone can\'t connect, run allow-firewall.bat once (see README).'}</p>
      </Card>
      <Card title="Backups of the sheet" aside={<button className="btn sm" onClick={make}>Back up now</button>}>
        <p className="muted small" style={{ marginBottom: 10 }}>A full copy of the Google Sheet is saved on this PC every day, in the backups folder. The last 30 are kept.</p>
        {!backups.data ? <Skeleton h={80} /> : backups.data.length ? <div className="list">{backups.data.slice(0, 10).map(b => <div className="line" key={b.file}><span>{b.file}</span><span className="muted num">{Math.round(b.size / 1024)} KB</span></div>)}</div> : <p className="empty">The first backup is made a few seconds after the app starts.</p>}
      </Card>
      <DriveBackup />
    </div>
  );
}

type DriveSt = { url: string; hours: number; keep: number; last: string; lastOk: string; error: string; folder: string; file: string; size: number };
const ago = (iso: string) => {
  if (!iso) return 'never';
  const m = Math.round((Date.now() - Date.parse(iso)) / 60000);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`;
};

/** Full backups to the admin's own Google Drive, through a small Apps Script that runs as them. */
function DriveBackup() {
  const toast = useToast();
  const st = useResource<DriveSt>('/api/drive', 0);
  const [url, setUrl] = useState('');
  const [script, setScript] = useState('');
  const [busy, setBusy] = useState('');
  const d = st.data;
  const on = !!d?.url;
  const copyScript = async () => {
    try {
      const r = await api<{ script: string }>('/api/drive/script'); setScript(r.script);
      await navigator.clipboard?.writeText(r.script); toast('Script copied. Paste it into Apps Script.');
    } catch { toast('Select the script below and copy it', true); }
  };
  const save = async (body: Record<string, unknown>, msg: string) => {
    setBusy('save');
    try { await api('/api/drive', 'POST', body); await st.reload(); toast(msg); setUrl(''); }
    catch (x) { toast((x as Error).message, true); await st.reload(); } finally { setBusy(''); }
  };
  const run = async () => {
    setBusy('run');
    try { await api('/api/drive/run', 'POST'); await st.reload(); toast('Backup saved to Google Drive'); }
    catch (x) { toast((x as Error).message, true); await st.reload(); } finally { setBusy(''); }
  };
  return (
    <Card title="Backup to Google Drive" className="span drive-card"
      aside={<a className="btn ghost sm" href="/api/backup/full" download>Download full backup</a>}>
      <p className="muted small" style={{ marginBottom: 14 }}>
        A full backup is everything outside the sheet: logins, history, requests, photos, profile photos, the sheet link and the Google key.
        It goes to <b>My Drive / Mesh Backups / year / month</b> in your own Google account. If this server dies, set up a new one from the newest file (README: Moving to another server).
      </p>
      {!d ? <Skeleton h={120} /> : on ? (
        <div className="drive-on">
          <div className={'drive-state' + (d.error ? ' bad' : '')}>
            <i />
            <div>
              <b>{d.error ? 'Last backup failed' : d.lastOk ? 'Backing up to Google Drive' : 'Connected, first backup coming'}</b>
              <span className="muted small">Last good backup: {ago(d.lastOk)}{d.size ? ` · ${Math.max(1, Math.round(d.size / 1024))} KB` : ''}</span>
              {d.error && <span className="hint bad">{d.error}</span>}
            </div>
          </div>
          <div className="drive-ctl">
            <label className="f">Every<Select value={String(d.hours)} onChange={v => save({ hours: Number(v) }, 'Saved')} options={[['6', '6 hours'], ['12', '12 hours'], ['24', 'day'], ['168', 'week']].map(([value, label]) => ({ value, label }))} /></label>
            <label className="f">Keep<Select value={String(d.keep)} onChange={v => save({ keep: Number(v) }, 'Saved')} options={['7', '14', '30', '60', '90'].map(v => ({ value: v, label: `newest ${v}` }))} /></label>
          </div>
          <div className="drive-btns">
            <button className="btn" onClick={run} disabled={!!busy}>{busy === 'run' ? 'Sending…' : 'Back up now'}</button>
            {d.folder && <a className="btn ghost" href={d.folder} target="_blank" rel="noreferrer">Open folder in Drive</a>}
            <ConfirmButton className="btn ghost" onConfirm={() => save({ url: '' }, 'Drive backup turned off')}>Turn off</ConfirmButton>
          </div>
        </div>
      ) : (
        <ol className="drive-steps">
          <li><b>1</b><div><span>Copy the Mesh backup script.</span><button className="btn sm" onClick={copyScript}>Copy script</button>
            {script && <textarea className="drive-code" readOnly value={script} onFocus={e => e.currentTarget.select()} rows={6} />}</div></li>
          <li><b>2</b><div><span>Open <a href="https://script.google.com/home/projects/create" target="_blank" rel="noreferrer">script.google.com</a> with the Google account whose Drive should keep the backups. Delete what is there, paste, press Save.</span></div></li>
          <li><b>3</b><div><span><b>Deploy → New deployment</b> → type <b>Web app</b>. Execute as <b>Me</b>, Who has access <b>Anyone</b> → Deploy. Allow access when Google asks (Advanced → Go to project).</span></div></li>
          <li><b>4</b><div><span>Copy the <b>Web app URL</b> and paste it here.</span>
            <div className="drive-url"><input value={url} onChange={e => setUrl(e.target.value.trim())} placeholder="https://script.google.com/macros/s/…/exec" autoCapitalize="none" spellCheck={false} />
              <button className="btn" disabled={!url || !!busy} onClick={() => save({ url }, 'Connected to Google Drive')}>{busy === 'save' ? 'Testing…' : 'Save & test'}</button></div>
            {d.error && <span className="hint bad">{d.error}</span>}</div></li>
        </ol>
      )}
    </Card>
  );
}

function Log() {
  const log = useResource<{ at: string; who: string; action: string; detail: string }[]>('/api/audit', 30000);
  if (!log.data) return <Skeleton h={300} />;
  return (
    <Card title="Who changed what" className="ruled margin">
      {log.data.length ? <div className="list">{log.data.map((l, i) => (
        <div className="line" key={i} style={{ alignItems: 'baseline' }}><span><b>{l.who}</b> {l.action} <span className="muted small">{l.detail}</span></span><span className="muted small num">{l.at.slice(5, 16)}</span></div>))}</div>
        : <p className="empty">Nothing yet.</p>}
    </Card>
  );
}

function GoogleTab() {
  const st = useResource<{ google: GoogleStatus }>('/api/status', 0);
  if (!st.data) return <Skeleton h={300} />;
  return <Card title="Google connection" className="margin"><GoogleSetup status={st.data.google} onChange={g => st.setData({ google: g })} /></Card>;
}
