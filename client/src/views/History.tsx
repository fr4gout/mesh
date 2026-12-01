import { useEffect, useRef, useState } from 'react';
import { useApp } from '../App.tsx';
import { nf, short, tk, type DashRow } from '../lib.ts';
import { Card } from '../ui.tsx';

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
            <rect className="b" x={x} y={y(r.spent)} width={bw * 0.64} height={Math.max(0, bh)} rx={6} style={{ animationDelay: `${i * 70}ms`, opacity: r.meals < 30 ? 0.45 : 1 }} />
            <text x={x + bw * 0.32} y={H - 10} textAnchor="middle">{w < 520 ? r.title.slice(0, 3) : short(r.title)}</text>
            <text x={x + bw * 0.32} y={y(r.spent) - 6} textAnchor="middle" className="lab">{w < 520 ? `${Math.round(r.spent / 1000)}k` : tk(r.spent)}</text>
          </g>;
        })}
        {pts.length > 1 && <polyline points={pts.map(p => `${p.x},${yr(p.r.rate)}`).join(' ')} fill="none" stroke="var(--mustard)" strokeWidth={2.5} strokeLinejoin="round" />}
        {pts.map(p => <g key={p.r.key}><circle cx={p.x} cy={yr(p.r.rate)} r={5} fill="var(--sheet)" stroke="var(--mustard)" strokeWidth={2.5} /><text x={p.x + 8} y={yr(p.r.rate) - 8} style={{ fill: 'var(--ink)', fontWeight: 700 }}>{nf(p.r.rate, 1)}</text></g>)}
      </svg>
    </div>
  );
}

export function History() {
  const { boot, setTitle } = useApp();
  const rows = boot.dashboard.slice().sort((a, b) => (a.key < b.key ? -1 : 1));
  const done = rows.filter(r => r.meals >= 30);
  const avg = done.length ? done.reduce((a, r) => a + r.rate, 0) / done.length : 0;
  const open = (t: string) => { setTitle(t); location.hash = 'today'; };
  return (
    <>
      <div className="head"><div><h1>History</h1><p className="sub">{rows.length} months · average meal rate {tk(avg, 2)}</p></div></div>
      <Card title="Bazar per month, with meal rate" className="margin" aside={<span className="muted small">bars ৳ spent · gold line ৳ per meal</span>}>
        {rows.length ? <Trend rows={rows} /> : <p className="empty">No months yet.</p>}
      </Card>
      <div className="grid stagger" style={{ marginTop: 16 }}>
        {rows.slice().reverse().map((r, i) => (
          <section key={r.key} className="card ruled" style={{ ['--i' as string]: i }}>
            <div className="card-h"><h2>{r.title}</h2><button className="btn ghost sm" onClick={() => open(r.title)}>Open</button></div>
            <div className="line"><span className="muted">Bazar spent</span><b className="num">{tk(r.spent)}</b></div>
            <div className="line"><span className="muted">Meals · rate</span><b className="num">{nf(r.meals)} · {tk(r.rate, 2)}</b></div>
            <div className="line"><span className="muted">House bills</span><b className="num">{tk(r.total)}</b></div>
          </section>
        ))}
      </div>
    </>
  );
}
