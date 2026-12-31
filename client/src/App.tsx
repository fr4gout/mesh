import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { api, useHash, useResource, type Boot, type Extras, type Me, type Month, type Payment } from './lib.ts';
import { Avatar, Icon, Live, Logo, Select, Sheet, ToastHost, setAvatars, useStackLabels, useToast } from './ui.tsx';
import { APP, HOUSE } from './brand.ts';
import { Today } from './views/Today.tsx';
import { Meals } from './views/Meals.tsx';
import { Bazar } from './views/Bazar.tsx';
import { MoneyView } from './views/Money.tsx';
import { Settle } from './views/Settle.tsx';
import { Items } from './views/Items.tsx';
import { History } from './views/History.tsx';
import { Requests } from './views/Requests.tsx';
import { Approve } from './views/Approve.tsx';
import { Bell } from './views/Notes.tsx';
import { stopPush, syncPush } from './push.ts';
import { Admin } from './views/Admin.tsx';
import { Account, Login, Setup } from './views/Auth.tsx';
import { GoogleSetup, type GoogleStatus } from './views/Google.tsx';

export type Ctx = {
  boot: Boot; me: Me; isAdmin: boolean;
  title: string; setTitle: (t: string) => void; isOpen: boolean; canWrite: boolean;
  month: Month | null; monthError: string; reloadMonth: () => Promise<void>;
  pays: Payment[] | null; reloadPays: () => Promise<void>;
  locked: boolean; extras: Extras | null; reloadExtras: () => Promise<void>;
  reloadBoot: () => Promise<void>;
  version: number;
};
const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

const NAV = [
  { id: 'today', label: 'Today', icon: Icon.home, group: 'Every day' },
  { id: 'meals', label: 'Meals', icon: Icon.meals, group: 'Every day' },
  { id: 'bazar', label: 'Bazar', icon: Icon.bazar, group: 'Every day' },
  { id: 'money', label: 'Payments', icon: Icon.money, group: 'Every day' },
  { id: 'approve', label: 'Approvals', icon: Icon.check, admin: true, group: 'Every day' },
  { id: 'settle', label: 'Settle up', icon: Icon.settle, group: 'Month end' },
  { id: 'items', label: 'Bazar items', icon: Icon.items, group: 'Month end' },
  { id: 'history', label: 'History', icon: Icon.history, group: 'Month end' },
  { id: 'requests', label: 'Fix requests', icon: Icon.edit, group: 'Month end' },
  { id: 'admin', label: 'Admin', icon: Icon.admin, admin: true, group: 'House' },
  { id: 'account', label: 'My account', icon: Icon.user, hidden: true },
];

export function App() {
  useStackLabels();
  const [status, setStatus] = useState<{ setup: boolean; me: Me | null; google: GoogleStatus } | null>(null);
  const [err, setErr] = useState('');
  const check = () => api<{ setup: boolean; me: Me | null; google: GoogleStatus }>('/api/status').then(s => { setStatus(s); setErr(''); }).catch(e => setErr(e.message));
  useEffect(() => { check(); }, []);
  const setGoogle = (g: GoogleStatus) => setStatus(s => (s ? { ...s, google: g } : s));
  const needGoogle = status && !status.google.connected && (status.setup || status.me?.role === 'admin');
  return (
    <ToastHost>
      <div className="glow" />
      {err ? <div className="auth"><div className="card margin"><h2>Can't reach the server</h2><p className="muted" style={{ marginTop: 8 }}>{err}. Is the app running on the PC?</p></div></div>
        : !status ? <div className="auth"><div className="skel" style={{ width: 320, height: 260 }} /></div>
        : needGoogle ? <div className="auth"><div className="card margin wide view">
            <Logo size={56} />
            <h1 style={{ fontSize: 32, margin: '12px 0 6px' }}>{status.setup ? `Welcome to ${APP}` : 'Reconnect Google'}</h1>
            <p className="muted" style={{ marginBottom: 6 }}>{status.setup ? 'Three steps to connect the app to your Google Sheet. You only do this once.' : 'The app lost its connection to the sheet. Fix it here.'}</p>
            <GoogleSetup status={status.google} onChange={setGoogle} onContinue={check} />
          </div></div>
        : status.me && !status.google.connected ? <div className="auth"><div className="card margin"><h2>The sheet can't be reached</h2><p className="muted" style={{ margin: '8px 0 14px' }}>Ask an admin (Nabil or OHI) to check the Google connection.</p><button className="btn" onClick={check}>Try again</button></div></div>
        : status.setup ? <Setup onDone={check} />
        : !status.me ? <Login onDone={check} />
        : <Signed onLogout={check} />}
    </ToastHost>
  );
}

/** Keeps one live link to the server; it fires whenever the sheet or another device changes something. */
function useLiveSync(onChange: (kind: string, by: string) => void) {
  const [ok, setOk] = useState(true);
  const [at, setAt] = useState(Date.now());
  const [, tick] = useState(0);
  const cb = useRef(onChange); cb.current = onChange;
  useEffect(() => {
    let es: EventSource | null = null, retry = 0, dead = false;
    const open = () => {
      es = new EventSource('/api/events');
      es.onopen = () => setOk(true);
      es.onmessage = e => {
        try { const m = JSON.parse(e.data); setAt(Date.now()); if (m.kind !== 'hello') cb.current(m.kind, m.by ?? ''); } catch { /* ignore */ }
      };
      es.onerror = () => { setOk(false); if (es && es.readyState === EventSource.CLOSED && !dead) { es.close(); retry = window.setTimeout(open, 4000); } };
    };
    open();
    const t = setInterval(() => tick(x => x + 1), 5000);
    return () => { dead = true; es?.close(); clearTimeout(retry); clearInterval(t); };
  }, []);
  const s = Math.round((Date.now() - at) / 1000);
  return { ok, ago: s < 8 ? 'just now' : s < 60 ? `${Math.round(s / 5) * 5}s ago` : `${Math.round(s / 60)}m ago` };
}

function Signed({ onLogout }: { onLogout: () => void }) {
  const toast = useToast();
  const boot = useResource<Boot>('/api/boot', 60000);
  const route = useHash('today');
  const [titlePick, setTitlePick] = useState<string>(() => { try { return localStorage.getItem('nhl-month') ?? ''; } catch { return ''; } });
  const b = boot.data;
  const title = b && b.months.some(m => m.title === titlePick) ? titlePick : (b?.open ?? '');
  const key = b?.months.find(m => m.title === title)?.key ?? '';
  const month = useResource<Month>(title ? `/api/month?title=${encodeURIComponent(title)}` : null, 20000);
  const pays = useResource<Payment[]>(key ? `/api/payments?month=${key}` : null, 30000);
  const extras = useResource<Extras>(title ? `/api/extras?title=${encodeURIComponent(title)}` : null, 30000);
  const [more, setMore] = useState(false);
  const [mini, setMini] = useState(() => { try { return localStorage.getItem('mesh.mini') === '1'; } catch { return false; } });
  const [version, setVersion] = useState(0);
  const debounce = useRef(0);
  const live = useLiveSync((kind, by) => {
    clearTimeout(debounce.current);
    debounce.current = window.setTimeout(async () => {
      await Promise.all([month.reload(), pays.reload(), boot.reload(), extras.reload()]);
      setVersion(v => v + 1);
      if (kind === 'sheet') toast('Updated from the Google Sheet');
      else if (by && by !== boot.data?.me.display) toast(`${by} just made a change`);
    }, 350);
  });
  useEffect(() => { setMore(false); window.scrollTo({ top: 0 }); }, [route]);
  useEffect(() => { setAvatars(b?.avatars); }, [b?.avatars]);
  useEffect(() => { syncPush().catch(() => {}); }, []);

  if (boot.error && !b) return <div className="auth"><div className="card margin"><h2>Couldn't load the sheet</h2><p className="muted" style={{ margin: '8px 0 14px' }}>{boot.error}</p><button className="btn" onClick={boot.reload}>Try again</button></div></div>;
  if (!b) return <div className="auth"><div className="skel" style={{ width: 320, height: 260 }} /></div>;

  const me = b.me, isAdmin = me.role === 'admin';
  const setTitle = (t: string) => { setTitlePick(t); try { localStorage.setItem('nhl-month', t); } catch { /* ignore */ } };
  const ctx: Ctx = {
    boot: b, me, isAdmin, title, setTitle, isOpen: title === b.open, locked: !!extras.data?.locked.includes(title),
    canWrite: !extras.data?.locked.includes(title) && (isAdmin || title === b.open),
    extras: extras.data, reloadExtras: extras.reload,
    month: month.data, monthError: month.error, reloadMonth: month.reload,
    pays: pays.data, reloadPays: pays.reload, reloadBoot: boot.reload, version,
  };
  const logout = async () => { await stopPush(false).catch(() => {}); await api('/api/logout', 'POST').catch(() => {}); onLogout(); };
  const badge: Record<string, number> = {
    requests: b.pending, money: extras.data?.pendingClaims ?? 0,
    approve: isAdmin ? (extras.data?.waitingTrips.length ?? 0) + (extras.data?.waitingMeals ?? []).reduce((a, r) => a + (r.wl !== null ? 1 : 0) + (r.wd !== null ? 1 : 0), 0) : 0,
  };
  const nav = NAV.filter(n => (!n.admin || isAdmin) && !n.hidden);
  const view = me.mustChange ? 'account' : (NAV.some(n => n.id === route && (!n.admin || isAdmin)) ? route : 'today');
  const bottomIds = ['today', 'meals', 'bazar', 'money'];
  const bIdx = bottomIds.indexOf(view);
  const refresh = async () => { await api('/api/refresh', 'POST').catch(() => {}); await Promise.all([month.reload(), pays.reload(), boot.reload()]); toast('Up to date with the sheet'); };
  const toggleMini = () => setMini(v => { const n = !v; try { localStorage.setItem('mesh.mini', n ? '1' : ''); } catch { /* private mode */ } return n; });
  const groups = [...new Set(nav.map(n => n.group))];
  const monthSelect = (
    <Select className="monthpick" ariaLabel="Month" value={title} onChange={setTitle}
      options={b.months.map(m => ({ value: m.title, short: mini ? m.title.slice(0, 3) : m.title, label: m.title === b.open ? <>{m.title} <span className="badge mint">open</span></> : m.title }))} />
  );

  let page: ReactNode;
  switch (view) {
    case 'meals': page = <Meals />; break;
    case 'bazar': page = <Bazar />; break;
    case 'money': page = <MoneyView />; break;
    case 'settle': page = <Settle />; break;
    case 'items': page = <Items />; break;
    case 'history': page = <History />; break;
    case 'requests': page = <Requests />; break;
    case 'approve': page = <Approve />; break;
    case 'admin': page = <Admin />; break;
    case 'account': page = <Account onLogout={logout} forced={me.mustChange} onChanged={boot.reload} />; break;
    default: page = <Today />;
  }

  return (
    <AppCtx.Provider value={ctx}>
      <div className={'shell' + (mini ? ' mini' : '')}>
        <aside className="side">
          <div className="brand"><span className="brand-logo" data-tip={live.ok ? `Live, ${live.ago}` : 'Reconnecting'}><Logo size={36} /><i className={'brand-dot' + (live.ok ? '' : ' off')} /></span><div className="brand-t"><b>{APP}</b><small>{HOUSE}</small></div>
            <button className="side-tog" onClick={toggleMini} aria-label={mini ? 'Show the full sidebar' : 'Make the sidebar small'} data-tip={mini ? 'Expand' : 'Collapse'}><Icon.panel /></button></div>
          <div className="side-month">{monthSelect}</div>
          <div className="side-live" data-tip={live.ok ? `Live, ${live.ago}` : 'Reconnecting'}><Live ok={live.ok} ago={live.ago} /></div>
          <nav className="tabs" aria-label="Pages">
            {groups.map(g => <div key={g} className="tab-g"><span className="tab-gl">{g}</span>
              {nav.filter(n => n.group === g).map(n => <a key={n.id} className="tab" href={'#' + n.id} data-tip={n.label} aria-label={n.label} aria-current={view === n.id ? 'page' : undefined}><n.icon /><span className="tab-l">{n.label}</span>{badge[n.id] > 0 && <span className="tab-badge">{badge[n.id]}</span>}</a>)}
            </div>)}
          </nav>
          <div className="who">
            <a className="me" href="#account" title="My account" data-tip={me.display}>
              <Avatar name={me.member || me.display} />
              <span className="me-t">
                <span className="me-n"><b>{me.display}</b>{isAdmin && <span className="badge admin">admin</span>}</span>
                <span className="muted small">{me.member && me.member !== me.display ? me.member : '@' + me.username}</span>
              </span>
            </a>
            <Bell />
            <button className="icon-btn" onClick={logout} aria-label="Log out" title="Log out"><Icon.out /></button>
          </div>
        </aside>

        <div>
          <header className="top">
            <a className="brand" href="#today" aria-label={`${APP} home`}>
              <Logo size={34} />
              <div><b>{APP}<span className={'dot' + (live.ok ? '' : ' off')} title={live.ok ? 'Live' : 'Reconnecting'} /></b><small>{HOUSE}</small></div>
            </a>
            <div className="top-r">
              <Select className="monthpick" ariaLabel="Month" value={title} onChange={setTitle} align="right"
                options={b.months.map(m => ({ value: m.title, short: m.title.replace(/^(\S{3})\S*/, '$1'), label: m.title === b.open ? <>{m.title} <span className="badge mint">open</span></> : m.title }))} />
              <Bell />
              <a href="#account" className="me-btn" aria-label="My account"><Avatar name={me.member || me.display} /></a>
            </div>
          </header>
          <main className="page">
            <div key={view + title} className="view">{page}</div>
          </main>
        </div>

        <nav className="bottom" aria-label="Pages">
          {bIdx >= 0 && <span className="blob" style={{ transform: `translateX(${bIdx * 100}%)` }} />}
          {bottomIds.map(id => { const n = NAV.find(x => x.id === id)!; return <a key={id} href={'#' + id} aria-current={view === id ? 'page' : undefined}><n.icon />{n.label === 'Payments' ? 'Money' : n.label}</a>; })}
          <button onClick={() => setMore(true)} aria-current={bIdx < 0 ? 'page' : undefined} style={bIdx < 0 ? { color: 'var(--mint)' } : undefined}><Icon.more />More{isAdmin && badge.requests + badge.approve > 0 && <span className="dot-badge" />}</button>
        </nav>
        <Sheet open={more} onClose={() => setMore(false)} label="More pages">
          <div className="menu">
            {nav.filter(n => !bottomIds.includes(n.id)).map(n => <a key={n.id} href={'#' + n.id}><n.icon />{n.label}{badge[n.id] > 0 && <span className="tab-badge">{badge[n.id]}</span>}</a>)}
            <a href="#account"><Icon.user />My account · {me.display}</a>
            <button onClick={logout}><Icon.out />Log out</button>
          </div>
        </Sheet>
      </div>
    </AppCtx.Provider>
  );
}

/** Banner shown on pages a member can't change. */
export function ReadOnlyNote() {
  const { canWrite, isOpen, locked, title } = useApp();
  if (canWrite) return null;
  return <div className="note lock-note" style={{ marginBottom: 14 }}>{locked ? <><b>{title} is closed.</b> Nobody can change it now. Something wrong? <a href="#requests">Send a fix request</a>.</> : isOpen ? 'View only.' : 'This is a past month. Only admins can change it.'}</div>;
}
export const useMembers = () => { const { month } = useApp(); return useMemo(() => month?.members ?? [], [month]); };
