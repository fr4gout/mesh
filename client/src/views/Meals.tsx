import { useEffect, useRef, useState } from 'react';
import { ReadOnlyNote, useApp } from '../App.tsx';
import { SLOTS, addDays, api, calc, closeAt, dayOf, longDate, nf, slotName, split, tk, todayIso, weekday, type Slot, type Split } from '../lib.ts';
import { Avatar, Card, Money, Select, Skeleton, useToast } from '../ui.tsx';

type Want = Record<string, Partial<Record<Slot, number>>>;
/** Lunch and dinner counts for one page, with taps shown at once and saved a moment later. */
export function useMealEdit() {
  const { month, title, me, isAdmin, locked, extras, reloadMonth, reloadExtras } = useApp();
  const toast = useToast();
  const [local, setLocal] = useState<Record<string, number>>({}); // "date|name|slot" → tapped number
  const pending = useRef<Record<string, Want>>({});
  const timer = useRef(0);
  const same = (n: string) => !!me.member && n.trim().toLowerCase() === me.member.trim().toLowerCase();
  const get = (date: string, name: string): Split => extras?.splits[date]?.[name] ?? split(month?.days.find(d => d.date === date)?.meals[name] ?? 0);
  const closed = (date: string, slot: Slot) => !!extras && Date.now() >= closeAt(date, slot, extras.closes);
  /** What to show: the tap, else what the member asked for, else the approved number. */
  const shown = (date: string, name: string, slot: Slot) => { const s = get(date, name); return local[`${date}|${name}|${slot}`] ?? s[`w${slot}`] ?? s[slot]; };
  const may = (date: string, name: string, slot: Slot) => !locked && !!extras && (isAdmin || (same(name) && !closed(date, slot)));

  const flush = async () => {
    const batch = pending.current; pending.current = {};
    let bad = '', waiting = false;
    for (const [date, slots] of Object.entries(batch)) {
      try { waiting = (await api<{ waiting: boolean }>('/api/meals', 'PUT', { title, date, slots })).waiting || waiting; }
      catch (e) { bad = (e as Error).message; }
    }
    toast(bad || (isAdmin ? 'Meals saved to the sheet' : waiting ? 'Sent. Waiting for the manager.' : 'Saved'), !!bad);
    await Promise.all([reloadMonth(), reloadExtras()]);
    // Taps made while saving are still pending, so keep showing those.
    setLocal(Object.fromEntries(Object.entries(pending.current).flatMap(([d, w]) => Object.entries(w).flatMap(([n, v]) => SLOTS.filter(k => v[k] !== undefined).map(k => [`${d}|${n}|${k}`, v[k]!])))));
  };
  const set = (date: string, want: Want) => {
    const day = (pending.current[date] ??= {});
    const tapped: Record<string, number> = {};
    for (const [n, v] of Object.entries(want)) { day[n] = { ...day[n], ...v }; for (const k of SLOTS) if (v[k] !== undefined) tapped[`${date}|${n}|${k}`] = v[k]!; }
    setLocal(l => ({ ...l, ...tapped }));
    clearTimeout(timer.current); timer.current = window.setTimeout(flush, 700);
  };
  return { get, shown, may, closed, set, same, direct: isAdmin };
}
export type MealEdit = ReturnType<typeof useMealEdit>;

/** One lunch or dinner counter, with what state it is in. */
export function SlotStep({ edit, date, name, slot }: { edit: MealEdit; date: string; name: string; slot: Slot }) {
  const s = edit.get(date, name), v = edit.shown(date, name, slot), ok = edit.may(date, name, slot);
  const waits = s[`w${slot}`] !== null || (!edit.direct && v !== s[slot]), label = slotName(slot).toLowerCase();
  const state = waits ? `Waiting, now ${s[slot]}` : edit.closed(date, slot) ? 'Closed' : s[`m${slot}`] ? 'Approved' : 'Not chosen';
  return (
    <div className="slot-c">
      <span className="slot-l"><b>{slotName(slot)}</b><small className={waits ? 'wait' : ''}>{state}</small></span>
      <button className="round" disabled={!ok || v <= 0} onClick={() => edit.set(date, { [name]: { [slot]: v - 1 } })} aria-label={`One less ${label} for ${name}`}>−</button>
      <span className="quick-n" aria-live="polite">{v}</span>
      <button className="round plus" disabled={!ok || v >= 10} onClick={() => edit.set(date, { [name]: { [slot]: v + 1 } })} aria-label={`One more ${label} for ${name}`}>+</button>
    </div>
  );
}

/** "Lunch closes Wed 12 midnight" or "Lunch is closed". */
export function ClosingLine({ date }: { date: string }) {
  const { extras } = useApp();
  if (!extras) return null;
  const text = SLOTS.map(k => {
    const at = closeAt(date, k, extras.closes);
    if (Date.now() >= at) return `${slotName(k)} is closed`;
    const f = (o: Intl.DateTimeFormatOptions, t = at) => new Date(t).toLocaleString('en-US', { timeZone: 'Asia/Dhaka', ...o });
    const time = f({ hour: 'numeric', minute: '2-digit' });
    // midnight belongs to the night before
    return `${slotName(k)} closes ${f({ weekday: 'short' }, at - 60_000)} ${time === '12:00 AM' ? '12 midnight' : time.toLowerCase()}`;
  });
  return <p className="muted small">{text.join('. ')}.</p>;
}

/** How many plates khala cooks: approved and waiting, then one final number after closing. */
export function KhalaCount() {
  const { month, extras } = useApp();
  if (!month || !extras) return null;
  const t = todayIso();
  const days = [t, addDays(t, 1)].map((date, i) => ({ label: i ? 'Tomorrow' : 'Today', day: month.days.find(d => d.date === date) })).filter(x => x.day);
  if (!days.length) return null;
  return (
    <section className="khala" aria-label="Meals for khala">
      <h2>Khala cooks for</h2>
      <div className="khala-g">{days.map(({ label, day }) => (
        <div key={label}><span className="khala-d">{label}</span>{SLOTS.map(k => {
          const all = month.members.map(n => extras.splits[day!.date]?.[n] ?? split(day!.meals[n] ?? 0));
          const ok = all.reduce((a, s) => a + s[k], 0), diff = all.map(s => (s[`w${k}`] ?? s[k]) - s[k]);
          const more = diff.reduce((a, x) => a + Math.max(0, x), 0), less = diff.reduce((a, x) => a + Math.max(0, -x), 0);
          const final = Date.now() >= closeAt(day!.date, k, extras.closes) && !more && !less;
          return <p key={k}><span>{slotName(k)}</span><b>{ok}</b><small>{final ? 'final' : `approved, ${more} waiting${less ? `, ${less} to cancel` : ''}`}</small></p>;
        })}</div>))}</div>
    </section>
  );
}

/** Bazar money: what is left, big, with where it came from. */
function BazarMoney() {
  const { month, extras, title } = useApp();
  if (!month) return null;
  const { cashLeft, paidIn, spent } = month.kpi;
  const waiting = (extras?.waitingTrips ?? []).filter(t => t.title === title).reduce((a, t) => a + (calc(t.expr) || 0), 0);
  return (
    <section className={'bmoney' + (cashLeft < 0 ? ' under' : '')} aria-label="Bazar money">
      <div><span>Remaining bazar money</span><b className="bmoney-n"><Money value={cashLeft} /></b>{cashLeft < 0 && <small className="neg">More was spent than paid in.</small>}</div>
      <dl><div><dt>Paid in</dt><dd>{tk(paidIn)}</dd></div><div><dt>Spent</dt><dd>{tk(spent)}</dd></div>
        {waiting > 0 && <div><dt>Waiting for approval</dt><dd><a href="#bazar">{tk(waiting)}</a></dd></div>}</dl>
    </section>
  );
}

export function Meals() {
  const { month, me, isAdmin, canWrite, locked, extras, title, reloadExtras, reloadMonth } = useApp();
  const toast = useToast();
  const edit = useMealEdit();
  const [date, setDate] = useState('');
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!month) return;
    const t = todayIso();
    setDate(d => (d && d.startsWith(month.key) ? d : month.days.some(x => x.date === t) ? t : month.days[0]?.date ?? ''));
  }, [month?.key]);
  useEffect(() => { strip.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }); }, [date]);

  if (!month) return <Skeleton h={420} />;
  const members = [...month.members].sort((a, b) => Number(edit.same(b)) - Number(edit.same(a))); // you first
  const day = month.days.find(d => d.date === date);
  const count = (d: string, n: string) => month.days.find(x => x.date === d)?.meals[n] ?? 0;
  const prev = (() => { const i = month.days.findIndex(d => d.date === date); return i > 0 ? month.days[i - 1].date : ''; })();
  const dayTotal = members.reduce((a, n) => a + count(date, n), 0);
  const totals = Object.fromEntries(members.map(n => [n, month.days.reduce((a, d) => a + count(d.date, n), 0)]));
  const t = todayIso();
  const everyone = (l: number, d: number) => edit.set(date, Object.fromEntries(members.map(n => [n, { l, d }])));
  const waiting = (extras?.waitingMeals ?? []).filter(r => r.title === title && r.date === date)
    .flatMap(r => SLOTS.filter(k => r[`w${k}`] !== null).map(slot => ({ title, date, member: r.member, slot, want: r[`w${slot}`] })));
  const approve = async () => {
    try { const r = await api<{ skipped: number }>('/api/meals/decide', 'POST', { items: waiting, accept: true }); toast(r.skipped ? 'Some meals changed a moment ago. Check the new numbers.' : 'Approved and saved to the sheet', !!r.skipped); }
    catch (e) { toast((e as Error).message, true); }
    await Promise.all([reloadExtras(), reloadMonth()]);
  };

  return (
    <>
      <div className="head"><div><h1>Meals</h1><p className="sub">{isAdmin ? 'Tap a day, then count lunch and dinner. Your changes go straight to the sheet.' : 'Tap a day, then count your lunch and dinner. They go to the sheet when the manager approves.'}</p></div></div>
      {(locked || !month.days.some(d => d.date === t)) && <ReadOnlyNote />}
      <div className="meal-top"><BazarMoney /><KhalaCount /></div>
      <div className="days" ref={strip} role="group" aria-label="Day">
        {month.days.map(d => {
          const n = members.reduce((a, m) => a + count(d.date, m), 0);
          return <button key={d.date} className={d.date === t ? 'today' : ''} aria-pressed={d.date === date} onClick={() => setDate(d.date)}><small>{weekday(d.date)}</small><b>{dayOf(d.date)}</b><small>{n ? `${n} m` : '·'}</small></button>;
        })}
      </div>
      <div className="grid" style={{ marginTop: 6 }}>
        <Card title={date ? longDate(date) : 'Pick a day'} className="margin ruled" aside={<span className="badge">{dayTotal} {dayTotal === 1 ? 'meal' : 'meals'}</span>}>
          {date && <ClosingLine date={date} />}
          {date && members.map(n => (
            <div className="step2" key={n}>
              <span className="step2-n"><Avatar name={n} />{n}{edit.same(n) && <span className="muted small">you</span>}</span>
              {SLOTS.map(k => <SlotStep key={k} edit={edit} date={date} name={n} slot={k} />)}
            </div>))}
          {isAdmin && canWrite && date && <div className="row" style={{ marginTop: 14 }}>
            {waiting.length > 0 && <button className="btn sm" onClick={approve}>Approve {waiting.length} waiting</button>}
            <button className="btn ghost sm" disabled={!prev} onClick={() => edit.set(date, Object.fromEntries(members.map(n => { const s = edit.get(prev, n); return [n, { l: s.l, d: s.d }]; })))}>Same as day before</button>
            <button className="btn ghost sm" onClick={() => everyone(1, 1)}>Everyone lunch + dinner</button>
            <button className="btn ghost sm" onClick={() => everyone(0, 1)}>Everyone dinner only</button>
          </div>}
          {date && members.some(n => edit.get(date, n).guess) && <p className="muted small" style={{ marginTop: 10 }}>The sheet only has the day's total, so some lunch and dinner numbers here are a guess. {isAdmin ? 'Set them to correct it.' : ''}</p>}
          {day && day.guest > 0 && <p className="muted small" style={{ marginTop: 10 }}>Guest meals in the sheet's Guest column this day: {day.guest}</p>}
          {date && <Guests date={date} edit={edit} />}
        </Card>

        <Card title="The month at a glance">
          <div className="scroll">
            <div className="heat" style={{ ['--n' as string]: month.days.length, minWidth: 6.5 * 16 + month.days.length * 15 }}>
              <div className="hr"><span />{month.days.map(d => <span key={d.date} className="muted" style={{ textAlign: 'center', fontSize: 10 }}>{dayOf(d.date) % 5 === 0 || dayOf(d.date) === 1 ? dayOf(d.date) : ''}</span>)}</div>
              {members.map(n => (
                <div className="hr" key={n}><span>{n}</span>{month.days.map(d => { const v = count(d.date, n); return <i key={d.date} data-v={Math.min(3, v)} className={d.date === date ? 'sel' : ''} title={`${n}, ${d.date}: ${v}`} onClick={() => setDate(d.date)} />; })}</div>
              ))}
            </div>
          </div>
          <table style={{ marginTop: 14 }}>
            <thead><tr><th>Member</th><th>Meals</th><th>Cost now</th></tr></thead>
            <tbody>{members.map(n => <tr key={n}><td>{n}</td><td>{nf(totals[n])}</td><td>{tk(totals[n] * month.kpi.rate)}</td></tr>)}</tbody>
            <tfoot><tr><td>Total</td><td>{nf(Object.values(totals).reduce((a, b) => a + b, 0))}</td><td>{tk(month.kpi.spent)}</td></tr></tfoot>
          </table>
          {!isAdmin && me.member && <p className="muted small" style={{ marginTop: 10 }}>Only approved meals are counted here.</p>}
        </Card>
      </div>
    </>
  );
}

/** Guest meals: added to the host's own count, so the host pays for them. */
function Guests({ date, edit }: { date: string; edit: MealEdit }) {
  const { month, title, me, isAdmin, locked, extras, reloadExtras, reloadMonth } = useApp();
  const toast = useToast();
  const [host, setHost] = useState(me.member);
  const [slot, setSlot] = useState<Slot>('d');
  const [count, setCount] = useState(1);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const list = (extras?.guests ?? []).filter(g => g.date === date);
  const reload = () => Promise.all([reloadExtras(), reloadMonth()]);
  const add = async () => {
    setBusy(true);
    try {
      const r = await api<{ waiting: boolean }>('/api/guests', 'POST', { title, date, slot, host: isAdmin ? host : me.member, count, note });
      toast(r.waiting ? 'Sent. Waiting for the manager.' : `${count} guest ${count === 1 ? 'meal' : 'meals'} added to ${isAdmin ? host : me.member}`); setNote(''); setCount(1); await reload();
    } catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const del = async (id: number) => { try { await api(`/api/guests/${id}`, 'DELETE'); toast(isAdmin ? 'Guest meals removed' : 'Saved'); await reload(); } catch (e) { toast((e as Error).message, true); } };
  const shut = !isAdmin && edit.closed(date, slot);
  return (
    <div className="guests">
      <div className="guests-h"><b>Guests</b><span className="muted small">Guest meals are added to the host's count, so the host pays for them.</span></div>
      {list.length > 0 && <ul className="guest-list">{list.map(g => (
        <li key={g.id}><Avatar name={g.host} size="sm" /><span><b>{g.host}</b>: {g.count} guest {g.count === 1 ? 'meal' : 'meals'}{g.slot && ` at ${slotName(g.slot).toLowerCase()}`}{g.note ? `, ${g.note}` : ''}{g.status !== 'ok' && <> <span className="badge wait">{g.status === 'pending' ? 'Waiting' : 'Removal waiting'}</span></>}</span>
          {!locked && g.status !== 'removing' && (isAdmin || (edit.same(g.host) && !(g.slot && edit.closed(date, g.slot)))) && <button className="btn ghost sm" onClick={() => del(g.id)}>Remove</button>}</li>))}</ul>}
      {!locked && (me.member || isAdmin) && <div className="guest-add">
        {isAdmin ? <Select className="inline" ariaLabel="Host" value={host} onChange={setHost} options={(month?.members ?? []).map(n => ({ value: n, label: n }))} /> : <span className="muted small">For you,</span>}
        <Select className="inline" ariaLabel="Lunch or dinner" value={slot} onChange={v => setSlot(v as Slot)} options={SLOTS.map(k => ({ value: k, label: slotName(k) }))} />
        <div className="quick-c sm"><button className="round" type="button" onClick={() => setCount(Math.max(1, count - 1))} disabled={count <= 1} aria-label="One less">−</button><b className="quick-n">{count}</b><button className="round plus" type="button" onClick={() => setCount(Math.min(10, count + 1))} aria-label="One more">+</button></div>
        <input aria-label="Guest name (optional)" placeholder="Guest name (optional)" value={note} onChange={e => setNote(e.target.value)} />
        <button className="btn sm" disabled={busy || shut} onClick={add}>{shut ? `${slotName(slot)} is closed` : 'Add guest meals'}</button>
      </div>}
    </div>
  );
}
