import { useState } from 'react';
import { useApp } from '../App.tsx';
import { SLOTS, api, calc, longDate, slotName, terms, tk, type MealWait, type Trip } from '../lib.ts';
import { Avatar, Skeleton, useToast } from '../ui.tsx';

/** Admin page: meals and bazar that members sent and that are not in the sheet yet. */
export function Approve() {
  const { extras, title, reloadExtras, reloadMonth } = useApp();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  if (!extras) return <Skeleton h={420} />;
  const items = extras.waitingMeals.flatMap(r => SLOTS.flatMap(slot => { const want = r[`w${slot}`]; return want === null ? [] : [{ title: r.title, date: r.date, member: r.member, slot, want }]; }));
  const dates = [...new Set(items.map(i => i.date))];
  const now = (r: { title: string; date: string; member: string }, slot: 'l' | 'd') => (r.title === title ? extras.splits[r.date]?.[r.member]?.[slot] ?? 0 : null);
  const decide = async (list: typeof items, accept: boolean) => {
    setBusy(true);
    try {
      const r = await api<{ done: number; skipped: number }>('/api/meals/decide', 'POST', { items: list, accept });
      toast(r.skipped ? 'Some meals changed a moment ago. Check the new numbers.' : accept ? 'Approved and saved to the sheet' : 'Rejected', !!r.skipped);
    } catch (e) { toast((e as Error).message, true); }
    await Promise.all([reloadExtras(), reloadMonth()]); setBusy(false);
  };
  const line = (m: MealWait) => SLOTS.filter(k => m[`w${k}`] !== null).map(k => {
    const was = now(m, k), guests = extras.guests.filter(g => g.status !== 'ok' && g.date === m.date && g.host === m.member && g.slot === k);
    return <p className="req-what" key={k}>{slotName(k)}: {was !== null && <>{was} → </>}<b>{m[`w${k}`]}</b>{guests.map(g => <span key={g.id} className="muted small">, {g.status === 'pending' ? 'with' : 'without'} {g.count} guest{g.count === 1 ? '' : 's'}{g.note && ` (${g.note})`}</span>)}</p>;
  });
  return (
    <>
      <div className="head"><div><h1>Approvals</h1><p className="sub">Nothing here is in the sheet until you approve it. Meals approve themselves at closing time. Bazar always waits for you.</p></div></div>
      <div className="bz">
        <section>
          <div className="plain-h"><h2>Meals</h2>{items.length > 1 ? <button className="btn sm" disabled={busy} onClick={() => decide(items, true)}>Approve all ({items.length})</button> : <span className="muted small">{items.length}</span>}</div>
          {dates.map(date => (
            <div key={date} className="ap-day"><h3>{longDate(date)}</h3>
              <ul className="reqs">{extras.waitingMeals.filter(r => r.date === date).map(r => {
                const mine = items.filter(i => i.title === r.title && i.date === date && i.member === r.member);
                return (
                  <li key={r.title + r.member} className="req"><Avatar name={r.member} />
                    <div className="req-mid"><b>{r.member}</b>{line(r)}
                      <div className="req-acts"><button className="btn sm" disabled={busy} onClick={() => decide(mine, true)}>Approve</button><button className="btn ghost sm" disabled={busy} onClick={() => decide(mine, false)}>Reject</button></div></div>
                  </li>);
              })}</ul></div>))}
          {!items.length && <p className="empty">No meals waiting.</p>}
        </section>
        <section>
          <div className="plain-h"><h2>Bazar</h2><span className="muted small">{extras.waitingTrips.length}</span></div>
          {extras.waitingTrips.length ? <WaitingTrips trips={extras.waitingTrips} /> : <p className="empty">No bazar waiting.</p>}
        </section>
      </div>
    </>
  );
}

/** Bazar that is sent but not approved. Everyone sees it; admins decide, the sender can take it back. */
export function WaitingTrips({ trips }: { trips: Trip[] }) {
  const { me, isAdmin, reloadExtras, reloadMonth } = useApp();
  const toast = useToast();
  const [reply, setReply] = useState<Record<number, string>>({});
  const [busy, setBusy] = useState(false);
  const run = async (method: string, id: number, msg: string, body?: object) => {
    setBusy(true);
    try { await api(`/api/bazar/${id}`, method, body); toast(msg); } catch (e) { toast((e as Error).message, true); }
    await Promise.all([reloadExtras(), reloadMonth()]); setBusy(false);
  };
  return (
    <ul className="reqs">{trips.map(t => (
      <li key={t.id} className="req"><Avatar name={t.member} />
        <div className="req-mid">
          <div className="pay-n"><b>{t.member}</b><span className="badge wait">Waiting</span><b className="ap-amt">{tk(calc(t.expr))}</b></div>
          <p className="req-what">{longDate(t.date)}{t.shoppers.length > 0 && <>, went: <b>{t.shoppers.join(', ')}</b></>}</p>
          {t.desc && <p className="req-note">{t.desc}</p>}
          {terms(t.expr).length > 1 && <div className="sum-chips">{terms(t.expr).map((x, i) => <span key={i}>{x}</span>)}</div>}
          {t.photos.length > 0 && <div className="slips">{t.photos.map(p => <a key={p} className="slip-th" href={`/api/photos/${p}`} target="_blank" rel="noreferrer" aria-label="Open the bazar slip photo"><img src={`/api/photos/${p}`} alt="" loading="lazy" /></a>)}</div>}
          {isAdmin ? <div className="req-acts">
            <input aria-label="Reason (optional)" placeholder="Reason (optional)" maxLength={200} value={reply[t.id] ?? ''} onChange={e => setReply({ ...reply, [t.id]: e.target.value })} />
            <button className="btn sm" disabled={busy} onClick={() => run('POST', t.id, 'Approved and added to the sheet', { accept: true, reply: reply[t.id] ?? '' })}>Approve</button>
            <button className="btn ghost sm" disabled={busy} onClick={() => run('POST', t.id, 'Rejected', { accept: false, reply: reply[t.id] ?? '' })}>Reject</button>
          </div> : t.userId === me.id && <button className="linkish" disabled={busy} onClick={() => run('DELETE', t.id, 'Taken back')}>Take it back</button>}
        </div>
      </li>))}</ul>
  );
}
