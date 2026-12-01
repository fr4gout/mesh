import { useState } from 'react';
import { ReadOnlyNote, useApp } from '../App.tsx';
import { api, calc, nf, tk } from '../lib.ts';
import { Card, Money, Skeleton, useToast } from '../ui.tsx';
import { Balance, WhoPays } from './Today.tsx';

function CellInput({ value, onSave, label }: { value: number; onSave: (v: string) => Promise<void>; label: string }) {
  const [v, setV] = useState(value ? String(value) : '');
  const [saving, setSaving] = useState(false);
  const commit = async () => {
    if ((calc(v) || 0) === (value || 0) && !(v === '' && value)) return;
    setSaving(true); try { await onSave(v); } finally { setSaving(false); }
  };
  return <input aria-label={label} value={v} disabled={saving} onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
    style={{ width: '7em', minHeight: 36, padding: '4px 8px', textAlign: 'right' }} inputMode="decimal" />;
}

export function Settle() {
  const { month, title, me, isAdmin, reloadMonth, boot } = useApp();
  const toast = useToast();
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
  const collect = month.who.filter(w => w.amount > 0.5).reduce((a, w) => a + w.amount, 0);
  const back = -month.who.filter(w => w.amount < -0.5).reduce((a, w) => a + w.amount, 0);

  return (
    <>
      <div className="head">
        <div><h1>Settle up</h1><p className="sub">Total = rent share + khala + electricity + net + {month.dueLabel.toLowerCase()} − meal balance − already paid</p></div>
        <div className="kpi" style={{ minWidth: 220 }}><span>Manager collects</span><b><Money value={collect} /></b>{back > 0 && <span>and pays back {tk(back)}</span>}</div>
      </div>
      <ReadOnlyNote />
      <Card title={`${title} bill`} className="margin">
        <div className="scroll"><table className="stack">
          <thead><tr><th>Member</th><th>Rent+util</th><th>Meals</th><th>Bazar paid</th><th>Meal balance</th><th>Khala</th><th>Electricity</th><th>Net</th><th>{month.dueLabel}</th><th>Already paid</th><th>Total</th></tr></thead>
          <tbody>{rows.map(r => (
            <tr key={r.name} className={r.name.toLowerCase() === me.member.toLowerCase() ? 'me' : undefined}>
              <td>{r.name}</td><td>{nf(r.rentUtil, 2)}</td><td>{nf(r.meals)}</td><td>{nf(r.bazar)}</td>
              <td className={r.balance < 0 ? 'neg' : 'pos'}>{nf(r.balance, 2)}</td><td>{nf(r.khala)}</td><td>{nf(r.elec, 2)}</td><td>{nf(r.net, 2)}</td>
              <td>{isAdmin ? <CellInput key={title + r.name + r.due} value={r.due} label={`${month.dueLabel} for ${r.name}`} onSave={saveDue(r.name)} /> : nf(r.due)}</td>
              <td>{nf(r.paid)}</td>
              <td className={'tot ' + (r.total > 0 ? 'neg' : r.total < 0 ? 'pos' : '')}>{tk(r.total)}</td>
            </tr>))}</tbody>
          <tfoot><tr><td>Total</td><td>{nf(sum('rentUtil'))}</td><td>{nf(sum('meals'))}</td><td>{nf(sum('bazar'))}</td><td>{nf(sum('balance'))}</td><td>{nf(sum('khala'))}</td><td>{nf(sum('elec'))}</td><td>{nf(sum('net'))}</td><td>{nf(sum('due'))}</td><td>{nf(sum('paid'))}</td><td>{tk(sum('total'))}</td></tr></tfoot>
        </table></div>
        <p className="muted small" style={{ marginTop: 10 }}>Meal rate {tk(month.kpi.rate, 2)}. These numbers come straight from the sheet's own formulas.</p>
      </Card>
      <div className="grid" style={{ marginTop: 16 }}>
        <Card title="Who pays whom"><WhoPays who={month.who} me={me.member} manager={boot.settings.manager} /></Card>
        <Card title="Bazar paid vs meals eaten"><Balance rows={month.summary.map(s => ({ name: s.name, v: s.status }))} me={me.member} /></Card>
        {month.budget.length > 0 && <Card title="Bills paid out by the manager" className="ruled">
          <div className="scroll"><table>
            <thead><tr><th>Bill</th><th>Budget</th><th>Paid out</th><th>Left</th></tr></thead>
            <tbody>{month.budget.map(b => (
              <tr key={b.label}><td>{b.label}</td><td>{nf(b.budget)}</td>
                <td>{isAdmin ? <CellInput key={title + b.label + b.actual} value={b.actual ?? 0} label={`${b.label} paid out`} onSave={saveActual(b.label)} /> : b.actual === null ? '—' : nf(b.actual)}</td>
                <td className={(b.left ?? 0) < 0 ? 'neg' : ''}>{b.left === null ? '—' : nf(b.left)}</td></tr>))}</tbody>
          </table></div>
        </Card>}
      </div>
    </>
  );
}
