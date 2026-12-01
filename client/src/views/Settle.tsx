import { useState } from 'react';
import { ReadOnlyNote, useApp } from '../App.tsx';
import { api, calc, nf, tk, type Month } from '../lib.ts';
import { Avatar, Icon, Skeleton, useToast } from '../ui.tsx';

function CellInput({ value, onSave, label }: { value: number; onSave: (v: string) => Promise<void>; label: string }) {
  const [v, setV] = useState(value ? String(value) : '');
  const [saving, setSaving] = useState(false);
  const commit = async () => {
    if ((calc(v) || 0) === (value || 0) && !(v === '' && value)) return;
    setSaving(true); try { await onSave(v); } finally { setSaving(false); }
  };
  return <input className="cell-in" aria-label={label} value={v} placeholder="0" disabled={saving} onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()} inputMode="decimal" />;
}

export function Settle() {
  const { month, title, me, isAdmin, reloadMonth, boot } = useApp();
  const toast = useToast();
  const [pick, setPick] = useState<string>('');
  if (!month) return <Skeleton h={420} />;
  const rows = month.settle;
  const sum = (k: keyof (typeof rows)[number]) => rows.reduce((a, r) => a + (Number(r[k]) || 0), 0);
  const saveDue = (member: string) => async (expr: string) => {
    if (expr && Number.isNaN(calc(expr))) { toast('Check the amount', true); return; }
    try { await api('/api/due', 'PUT', { title, member, expr }); toast(`${month.dueLabel} saved for ${member}`); await reloadMonth(); } catch (x) { toast((x as Error).message, true); }
  };
  const saveActual = (label: string) => async (expr: string) => {
    if (expr && Number.isNaN(calc(expr))) { toast('Check the amount', true); return; }
    try { await api('/api/actual', 'PUT', { title, label, expr }); toast(`${label} saved`); await reloadMonth(); } catch (x) { toast((x as Error).message, true); }
  };
  const mgrName = boot.settings.manager || 'Manager';
  const isMgr = (n: string) => n.toLowerCase() === mgrName.toLowerCase();
  const meIs = (n: string) => !!me.member && n.toLowerCase() === me.member.toLowerCase();
  const others = rows.filter(r => !isMgr(r.name));
  const mgrRow = rows.find(r => isMgr(r.name));
  const toCollect = others.filter(r => r.total > 0.5).reduce((a, r) => a + r.total, 0);
  const toGiveBack = -others.filter(r => r.total < -0.5).reduce((a, r) => a + r.total, 0);
  const ownShare = mgrRow?.total ?? 0;
  const received = sum('paid');
  const cash = month.kpi.cashLeft;
  const paidOut = month.budget.reduce((a, b) => a + (b.actual ?? 0), 0);
  const hasNow = cash + received - paidOut;
  const bills = sum('rentUtil') + sum('khala') + sum('elec') + sum('net');
  const billsLeft = bills - paidOut;
  const willHave = hasNow + toCollect - toGiveBack + ownShare;
  const leftOver = willHave - billsLeft;
  const ordered = [...rows].sort((x, y) => Number(meIs(y.name)) - Number(meIs(x.name)) || Number(isMgr(x.name)) - Number(isMgr(y.name)));

  return (
    <>
      <div className="head">
        <div><h1>Settle up</h1><p className="sub">Who owes what for {title}, and where the house money stands.</p></div>
      </div>
      <ReadOnlyNote />

      <div className="mgr">
        <section className="ledger">
          <div className="ledger-h"><Avatar name={mgrName} /><div><h2>{mgrName} has now</h2><span className="muted small">Money in the manager's hands today</span></div></div>
          <dl>
            <div><dt>Bazar money left</dt><dd>{tk(cash)}</dd><small>{tk(month.kpi.paidIn)} paid in, {tk(month.kpi.spent)} spent</small></div>
            <div><dt>House bill money received</dt><dd>{tk(received)}</dd></div>
            <div className="minus"><dt>Bills already paid out</dt><dd>−{tk(paidOut)}</dd></div>
          </dl>
          <div className="ledger-t"><span>Has now</span><b>{tk(hasNow)}</b></div>
        </section>

        <section className="ledger">
          <div className="ledger-h"><span className="ledger-i"><Icon.check /></span><div><h2>When everyone pays</h2><span className="muted small">The month closed out, step by step</span></div></div>
          <dl>
            <div><dt>Has now</dt><dd>{tk(hasNow)}</dd></div>
            <div><dt>Still to collect from {others.filter(r => r.total > 0.5).length} members</dt><dd>+{tk(toCollect)}</dd></div>
            {ownShare !== 0 && <div><dt>{mgrName}'s own share</dt><dd>+{tk(ownShare)}</dd></div>}
            {toGiveBack > 0 && <div className="minus"><dt>To give back</dt><dd>−{tk(toGiveBack)}</dd></div>}
            <div className="minus"><dt>Bills still to pay out</dt><dd>−{tk(billsLeft)}</dd><small>Rent, khala, electricity and internet: {tk(bills)} in all</small></div>
          </dl>
          <div className={'ledger-t ' + (leftOver < -1 ? 'neg' : '')}><span>{Math.abs(leftOver) < 2 ? 'Balanced' : leftOver > 0 ? 'Left over' : 'Short by'}</span><b>{Math.abs(leftOver) < 2 ? '✓' : tk(Math.abs(leftOver))}</b></div>
          <p className="muted small ledger-f">{Math.abs(leftOver) < 2 ? 'Once everyone pays, the bills are covered exactly.' : leftOver > 0 ? `This is mostly ${month.dueLabel.toLowerCase()} money and rounding. It stays with ${mgrName}.` : `Money is missing somewhere. Check the bills paid out and the payments.`}</p>
        </section>
      </div>

      <Calc month={month} pick={pick || me.member || ''} setPick={setPick} manager={mgrName} />

      <div className="plain-h" style={{ marginTop: 34 }}><h2>Each person's bill</h2><span className="muted small">Meal rate {tk(month.kpi.rate, 2)}</span></div>
      <div className="bills">{ordered.map(r => {
        const meal = month.summary.find(x => x.name.toLowerCase() === r.name.toLowerCase());
        const owe = r.total > 0.5, back = r.total < -0.5;
        const lines: [string, number][] = [['Rent and utilities', r.rentUtil], ['Khala', r.khala], ['Electricity', r.elec], ['Internet', r.net], [`Meals, ${nf(r.meals)} × ${tk(month.kpi.rate, 2)}`, meal?.mealCost ?? r.bazar - r.balance]];
        return (
          <article key={r.name} className={'bill-c' + (meIs(r.name) ? ' me' : '')} onClick={e => { if ((e.target as HTMLElement).closest('input')) return; setPick(r.name); document.querySelector('.calc')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
            <header><Avatar name={r.name} /><div className="pay-n"><b>{r.name}</b>{meIs(r.name) && <em className="you">you</em>}{isMgr(r.name) && <span className="badge">manager</span>}</div></header>
            <dl>
              {lines.map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{tk(v)}</dd></div>)}
              {(isAdmin || r.due) ? <div><dt>{month.dueLabel}</dt><dd>{isAdmin ? <CellInput key={title + r.name + r.due} value={r.due} label={`${month.dueLabel} for ${r.name}`} onSave={saveDue(r.name)} /> : tk(r.due)}</dd></div> : null}
              <div className="minus"><dt>Bazar paid for</dt><dd>−{tk(r.bazar)}</dd></div>
              <div className="minus"><dt>Already paid</dt><dd>−{tk(r.paid)}</dd></div>
            </dl>
            <footer className={owe ? 'neg' : back ? 'pos' : ''}><span>{isMgr(r.name) ? 'Own share' : owe ? `Sends to ${mgrName}` : back ? `Gets back from ${mgrName}` : 'All settled'}</span><b>{tk(Math.abs(r.total))}</b></footer>
          </article>);
      })}</div>

      {month.budget.length > 0 && <>
        <div className="plain-h" style={{ marginTop: 34 }}><h2>Bills paid out</h2><span className="muted small">{tk(paidOut)} of {tk(month.budget.reduce((a, b) => a + b.budget, 0))}</span></div>
        <ul className="outs">{month.budget.map(b => {
          const done = b.actual ?? 0, pct = b.budget ? Math.min(1, done / b.budget) : 0;
          return (
            <li key={b.label}>
              <div className="outs-t"><b>{b.label}</b><span className="muted small">{done >= b.budget && b.budget ? 'Paid' : `${tk(b.budget - done)} left`}</span></div>
              <div className="pay-bar"><i className="in" style={{ width: `${pct * 100}%` }} /></div>
              <div className="outs-v">{isAdmin ? <CellInput key={title + b.label + b.actual} value={b.actual ?? 0} label={`${b.label} paid out`} onSave={saveActual(b.label)} /> : <b>{tk(done)}</b>}<span className="muted small">of {tk(b.budget)}</span></div>
            </li>);
        })}</ul>
      </>}

      <details className="full">
        <summary>Show the full table</summary>
        <div className="scroll"><table className="stack">
          <thead><tr><th>Member</th><th>Rent+util</th><th>Meals</th><th>Bazar paid</th><th>Meal balance</th><th>Khala</th><th>Electricity</th><th>Net</th><th>{month.dueLabel}</th><th>Already paid</th><th>Total</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.name} className={meIs(r.name) ? 'me' : undefined}>
              <td>{r.name}</td><td>{nf(r.rentUtil, 2)}</td><td>{nf(r.meals)}</td><td>{nf(r.bazar)}</td>
              <td className={r.balance < 0 ? 'neg' : ''}>{nf(r.balance, 2)}</td><td>{nf(r.khala)}</td><td>{nf(r.elec, 2)}</td><td>{nf(r.net, 2)}</td>
              <td>{nf(r.due)}</td><td>{nf(r.paid)}</td>
              <td className={'tot ' + (r.total > 0 ? 'neg' : '')}>{tk(r.total)}</td>
            </tr>))}</tbody>
          <tfoot><tr><td>Total</td><td>{nf(sum('rentUtil'))}</td><td>{nf(sum('meals'))}</td><td>{nf(sum('bazar'))}</td><td>{nf(sum('balance'))}</td><td>{nf(sum('khala'))}</td><td>{nf(sum('elec'))}</td><td>{nf(sum('net'))}</td><td>{nf(sum('due'))}</td><td>{nf(sum('paid'))}</td><td>{tk(sum('total'))}</td></tr></tfoot>
        </table></div>
        <p className="muted small" style={{ marginTop: 10 }}>These numbers come straight from the sheet's own formulas. Total = rent share + khala + electricity + net + {month.dueLabel.toLowerCase()} − meal balance − already paid.</p>
      </details>
    </>
  );
}

/** The maths behind Settle up, written out with the real numbers: the house first, then one person. */
function Calc({ month, pick, setPick, manager }: { month: Month; pick: string; setPick: (n: string) => void; manager: string }) {
  const rows = month.settle;
  const r = rows.find(x => x.name.toLowerCase() === pick.toLowerCase());
  const view = r ? r.name : '__house';
  const k = month.kpi;
  const split = (key: 'rentUtil' | 'khala' | 'elec' | 'net', label: string) => {
    const payers = rows.filter(x => x[key] > 0.005);
    const tot = rows.reduce((a, x) => a + x[key], 0);
    return { label, tot, n: payers.length, each: payers.length ? tot / payers.length : 0, who: payers.length === rows.length ? 'everyone' : payers.map(x => x.name).join(', ') };
  };
  const splits = [split('rentUtil', 'Rent and utilities'), split('khala', 'Khala'), split('elec', 'Electricity'), split('net', 'Internet')];
  const f2 = (v: number) => tk(v, Math.abs(v % 1) > 0.004 ? 2 : 0);
  return (
    <section className="calc">
      <div className="plain-h" style={{ marginTop: 34 }}><h2>How it's calculated</h2><span className="muted small">Pick the house or a person</span></div>
      <div className="calc-tabs" role="tablist">
        <button role="tab" className="chip plain" aria-pressed={view === '__house'} onClick={() => setPick('__house')}>The house</button>
        {rows.map(x => <button key={x.name} role="tab" className="chip" aria-pressed={view === x.name} onClick={() => setPick(x.name)}><Avatar name={x.name} size="sm" />{x.name}</button>)}
      </div>

      {view === '__house' ? (
        <div className="calc-body" key="house">
          <div className="eq">
            <h3>Meal rate</h3>
            <p className="eq-l"><span>Bazar spent</span><b>{tk(k.spent)}</b><i>÷</i><span>Meals eaten</span><b>{nf(k.meals)}</b><i>=</i><strong>{tk(k.rate, 2)}</strong><span>a meal</span></p>
            <p className="muted small">Everyone pays this for each meal they ate. The money they spent on bazar is taken off their bill.</p>
          </div>
          <div className="eq">
            <h3>Bills, shared out</h3>
            <ul className="eq-list">{splits.map(x => (
              <li key={x.label}><span className="eq-k">{x.label}</span>
                <span className="eq-m">{tk(x.tot, 2)} <i>÷</i> {x.n} {x.n === 1 ? 'person' : 'people'}</span>
                <b>{f2(x.each)} each</b>
                <small className="muted">{x.who}</small></li>))}</ul>
          </div>
          <div className="eq">
            <h3>Each person's total</h3>
            <p className="eq-f">Their bills <i>+</i> {month.dueLabel.toLowerCase()} <i>+</i> meals × meal rate <i>−</i> bazar they paid for <i>−</i> already paid</p>
            <p className="muted small">More than zero means they send that to {manager}. Less than zero means {manager} gives it back.</p>
          </div>
        </div>
      ) : r && (() => {
        const meal = month.summary.find(x => x.name.toLowerCase() === r.name.toLowerCase());
        const mealCost = meal?.mealCost ?? r.meals * k.rate;
        const bills = r.rentUtil + r.khala + r.elec + r.net;
        const mine = bills + r.due + mealCost - r.bazar - r.paid;
        const ok = Math.abs(mine - r.total) < 1.5;
        return (
          <div className="calc-body" key={r.name}>
            <ol className="steps">
              <li><span className="steps-n">1</span><div><h3>Bills</h3>
                <p className="eq-m">{[['rent', r.rentUtil], ['khala', r.khala], ['electricity', r.elec], ['internet', r.net]].map(([l, v], i) => <span key={l as string}>{i ? <i> + </i> : null}{f2(v as number)} <small>{l}</small></span>)}</p>
                <b className="steps-v">{f2(bills)}</b></div></li>
              {r.due !== 0 && <li><span className="steps-n">2</span><div><h3>{month.dueLabel}</h3><p className="eq-m">From before, written in the sheet</p><b className="steps-v">+{f2(r.due)}</b></div></li>}
              <li><span className="steps-n">{r.due !== 0 ? 3 : 2}</span><div><h3>Meals</h3>
                <p className="eq-m">{nf(r.meals)} {r.meals === 1 ? 'meal' : 'meals'} <i>×</i> {tk(k.rate, 2)}</p><b className="steps-v">+{f2(mealCost)}</b></div></li>
              <li><span className="steps-n">{r.due !== 0 ? 4 : 3}</span><div><h3>Bazar they paid for</h3>
                <p className="eq-m">Money they spent at the bazar for the house</p><b className="steps-v minus">−{f2(r.bazar)}</b></div></li>
              <li><span className="steps-n">{r.due !== 0 ? 5 : 4}</span><div><h3>Already paid</h3>
                <p className="eq-m">House bill money given to {manager} this month</p><b className="steps-v minus">−{f2(r.paid)}</b></div></li>
            </ol>
            <div className={'calc-t ' + (r.total > 0.5 ? 'neg' : '')}>
              <div><span className="muted small">{f2(bills)}{r.due ? ` + ${f2(r.due)}` : ''} + {f2(mealCost)} − {f2(r.bazar)} − {f2(r.paid)}</span>
                <b>{r.total > 0.5 ? `${r.name} sends ${manager}` : r.total < -0.5 ? `${manager} gives ${r.name}` : 'All settled'}</b></div>
              <strong>{tk(Math.abs(r.total))}</strong>
            </div>
            <p className={'calc-check small ' + (ok ? '' : 'bad')}>{ok ? '✓ Matches the total in the Google Sheet.' : `The sheet says ${tk(r.total)}, these steps give ${tk(mine)}. A formula in the sheet may have changed.`}</p>
          </div>);
      })()}
    </section>
  );
}
