import { useEffect, useRef, useState } from 'react';
import { ReadOnlyNote, useApp } from '../App.tsx';
import { api, dayOf, longDate, nf, tk, todayIso, weekday } from '../lib.ts';
import { Avatar, Card, Select, Skeleton, useToast } from '../ui.tsx';

export function Meals() {
  const { month, title, me, isAdmin, canWrite, reloadMonth } = useApp();
  const toast = useToast();
  const [date, setDate] = useState('');
  const [local, setLocal] = useState<Record<string, Record<string, number>>>({});
  const [bump, setBump] = useState('');
  const pending = useRef<Record<string, Record<string, number>>>({});
  const timer = useRef<number>(0);
  const strip = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!month) return;
    const t = todayIso();
    setDate(d => (d && d.startsWith(month.key) ? d : month.days.some(x => x.date === t) ? t : month.days[0]?.date ?? ''));
  }, [month?.key]);
  useEffect(() => { strip.current?.querySelector<HTMLElement>('[aria-pressed=true]')?.scrollIntoView({ inline: 'nearest', block: 'nearest', behavior: 'smooth' }); }, [date]);
  // drop local edits once the sheet agrees
  useEffect(() => {
    if (!month) return;
    setLocal(l => {
      const n: typeof l = {};
      for (const [d, c] of Object.entries(l)) {
        const day = month.days.find(x => x.date === d);
        const left = Object.fromEntries(Object.entries(c).filter(([k, v]) => (day?.meals[k] ?? 0) !== v));
        if (Object.keys(left).length) n[d] = left;
      }
      return n;
    });
  }, [month]);

  if (!month) return <Skeleton h={420} />;
  const members = month.members;
  const day = month.days.find(d => d.date === date);
  const count = (d: string, n: string) => local[d]?.[n] ?? month.days.find(x => x.date === d)?.meals[n] ?? 0;
  const mayEdit = (n: string) => canWrite && (isAdmin || n === me.member);

  const flush = async () => {
    const batch = pending.current; pending.current = {};
    let ok = true;
    for (const [d, counts] of Object.entries(batch)) {
      try { await api('/api/meals', 'PUT', { title, date: d, counts }); }
      catch (e) { ok = false; toast((e as Error).message, true); setLocal(l => { const c = { ...l }; delete c[d]; return c; }); }
    }
    if (ok) toast('Meals saved to the sheet');
    reloadMonth();
  };
  const set = (counts: Record<string, number>) => {
    if (!date) return;
    setLocal(l => ({ ...l, [date]: { ...l[date], ...counts } }));
    pending.current[date] = { ...pending.current[date], ...counts };
    setBump(Object.keys(counts).join('|') + Date.now());
    clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 700);
  };
  const prev = (() => { const i = month.days.findIndex(d => d.date === date); return i > 0 ? month.days[i - 1].date : ''; })();
  const dayTotal = members.reduce((a, n) => a + count(date, n), 0);
  const totals = Object.fromEntries(members.map(n => [n, month.days.reduce((a, d) => a + count(d.date, n), 0)]));
  const t = todayIso();

  return (
    <>
      <div className="head"><div><h1>Meals</h1><p className="sub">Tap a day, then count the meals. Saves to the sheet by itself.</p></div></div>
      <ReadOnlyNote />
      <div className="days" ref={strip} role="group" aria-label="Day">
        {month.days.map(d => {
          const n = members.reduce((a, m) => a + count(d.date, m), 0);
          return <button key={d.date} className={d.date === t ? 'today' : ''} aria-pressed={d.date === date} onClick={() => setDate(d.date)}><small>{weekday(d.date)}</small><b>{dayOf(d.date)}</b><small>{n ? `${n} m` : '·'}</small></button>;
        })}
      </div>
      <div className="grid" style={{ marginTop: 6 }}>
        <Card title={date ? longDate(date) : 'Pick a day'} className="margin ruled" aside={<span className="badge">{dayTotal} {dayTotal === 1 ? 'meal' : 'meals'}</span>}>
          {members.map(n => {
            const v = count(date, n), ok = mayEdit(n);
            return (
              <div className="step" key={n}>
                <span><Avatar name={n} />{n}{n === me.member && <span className="muted small">you</span>}</span>
                <button className="round" disabled={!ok || v <= 0} onClick={() => set({ [n]: v - 1 })} aria-label={`One less meal for ${n}`}>−</button>
                <span key={bump.includes(n) ? bump : 'x'} className={'n num' + (bump.includes(n) ? ' bump' : '')}>{v}</span>
                <button className="round plus" disabled={!ok} onClick={() => set({ [n]: v + 1 })} aria-label={`One more meal for ${n}`}>+</button>
              </div>);
          })}
          {isAdmin && canWrite && <div className="row" style={{ marginTop: 14 }}>
            <button className="btn ghost sm" disabled={!prev} onClick={() => set(Object.fromEntries(members.map(n => [n, count(prev, n)])))}>Same as day before</button>
            <button className="btn ghost sm" onClick={() => set(Object.fromEntries(members.map(n => [n, 1])))}>Everyone 1</button>
            <button className="btn ghost sm" onClick={() => set(Object.fromEntries(members.map(n => [n, 2])))}>Everyone 2</button>
          </div>}
          {day && day.guest > 0 && <p className="muted small" style={{ marginTop: 10 }}>Guest meals in the sheet's Guest column this day: {day.guest}</p>}
          {date && <Guests date={date} />}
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
        </Card>
      </div>
    </>
  );
}

/** Guest meals: added to the host's own count, so the host pays for them. */
function Guests({ date }: { date: string }) {
  const { month, title, me, isAdmin, canWrite, extras, reloadExtras, reloadMonth } = useApp();
  const toast = useToast();
  const [host, setHost] = useState(me.member);
  const [count, setCount] = useState(1);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const list = (extras?.guests ?? []).filter(g => g.date === date);
  const add = async () => {
    setBusy(true);
    try { await api('/api/guests', 'POST', { title, date, host: isAdmin ? host : me.member, count, note }); toast(`${count} guest ${count === 1 ? 'meal' : 'meals'} added to ${isAdmin ? host : me.member}`); setNote(''); setCount(1); await Promise.all([reloadExtras(), reloadMonth()]); }
    catch (e) { toast((e as Error).message, true); } finally { setBusy(false); }
  };
  const del = async (id: number) => { try { await api(`/api/guests/${id}`, 'DELETE'); toast('Guest meals removed'); await Promise.all([reloadExtras(), reloadMonth()]); } catch (e) { toast((e as Error).message, true); } };
  return (
    <div className="guests">
      <div className="guests-h"><b>Guests</b><span className="muted small">Guest meals are added to the host's count, so the host pays for them.</span></div>
      {list.length > 0 && <ul className="guest-list">{list.map(g => (
        <li key={g.id}><Avatar name={g.host} size="sm" /><span><b>{g.host}</b> had {g.count} guest {g.count === 1 ? 'meal' : 'meals'}{g.note ? `, ${g.note}` : ''}</span>
          {canWrite && (isAdmin || g.host === me.member) && <button className="btn ghost sm" onClick={() => del(g.id)}>Remove</button>}</li>))}</ul>}
      {canWrite && (me.member || isAdmin) && <div className="guest-add">
        {isAdmin ? <Select className="inline" ariaLabel="Host" value={host} onChange={setHost} options={(month?.members ?? []).map(n => ({ value: n, label: n }))} /> : <span className="muted small">For you,</span>}
        <div className="quick-c sm"><button className="round" type="button" onClick={() => setCount(Math.max(1, count - 1))} disabled={count <= 1} aria-label="One less">−</button><b className="quick-n">{count}</b><button className="round plus" type="button" onClick={() => setCount(Math.min(10, count + 1))} aria-label="One more">+</button></div>
        <input aria-label="Guest name (optional)" placeholder="Guest name (optional)" value={note} onChange={e => setNote(e.target.value)} />
        <button className="btn sm" disabled={busy} onClick={add}>Add guest meals</button>
      </div>}
    </div>
  );
}
