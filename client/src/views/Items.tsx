import { useState, type FormEvent } from 'react';
import { ReadOnlyNote, useApp } from '../App.tsx';
import { api, calc, dayOf, tk, todayIso, useResource, weekday, type Item } from '../lib.ts';
import { Card, ConfirmButton, Skeleton, useToast } from '../ui.tsx';
import { AmountField } from './Bazar.tsx';

export function Items() {
  const { month, me, isAdmin, canWrite, boot } = useApp();
  const toast = useToast();
  const items = useResource<Item[]>(month ? `/api/items?month=${month.key}` : null, 60000);
  const cats = boot.settings.categories.length ? boot.settings.categories : ['Others'];
  const [f, setF] = useState({ date: '', item: '', category: cats[0], qty: '', unit: 'kg', price: '', by: me.member, note: '' });
  if (!month || !items.data) return <Skeleton h={420} />;
  const list = items.data.slice().sort((a, b) => (a.date < b.date ? 1 : -1));
  const tot = list.reduce((a, x) => a + x.price, 0);
  const byCat = cats.map(c => [c, list.filter(x => x.category === c).reduce((a, x) => a + x.price, 0)] as const).filter(x => x[1]).sort((a, b) => b[1] - a[1]);
  const max = Math.max(1, ...byCat.map(x => x[1]));
  const date = f.date || (month.days.some(d => d.date === todayIso()) ? todayIso() : month.days[month.days.length - 1]?.date ?? '');

  const add = async (e: FormEvent) => {
    e.preventDefault(); if (Number.isNaN(calc(f.price))) return toast('Check the price', true);
    try { await api('/api/items', 'POST', { ...f, date }); toast(`${f.item} added`); setF({ ...f, item: '', qty: '', price: '', note: '' }); await items.reload(); }
    catch (x) { toast((x as Error).message, true); }
  };
  const del = async (x: Item) => { try { await api(`/api/items/${x.row}`, 'DELETE'); toast('Item removed'); await items.reload(); } catch (e) { toast((e as Error).message, true); } };

  return (
    <>
      <div className="head"><div><h1>Bazar items</h1><p className="sub">Optional: write each thing you buy to see where the money goes.</p></div></div>
      <ReadOnlyNote />
      <div className="grid">
        {canWrite && <Card title="Add an item" className="margin ruled">
          <form className="form" onSubmit={add}>
            <div className="row">
              <label className="f">Day<select id="it-date" value={date} onChange={e => setF({ ...f, date: e.target.value })}>{month.days.map(d => <option key={d.date} value={d.date}>{dayOf(d.date)} {weekday(d.date)}</option>)}</select></label>
              <label className="f">Item<input id="it-item" value={f.item} onChange={e => setF({ ...f, item: e.target.value })} required placeholder="Rice" /></label>
            </div>
            <label className="f">Category<select id="it-cat" value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>{cats.map(c => <option key={c}>{c}</option>)}</select></label>
            <div className="row">
              <label className="f">Qty<input id="it-qty" inputMode="decimal" value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} placeholder="5" /></label>
              <label className="f">Unit<select id="it-unit" value={f.unit} onChange={e => setF({ ...f, unit: e.target.value })}>{['kg', 'g', 'litre', 'pcs', 'dozen', 'hali', 'packet', 'bundle'].map(u => <option key={u}>{u}</option>)}</select></label>
            </div>
            <AmountField id="it-price" label="Price (৳)" value={f.price} onChange={v => setF({ ...f, price: v })} placeholder="380" />
            <button className="btn" disabled={!f.item || !f.price}>Add item</button>
          </form>
        </Card>}
        <Card title="Where the money went">
          {byCat.length ? byCat.map(([c, v]) => <div className="hbar" key={c}><span>{c}</span><span><i style={{ width: `${(v / max) * 100}%` }} /></span><span className="num">{tk(v)}</span></div>)
            : <p className="empty">Nothing itemised yet.</p>}
          <p className="muted small" style={{ marginTop: 12 }}>Itemised {tk(tot)} of {tk(month.kpi.spent)} bazar{month.kpi.spent ? ` (${Math.round((tot / month.kpi.spent) * 100)}%)` : ''}.</p>
        </Card>
        <Card title={`Items · ${list.length}`} className="span ruled margin">
          {list.length ? <div className="list">{list.map(x => (
            <div className="entry" key={x.row}>
              <div className="date-tag">{dayOf(x.date)}<small>{weekday(x.date)}</small></div>
              <div><b>{x.item}</b> <span className="muted small">{x.category}{x.qty ? ` · ${x.qty} ${x.unit}` : ''}{x.by ? ` · ${x.by}` : ''}</span></div>
              <div><div className="amt">{tk(x.price)}</div>{isAdmin && <div className="acts"><ConfirmButton onConfirm={() => del(x)}>Delete</ConfirmButton></div>}</div>
            </div>))}</div> : <p className="empty">Add the first item above.</p>}
        </Card>
      </div>
    </>
  );
}
