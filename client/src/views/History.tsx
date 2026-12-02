import { useEffect, useRef, useState } from 'react';
import { useApp } from '../App.tsx';
import { nf, short, tk, type DashRow } from '../lib.ts';

/** Bars = bazar spent; dots on a line = meal rate (finished months only). */
function Trend({ rows }: { rows: DashRow[] }) {
  const box = useRef<HTMLDivElement>(null);
  const [w, setW] = useState(600);
  useEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(() => setW(el.clientWidth)); ro.observe(el); setW(el.clientWidth);
    return () => ro.disconnect();
  }, []);
  const H = 240, pad = { l: 8, r: 8, t: 26, b: 30 };
  const n = Math.max(1, rows.length), bw = (w - pad.l - pad.r) / n;
  const maxS = Math.max(1, ...rows.map(r => r.spent)) * 1.12;
  const done = rows.filter(r => r.meals >= 30);
  const maxR = Math.max(1, ...done.map(r => r.rate)) * 1.25, minR = Math.min(...done.map(r => r.rate), maxR) * 0.8;
  const y = (v: number) => pad.t + (H - pad.t - pad.b) * (1 - v / maxS);
  const yr = (v: number) => pad.t + (H - pad.t - pad.b) * 0.55 * (1 - (v - minR) / Math.max(1, maxR - minR));
  const pts = rows.map((r, i) => ({ r, x: pad.l + bw * i + bw / 2 })).filter(p => p.r.meals >= 30);
  return (
    <div className="chart" ref={box}>
      <svg viewBox={`0 0 ${w} ${H}`} role="img" aria-label="Bazar spent and meal rate by month">
        {rows.map((r, i) => {
          const x = pad.l + bw * i + bw * 0.18, bh = H - pad.b - y(r.spent);
          return <g key={r.key}>
            <rect className="bar" x={x} y={y(r.spent)} width={bw * 0.64} height={Math.max(0, bh)} rx={3} style={{ animationDelay: `${i * 70}ms`, opacity: r.meals < 30 ? 0.45 : 1 }} />
            <text x={x + bw * 0.32} y={H - 10} textAnchor="middle">{w < 520 ? r.title.slice(0, 3) : short(r.title)}</text>
            <text x={x + bw * 0.32} y={y(r.spent) - 6} textAnchor="middle" className="val">{w < 520 ? `${Math.round(r.spent / 1000)}k` : tk(r.spent)}</text>
          </g>;
        })}
        {pts.length > 1 && <polyline points={pts.map(p => `${p.x},${yr(p.r.rate)}`).join(' ')} fill="none" stroke="var(--ink)" strokeWidth={2.5} strokeLinejoin="round" />}
        {pts.map(p => <g key={p.r.key}><circle cx={p.x} cy={yr(p.r.rate)} r={5} fill="var(--s1)" stroke="var(--ink)" strokeWidth={2.5} /><text x={p.x + 8} y={yr(p.r.rate) - 8} style={{ fill: 'var(--ink)', fontWeight: 700 }}>{nf(p.r.rate, 1)}</text></g>)}
      </svg>
    </div>
  );
}

export function History() {
  const { boot, setTitle, title } = useApp();
  const rows = boot.dashboard.slice().sort((a, b) => (a.key < b.key ? -1 : 1));
  const done = rows.filter(r => r.meals >= 30);
  const avg = done.length ? done.reduce((a, r) => a + r.rate, 0) / done.length : 0;
  const spentAll = rows.reduce((a, r) => a + r.spent, 0);
  const cheapest = done.reduce<DashRow | null>((x, r) => (!x || r.rate < x.rate ? r : x), null);
  const open = (t: string) => { setTitle(t); location.hash = 'today'; };
  return (
    <>
      <div className="head"><div><h1>History</h1><p className="sub">Every month in the sheet, side by side.</p></div></div>
      <div className="bz-stats">
        <div><span>Months</span><b>{rows.length}</b></div>
        <div><span>Average meal rate</span><b>{tk(avg, 2)}</b></div>
        <div><span>Cheapest month</span><b>{cheapest ? short(cheapest.title) : '–'}</b></div>
        <div><span>Bazar, all months</span><b>{tk(spentAll)}</b></div>
      </div>
      <section className="wall" style={{ marginTop: 20, padding: '18px 20px 8px' }}>
        <div className="wall-h" style={{ padding: '0 0 6px' }}><h2>Bazar each month</h2><span className="muted small">Bars show bazar money. The line shows the meal rate for finished months.</span></div>
        {rows.length ? <Trend rows={rows} /> : <p className="empty">No months yet.</p>}
      </section>
      <div className="plain-h" style={{ marginTop: 30 }}><h2>Months</h2><span className="muted small">Newest first</span></div>
      <div className="scroll"><table className="months stack">
        <thead><tr><th>Month</th><th>Bazar spent</th><th>Meals</th><th>Meal rate</th><th>House bills</th><th><span className="sr">Open</span></th></tr></thead>
        <tbody>{rows.slice().reverse().map(r => (
          <tr key={r.key} className={r.title === title ? 'me' : undefined}>
            <td><b>{r.title}</b>{r.title === boot.open && <span className="badge" style={{ marginLeft: 8 }}>open</span>}</td>
            <td>{tk(r.spent)}</td><td>{nf(r.meals)}</td><td>{tk(r.rate, 2)}</td><td>{tk(r.total)}</td>
            <td><button className="btn ghost sm" onClick={() => open(r.title)}>{r.title === title ? 'Showing' : 'Open'}</button></td>
          </tr>))}</tbody>
      </table></div>
    </>
  );
}
