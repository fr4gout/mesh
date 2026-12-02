import { useState } from 'react';
import { ReadOnlyNote, useApp } from '../App.tsx';
import { api, calc, dayOf, nf, tk, weekday, type Month, type Payment } from '../lib.ts';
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
  const { locked, reloadExtras } = useApp();
  const toggleLock = async () => {
    if (!locked && !confirm(`Close ${title}? Nobody can change it after this. Members can still send fix requests, and you can reopen it.`)) return;
    try { await api('/api/lock', 'POST', { title, lock: !locked }); toast(locked ? `${title} is open again` : `${title} is closed`); await reloadExtras(); } catch (e) { toast((e as Error).message, true); }
  };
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
        <div className="actions">
          <button className="btn ghost" onClick={() => shareSummary(month, mgrName).catch(e => toast((e as Error).message, true))}><Icon.arrow />Share summary</button>
          {isAdmin && <button className={'btn' + (locked ? ' ghost' : '')} onClick={toggleLock}>{locked ? 'Reopen month' : 'Close month'}</button>}
        </div>
      </div>
      <ReadOnlyNote />

      <div className="mgr">
        <section className="ledger click" onClick={() => { setPick('__mgr'); document.querySelector('.calc')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); }}>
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

      {month.budget.length > 0 && (() => {
        const toPay = month.budget.reduce((a, b) => a + b.budget, 0);
        return (
          <section className="mbills">
            <div className="mbills-h">
              <div className="ledger-h" style={{ border: 0, padding: 0 }}><Avatar name={mgrName} /><div><h2>Bills {mgrName} pays</h2><span className="muted small">Rent, khala, electricity, internet and the rest, paid from the house money</span></div></div>
              <div className="mbills-sum">
                <div><span>To pay</span><b>{tk(toPay)}</b></div>
                <div><span>Paid</span><b>{tk(paidOut)}</b></div>
                <div><span>Left</span><b className={toPay - paidOut > 0.5 ? 'neg' : ''}>{tk(toPay - paidOut)}</b></div>
              </div>
            </div>
            <div className="pay-bar mbills-bar"><i className="in" style={{ width: `${toPay ? Math.min(100, (paidOut / toPay) * 100) : 0}%` }} /></div>
            <ul className="mbills-list">{month.budget.map(b => {
              const done = b.actual ?? 0, left = b.budget - done, pct = b.budget ? Math.min(1, done / b.budget) : 0;
              const st = b.budget <= 0 && done <= 0 ? 'Nothing to pay' : done <= 0 ? 'Not paid yet' : left > 0.5 ? 'Part paid' : 'Paid';
              return (
                <li key={b.label} className={st === 'Paid' ? 'paid' : ''}>
                  <div className="mb-name"><b>{b.label}</b><span className={'mb-st ' + (st === 'Paid' ? 'done' : st === 'Part paid' || st === 'Nothing to pay' ? 'part' : '')}>{st}</span></div>
                  <div className="pay-bar"><i className="in" style={{ width: `${pct * 100}%` }} /></div>
                  <div className="mb-nums">
                    <div><span>Paid</span>{isAdmin ? <CellInput key={title + b.label + b.actual} value={b.actual ?? 0} label={`${b.label} paid out`} onSave={saveActual(b.label)} /> : <b>{tk(done)}</b>}</div>
                    <div><span>Bill</span><b>{tk(b.budget)}</b></div>
                    <div><span>Left</span><b className={left > 0.5 ? 'neg' : ''}>{tk(Math.max(0, left))}</b></div>
                  </div>
                </li>);
            })}</ul>
            {isAdmin && <p className="muted small" style={{ marginTop: 12 }}>Type what {mgrName} paid into a bill's Paid box and press Enter. It is saved to the sheet.</p>}
          </section>);
      })()}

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
  const view = r ? r.name : pick === '__mgr' ? '__mgr' : '__house';
  const { pays } = useApp();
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
        <button role="tab" className="chip" aria-pressed={view === '__mgr'} onClick={() => setPick('__mgr')}><Avatar name={manager} size="sm" />{manager}'s money</button>
        <button role="tab" className="chip plain" aria-pressed={view === '__house'} onClick={() => setPick('__house')}>The house</button>
        {rows.map(x => <button key={x.name} role="tab" className="chip" aria-pressed={view === x.name} onClick={() => setPick(x.name)}><Avatar name={x.name} size="sm" />{x.name}</button>)}
      </div>

      {view === '__mgr' ? <MgrMoney month={month} pays={pays ?? []} manager={manager} /> : view === '__house' ? (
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
          <div className="eq eq-wide">
            <h3>Bazar, trip by trip</h3>
            <div className="bz-split">
              <div>
                <span className="muted small">Spent at the bazar</span>
                <ul className="acct-list">{month.days.filter(d => d.amount).map(d => <li key={d.date}><span>{dayOf(d.date)} {weekday(d.date)}, {d.shoppers.join(', ') || 'bazar'}</span><span>{tk(d.amount)}</span></li>)}</ul>
                <div className="acct-t"><span>Total spent</span><b>{tk(k.spent)}</b></div>
              </div>
              <div>
                <span className="muted small">Bazar money paid in</span>
                <ul className="acct-list">{rows.filter(x => x.bazar).map(x => <li key={x.name}><span>{x.name}</span><span>{tk(x.bazar)}</span></li>)}</ul>
                <div className="acct-t"><span>Total paid in</span><b>{tk(rows.reduce((a, x) => a + x.bazar, 0))}</b></div>
              </div>
              <div>
                <span className="muted small">Meals eaten</span>
                <ul className="acct-list">{rows.map(x => <li key={x.name}><span>{x.name}</span><span>{nf(x.meals)}</span></li>)}</ul>
                <div className="acct-t"><span>{tk(k.spent)} ÷ {nf(k.meals)}</span><b>{tk(k.rate, 2)} a meal</b></div>
              </div>
            </div>
          </div>
        </div>
      ) : r && (() => {
        const meal = month.summary.find(x => x.name.toLowerCase() === r.name.toLowerCase());
        const mealCost = meal?.mealCost ?? r.meals * k.rate;
        const bills = r.rentUtil + r.khala + r.elec + r.net;
        const mine = bills + r.due + mealCost - r.bazar - r.paid;
        const own = (pays ?? []).filter(p => p.member.toLowerCase() === r.name.toLowerCase()).sort((x, y) => (x.date < y.date ? -1 : 1));
        const bazarPays = own.filter(p => p.type === 'Bazar');
        const billPays = own.filter(p => p.type !== 'Bazar');
        const bazarOther = r.bazar - bazarPays.reduce((a, p) => a + p.amount, 0);
        const paidOther = r.paid - billPays.reduce((a, p) => a + p.amount, 0);
        const mealDue = mealCost - r.bazar;
        const ok = Math.abs(mine - r.total) < 1.5;
        return (
          <div className="calc-body" key={r.name}>
            <ol className="steps">
              <li><span className="steps-n">1</span><div><h3>Bills</h3>
                <p className="eq-m">{[['rent', r.rentUtil], ['khala', r.khala], ['electricity', r.elec], ['internet', r.net]].map(([l, v], i) => <span key={l as string}>{i ? <i> + </i> : null}{f2(v as number)} <small>{l}</small></span>)}</p>
                <b className="steps-v">{f2(bills)}</b></div></li>
              {r.due !== 0 && <li><span className="steps-n">2</span><div><h3>{month.dueLabel}</h3><p className="eq-m">From before, written in the sheet</p><b className="steps-v">+{f2(r.due)}</b></div></li>}
              <li><span className="steps-n">{r.due !== 0 ? 3 : 2}</span><div className="steps-wide"><h3>Meal account</h3>
                <div className="acct">
                  <div className="acct-row"><span>Ate {nf(r.meals)} {r.meals === 1 ? 'meal' : 'meals'} <i>×</i> {tk(k.rate, 2)}</span><b>{f2(mealCost)}</b></div>
                  <div className="acct-row minus"><span>Paid for bazar</span><b>−{f2(r.bazar)}</b></div>
                  {bazarPays.length > 0 && <ul className="acct-list">{bazarPays.map(p => <li key={p.row}><span>{dayOf(p.date)} {weekday(p.date)}{p.note ? `, ${p.note}` : ''}</span><span>{tk(p.amount)}</span></li>)}
                    {Math.abs(bazarOther) > 0.5 && <li><span>Other bazar money in the sheet</span><span>{tk(bazarOther)}</span></li>}</ul>}
                  <div className={'acct-t ' + (mealDue > 0.5 ? 'neg' : mealDue < -0.5 ? 'pos' : '')}><span>{mealDue > 0.5 ? 'Still due for meals' : mealDue < -0.5 ? 'Paid more than eaten' : 'Meals are even'}</span><b>{mealDue < -0.5 ? '−' : '+'}{f2(Math.abs(mealDue))}</b></div>
                </div></div></li>
              <li><span className="steps-n">{r.due !== 0 ? 4 : 3}</span><div className="steps-wide"><h3>Already paid</h3>
                <div className="acct">
                  {billPays.length ? <ul className="acct-list">{billPays.map(p => <li key={p.row}><span>{dayOf(p.date)} {weekday(p.date)}, {p.type}{p.note ? `. ${p.note}` : ''}</span><span>{tk(p.amount)}</span></li>)}
                    {Math.abs(paidOther) > 0.5 && <li><span>Other payments in the sheet</span><span>{tk(paidOther)}</span></li>}</ul>
                    : <p className="muted small">No house bill money given to {manager} yet this month.</p>}
                  <div className="acct-t"><span>Total paid</span><b>−{f2(r.paid)}</b></div>
                </div></div></li>
            </ol>
            <div className={'calc-t ' + (r.total > 0.5 ? 'neg' : '')}>
              <div><span className="muted small">{f2(bills)} bills{r.due ? ` + ${f2(r.due)} ${month.dueLabel.toLowerCase()}` : ''} {mealDue < 0 ? '−' : '+'} {f2(Math.abs(mealDue))} meals − {f2(r.paid)} paid</span>
                <b>{r.total > 0.5 ? `${r.name} sends ${manager}` : r.total < -0.5 ? `${manager} gives ${r.name}` : 'All settled'}</b></div>
              <strong>{tk(Math.abs(r.total))}</strong>
            </div>
            <p className={'calc-check small ' + (ok ? '' : 'bad')}>{ok ? '✓ Matches the total in the Google Sheet.' : `The sheet says ${tk(r.total)}, these steps give ${tk(mine)}. A formula in the sheet may have changed.`} <a href="#requests">Something wrong? Ask for a fix</a></p>
          </div>);
      })()}
    </section>
  );
}

/** Every taka the manager holds: who gave it, where it went, what is left, and what is still coming. */
function MgrMoney({ month, pays, manager }: { month: Month; pays: Payment[]; manager: string }) {
  const k = month.kpi;
  const people = [...new Set(pays.map(p => p.member))];
  const byPerson = people.map(n => {
    const mine = pays.filter(p => p.member === n);
    const types = [...new Set(mine.map(p => p.type))].map(t => ({ t, v: mine.filter(p => p.type === t).reduce((a, p) => a + p.amount, 0) }));
    return { n, total: mine.reduce((a, p) => a + p.amount, 0), types };
  }).sort((a, b) => b.total - a.total);
  const moneyIn = pays.reduce((a, p) => a + p.amount, 0);
  const trips = month.days.filter(d => d.amount).length;
  const paidOut = month.budget.reduce((a, b) => a + (b.actual ?? 0), 0);
  const moneyOut = k.spent + paidOut;
  const hasNow = moneyIn - moneyOut;
  const coming = month.settle.filter(r => r.total > 0.5).sort((a, b) => b.total - a.total);
  const back = month.settle.filter(r => r.total < -0.5);
  const comingTot = coming.reduce((a, r) => a + r.total, 0) + back.reduce((a, r) => a + r.total, 0);
  const billsLeft = month.budget.reduce((a, b) => a + b.budget - (b.actual ?? 0), 0);
  const last = pays.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 4);
  return (
    <div className="calc-body mm" key="mgr">
      <div className="mm-top">
        <div><span className="muted small">Money in</span><b>{tk(moneyIn)}</b></div><i>−</i>
        <div><span className="muted small">Money out</span><b>{tk(moneyOut)}</b></div><i>=</i>
        <div className="mm-now"><span className="muted small">{manager} has now</span><strong className={hasNow < -0.5 ? 'neg' : ''}>{tk(hasNow)}</strong></div>
      </div>
      <div className="mm-cols">
        <div className="eq">
          <h3>Money in <span className="muted small">from {people.length} {people.length === 1 ? 'person' : 'people'}</span></h3>
          {byPerson.length ? <ul className="eq-list">{byPerson.map(x => (
            <li key={x.n}><span className="eq-k mm-p"><Avatar name={x.n} size="sm" />{x.n}</span><b>{tk(x.total)}</b>
              <small className="muted">{x.types.map(t => `${t.t} ${tk(t.v)}`).join(', ')}</small></li>))}
            <li className="mm-sum"><span className="eq-k">Total in</span><b>{tk(moneyIn)}</b></li></ul>
            : <p className="muted small">No money given to {manager} yet this month.</p>}
        </div>
        <div className="eq">
          <h3>Money out</h3>
          <ul className="eq-list">
            <li><span className="eq-k">Bazar</span><b>{tk(k.spent)}</b><small className="muted">{trips} {trips === 1 ? 'trip' : 'trips'}, the meal rate comes from this</small></li>
            {month.budget.map(b => <li key={b.label}><span className="eq-k">{b.label}</span><b>{tk(b.actual ?? 0)}</b><small className="muted">{(b.actual ?? 0) <= 0 ? `not paid yet, ${tk(b.budget)} to pay` : (b.actual ?? 0) >= b.budget - 0.5 ? `paid in full` : `of ${tk(b.budget)}, ${tk(b.budget - (b.actual ?? 0))} left`}</small></li>)}
            <li className="mm-sum"><span className="eq-k">Total out</span><b>{tk(moneyOut)}</b></li>
          </ul>
        </div>
        <div className="eq">
          <h3>Still coming in</h3>
          {coming.length ? <ul className="eq-list">{coming.map(r => (
            <li key={r.name}><span className="eq-k mm-p"><Avatar name={r.name} size="sm" />{r.name}{r.name.toLowerCase() === manager.toLowerCase() ? ' (own share)' : ''}</span><b>{tk(r.total)}</b></li>))}
            {back.map(r => <li key={r.name}><span className="eq-k mm-p"><Avatar name={r.name} size="sm" />{r.name} gets back</span><b>−{tk(-r.total)}</b></li>)}
            <li className="mm-sum"><span className="eq-k">Total coming</span><b>{tk(comingTot)}</b></li></ul>
            : <p className="muted small">Everyone has paid. Nothing more is coming.</p>}
        </div>
      </div>
      <div className="mm-end">
        <p><span>Has now</span> <b>{tk(hasNow)}</b> <i>+</i> <span>still coming</span> <b>{tk(comingTot)}</b> <i>−</i> <span>bills still to pay</span> <b>{tk(billsLeft)}</b> <i>=</i> <strong>{tk(hasNow + comingTot - billsLeft)}</strong> <span>left with {manager} at the end</span></p>
        {Math.abs(k.cashLeft - (moneyIn - k.spent - (pays.filter(p => p.type !== 'Bazar').reduce((a, p) => a + p.amount, 0)))) > 1.5 && <p className="muted small">The sheet's own "cash in hand" for bazar is {tk(k.cashLeft)}.</p>}
        {last.length > 0 && <p className="muted small">Latest: {last.map(p => `${p.member} ${tk(p.amount)} on ${dayOf(p.date)} ${weekday(p.date)}`).join(', ')}.</p>}
      </div>
    </div>
  );
}

/** Draws everyone's bill as one clean image and shares it (phone) or downloads it (PC). */
async function shareSummary(m: Month, manager: string) {
  const rows = [...m.settle].sort((a, b) => b.total - a.total);
  const W = 1080, rowH = 74, top = 300, H = top + rows.length * rowH + 210;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d')!;
  await document.fonts?.ready;
  const sign = '"Archivo Black", "DM Sans", sans-serif', body = '"DM Sans", "Hind Siliguri", sans-serif';
  g.fillStyle = '#F4F4F2'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#FFFFFF'; g.fillRect(48, 48, W - 96, H - 96);
  g.strokeStyle = '#E2E2DE'; g.lineWidth = 2; g.strokeRect(48, 48, W - 96, H - 96);
  g.fillStyle = '#111'; g.font = `400 30px ${sign}`; g.fillText('MESH', 96, 120);
  g.fillStyle = '#6E6E6E'; g.font = `500 24px ${body}`; g.fillText('New House', 196, 119);
  g.fillStyle = '#111'; g.font = `700 52px ${body}`; g.fillText(`${m.title} bill`, 96, 196);
  g.fillStyle = '#3A3A3A'; g.font = `500 26px ${body}`;
  g.fillText(`Meal rate ${tk(m.kpi.rate, 2)}  ·  Bazar ${tk(m.kpi.spent)}  ·  ${nf(m.kpi.meals)} ${m.kpi.meals === 1 ? "meal" : "meals"}`, 96, 244);
  g.fillStyle = '#6E6E6E'; g.font = `600 20px ${body}`; g.fillText('PERSON', 96, top - 16); g.textAlign = 'right'; g.fillText('PAYS / GETS', W - 96, top - 16); g.textAlign = 'left';
  rows.forEach((r, i) => {
    const y = top + i * rowH;
    g.fillStyle = i % 2 ? '#FFFFFF' : '#F7F7F5'; g.fillRect(72, y, W - 144, rowH);
    g.fillStyle = '#111'; g.font = `700 30px ${body}`; g.fillText(r.name, 96, y + 46);
    const isM = r.name.toLowerCase() === manager.toLowerCase();
    g.fillStyle = '#6E6E6E'; g.font = `500 22px ${body}`;
    g.fillText(isM ? 'manager, own share' : r.total > 0.5 ? `sends ${manager}` : r.total < -0.5 ? `gets back from ${manager}` : 'settled', 380, y + 45);
    g.textAlign = 'right'; g.fillStyle = r.total > 0.5 ? '#B3261E' : '#111'; g.font = `400 34px ${sign}`;
    g.fillText(tk(Math.abs(r.total)), W - 96, y + 49); g.textAlign = 'left';
  });
  const tot = rows.reduce((a, r) => a + Math.max(0, r.total), 0);
  const yEnd = top + rows.length * rowH + 60;
  g.strokeStyle = '#111'; g.lineWidth = 3; g.beginPath(); g.moveTo(72, yEnd - 34); g.lineTo(W - 72, yEnd - 34); g.stroke();
  g.fillStyle = '#111'; g.font = `700 28px ${body}`; g.fillText(`${manager} collects`, 96, yEnd + 10);
  g.textAlign = 'right'; g.font = `400 40px ${sign}`; g.fillText(tk(tot), W - 96, yEnd + 14); g.textAlign = 'left';
  g.fillStyle = '#8A8A8A'; g.font = `500 20px ${body}`; g.fillText(`From the house sheet, ${new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}`, 96, H - 80);
  const blob: Blob = await new Promise((ok, bad) => c.toBlob(b => (b ? ok(b) : bad(new Error('Could not make the image'))), 'image/png'));
  const file = new File([blob], `Mesh ${m.title} bill.png`, { type: 'image/png' });
  if (navigator.canShare?.({ files: [file] })) { await navigator.share({ files: [file], title: `${m.title} bill` }).catch(() => {}); return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = file.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
