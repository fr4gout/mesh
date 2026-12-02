import { useEffect, useRef, useState, type ReactNode } from 'react';
import { useApp } from '../App.tsx';
import { addDays, api, dayOf, markSeen, nf, seen, terms, tk, todayIso, useCountUp, weekday, type Month } from '../lib.ts';
import { Avatar, Card, Icon, Money, Select, useToast } from '../ui.tsx';



export function Today() {
  const { month, title, monthError, me, isOpen, boot } = useApp();
  if (monthError && !month) return <Card title="Couldn't read this month"><p className="muted">{monthError}</p></Card>;
  if (!month) return <div className="home"><div className="skel" style={{ gridArea: 'hero', height: 220 }} /><div className="skel" style={{ gridArea: 'chart', height: 340 }} /></div>;
  const m = month;
  const n = m.days.length || 30;
  const t = todayIso();
  const future = t.slice(0, 7) < m.key;
  const dayNo = future ? 0 : isOpen && t.startsWith(m.key) ? dayOf(t) : n;
  const mine = m.settle.find(r => r.name.trim().toLowerCase() === me.member.trim().toLowerCase());
  const myWho = m.who.find(w => w.name.trim().toLowerCase() === me.member.trim().toLowerCase());
  const recent = m.days.filter(d => d.amount).slice().reverse().slice(0, 5);
  const manager = boot.settings.manager || 'Manager';
  const bazarDays = m.days.filter(d => d.amount).length;
  const left = n - dayNo;
  const todayRow = m.days.find(d => d.date === t);

  return (
    <>
    <Nudges m={m} today={t} dayNo={dayNo} n={n} mine={mine} manager={manager} />
    <div className="home">
      <header className="hero">
        <p className="hero-date">{isOpen && todayRow ? longDate(t) : m.title}</p>
        <h1 className="rate" aria-label={`${tk(m.kpi.rate, 2)} a meal`}><RateFigure v={m.kpi.rate} /><span className="per">{isOpen ? 'a meal so far' : 'a meal'}</span></h1>
        <p className="hero-sub">
          {tk(m.kpi.spent)} spent on bazar over {bazarDays} {bazarDays === 1 ? 'day' : 'days'}, {nf(m.kpi.meals)} {m.kpi.meals === 1 ? 'meal' : 'meals'} eaten.
          {isOpen && !future ? ` ${left} ${left === 1 ? 'day' : 'days'} to go.` : future ? ' Starts on the 1st.' : ''}
        </p>
        {isOpen && <div className="hero-act"><a className="btn" href="#bazar"><Icon.plus />Add bazar</a><a className="btn ghost" href="#meals">All meals</a></div>}
      </header>

      {isOpen && todayRow && (() => {
        const myName = m.members.find(x => x.toLowerCase() === me.member.toLowerCase());
        const tom = m.days.find(d => d.date === addDays(t, 1));
        const sum = (d?: Month['days'][number]) => d ? Object.values(d.meals).reduce((a, b) => a + b, 0) : 0;
        return (
          <div className="quick-wrap">
            {myName && <QuickMeals date={t} label="Your meals today" name={myName} value={todayRow.meals[myName] ?? 0} house={sum(todayRow)} />}
            {myName && tom && <QuickMeals date={tom.date} label="Tomorrow" name={myName} value={tom.meals[myName] ?? 0} house={sum(tom)} out />}
            <div className="cook"><span className="muted small">Khala cooks for</span><b>{sum(todayRow)}</b><span className="muted small">today</span>{tom && <><b>{sum(tom)}</b><span className="muted small">tomorrow</span></>}</div>
          </div>);
      })()}

      <Slip m={m} mine={mine} who={myWho?.text} name={me.member} manager={manager} />

      <WallChart m={m} today={t} me={me.member} />

      <section className="plain who-sec">
        <div className="plain-h"><h2>Who pays whom</h2><a href="#settle" className="small">Full bill</a></div>
        <WhoPays who={m.who} me={me.member} manager={manager} />
      </section>

      <section className="plain bazar-sec">
        <div className="plain-h"><h2>Latest bazar</h2><a href="#bazar" className="small">All days</a></div>
        <Rota />
        {recent.length ? <div className="list">{recent.map(d => (
          <div className="entry" key={d.date}>
            <div className="date-tag">{dayOf(d.date)}<small>{weekday(d.date)}</small></div>
            <div>
              <div className="t">{d.shoppers.join(', ') || 'Bazar'}</div>
              {d.desc ? <div className="muted small">{d.desc}</div> : terms(d.expr).length > 1 && <div className="muted small">{terms(d.expr).length} items</div>}
            </div>
            <div className="amt">{tk(d.amount)}</div>
          </div>))}</div> : <p className="empty">No bazar yet. The first trip shows up here.</p>}
      </section>
    </div>
    </>
  );
}

const longDate = (iso: string) => new Date(iso + 'T00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });

/** ৳4,468 in signboard type, the paisa small. */
function RateFigure({ v }: { v: number }) {
  const c = useCountUp(v);
  const [whole, dec] = c.toFixed(2).split('.');
  return <span className="fig"><span className="cur">৳</span>{Number(whole).toLocaleString('en-IN')}<span className="dec">.{dec}</span></span>;
}

/** Your meals today, one tap away. */
function QuickMeals({ date, name, value, house, label, out }: { date: string; name: string; value: number; house: number; label: string; out?: boolean }) {
  const { title, reloadMonth, canWrite } = useApp();
  const toast = useToast();
  const [v, setV] = useState(value);
  const [bump, setBump] = useState(0);
  const timer = useRef(0);
  useEffect(() => setV(value), [value]);
  const change = (d: number) => {
    const next = Math.max(0, Math.min(9, v + d)); if (next === v && d !== 0) return;
    setV(next); setBump(b => b + 1);
    clearTimeout(timer.current);
    timer.current = window.setTimeout(async () => {
      try { await api('/api/meals', 'PUT', { title, date, counts: { [name]: next } }); toast(`Saved: ${next} ${next === 1 ? 'meal' : 'meals'} ${out ? 'tomorrow' : 'today'}`); }
      catch (e) { toast((e as Error).message, true); setV(value); }
      reloadMonth();
    }, 700);
  };
  return (
    <section className={'quick' + (out ? ' tomorrow' : '')} aria-label={label}>
      <div className="quick-t"><b>{label}</b><span className="muted small">{house + (v - value)} in the house{out ? ` on ${dayOf(date)} ${weekday(date)}` : ''}</span>
        {out && canWrite && <button className="linkish" onClick={() => change(-v)} disabled={v === 0}>{v === 0 ? "You're out" : "I'm out tomorrow"}</button>}</div>
      <div className="quick-c">
        <button className="round" onClick={() => change(-1)} disabled={!canWrite || v === 0} aria-label="One meal less">−</button>
        <span key={bump} className={'quick-n' + (bump ? ' bump' : '')} aria-live="polite">{v}</span>
        <button className="round plus" onClick={() => change(1)} disabled={!canWrite} aria-label="One meal more">+</button>
      </div>
    </section>
  );
}

/** The meal chart from the wall: one row per person, one column per day, a dot per meal. */
function WallChart({ m, today, me }: { m: Month; today: string; me: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const ti = m.days.findIndex(d => d.date === today);
  useEffect(() => {
    const el = ref.current; if (!el || ti < 0) return;
    const col = el.querySelector<HTMLElement>(`[data-c="${ti}"]`);
    if (col) el.scrollLeft = Math.max(0, col.offsetLeft - el.clientWidth * 0.6);
  }, [ti, m.key]);
  const max = Math.max(1, ...m.days.map(d => d.amount));
  const meIs = (n: string) => !!me && n.toLowerCase() === me.toLowerCase();
  const total = (n: string) => m.days.reduce((a, d) => a + (d.meals[n] ?? 0), 0);
  return (
    <section className="wall" aria-label="Meal chart">
      <div className="wall-h"><h2>Meal chart</h2><span className="muted small">Number of meals each day. Bars at the bottom are bazar spending.</span></div>
      <div className="wall-s" ref={ref}>
        <table className="wc" style={{ ['--n' as string]: m.days.length }}>
          <thead><tr><th className="nm" scope="col"><span className="sr">Name</span></th>
            {m.days.map((d, i) => <th key={d.date} data-c={i} scope="col" className={(d.date === today ? 'td ' : '') + (d.date > today ? 'fut ' : '') + (i && weekday(d.date) === 'Sat' ? 'wk' : '')}><a href="#meals"><b>{i + 1}</b><small>{weekday(d.date).slice(0, 2)}</small></a></th>)}
            <th className="tot" scope="col">Meals</th></tr></thead>
          <tbody>{m.members.map(n => (
            <tr key={n} className={meIs(n) ? 'me' : ''}>
              <th scope="row" className="nm"><span className="nm-in"><Avatar name={n} size="sm" /><span>{n}</span>{meIs(n) && <em className="you">you</em>}</span></th>
              {m.days.map((d, i) => { const v = d.meals[n] ?? 0; const fut = d.date > today; return (
                <td key={d.date} className={(d.date === today ? 'td ' : '') + (fut ? 'fut ' : '') + (i && weekday(d.date) === 'Sat' ? 'wk' : '')} title={`${n}, ${d.date}: ${v} ${v === 1 ? 'meal' : 'meals'}`}>
                  {!fut && <span className={'slot' + (v ? ' on' : '')} style={{ ['--c' as string]: i }}>{v || ''}</span>}
                </td>); })}
              <td className="tot">{total(n)}</td>
            </tr>))}</tbody>
          <tfoot><tr><th scope="row" className="nm"><span className="nm-in"><Icon.cart /><span>Bazar</span></span></th>
            {m.days.map((d, i) => <td key={d.date} className={(d.date === today ? 'td ' : '') + (i && weekday(d.date) === 'Sat' ? 'wk' : '')} title={d.amount ? `${d.date}: ${tk(d.amount)}` : ''}><span className="spend-box">{d.amount > 0 && <i className="spend" style={{ height: `${Math.max(12, (d.amount / max) * 100)}%`, ['--c' as string]: i }} />}</span></td>)}
            <td className="tot">{tk(m.kpi.spent)}</td></tr></tfoot>
        </table>
      </div>
    </section>
  );
}

/** Your share as a receipt slip. */
function Slip({ m, mine, who, name, manager }: { m: Month; mine?: Month['settle'][number]; who?: string; name: string; manager: string }) {
  if (!name || !mine) return (
    <section className="slip"><div className="slip-in"><h2>Your share</h2>
      <p className="muted" style={{ marginTop: 8 }}>{!name ? 'Your login isn’t linked to a name in the sheet yet. Ask an admin to link it in Admin → People & logins.' : `${name} isn’t in ${m.title}’s bill.`}</p></div></section>);
  const meal = m.summary.find(s => s.name.toLowerCase() === name.toLowerCase());
  const owe = mine.total > 0.5, back = mine.total < -0.5;
  const lines: [string, number][] = [
    ['Rent and utilities', mine.rentUtil], ['Khala', mine.khala], ['Electricity', mine.elec], ['Internet', mine.net], ...(mine.due ? [['Due from before', mine.due] as [string, number]] : []),
    [`Meals, ${nf(mine.meals)} × ${tk(m.kpi.rate, 2)}`, meal?.mealCost ?? 0],
  ];
  const minus: [string, number][] = [['Bazar you paid for', mine.bazar], ['Already paid', mine.paid]];
  return (
    <section className="slip" aria-label="Your share">
      <div className="slip-in">
        <div className="slip-h"><h2>Your share</h2><span className="muted small">{m.title}</span></div>
        <dl className="slip-l">
          {lines.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{tk(v)}</dd></div>)}
          {minus.filter(([, v]) => v).map(([k, v]) => <div key={k} className="minus"><dt>{k}</dt><dd>−{tk(v)}</dd></div>)}
        </dl>
        <div className={'slip-t ' + (owe ? 'neg' : back ? 'pos' : '')}>
          <span>{owe ? `Send to ${manager}` : back ? `${manager} pays you back` : 'All settled'}</span>
          <b><Money value={Math.abs(mine.total)} /></b>
        </div>
        {who && <p className="muted small slip-f">The sheet says: {who.replace(/^[➜⬅]\s*/, '')}</p>}
      </div>
    </section>
  );
}

export function Balance({ rows, me }: { rows: { name: string; v: number }[]; me?: string }) {
  const max = Math.max(1, ...rows.map(r => Math.abs(r.v)));
  return (
    <>
      <div className="legend"><span><i style={{ background: 'var(--coral)' }} />owes for meals</span><span><i style={{ background: 'var(--mint)' }} />gets money back</span></div>
      <div className="bars">{rows.map(r => {
        const w = Math.min(1, Math.abs(r.v) / max);
        return (
          <div key={r.name} className={'bar' + (me && r.name.toLowerCase() === me.toLowerCase() ? ' me' : '')}>
            <span><Avatar name={r.name} size="sm" />{r.name}</span>
            <span className="l">{r.v < 0 && <i style={{ width: `${w * 100}%` }} />}</span>
            <span className="r">{r.v > 0 && <i style={{ width: `${w * 100}%` }} />}</span>
            <span className={'v ' + (r.v < 0 ? 'neg' : r.v > 0 ? 'pos' : 'muted')}>{r.v > 0 ? '+' : ''}{nf(r.v)}</span>
          </div>);
      })}</div>
    </>
  );
}

export function WhoPays({ who, me, manager }: { who: Month['who']; me?: string; manager?: string }) {
  if (!who.length) return <p className="empty">Nothing to settle yet.</p>;
  const mgr = (manager ?? '').toLowerCase();
  const isMgr = (w: Month['who'][number]) => w.name.toLowerCase() === mgr || /^Manager/.test(w.text);
  const boss = who.find(isMgr);
  const rest = who.filter(w => !isMgr(w));
  const collect = rest.filter(w => w.amount > 0.5).reduce((a, w) => a + w.amount, 0);
  const max = Math.max(1, ...rest.map(w => Math.abs(w.amount)));
  const name = boss?.name || manager || 'Manager';
  return (
    <div className="pay">
      <div className="pay-boss">
        <Avatar name={name} size="lg" />
        <div><b>{name} collects</b><span className="muted small">Holds the house money and pays the bills</span></div>
        <span className="pay-sum">{tk(collect)}</span>
      </div>
      <ul className="pay-list">{rest.map(w => {
        const settled = Math.abs(w.amount) < 1;
        const owes = !settled && w.amount > 0;
        const isMe = !!me && w.name.toLowerCase() === me.toLowerCase();
        return (
          <li key={w.name} className={'pay-row' + (isMe ? ' me' : '')}>
            <Avatar name={w.name} />
            <div className="pay-mid">
              <div className="pay-n"><b>{w.name}</b>{isMe && <em className="you">you</em>}</div>
              <div className="pay-bar"><i className={owes ? 'out' : 'in'} style={{ width: settled ? 0 : `${Math.max(4, (Math.abs(w.amount) / max) * 100)}%` }} /></div>
            </div>
            <div className="pay-amt">
              {settled ? <span className="settled"><Icon.check />Settled</span> : <>
                <b className={owes ? 'neg' : 'pos'}>{tk(Math.abs(w.amount))}</b>
                <span className="muted small">{owes ? `to ${name}` : `back from ${name}`}</span></>}
            </div>
          </li>);
      })}</ul>
    </div>
  );
}

/** Small banners: meals not marked by 3pm, bill due near month end, bazar running over last month's pace. */
function Nudges({ m, today, dayNo, n, mine, manager }: { m: Month; today: string; dayNo: number; n: number; mine?: Month['settle'][number]; manager: string }) {
  const { isOpen, me, boot } = useApp();
  const [, force] = useState(0);
  if (!isOpen) return null;
  const items: { k: string; text: ReactNode; act?: ReactNode }[] = [];
  const todayRow = m.days.find(d => d.date === today);
  const myCount = todayRow && me.member ? todayRow.meals[me.member] ?? 0 : 1;
  if (todayRow && me.member && myCount === 0 && new Date().getHours() >= 15)
    items.push({ k: `meals-${today}`, text: <>You haven't marked any meals today.</>, act: <button className="btn sm" onClick={() => document.querySelector('.quick')?.scrollIntoView({ behavior: 'smooth', block: 'center' })}>Mark meals</button> });
  if (mine && mine.total > 0.5 && dayNo >= n - 4)
    items.push({ k: `bill-${m.key}-${today}`, text: <>Your bill of <b>{tk(mine.total)}</b> is due to {manager} by the end of the month.</>, act: <a className="btn sm" href="#money">Tell {manager} I paid</a> });
  const done = boot.dashboard.filter(r => r.key < m.key && r.meals >= 30).sort((a, b) => (a.key < b.key ? 1 : -1))[0];
  if (done && dayNo >= 5 && m.kpi.meals > 0) {
    const pace = (m.kpi.spent / dayNo) * n, lastPace = done.spent;
    if (pace > lastPace * 1.1 || m.kpi.rate > done.rate * 1.08)
      items.push({ k: `budget-${m.key}-${today}`, text: <>Bazar is running about <b>{tk(Math.max(0, pace - lastPace))}</b> over {done.title.split(' ')[0]}'s pace. The meal rate is <b>{tk(m.kpi.rate, 2)}</b> now, {done.title.split(' ')[0]} ended at {tk(done.rate, 2)}.</> });
  }
  const show = items.filter(x => !seen(x.k));
  if (!show.length) return null;
  return (
    <div className="nudges">{show.map(x => (
      <div key={x.k} className="nudge" role="status">
        <span className="nudge-i" aria-hidden="true">!</span><p>{x.text}</p>
        <div className="nudge-a">{x.act}<button className="icon-btn" aria-label="Hide this" onClick={() => { markSeen(x.k); force(v => v + 1); }}>×</button></div>
      </div>))}</div>
  );
}

/** Whose turn it is to go to the bazar. Moves on by itself when someone adds a trip. */
export function Rota({ full = false }: { full?: boolean }) {
  const { extras, me, isAdmin, reloadExtras } = useApp();
  const toast = useToast();
  const q = extras?.rota ?? [];
  if (!q.length) return null;
  const swap = async (a: string, b: string) => {
    try { await api('/api/rota/swap', 'POST', { a, b }); toast(`Swapped: ${b} goes before ${a}`); await reloadExtras(); } catch (e) { toast((e as Error).message, true); }
  };
  if (!full) return (
    <div className="rota-mini"><span className="muted small">Next to go</span><span className="rota-next"><Avatar name={q[0]} size="sm" /><b>{q[0]}</b></span>
      {q.length > 1 && <span className="muted small">then {q.slice(1, 3).join(', ')}</span>}</div>);
  return (
    <ol className="rota">{q.map((name, i) => {
      const mine = name.toLowerCase() === me.member.toLowerCase();
      return (
        <li key={name} className={(i === 0 ? 'next ' : '') + (mine ? 'me' : '')}>
          <span className="rota-n">{i + 1}</span><Avatar name={name} size="sm" /><b>{name}</b>{mine && <em className="you">you</em>}{i === 0 && <span className="badge">next</span>}
          {(mine || isAdmin) && q.length > 1 && <Select className="inline rota-sw" ariaLabel={`Swap ${name}'s turn`} value="" onChange={v => v && swap(name, v)}
            options={[{ value: '', label: 'Swap with…', short: 'Swap' }, ...q.filter(x => x !== name).map(x => ({ value: x, label: x }))]} />}
        </li>);
    })}</ol>
  );
}
