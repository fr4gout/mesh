import { useEffect, useState, type FormEvent } from 'react';
import { useApp } from '../App.tsx';
import { api, dayOf, todayIso, useResource, weekday, type Req } from '../lib.ts';
import { Avatar, Select, Skeleton, useToast } from '../ui.tsx';

const KINDS = [['meals', 'Meals'], ['bazar', 'Bazar'], ['payment', 'Payment'], ['bill', 'Bill'], ['other', 'Something else']] as const;
const kindName = (k: string) => KINDS.find(x => x[0] === k)?.[1] ?? k;

export function Requests() {
  const { month, title, me, isAdmin, reloadMonth, reloadBoot, version } = useApp();
  const toast = useToast();
  const reqs = useResource<Req[]>('/api/requests', 30000);
  useEffect(() => { if (version) reqs.reload(); }, [version]);
  const [kind, setKind] = useState<string>('meals');
  const [date, setDate] = useState('');
  const [value, setValue] = useState<number | null>(null);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const [reply, setReply] = useState<Record<number, string>>({});
  if (!month || !reqs.data) return <Skeleton h={420} />;
  const t = todayIso();
  const theDate = date || (month.days.some(d => d.date === t) ? t : month.days[month.days.length - 1]?.date ?? '');
  const sheetSays = month.days.find(d => d.date === theDate)?.meals[me.member] ?? 0;
  const v = value ?? sheetSays;
  const list = reqs.data;
  const waiting = list.filter(r => r.status === 'pending');
  const done = list.filter(r => r.status !== 'pending');

  const send = async (e: FormEvent) => {
    e.preventDefault(); setBusy(true);
    try {
      await api('/api/requests', 'POST', { title, kind, date: kind === 'meals' ? theDate : '', value: kind === 'meals' ? v : null, was: kind === 'meals' ? sheetSays : null, note });
      toast(isAdmin ? 'Request saved' : 'Sent. An admin will check it.'); setNote(''); setValue(null); await Promise.all([reqs.reload(), reloadBoot()]);
    } catch (x) { toast((x as Error).message, true); } finally { setBusy(false); }
  };
  const decide = async (r: Req, accept: boolean) => {
    try {
      await api(`/api/requests/${r.id}`, 'POST', { accept, reply: reply[r.id] ?? '' });
      toast(accept ? (r.kind === 'meals' ? `Accepted. ${r.member}'s meals are fixed in the sheet.` : 'Accepted. Fix it in the sheet if it needs a change.') : 'Denied');
      await Promise.all([reqs.reload(), reloadBoot(), reloadMonth()]);
    } catch (x) { toast((x as Error).message, true); }
  };
  const what = (r: Req) => r.kind === 'meals'
    ? <>Meals on <b>{dayOf(r.date)} {weekday(r.date)}</b>: sheet says <b>{r.was ?? '?'}</b>, should be <b>{r.value}</b></>
    : <>{kindName(r.kind)}{r.date ? ` on ${dayOf(r.date)} ${weekday(r.date)}` : ''}</>;

  return (
    <>
      <div className="head"><div><h1>Fix requests</h1><p className="sub">{isAdmin ? 'Housemates ask for corrections here. Accept or deny each one.' : 'Something wrong in your bill or meals? Ask an admin to fix it.'}</p></div></div>
      <div className="bz">
        <section className="bz-form">
          <h2>Ask for a fix</h2>
          <form className="form" onSubmit={send}>
            <div className="f"><span>What is wrong?</span>
              <div className="chips">{KINDS.map(([k, l]) => <button type="button" key={k} className="chip plain" aria-pressed={kind === k} onClick={() => setKind(k)}>{l}</button>)}</div></div>
            {kind === 'meals' && <>
              <label className="f">Day<Select id="rq-date" value={theDate} onChange={x => { setDate(x); setValue(null); }} options={month.days.filter(d => d.date <= t).map(d => ({ value: d.date, label: `${dayOf(d.date)} ${weekday(d.date)}` }))} /></label>
              <div className="rq-fix">
                <div><span className="muted small">The sheet says</span><b>{sheetSays}</b></div>
                <span className="rq-arrow">→</span>
                <div><span className="muted small">It should be</span>
                  <div className="quick-c"><button type="button" className="round" onClick={() => setValue(Math.max(0, v - 1))} disabled={v === 0} aria-label="One less">−</button><b className="quick-n">{v}</b><button type="button" className="round plus" onClick={() => setValue(Math.min(20, v + 1))} aria-label="One more">+</button></div></div>
              </div>
            </>}
            <label className="f">{kind === 'meals' ? 'Why (optional)' : 'What is wrong, and what should it be?'}<textarea id="rq-note" rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder={kind === 'meals' ? 'I was home that day' : 'The bazar on 5 Sat should be 1,240, not 1,420'} /></label>
            <button className="btn wide" disabled={busy || (kind === 'meals' ? v === sheetSays : !note.trim())}>{busy ? 'Sending…' : 'Send to admin'}</button>
            <p className="muted small">For {month.title}. {kind === 'meals' ? 'When an admin accepts, the sheet is updated by itself.' : 'An admin fixes it in the app or the sheet, then marks it done.'}</p>
          </form>
        </section>

        <section className="bz-list">
          <div className="plain-h"><h2>{isAdmin ? 'Waiting for you' : 'Waiting'}</h2><span className="muted small">{waiting.length}</span></div>
          {waiting.length ? <ul className="reqs">{waiting.map(r => (
            <li key={r.id} className="req">
              <Avatar name={r.member} />
              <div className="req-mid">
                <div className="pay-n"><b>{r.member}</b><span className="badge">{kindName(r.kind)}</span><span className="muted small">{r.title}</span></div>
                <p className="req-what">{what(r)}</p>
                {r.note && <p className="req-note">“{r.note}”</p>}
                <span className="muted small">Asked {r.at.slice(5, 16).replace('T', ' ')}</span>
                {isAdmin && <div className="req-acts">
                  <input aria-label="Reply (optional)" placeholder="Reply (optional)" value={reply[r.id] ?? ''} onChange={e => setReply({ ...reply, [r.id]: e.target.value })} />
                  <button className="btn sm" onClick={() => decide(r, true)}>Accept</button>
                  <button className="btn ghost sm" onClick={() => decide(r, false)}>Deny</button>
                </div>}
              </div>
            </li>))}</ul> : <p className="empty">{isAdmin ? 'Nothing waiting. All requests are handled.' : 'Nothing waiting. Your requests show up here until an admin decides.'}</p>}

          {done.length > 0 && <>
            <div className="plain-h" style={{ marginTop: 28 }}><h2>Decided</h2><span className="muted small">Newest first</span></div>
            <ul className="reqs">{done.map(r => (
              <li key={r.id} className={'req ' + r.status}>
                <Avatar name={r.member} size="sm" />
                <div className="req-mid">
                  <div className="pay-n"><b>{r.member}</b><span className={'req-st ' + r.status}>{r.status === 'accepted' ? 'Accepted' : 'Denied'}</span><span className="muted small">{r.title}</span></div>
                  <p className="req-what">{what(r)}</p>
                  {r.note && <p className="req-note">“{r.note}”</p>}
                  <span className="muted small">{r.status === 'accepted' ? 'Accepted' : 'Denied'} by {r.decidedBy}{r.decidedAt ? `, ${r.decidedAt.slice(5, 16)}` : ''}{r.reply ? `: ${r.reply}` : ''}</span>
                </div>
              </li>))}</ul></>}
          
        </section>
      </div>
    </>
  );
}
