import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { api, useHash, useResource, type Boot, type Me, type Month, type Payment } from './lib.ts';
import { Icon, Sheet, Stamp, ToastHost, useToast } from './ui.tsx';
import { Today } from './views/Today.tsx';
import { Meals } from './views/Meals.tsx';
import { Bazar } from './views/Bazar.tsx';
import { MoneyView } from './views/Money.tsx';
import { Settle } from './views/Settle.tsx';
import { Items } from './views/Items.tsx';
import { History } from './views/History.tsx';
import { Admin } from './views/Admin.tsx';
import { Account, Login, Setup } from './views/Auth.tsx';
import { GoogleSetup, type GoogleStatus } from './views/Google.tsx';

export type Ctx = {
  boot: Boot; me: Me; isAdmin: boolean;
  title: string; setTitle: (t: string) => void; isOpen: boolean; canWrite: boolean;
  month: Month | null; monthError: string; reloadMonth: () => Promise<void>;
  pays: Payment[] | null; reloadPays: () => Promise<void>;
  reloadBoot: () => Promise<void>;
};
const AppCtx = createContext<Ctx>(null as unknown as Ctx);
export const useApp = () => useContext(AppCtx);

const NAV = [
  { id: 'today', label: 'Today', icon: Icon.home },
  { id: 'meals', label: 'Meals', icon: Icon.meals },
  { id: 'bazar', label: 'Bazar', icon: Icon.bazar },
  { id: 'money', label: 'Payments', icon: Icon.money },
  { id: 'settle', label: 'Settle up', icon: Icon.settle },
  { id: 'items', label: 'Bazar items', icon: Icon.items },
  { id: 'history', label: 'History', icon: Icon.history },
  { id: 'admin', label: 'Admin', icon: Icon.admin, admin: true },
  { id: 'account', label: 'My account', icon: Icon.user, hidden: true },
];

export function App() {
  const [status, setStatus] = useState<{ setup: boolean; me: Me | null; google: GoogleStatus } | null>(null);
  const [err, setErr] = useState('');
  const check = () => api<{ setup: boolean; me: Me | null; google: GoogleStatus }>('/api/status').then(s => { setStatus(s); setErr(''); }).catch(e => setErr(e.message));
  useEffect(() => { check(); }, []);
  const setGoogle = (g: GoogleStatus) => setStatus(s => (s ? { ...s, google: g } : s));
  const needGoogle = status && !status.google.connected && (status.setup || status.me?.role === 'admin');
  return (
    <ToastHost>
      <Stamp />
      {err ? <div className="auth"><div className="card margin"><h2>Can't reach the server</h2><p className="muted" style={{ marginTop: 8 }}>{err}. Is the app running on the PC?</p></div></div>
        : !status ? <div className="auth"><div className="skel" style={{ width: 320, height: 260 }} /></div>
        : needGoogle ? <div className="auth"><div className="card margin wide view">
            <Stamp className="" size={70} />
            <h1 style={{ fontSize: 32, margin: '12px 0 6px' }}>{status.setup ? 'Welcome to New House' : 'Reconnect Google'}</h1>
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
  const [more, setMore] = useState(false);
  useEffect(() => { setMore(false); window.scrollTo({ top: 0 }); }, [route]);

  if (boot.error && !b) return <div className="auth"><div className="card margin"><h2>Couldn't load the sheet</h2><p className="muted" style={{ margin: '8px 0 14px' }}>{boot.error}</p><button className="btn" onClick={boot.reload}>Try again</button></div></div>;
  if (!b) return <div className="auth"><div className="skel" style={{ width: 320, height: 260 }} /></div>;

  const me = b.me, isAdmin = me.role === 'admin';
  const setTitle = (t: string) => { setTitlePick(t); try { localStorage.setItem('nhl-month', t); } catch { /* ignore */ } };
  const ctx: Ctx = {
    boot: b, me, isAdmin, title, setTitle, isOpen: title === b.open, canWrite: isAdmin || title === b.open,
    month: month.data, monthError: month.error, reloadMonth: month.reload,
    pays: pays.data, reloadPays: pays.reload, reloadBoot: boot.reload,
  };
  const logout = async () => { await api('/api/logout', 'POST').catch(() => {}); onLogout(); };
  const nav = NAV.filter(n => (!n.admin || isAdmin) && !n.hidden);
  const view = me.mustChange ? 'account' : (NAV.some(n => n.id === route && (!n.admin || isAdmin)) ? route : 'today');
  const bottomIds = ['today', 'meals', 'bazar', 'money'];
  const bIdx = bottomIds.indexOf(view);
  const refresh = async () => { await api('/api/refresh', 'POST').catch(() => {}); await Promise.all([month.reload(), pays.reload(), boot.reload()]); toast('Up to date with the sheet'); };
  const monthSelect = (
    <select className="monthpick" aria-label="Month" value={title} onChange={e => setTitle(e.target.value)}>
      {b.months.map(m => <option key={m.key} value={m.title}>{m.title}</option>)}
    </select>
  );

  let page: ReactNode;
  switch (view) {
    case 'meals': page = <Meals />; break;
    case 'bazar': page = <Bazar />; break;
    case 'money': page = <MoneyView />; break;
    case 'settle': page = <Settle />; break;
    case 'items': page = <Items />; break;
    case 'history': page = <History />; break;
    case 'admin': page = <Admin />; break;
    case 'account': page = <Account onLogout={logout} forced={me.mustChange} onChanged={boot.reload} />; break;
    default: page = <Today />;
  }

  return (
    <AppCtx.Provider value={ctx}>
      <div className="shell">
        <aside className="side">
          <div className="brand"><Stamp className="" size={40} /><div><b>New House</b><small>House khata</small></div></div>
          {monthSelect}
          <nav className="tabs" aria-label="Pages">
            {nav.map(n => <a key={n.id} className="tab" href={'#' + n.id} aria-current={view === n.id ? 'page' : undefined}><n.icon />{n.label}</a>)}
          </nav>
          <div className="who">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 8 }}>
              <a href="#account" style={{ color: 'inherit', textDecoration: 'none' }}><b>{me.display}</b> {isAdmin && <span className="badge admin">admin</span>}<br /><span className="muted small">{me.member || 'no member linked'}</span></a>
              <div style={{ display: 'flex', gap: 6 }}>
                <button className={'icon-btn' + (month.busy ? ' spin' : '')} onClick={refresh} aria-label="Refresh from the sheet"><Icon.refresh /></button>
                <button className="icon-btn" onClick={logout} aria-label="Log out"><Icon.out /></button>
              </div>
            </div>
          </div>
        </aside>

        <div>
          <header className="top">
            <div className="brand"><Stamp className="" size={34} /><b>New House</b></div>
            <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
              {monthSelect}
              <button className={'icon-btn' + (month.busy ? ' spin' : '')} onClick={refresh} aria-label="Refresh from the sheet"><Icon.refresh /></button>
            </div>
          </header>
          <main className="page">
            <div key={view + title} className="view">{page}</div>
          </main>
        </div>

        <nav className="bottom" aria-label="Pages">
          {bIdx >= 0 && <span className="blob" style={{ transform: `translateX(${bIdx * 100}%)` }} />}
          {bottomIds.map(id => { const n = NAV.find(x => x.id === id)!; return <a key={id} href={'#' + id} aria-current={view === id ? 'page' : undefined}><n.icon />{n.label === 'Payments' ? 'Money' : n.label}</a>; })}
          <button onClick={() => setMore(true)} aria-current={bIdx < 0 ? 'page' : undefined} style={bIdx < 0 ? { color: 'var(--spruce)' } : undefined}><Icon.more />More</button>
        </nav>
        <Sheet open={more} onClose={() => setMore(false)} label="More pages">
          <div className="menu">
            {nav.filter(n => !bottomIds.includes(n.id)).map(n => <a key={n.id} href={'#' + n.id}><n.icon />{n.label}</a>)}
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
  const { canWrite, isOpen } = useApp();
  if (canWrite) return null;
  return <div className="note" style={{ marginBottom: 14 }}>{isOpen ? 'View only.' : 'This month is closed. Only admins can change it.'}</div>;
}
export const useMembers = () => { const { month } = useApp(); return useMemo(() => month?.members ?? [], [month]); };
