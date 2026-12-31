import { useState, type FormEvent } from 'react';
import { ReadOnlyNote, useApp } from '../App.tsx';
import { api, calc, dayOf, fileToJpeg, longDate, terms, tk, todayIso, weekday, type Day, type PhotoMeta } from '../lib.ts';
import { Rota } from './Today.tsx';
import { WaitingTrips } from './Approve.tsx';
import { Avatar, Select, Sheet, Skeleton, useToast } from '../ui.tsx';

export function AmountField({ id, value, onChange, label = 'Amount (৳)', placeholder = 'e.g. 130+1500+110', big = false }: { id: string; value: string; onChange: (v: string) => void; label?: string; placeholder?: string; big?: boolean }) {
  const v = calc(value);
  return (
    <label className={'f' + (big ? ' big-amt' : '')}>{label}
      <input id={id} inputMode="text" value={value} onChange={e => onChange(e.target.value)} placeholder={placeholder} required autoComplete="off" />
      <span className={'hint' + (value && Number.isNaN(v) ? ' bad' : '')}>{!value ? 'Sums work too, like 130+1500+110' : Number.isNaN(v) ? 'That doesn\'t look like an amount' : `= ${tk(v, v % 1 ? 2 : 0)}`}</span>
    </label>
  );
}
export function Chips({ all, value, onChange }: { all: string[]; value: string[]; onChange: (v: string[]) => void }) {
  return <div className="chips">{all.map(n => <button type="button" key={n} className="chip" aria-pressed={value.includes(n)} onClick={() => onChange(value.includes(n) ? value.filter(x => x !== n) : [...value, n])}><Avatar name={n} size="sm" />{n}</button>)}</div>;
}

export function Bazar() {
  const { month, title, me, isAdmin, canWrite, reloadMonth, extras, reloadExtras } = useApp();
  const [photo, setPhoto] = useState<File | null>(null);
  const [view, setView] = useState<PhotoMeta | null>(null);
  const toast = useToast();
  const [date, setDate] = useState('');
  const [expr, setExpr] = useState('');
  const [shop, setShop] = useState<string[]>(me.member ? [me.member] : []);
  const [desc, setDesc] = useState('');
  const [busy, setBusy] = useState(false);
  const [edit, setEdit] = useState<Day | null>(null);
  if (!month) return <Skeleton h={420} />;
  const t = todayIso();
  const theDate = date || (month.days.some(d => d.date === t) ? t : month.days[month.days.length - 1]?.date ?? '');
  const list = month.days.filter(d => d.amount || d.expr).slice().reverse();

  const add = async (e: FormEvent) => {
    e.preventDefault(); if (Number.isNaN(calc(expr))) return toast('Check the amount', true);
    setBusy(true);
    try {
      const data = photo && await fileToJpeg(photo); // read it first: a bad photo must not leave a half-saved trip
      const r = await api<{ waiting?: boolean; id?: number }>('/api/bazar', 'POST', { title, date: theDate, expr, shoppers: shop, desc });
      const lost = data && await api('/api/photos', 'POST', { title, date: theDate, data, trip: r.id }).then(() => false, () => true);
      setPhoto(null);
      toast(lost ? 'The bazar is saved, but the photo did not upload' : r.waiting ? `${tk(calc(expr))} sent. Waiting for the manager.` : `Added ${tk(calc(expr))} to ${longDate(theDate)}`, !!lost); setExpr(''); setDesc(''); await Promise.all([reloadMonth(), reloadExtras()]); }
    catch (x) { toast((x as Error).message, true); } finally { setBusy(false); }
  };

  const trips = list.filter(d => d.amount);
  const waiting = (extras?.waitingTrips ?? []).filter(x => x.title === title);
  const biggest = trips.reduce<Day | null>((x, d) => (!x || d.amount > x.amount ? d : x), null);
  return (
    <>
      <div className="head">
        <div><h1>Bazar</h1><p className="sub">{tk(month.kpi.spent)} spent over {trips.length} {trips.length === 1 ? 'trip' : 'trips'} this month.</p></div>
      </div>
      <ReadOnlyNote />
      <div className={'bz' + (canWrite ? '' : ' solo')}>
        {canWrite && <section className="bz-form">
          <h2>New bazar trip</h2>
          <form className="form" onSubmit={add}>
            <AmountField id="bz-amt" value={expr} onChange={setExpr} big placeholder="0" />
            <label className="f">Day<Select id="bz-date" value={theDate} onChange={setDate} options={month.days.map(d => ({ value: d.date, label: `${dayOf(d.date)} ${weekday(d.date)}${d.date === t ? ', today' : ''}` }))} /></label>
            <div className="f"><span>Who went</span><Chips all={month.members} value={shop} onChange={setShop} /></div>
            <label className="f">What was bought<input id="bz-desc" value={desc} onChange={e => setDesc(e.target.value)} placeholder="chal 5kg, murgi 3kg (optional)" /></label>
            <label className="photo-pick"><input type="file" accept="image/*" capture="environment" onChange={e => setPhoto(e.target.files?.[0] ?? null)} />
              <span className="photo-ic" aria-hidden="true">＋</span><span>{photo ? <>Slip photo: <b>{photo.name}</b></> : 'Add a photo of the bazar slip (optional)'}</span></label>
            <button className="btn wide" disabled={busy || !expr}>{busy ? 'Saving…' : isAdmin ? 'Add to the sheet' : 'Send for approval'}</button>
            <p className="muted small">{isAdmin ? '' : 'It goes into the sheet when the manager approves it. '}A second trip on the same day is added to that day's sum, the way you write it in the sheet. Who paid goes in Payments.</p>
          </form>
        </section>}

        <section className="bz-list">
          <div className="bz-stats">
            <div><span>Spent</span><b>{tk(month.kpi.spent)}</b></div>
            <div><span>Trips</span><b>{trips.length}</b></div>
            <div><span>Average trip</span><b>{tk(trips.length ? month.kpi.spent / trips.length : 0)}</b></div>
            <div><span>Biggest day</span><b>{biggest ? `${dayOf(biggest.date)} ${weekday(biggest.date)}` : '–'}</b></div>
          </div>
          {waiting.length > 0 && <><div className="plain-h" style={{ marginTop: 26 }}><h2>Waiting for approval</h2><span className="muted small">Not in the sheet yet</span></div><WaitingTrips trips={waiting} /></>}
          <div className="plain-h" style={{ marginTop: 26 }}><h2>Bazar turns</h2><span className="muted small">Moves on by itself after each trip</span></div>
          <Rota full />
          <div className="plain-h" style={{ marginTop: 26 }}><h2>Trips</h2><span className="muted small">Newest first</span></div>
          {list.length ? <ul className="trips">{list.map(d => (
            <li className="trip" key={d.date}>
              <div className="date-tag">{dayOf(d.date)}<small>{d.day}</small></div>
              <div className="trip-mid">
                <div className="trip-who">{d.shoppers.length ? d.shoppers.map(x => <span key={x} className="trip-p"><Avatar name={x} size="sm" />{x}</span>) : <b>Bazar</b>}{d.investor && <span className="muted small">paid by {d.investor}</span>}</div>
                {d.desc && <div className="muted small">{d.desc}</div>}
                {terms(d.expr).length > 1 && <div className="sum-chips">{terms(d.expr).map((x, j) => <span key={j}>{x}</span>)}</div>}
                <Slips date={d.date} photos={(extras?.photos ?? []).filter(p => p.date === d.date)} onOpen={setView} canAdd={canWrite} />
              </div>
              <div className="trip-end"><b>{tk(d.amount)}</b>{isAdmin && <button className="btn ghost sm" onClick={() => setEdit(d)}>Edit</button>}</div>
            </li>))}</ul> : <p className="empty">No bazar yet. Add the first trip and it shows up here and in the sheet.</p>}
        </section>
      </div>
      <Sheet open={!!view} onClose={() => setView(null)} label="Bazar slip">
        {view && <div className="photo-view"><img src={`/api/photos/${view.id}`} alt={`Bazar slip for ${longDate(view.date)}`} />
          <div className="photo-meta"><span className="muted small">{longDate(view.date)}, added by {view.by}</span>
            {(isAdmin || view.by === me.display) && <button className="btn danger sm" onClick={async () => { try { await api(`/api/photos/${view.id}`, 'DELETE'); setView(null); await reloadExtras(); toast('Photo removed'); } catch (e) { toast((e as Error).message, true); } }}>Remove photo</button>}</div></div>}
      </Sheet>
      <Sheet open={!!edit} onClose={() => setEdit(null)} label="Edit bazar day">
        {edit && <EditDay d={edit} all={month.members} onDone={async () => { setEdit(null); await reloadMonth(); }} title={title} />}
      </Sheet>
    </>
  );
}

function EditDay({ d, all, onDone, title }: { d: Day; all: string[]; onDone: () => void; title: string }) {
  const toast = useToast();
  const [expr, setExpr] = useState(d.expr || (d.amount ? String(d.amount) : ''));
  const [shop, setShop] = useState(d.shoppers);
  const [desc, setDesc] = useState(d.desc);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    try { await api('/api/bazar', 'PUT', { title, date: d.date, expr, shoppers: shop, desc }); toast('Day updated in the sheet'); onDone(); } catch (x) { toast((x as Error).message, true); }
  };
  return (
    <form className="form" onSubmit={save}>
      <h2>{longDate(d.date)}</h2>
      <label className="f">Amount, as written in the sheet<input id="ed-amt" value={expr} onChange={e => setExpr(e.target.value)} autoComplete="off" /><span className="hint">{expr ? `= ${tk(calc(expr))}` : 'Empty clears the day'}</span></label>
      <Chips all={[...new Set([...all, ...shop])]} value={shop} onChange={setShop} />
      <label className="f">Description<input id="ed-desc" value={desc} onChange={e => setDesc(e.target.value)} /></label>
      <button className="btn">Save day</button>
    </form>
  );
}

/** Slip photos for one bazar day, plus a button to add one. */
function Slips({ date, photos, onOpen, canAdd }: { date: string; photos: PhotoMeta[]; onOpen: (p: PhotoMeta) => void; canAdd: boolean }) {
  const { title, reloadExtras } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const add = async (f?: File | null) => {
    if (!f) return; setBusy(true);
    try { await api('/api/photos', 'POST', { title, date, data: await fileToJpeg(f) }); toast('Slip photo added'); await reloadExtras(); }
    catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  if (!photos.length && !canAdd) return null;
  return (
    <div className="slips">
      {photos.map(p => <button key={p.id} className="slip-th" onClick={() => onOpen(p)} aria-label="Open the bazar slip photo"><img src={`/api/photos/${p.id}`} alt="" loading="lazy" /></button>)}
      {canAdd && <label className={'slip-add' + (busy ? ' busy' : '')}><input type="file" accept="image/*" capture="environment" onChange={e => add(e.target.files?.[0])} disabled={busy} />{busy ? 'Adding…' : photos.length ? '+ photo' : '+ slip photo'}</label>}
    </div>
  );
}
