import { useState, type FormEvent } from 'react';
import { ReadOnlyNote, useApp } from '../App.tsx';
import { api, calc, dayOf, tk, todayIso, weekday, type Claim, type Payment } from '../lib.ts';
import { Avatar, ConfirmButton, Select, Sheet, Skeleton, useToast } from '../ui.tsx';
import { AmountField } from './Bazar.tsx';

type Draft = { date: string; member: string; expr: string; type: string; method: string; note: string };

export function MoneyView() {
  const { month, pays, reloadPays, reloadMonth, me, isAdmin, canWrite, boot, extras } = useApp();
  const toast = useToast();
  const [edit, setEdit] = useState<Payment | null>(null);
  if (!month || !pays) return <Skeleton h={420} />;
  const types = boot.settings.types.length ? boot.settings.types : ['Bazar', 'House Bill', 'Fridge/Transport', 'Other'];
  const by = (n: string, t: string) => pays.filter(p => p.member === n && p.type === t).reduce((a, p) => a + p.amount, 0);
  const list = pays.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.row - a.row));
  const total = pays.reduce((a, p) => a + p.amount, 0);
  const del = async (p: Payment) => { try { await api(`/api/payments/${p.row}`, 'DELETE'); toast('Payment removed from the sheet'); await Promise.all([reloadPays(), reloadMonth()]); } catch (x) { toast((x as Error).message, true); } };

  const typeTotal = (t: string) => pays.filter(p => p.type === t).reduce((a, p) => a + p.amount, 0);
  const shown = types.filter((t, i) => i < 3 || typeTotal(t));
  return (
    <>
      <div className="head"><div><h1>Payments</h1><p className="sub">{tk(total)} paid in across {list.length} {list.length === 1 ? 'payment' : 'payments'} this month.</p></div></div>
      <ReadOnlyNote />
      <div className="bz">
        <div className="stack-col">
          {canWrite && me.member && <IPaid manager={boot.settings.manager || 'OHI'} mine={month.settle.find(r => r.name.toLowerCase() === me.member.toLowerCase())?.total ?? 0} />}
          {canWrite && isAdmin && <section className="bz-form">
            <h2>Add a payment directly</h2>
            <PayForm key="new" initial={{ date: month.days.some(d => d.date === todayIso()) ? todayIso() : month.days[month.days.length - 1]?.date ?? '', member: me.member || month.members[0], expr: '', type: 'Bazar', method: '', note: '' }}
              onSaved={async () => { await Promise.all([reloadPays(), reloadMonth()]); }} />
          </section>}
          <Bkash rate={boot.settings.bkash} />
        </div>

        <section className="bz-list">
          <Claims list={extras?.claims ?? []} manager={boot.settings.manager || 'OHI'} />
          <div className="bz-stats">
            <div><span>Paid in</span><b>{tk(total)}</b></div>
            {shown.slice(0, 3).map(t => <div key={t}><span>{t}</span><b>{tk(typeTotal(t))}</b></div>)}
          </div>

          <div className="plain-h" style={{ marginTop: 26 }}><h2>By person</h2></div>
          <ul className="people">{month.members.map(n => {
            const all = pays.filter(p => p.member === n).reduce((a, p) => a + p.amount, 0);
            const isMe = n.toLowerCase() === me.member.toLowerCase();
            return (
              <li key={n} className={'person' + (isMe ? ' me' : '')}>
                <Avatar name={n} />
                <div className="person-mid"><div className="pay-n"><b>{n}</b>{isMe && <em className="you">you</em>}</div>
                  <div className="muted small">{shown.filter(t => by(n, t)).map(t => `${t} ${tk(by(n, t))}`).join(', ') || 'Nothing paid yet'}</div></div>
                <b className="person-amt">{tk(all)}</b>
              </li>);
          })}</ul>

          <div className="plain-h" style={{ marginTop: 26 }}><h2>Every payment</h2><span className="muted small">Newest first</span></div>
          {list.length ? <ul className="trips">{list.map(p => (
            <li className="trip" key={p.row}>
              <Avatar name={p.member} />
              <div className="trip-mid">
                <div className="trip-who"><b>{p.member}</b><span className={'badge' + (p.type === 'Bazar' ? ' mint' : '')}>{p.type}</span></div>
                <div className="muted small">{dayOf(p.date)} {weekday(p.date)}{p.method ? `, ${p.method}` : ''}{p.note ? `. ${p.note}` : ''}</div>
              </div>
              <div className="trip-end"><b className={p.amount < 0 ? 'neg' : ''}>{tk(p.amount)}</b>
                {isAdmin && <><button className="btn ghost sm" onClick={() => setEdit(p)}>Edit</button><ConfirmButton onConfirm={() => del(p)}>Delete</ConfirmButton></>}</div>
            </li>))}</ul> : <p className="empty">No payments yet this month. Add the first one on the left.</p>}
        </section>
      </div>
      <Sheet open={!!edit} onClose={() => setEdit(null)} label="Edit payment">
        {edit && <><h2 style={{ marginBottom: 14 }}>Edit payment</h2><PayForm row={edit.row} initial={{ date: edit.date, member: edit.member, expr: String(edit.amount), type: edit.type, method: edit.method, note: edit.note }} onSaved={async () => { setEdit(null); await Promise.all([reloadPays(), reloadMonth()]); }} /></>}
      </Sheet>
    </>
  );
}

function PayForm({ initial, onSaved, row }: { initial: Draft; onSaved: () => Promise<void>; row?: number }) {
  const { month, me, isAdmin, boot } = useApp();
  const toast = useToast();
  const [f, setF] = useState<Draft>(initial);
  const [busy, setBusy] = useState(false);
  const set = (k: keyof Draft) => (v: string) => setF({ ...f, [k]: v });
  const types = boot.settings.types.length ? boot.settings.types : ['Bazar', 'House Bill', 'Fridge/Transport', 'Other'];
  const methods = boot.settings.methods.length ? boot.settings.methods : ['Cash', 'bKash', 'Nagad', 'Bank'];
  const submit = async (e: FormEvent) => {
    e.preventDefault(); if (Number.isNaN(calc(f.expr))) return toast('Check the amount', true);
    setBusy(true);
    try {
      await api(row ? `/api/payments/${row}` : '/api/payments', row ? 'PUT' : 'POST', f);
      toast(row ? 'Payment updated' : `Saved ${tk(calc(f.expr))} from ${f.member}`);
      if (!row) setF({ ...f, expr: '', note: '' });
      await onSaved();
    } catch (x) { toast((x as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <form className="form" onSubmit={submit}>
      <AmountField id={'pay-amt' + (row ?? '')} value={f.expr} onChange={set('expr')} placeholder="0" big />
      <div className="row">
        <label className="f">Date<input id={'pay-date' + (row ?? '')} type="date" value={f.date} onChange={e => set('date')(e.target.value)} required min={isAdmin ? undefined : month?.days[0]?.date} max={isAdmin ? undefined : month?.days[month.days.length - 1]?.date} /></label>
        <label className="f">Who paid<Select id={'pay-member' + (row ?? '')} value={f.member} disabled={!isAdmin} onChange={set('member')} options={(isAdmin ? month?.members ?? [] : [me.member]).map(n => ({ value: n, label: <span className="opt-av"><Avatar name={n} size="sm" />{n}</span> }))} /></label>
      </div>
      <div className="row">
        <label className="f">For<Select id={'pay-type' + (row ?? '')} value={f.type} onChange={set('type')} options={types} /></label>
        <label className="f">Method<Select id={'pay-method' + (row ?? '')} value={f.method} onChange={set('method')} options={[{ value: '', label: '—' }, ...methods]} /></label>
      </div>
      <label className="f">Note<input id={'pay-note' + (row ?? '')} value={f.note} onChange={e => set('note')(e.target.value)} placeholder="optional" /></label>
      <button className="btn wide" disabled={busy || !f.expr}>{busy ? 'Saving…' : row ? 'Save changes' : 'Add payment'}</button>
      {!row && <p className="muted small">Bazar counts as bazar money paid in. House Bill counts as “already paid” in Settle up.</p>}
    </form>
  );
}

function Bkash({ rate }: { rate: number }) {
  const [v, setV] = useState('1000');
  const n = calc(v) || 0;
  const up = (x: number) => (x >= 0 ? Math.ceil(x - 1e-9) : -Math.ceil(-x - 1e-9));
  return (
    <section className="bk">
      <div className="bk-h"><h2>bKash cash-out</h2><span className="muted small">{(rate * 100).toFixed(3)}% charge</span></div>
      <label className="f">Amount<input id="bk-in" inputMode="decimal" value={v} onChange={e => setV(e.target.value)} /></label>
      <dl className="bk-out"><div><dt>Send with charge</dt><dd>{tk(up(n + n * rate))}</dd></div><div><dt>Cash after charge</dt><dd>{tk(up(n - n * rate))}</dd></div></dl>
    </section>
  );
}

/** A member tells the manager they paid (bKash, Nagad or cash). The manager confirms, then it goes into the sheet. */
function IPaid({ manager, mine }: { manager: string; mine: number }) {
  const { month, title, reloadExtras } = useApp();
  const toast = useToast();
  const [expr, setExpr] = useState(mine > 0.5 ? String(Math.round(mine)) : '');
  const [method, setMethod] = useState('bKash');
  const [txid, setTxid] = useState('');
  const [type, setType] = useState('House Bill');
  const [busy, setBusy] = useState(false);
  const t = todayIso();
  const date = month?.days.some(d => d.date === t) ? t : month?.days[month.days.length - 1]?.date ?? t;
  const send = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try { await api('/api/claims', 'POST', { title, date, expr, method, txid, type }); toast(`Sent. ${manager} will confirm it.`); setTxid(''); await reloadExtras(); }
    catch (x) { toast((x as Error).message, true); } finally { setBusy(false); }
  };
  return (
    <section className="bz-form">
      <h2>I paid {manager}</h2>
      <form className="form" onSubmit={send}>
        <AmountField id="ip-amt" value={expr} onChange={setExpr} big placeholder="0" />
        {mine > 0.5 && <p className="muted small" style={{ marginTop: -6 }}>Your bill now: {tk(mine)}</p>}
        <div className="f"><span>How</span><div className="chips">{['bKash', 'Nagad', 'Cash'].map(m => <button type="button" key={m} className="chip plain" aria-pressed={method === m} onClick={() => setMethod(m)}>{m}</button>)}</div></div>
        {method !== 'Cash' && <label className="f">{method} transaction ID<input id="ip-tx" value={txid} onChange={e => setTxid(e.target.value.toUpperCase())} placeholder="e.g. BK7X2M9QPL" autoCapitalize="characters" autoCorrect="off" spellCheck={false} required /></label>}
        <div className="f"><span>For</span><div className="chips">{['House Bill', 'Bazar'].map(m => <button type="button" key={m} className="chip plain" aria-pressed={type === m} onClick={() => setType(m)}>{m}</button>)}</div></div>
        <button className="btn wide" disabled={busy || !expr || (method !== 'Cash' && !txid)}>{busy ? 'Sending…' : `Tell ${manager} I paid`}</button>
        <p className="muted small">Your bill changes when {manager} confirms he got it.</p>
      </form>
    </section>
  );
}

function Claims({ list, manager }: { list: Claim[]; manager: string }) {
  const { isAdmin, reloadExtras, reloadPays, reloadMonth } = useApp();
  const toast = useToast();
  const [reply, setReply] = useState<Record<number, string>>({});
  const waiting = list.filter(c => c.status === 'pending');
  const recent = list.filter(c => c.status !== 'pending').slice(0, isAdmin ? 6 : 10);
  if (!list.length) return null;
  const decide = async (c: Claim, accept: boolean) => {
    try { await api(`/api/claims/${c.id}`, 'POST', { accept, reply: reply[c.id] ?? '' }); toast(accept ? `Confirmed. ${tk(calc(c.expr))} from ${c.member} is in the sheet.` : 'Rejected'); await Promise.all([reloadExtras(), reloadPays(), reloadMonth()]); }
    catch (e) { toast((e as Error).message, true); }
  };
  return (
    <div className="claims">
      {waiting.length > 0 && <>
        <div className="plain-h"><h2>{isAdmin ? `Waiting for you to confirm` : `Waiting for ${manager}`}</h2><span className="muted small">{waiting.length}</span></div>
        <ul className="reqs">{waiting.map(c => (
          <li key={c.id} className="req">
            <Avatar name={c.member} />
            <div className="req-mid">
              <div className="pay-n"><b>{c.member}</b><span className="badge">{c.method}</span><span className="badge">{c.type}</span></div>
              <p className="req-what"><b className="claim-amt">{tk(calc(c.expr))}</b>{c.txid && <> · TrxID <code>{c.txid}</code></>}</p>
              <span className="muted small">Sent {c.at.slice(5, 16)}</span>
              {isAdmin && <div className="req-acts">
                <input aria-label="Reply (optional)" placeholder="Reply (optional)" value={reply[c.id] ?? ''} onChange={e => setReply({ ...reply, [c.id]: e.target.value })} />
                <button className="btn sm" onClick={() => decide(c, true)}>Got it, confirm</button>
                <button className="btn ghost sm" onClick={() => decide(c, false)}>Not received</button>
              </div>}
            </div>
          </li>))}</ul></>}
      {recent.length > 0 && <>
        <div className="plain-h" style={{ marginTop: waiting.length ? 22 : 0 }}><h2>{isAdmin ? 'Recently confirmed' : 'Your payments to ' + manager}</h2></div>
        <ul className="reqs">{recent.map(c => (
          <li key={c.id} className={'req ' + (c.status === 'confirmed' ? 'accepted' : 'denied')}>
            <Avatar name={c.member} size="sm" />
            <div className="req-mid">
              <div className="pay-n"><b>{c.member}</b><span className={'req-st ' + (c.status === 'confirmed' ? 'accepted' : 'denied')}>{c.status === 'confirmed' ? 'Confirmed' : 'Not received'}</span></div>
              <p className="req-what">{tk(calc(c.expr))} by {c.method}{c.txid ? `, TrxID ${c.txid}` : ''}</p>
              {(c.reply || c.decidedBy) && <span className="muted small">{c.decidedBy}{c.reply ? `: ${c.reply}` : ''}</span>}
            </div>
          </li>))}</ul></>}
      <div style={{ height: 22 }} />
    </div>
  );
}
