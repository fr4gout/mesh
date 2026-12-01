import { useState, type FormEvent } from 'react';
import { ReadOnlyNote, useApp } from '../App.tsx';
import { api, calc, dayOf, nf, tk, todayIso, weekday, type Payment } from '../lib.ts';
import { Card, ConfirmButton, Money, Sheet, Skeleton, useToast } from '../ui.tsx';
import { AmountField } from './Bazar.tsx';

type Draft = { date: string; member: string; expr: string; type: string; method: string; note: string };

export function MoneyView() {
  const { month, pays, reloadPays, reloadMonth, me, isAdmin, canWrite, boot } = useApp();
  const toast = useToast();
  const [edit, setEdit] = useState<Payment | null>(null);
  if (!month || !pays) return <Skeleton h={420} />;
  const types = boot.settings.types.length ? boot.settings.types : ['Bazar', 'House Bill', 'Fridge/Transport', 'Other'];
  const by = (n: string, t: string) => pays.filter(p => p.member === n && p.type === t).reduce((a, p) => a + p.amount, 0);
  const list = pays.slice().sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : b.row - a.row));
  const total = pays.reduce((a, p) => a + p.amount, 0);
  const del = async (p: Payment) => { try { await api(`/api/payments/${p.row}`, 'DELETE'); toast('Payment removed from the sheet'); await Promise.all([reloadPays(), reloadMonth()]); } catch (x) { toast((x as Error).message, true); } };

  return (
    <>
      <div className="head"><div><h1>Payments</h1><p className="sub">{list.length} payments · <Money value={total} /> this month</p></div></div>
      <ReadOnlyNote />
      <div className="grid">
        {canWrite && <Card title="Add a payment" className="margin ruled">
          <PayForm key="new" initial={{ date: month.days.some(d => d.date === todayIso()) ? todayIso() : month.days[month.days.length - 1]?.date ?? '', member: me.member || month.members[0], expr: '', type: 'Bazar', method: '', note: '' }}
            onSaved={async () => { await Promise.all([reloadPays(), reloadMonth()]); }} />
        </Card>}
        <Card title="Paid in this month">
          <div className="scroll"><table className="stack">
            <thead><tr><th>Member</th>{types.slice(0, 3).map(t => <th key={t}>{t}</th>)}</tr></thead>
            <tbody>{month.members.map(n => <tr key={n}><td>{n}</td>{types.slice(0, 3).map(t => <td key={t}>{nf(by(n, t))}</td>)}</tr>)}</tbody>
            <tfoot><tr><td>Total</td>{types.slice(0, 3).map(t => <td key={t}>{nf(pays.filter(p => p.type === t).reduce((a, p) => a + p.amount, 0))}</td>)}</tr></tfoot>
          </table></div>
          <Bkash rate={boot.settings.bkash} />
        </Card>
        <Card title="All payments" className="span ruled margin">
          {list.length ? <div className="list stagger">{list.map((p, i) => (
            <div className="entry" key={p.row} style={{ ['--i' as string]: Math.min(i, 12) }}>
              <div className="date-tag">{dayOf(p.date)}<small>{weekday(p.date)}</small></div>
              <div><b>{p.member}</b> <span className="badge">{p.type}</span>{p.method && <span className="muted small"> · {p.method}</span>}{p.note && <div className="muted small">{p.note}</div>}</div>
              <div><div className={'amt' + (p.amount < 0 ? ' neg' : '')}>{tk(p.amount)}</div>
                {isAdmin && <div className="acts"><button className="btn ghost sm" onClick={() => setEdit(p)}>Edit</button><ConfirmButton onConfirm={() => del(p)}>Delete</ConfirmButton></div>}</div>
            </div>))}</div> : <p className="empty">No payments yet this month.</p>}
        </Card>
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
      <div className="row">
        <label className="f">Date<input id={'pay-date' + (row ?? '')} type="date" value={f.date} onChange={e => set('date')(e.target.value)} required min={isAdmin ? undefined : month?.days[0]?.date} max={isAdmin ? undefined : month?.days[month.days.length - 1]?.date} /></label>
        <label className="f">Who paid<select id={'pay-member' + (row ?? '')} value={f.member} disabled={!isAdmin} onChange={e => set('member')(e.target.value)}>{(isAdmin ? month?.members ?? [] : [me.member]).map(n => <option key={n}>{n}</option>)}</select></label>
      </div>
      <div className="row">
        <AmountField id={'pay-amt' + (row ?? '')} value={f.expr} onChange={set('expr')} placeholder="e.g. 500 or 2670+80" />
        <label className="f">For<select id={'pay-type' + (row ?? '')} value={f.type} onChange={e => set('type')(e.target.value)}>{types.map(t => <option key={t}>{t}</option>)}</select></label>
      </div>
      <div className="row">
        <label className="f">Method<select id={'pay-method' + (row ?? '')} value={f.method} onChange={e => set('method')(e.target.value)}><option value="">—</option>{methods.map(t => <option key={t}>{t}</option>)}</select></label>
        <label className="f">Note<input id={'pay-note' + (row ?? '')} value={f.note} onChange={e => set('note')(e.target.value)} placeholder="optional" /></label>
      </div>
      <button className="btn" disabled={busy || !f.expr}>{busy ? 'Saving…' : row ? 'Save changes' : 'Add payment'}</button>
      {!row && <p className="muted small">Bazar counts as bazar money paid in. House Bill counts as “already paid” in Settle up.</p>}
    </form>
  );
}

function Bkash({ rate }: { rate: number }) {
  const [v, setV] = useState('1000');
  const n = calc(v) || 0;
  const up = (x: number) => (x >= 0 ? Math.ceil(x - 1e-9) : -Math.ceil(-x - 1e-9));
  return (
    <div style={{ marginTop: 18, paddingTop: 14, borderTop: '1px dashed var(--line)' }}>
      <h3 style={{ marginBottom: 8 }}>bKash cash-out ({(rate * 100).toFixed(3)}%)</h3>
      <div className="row">
        <label className="f">Money<input id="bk-in" inputMode="decimal" value={v} onChange={e => setV(e.target.value)} /></label>
        <div className="small" style={{ alignSelf: 'end', paddingBottom: 6 }}>Send with charge <b className="num">{tk(up(n + n * rate))}</b><br />Cash after charge <b className="num">{tk(up(n - n * rate))}</b></div>
      </div>
    </div>
  );
}
