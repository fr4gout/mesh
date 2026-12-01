import { useEffect, useRef, useState } from 'react';
import { useApp } from '../App.tsx';
import { dayOf, nf, terms, tk, todayIso, useCountUp, weekday, type Month } from '../lib.ts';
import { Avatar, Card, Count, Icon, Money } from '../ui.tsx';

function useHeight(ref: { current: HTMLElement | null }) {
  const [h, setH] = useState(0);
  useEffect(() => { const el = ref.current; if (!el) return; const ro = new ResizeObserver(() => setH(el.clientHeight)); ro.observe(el); return () => ro.disconnect(); }, [ref]);
  return [ref, h] as const;
}

function useWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [w, setW] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  return [ref, w] as const;
}

export function Today() {
  const { month, title, monthError, me, isOpen, boot } = useApp();
  if (monthError && !month) return <Card title="Couldn't read this month"><p className="muted">{monthError}</p></Card>;
  if (!month) return <div className="dash"><div className="skel c-hero" style={{ height: 300 }} /><div className="skel c-bill" style={{ height: 300 }} /><div className="skel c-kpis" style={{ height: 300 }} /></div>;
  const m = month;
  const n = m.days.length || 30;
  const t = todayIso();
  const future = t.slice(0, 7) < m.key;
  const dayNo = future ? 0 : isOpen && t.startsWith(m.key) ? dayOf(t) : n;
  const mine = m.settle.find(r => r.name.trim().toLowerCase() === me.member.trim().toLowerCase());
  const myWho = m.who.find(w => w.name.trim().toLowerCase() === me.member.trim().toLowerCase());
  const recent = m.days.filter(d => d.amount).slice().reverse().slice(0, 6);
  const manager = boot.settings.manager || 'Manager';
  const bazarDays = m.days.filter(d => d.amount).length;
  const focus = m.days.find(d => d.date === t) ?? [...m.days].reverse().find(d => Object.keys(d.meals).length) ?? m.days[0];
  const focusTotal = focus ? Object.values(focus.meals).reduce((a, b) => a + b, 0) : 0;
  const lastBuy = [...m.days].reverse().find(d => d.amount);

  return (
    <>
      <div className="head">
        <div>
          <h1>{title}</h1>
          <p className="sub">{future ? 'Starts soon' : isOpen ? `Day ${dayNo} of ${n}` : 'Past month'} · straight from the Google Sheet</p>
        </div>
        {isOpen && <div className="actions"><a className="btn" href="#meals"><Icon.meals />Today's meals</a><a className="btn ghost" href="#bazar"><Icon.plus />Add bazar</a></div>}
      </div>

      <div className="dash stagger">
        <section className="mcard c-hero" style={{ ['--i' as string]: 0 }}>
          <div className="top-row">
            <span className="label">Meal rate<span className="dim"> · {short(m.title)}</span></span>
            <span className="live"><i />{isOpen ? 'Live' : 'Final'}</span>
          </div>
          <div className="big"><RateFigure v={m.kpi.rate} /><span className="per">per meal</span></div>
          <p className="when">{future ? 'Starts on the 1st' : isOpen ? `Day ${dayNo} of ${n}` : `${n} days`} · {bazarDays} bazar {bazarDays === 1 ? 'day' : 'days'}</p>
          <div className="mid">
            <div>
              <div className="lbl"><span>{focus ? (focus.date === t ? "Today's meals" : `Meals on ${dayOf(focus.date)} ${weekday(focus.date)}`) : 'Meals'}</span><b>{focusTotal}</b></div>
              <div className="mrow">{m.members.map(name => (
                <span key={name} className={'mchip' + ((focus?.meals[name] ?? 0) ? '' : ' zero')} title={name}><Avatar name={name} size="sm" /><b>{focus?.meals[name] ?? 0}</b></span>))}</div>
            </div>
            {lastBuy && <div className="lastbuy">
              <span className="lbl"><span>Last bazar</span></span>
              <div><b>{tk(lastBuy.amount)}</b><span> · {lastBuy.shoppers.join(', ') || 'Bazar'} · {dayOf(lastBuy.date)} {weekday(lastBuy.date)}</span></div>
            </div>}
          </div>
          <div className="stats">
            <div><span>Spent</span><b><Money value={m.kpi.spent} /></b></div>
            <div><span>Meals</span><b><Count value={m.kpi.meals} /></b></div>
            <div><span>Cash in hand</span><b><Money value={m.kpi.cashLeft} /></b></div>
            <div><span>{future || isOpen ? 'Days left' : 'Days'}</span><b>{future ? n : isOpen ? n - dayNo : n}</b></div>
          </div>
        </section>

        <MyBill m={m} mine={mine} who={myWho?.text} name={me.member} manager={manager} />

        <div className="kpis c-kpis" style={{ ['--i' as string]: 2 }}>
          <div className="kpi"><span><Icon.cart />Bazar spent</span><b><Money value={m.kpi.spent} /></b></div>
          <div className="kpi"><span><Icon.wallet />Bazar money in</span><b><Money value={m.kpi.paidIn} /></b></div>
          <div className="kpi"><span><Icon.meals />Meals</span><b><Count value={m.kpi.meals} /></b></div>
          <div className="kpi"><span><Icon.bolt />House bills</span><b><Money value={m.kpi.bills} /></b></div>
        </div>

        <Card className="c8" i={3} title="Daily bazar" aside={<span className="muted">{tk(m.kpi.spent)} over {m.days.filter(d => d.amount).length} days</span>}>
          <Daily m={m} today={t} />
        </Card>

        <Card className="c4" i={4} title="Who pays whom" aside={<a href="#settle" className="small">Full bill</a>}>
          <WhoPays who={m.who} me={me.member} manager={manager} />
        </Card>

        <Card className="c6" i={5} title="Bazar paid vs meals eaten" aside={<span className="muted">at {tk(m.kpi.rate, 2)} a meal</span>}>
          <Balance rows={m.summary.map(s => ({ name: s.name, v: s.status }))} me={me.member} />
        </Card>

        <Card className="c6" i={6} title="Latest bazar" aside={<a href="#bazar" className="small">All days</a>}>
          {recent.length ? <div className="list">{recent.map(d => (
            <div className="entry" key={d.date}>
              <div className="date-tag">{dayOf(d.date)}<small>{weekday(d.date)}</small></div>
              <div>
                <div className="t" style={{ display: 'flex', alignItems: 'center', gap: 6, flexWrap: 'wrap' }}>{d.shoppers.length ? d.shoppers.map(s => <Avatar key={s} name={s} size="sm" />) : null}<span>{d.shoppers.join(', ') || 'Bazar'}</span></div>
                {d.desc && <div className="muted small">{d.desc}</div>}
                {terms(d.expr).length > 1 && <div className="sum-chips">{terms(d.expr).map((x, i) => <span key={i}>{x}</span>)}</div>}
              </div>
              <div className="amt">{tk(d.amount)}</div>
            </div>))}</div> : <p className="empty">No bazar yet this month.</p>}
        </Card>
      </div>
    </>
  );
}

const short = (t: string) => t.replace(/ (\d{2})(\d{2})$/, ' ’$2');

/** ৳4,468 big, .00 small: easier to read at a glance. */
function RateFigure({ v }: { v: number }) {
  const c = useCountUp(v);
  const [whole, dec] = c.toFixed(2).split('.');
  return <span className="num"><span className="cur">৳</span>{Number(whole).toLocaleString('en-IN')}<span className="dec">.{dec}</span></span>;
}

function Daily({ m, today }: { m: Month; today: string }) {
  const [ref, w] = useWidth<HTMLDivElement>();
  const [, h] = useHeight(ref);
  const H = Math.max(230, h), pb = 24, pt = 22;
  const n = m.days.length || 30;
  const max = Math.max(1, ...m.days.map(d => d.amount));
  const bw = w / n;
  const top = m.days.reduce((a, d) => (d.amount > a.amount ? d : a), m.days[0] ?? { amount: 0, date: '' });
  const y = (v: number) => pt + (H - pt - pb) * (1 - v / max);
  return (
    <div className="chart" ref={ref}>
      {w > 0 && <svg viewBox={`0 0 ${w} ${H}`} aria-label="Bazar money spent each day">
        {[0.5, 1].map(f => <line key={f} className="grid-l" x1="0" x2={w} y1={y(max * f)} y2={y(max * f)} strokeDasharray="3 5" />)}
        {m.days.map((d, i) => {
          const h = Math.max(d.amount ? 3 : 2, H - pb - y(d.amount));
          const cls = d.date === today ? 'bar today' : d.amount ? 'bar' : 'bar dim';
          return <g key={d.date}>
            <rect className={cls} x={i * bw + bw * 0.18} y={H - pb - h} width={Math.max(2, bw * 0.64)} height={h} rx={Math.min(4, bw * 0.25)} style={{ animationDelay: `${i * 18}ms` }}><title>{`${d.date}: ${tk(d.amount)}`}</title></rect>
            {(i === 0 || (i + 1) % 5 === 0) && <text x={i * bw + bw / 2} y={H - 6} textAnchor="middle">{i + 1}</text>}
          </g>;
        })}
        {top && top.amount > 0 && w > 360 && (() => { const i = m.days.indexOf(top); return <text className="val" x={Math.min(w - 4, Math.max(30, i * bw + bw / 2))} y={y(top.amount) - 6} textAnchor="middle">{tk(top.amount)}</text>; })()}
      </svg>}
    </div>
  );
}

function MyBill({ m, mine, who, name, manager }: { m: Month; mine?: Month['settle'][number]; who?: string; name: string; manager: string }) {
  if (!name || !mine) return (
    <Card className="c-bill bill" i={1} title="Your bill">
      <p className="muted">{!name ? 'Your login isn’t linked to a name in the sheet yet. Ask an admin to link it in Admin → People.' : `${name} isn’t in ${m.title}’s bill.`}</p>
    </Card>);
  const meal = m.summary.find(s => s.name.toLowerCase() === name.toLowerCase());
  const owe = mine.total > 0.5, back = mine.total < -0.5;
  const charges = [
    { k: 'Rent, khala & bills', v: mine.rentUtil + mine.khala + mine.elec + mine.net + mine.due, c: '#7CC6FE' },
    { k: `Meals · ${nf(mine.meals)} × ${tk(m.kpi.rate, 2)}`, v: meal?.mealCost ?? 0, c: 'var(--coral)' },
  ];
  const credits = [
    { k: 'Bazar you paid', v: mine.bazar, c: 'var(--mint)' },
    { k: 'Already paid', v: mine.paid, c: 'var(--amber)' },
  ];
  const tot = charges.reduce((a, x) => a + x.v, 0) || 1;
  return (
    <section className="card bill c-bill" style={{ ['--i' as string]: 1 }}>
      <div className="card-h"><h2>Your bill</h2><span className="badge">{mine.name}</span></div>
      <div className={'amount ' + (owe ? 'neg' : back ? 'pos' : '')}><Money value={Math.abs(mine.total)} /></div>
      <div className="to">
        {owe ? <><Avatar name={manager} size="sm" />Send to {manager}</> : back ? <><Avatar name={manager} size="sm" />{manager} pays you back</> : <><Icon.check />All settled</>}
      </div>
      <div className="stackbar" aria-hidden="true">{charges.map(x => <i key={x.k} style={{ width: `${(x.v / tot) * 100}%`, background: x.c }} />)}</div>
      <div className="keys">
        {charges.map(x => <div className="key" key={x.k}><span><i style={{ background: x.c }} />{x.k}</span><b className="num">{tk(x.v)}</b></div>)}
        {credits.map(x => <div className="key" key={x.k}><span><i style={{ background: x.c }} />{x.k}</span><b className="num">−{tk(x.v)}</b></div>)}
      </div>
      {who && <p className="muted small" style={{ marginTop: 10 }}>From the sheet: {who.replace(/^[➜⬅]\s*/, '')}</p>}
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
  if (!who.length) return <p className="empty">Nothing to settle.</p>;
  const mgr = (manager ?? '').toLowerCase();
  return (
    <div className="xfers">{who.map(w => {
      const settled = Math.abs(w.amount) < 1;
      const isMgr = w.name.toLowerCase() === mgr || /^Manager/.test(w.text);
      const owes = !settled && !isMgr && w.amount > 0;
      const isMe = me && w.name.toLowerCase() === me.toLowerCase();
      return (
        <div key={w.name} className={'xfer' + (isMe ? ' me' : '')}>
          <Avatar name={w.name} />
          <div><div className="t">{w.name}{isMe && <span className="muted small"> · you</span>}</div>
            <div className="d">{settled ? 'Nothing to pay' : isMgr ? 'Manager · holds the house money' : owes ? `Sends to ${manager || 'manager'}` : `Gets back from ${manager || 'manager'}`}</div></div>
          {settled ? <span className="settled"><Icon.check />Settled</span>
            : <span className={'amt ' + (isMgr ? 'muted' : owes ? 'neg' : 'pos')}>{owes ? '−' : isMgr ? '' : '+'}{tk(Math.abs(w.amount))}</span>}
        </div>);
    })}</div>
  );
}
