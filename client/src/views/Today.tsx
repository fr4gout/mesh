import { useApp } from '../App.tsx';
import { dayOf, nf, terms, tk, todayIso, weekday, type Month } from '../lib.ts';
import { Card, Count, Money, Skeleton } from '../ui.tsx';

export function Today() {
  const { month, title, monthError, me, isOpen } = useApp();
  if (monthError && !month) return <Card title="Couldn't read this month"><p className="muted">{monthError}</p></Card>;
  if (!month) return <><Skeleton h={60} /><div style={{ height: 16 }} /><Skeleton h={300} /></>;
  const m = month;
  const daysInMonth = m.days.length || 30;
  const t = todayIso();
  const future = t.slice(0, 7) < m.key;
  const dayNo = future ? 0 : isOpen && t.startsWith(m.key) ? dayOf(t) : daysInMonth;
  const mine = m.settle.find(r => r.name.trim().toLowerCase() === me.member.trim().toLowerCase());
  const myWho = m.who.find(w => w.name.trim().toLowerCase() === me.member.trim().toLowerCase());
  const recent = m.days.filter(d => d.amount).slice().reverse().slice(0, 5);

  return (
    <>
      <div className="head">
        <div>
          <h1>{title}</h1>
          <p className="sub">{future ? 'Starts soon · live from the sheet' : isOpen ? `Day ${dayNo} of ${daysInMonth} · live from the sheet` : 'Past month · from the sheet'}</p>
        </div>
        {isOpen && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
          <a className="btn" href="#meals">Today's meals</a>
          <a className="btn ghost" href="#bazar">Add bazar</a>
        </div>}
      </div>

      <div className="kpis stagger">
        <div className="kpi" style={{ ['--i' as string]: 0 }}><span>Bazar spent</span><b><Money value={m.kpi.spent} /></b></div>
        <div className="kpi" style={{ ['--i' as string]: 1 }}><span>Bazar money in</span><b><Money value={m.kpi.paidIn} /></b></div>
        <div className="kpi" style={{ ['--i' as string]: 2 }}><span>Meals</span><b><Count value={m.kpi.meals} /></b></div>
        <div className="kpi" style={{ ['--i' as string]: 3 }}><span>House bills</span><b><Money value={m.kpi.bills} /></b></div>
        <div className="kpi" style={{ ['--i' as string]: 4 }}><span>Bazar cash in hand</span><b className={m.kpi.cashLeft < 0 ? 'neg' : ''}><Money value={m.kpi.cashLeft} /></b></div>
      </div>

      <div className="hero stagger">
        <section className="card rate" style={{ ['--i' as string]: 0 }}>
          <div>
            <span className="muted" style={{ fontWeight: 700 }}>Meal rate</span>
            <div className="fig"><Money value={m.kpi.rate} d={2} /><small>/meal</small></div>
            <span className="muted small">{tk(m.kpi.spent)} ÷ {nf(m.kpi.meals)} meals{m.kpi.meals < 30 ? ' · it settles as the month fills' : ''}</span>
          </div>
          <div>
            <div className="progress" aria-label={`Day ${dayNo} of ${daysInMonth}`}><i style={{ width: `${(dayNo / daysInMonth) * 100}%` }} /></div>
            <span className="muted small">{future ? 'Not started yet' : isOpen ? `${daysInMonth - dayNo} days left this month` : 'Month complete'}</span>
          </div>
        </section>

        <MyBill m={m} mine={mine} who={myWho?.text} name={me.member} />
      </div>

      <div className="grid stagger">
        <Card title="Bazar paid vs meals eaten" className="margin" i={0} aside={<span className="muted small">at {tk(m.kpi.rate, 2)} a meal</span>}>
          <Balance rows={m.summary.map(s => ({ name: s.name, v: s.status }))} me={me.member} />
        </Card>
        <Card title="Who pays whom" i={1} aside={<a href="#settle" className="small">Full bill</a>}>
          <WhoPays who={m.who} me={me.member} />
        </Card>
        <Card title="Latest bazar" className="ruled margin span" i={2} aside={<a href="#bazar" className="small">All days</a>}>
          {recent.length ? <div className="list">{recent.map(d => (
            <div className="entry" key={d.date}>
              <div className="date-tag">{dayOf(d.date)}<small>{weekday(d.date)}</small></div>
              <div><b>{d.shoppers.join(', ') || 'Bazar'}</b>{d.desc && <div className="muted small">{d.desc}</div>}
                {terms(d.expr).length > 1 && <div className="sum-chips">{terms(d.expr).map((x, i) => <span key={i}>{x}</span>)}</div>}</div>
              <div className="amt">{tk(d.amount)}</div>
            </div>))}</div> : <p className="empty">No bazar written yet this month.</p>}
        </Card>
      </div>
    </>
  );
}

function MyBill({ m, mine, who, name }: { m: Month; mine?: Month['settle'][number]; who?: string; name: string }) {
  if (!name) return <section className="card"><h2>Your bill</h2><p className="muted" style={{ marginTop: 8 }}>Your login isn't linked to a name in the sheet yet. Ask an admin to link it.</p></section>;
  if (!mine) return <section className="card"><h2>Your bill</h2><p className="muted" style={{ marginTop: 8 }}>{name} isn't in {m.title}'s bill.</p></section>;
  const meal = m.summary.find(s => s.name.toLowerCase() === name.toLowerCase());
  return (
    <section className="card margin ruled mine" style={{ ['--i' as string]: 1 }}>
      <div className="card-h" style={{ marginBottom: 4 }}><h2>Your bill · {mine.name}</h2></div>
      <div className="fig" style={{ color: mine.total > 0 ? 'var(--clay)' : 'var(--sage)' }}><Money value={Math.abs(mine.total)} /></div>
      <p style={{ fontWeight: 700, marginBottom: 6 }}>{who || (mine.total > 0 ? 'to pay' : 'to get back')}</p>
      <div className="line"><span className="muted">Meals</span><span className="num">{nf(mine.meals)} × {tk(m.kpi.rate, 2)} = {tk(meal?.mealCost ?? 0)}</span></div>
      <div className="line"><span className="muted">Bazar you paid</span><span className="num">{tk(mine.bazar)}</span></div>
      <div className="line"><span className="muted">Rent, khala, bills</span><span className="num">{tk(mine.rentUtil + mine.khala + mine.elec + mine.net + mine.due)}</span></div>
      <div className="line"><span className="muted">Already paid</span><span className="num">{tk(mine.paid)}</span></div>
    </section>
  );
}

export function Balance({ rows, me }: { rows: { name: string; v: number }[]; me?: string }) {
  const max = Math.max(1, ...rows.map(r => Math.abs(r.v)));
  return (
    <>
      <div className="legend"><span /><span>owes</span><span>gets back</span><span /></div>
      <div className="bars">{rows.map(r => {
        const w = Math.min(1, Math.abs(r.v) / max);
        return (
          <div key={r.name} className={'bar' + (me && r.name.toLowerCase() === me.toLowerCase() ? ' me' : '')}>
            <span>{r.name}</span>
            <span className="l">{r.v < 0 && <i style={{ width: `${w * 100}%` }} />}</span>
            <span className="r">{r.v > 0 && <i style={{ width: `${w * 100}%` }} />}</span>
            <span className={'v num ' + (r.v < 0 ? 'neg' : r.v > 0 ? 'pos' : '')}>{r.v > 0 ? '+' : ''}{nf(r.v)}</span>
          </div>);
      })}</div>
    </>
  );
}

export function WhoPays({ who, me }: { who: Month['who']; me?: string }) {
  if (!who.length) return <p className="empty">Nothing to settle.</p>;
  return (
    <div className="pays">{who.map(w => {
      const settled = Math.abs(w.amount) < 1;
      const cls = settled ? '' : w.text.startsWith('➜') ? 'to' : w.text.startsWith('⬅') ? 'from' : '';
      return (
        <div key={w.name} className={'pay ' + cls}>
          <span><b>{w.name}</b>{me && w.name.toLowerCase() === me.toLowerCase() && <span className="muted small"> · you</span>}</span>
          {settled ? <span className="stamp">SETTLED</span> : <span className="small" style={{ textAlign: 'right' }}>{w.text.replace(/^[➜⬅]\s*/, '')}</span>}
        </div>);
    })}</div>
  );
}
