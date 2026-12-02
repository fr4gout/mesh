import { useEffect, useState, type FormEvent } from 'react';
import { ReadOnlyNote, useApp } from '../App.tsx';
import { api, calc, dayOf, tk, todayIso, useResource, weekday, type Item } from '../lib.ts';
import { ConfirmButton, Select, Skeleton, useToast } from '../ui.tsx';
import { AmountField } from './Bazar.tsx';

export function Items() {
  const { month, me, isAdmin, canWrite, boot, version } = useApp();
  const toast = useToast();
  const items = useResource<Item[]>(month ? `/api/items?month=${month.key}` : null, 60000);
  useEffect(() => { if (version) items.reload(); }, [version]);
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

  const pct = month.kpi.spent ? Math.round((tot / month.kpi.spent) * 100) : 0;
  return (
    <>
      <div className="head"><div><h1>Bazar items</h1><p className="sub">Write down what you buy to see where the bazar money goes. This is optional.</p></div></div>
      <ReadOnlyNote />
      <div className={'bz' + (canWrite ? '' : ' solo')}>
        {canWrite && <section className="bz-form">
          <h2>New item</h2>
          <form className="form" onSubmit={add}>
            <label className="f">Item<input id="it-item" value={f.item} onChange={e => setF({ ...f, item: e.target.value })} required placeholder="Rice, chicken, oil…" /></label>
            <AmountField id="it-price" label="Price (৳)" value={f.price} onChange={v => setF({ ...f, price: v })} placeholder="0" big />
            <div className="row">
              <label className="f">Qty<input id="it-qty" inputMode="decimal" value={f.qty} onChange={e => setF({ ...f, qty: e.target.value })} placeholder="5" /></label>
              <label className="f">Unit<Select id="it-unit" value={f.unit} onChange={v => setF({ ...f, unit: v })} options={['kg', 'g', 'litre', 'pcs', 'dozen', 'hali', 'packet', 'bundle']} /></label>
            </div>
            <div className="row">
              <label className="f">Category<Select id="it-cat" value={f.category} onChange={v => setF({ ...f, category: v })} options={cats} /></label>
              <label className="f">Day<Select id="it-date" value={date} onChange={v => setF({ ...f, date: v })} options={month.days.map(d => ({ value: d.date, label: `${dayOf(d.date)} ${weekday(d.date)}` }))} /></label>
            </div>
            <button className="btn wide" disabled={!f.item || !f.price}>Add item</button>
          </form>
        </section>}

        <section className="bz-list">
          <div className="bz-stats">
            <div><span>Written down</span><b>{tk(tot)}</b></div>
            <div><span>Of the bazar</span><b>{pct}%</b></div>
            <div><span>Items</span><b>{list.length}</b></div>
            <div><span>Biggest category</span><b>{byCat[0]?.[0] ?? '–'}</b></div>
          </div>
          <div className="plain-h" style={{ marginTop: 26 }}><h2>Where the money went</h2><span className="muted small">{tk(tot)} of {tk(month.kpi.spent)} bazar</span></div>
          {byCat.length ? <ul className="outs cats">{byCat.map(([c, v]) => (
            <li key={c}><div className="outs-t"><b>{c}</b><span className="muted small">{Math.round((v / (tot || 1)) * 100)}%</span></div>
              <div className="pay-bar"><i className="in" style={{ width: `${(v / max) * 100}%` }} /></div>
              <div className="outs-v"><b>{tk(v)}</b></div></li>))}</ul>
            : <p className="empty">Nothing written down yet. Add what you bought and the categories show up here.</p>}
          {list.length > 0 && <>
            <div className="plain-h" style={{ marginTop: 26 }}><h2>Every item</h2><span className="muted small">Newest first</span></div>
            <ul className="trips">{list.map(x => (
              <li className="trip" key={x.row}>
                <div className="date-tag">{dayOf(x.date)}<small>{weekday(x.date)}</small></div>
                <div className="trip-mid"><b>{x.item}</b><span className="muted small">{[x.category, x.qty ? `${x.qty} ${x.unit}` : '', x.by].filter(Boolean).join(', ')}</span></div>
                <div className="trip-end"><b>{tk(x.price)}</b>{isAdmin && <ConfirmButton onConfirm={() => del(x)}>Delete</ConfirmButton>}</div>
              </li>))}</ul></>}
        </section>
      </div>
    </>
  );
}
