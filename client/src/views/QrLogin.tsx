import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { api } from '../lib.ts';
import { Sheet, useToast } from '../ui.tsx';
import { qrMatrix } from '../qr.ts';

type Made = { token: string; url: string; seconds: number; who: string };

/** The QR as one SVG path, with a 2-module quiet zone. */
function QrSvg({ text }: { text: string }) {
  const { d, n } = useMemo(() => {
    const m = qrMatrix(text), q = 2; let d = '';
    m.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x + q} ${y + q}h1v1h-1z`; }));
    return { d, n: m.length + q * 2 };
  }, [text]);
  return <svg className="qr-svg" viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label="QR code"><rect width={n} height={n} fill="#fff" /><path d={d} fill="#0B0B0B" /></svg>;
}

const S = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
export const QrIcon = <svg viewBox="0 0 24 24" {...S}><rect x="4" y="4" width="6" height="6" rx="1" /><rect x="14" y="4" width="6" height="6" rx="1" /><rect x="4" y="14" width="6" height="6" rx="1" /><path d="M14 14h2v2h-2zM18 18h2v2h-2zM18 14h2M14 18v2" /></svg>;

export function QrLogin({ open, onClose, userId, who }: { open: boolean; onClose: () => void; userId?: number; who?: string }) {
  const toast = useToast();
  const [made, setMade] = useState<Made | null>(null);
  const [state, setState] = useState<'loading' | 'ready' | 'used' | 'expired' | 'error'>('loading');
  const [err, setErr] = useState('');
  const [left, setLeft] = useState(0);

  const make = async () => {
    setState('loading'); setErr('');
    try { const r = await api<Made>('/api/qr', 'POST', userId ? { userId } : {}); setMade(r); setLeft(r.seconds); setState('ready'); }
    catch (e) { setErr((e as Error).message); setState('error'); }
  };
  useEffect(() => { if (open) make(); else { setMade(null); setState('loading'); } }, [open, userId]);

  useEffect(() => {
    if (state !== 'ready' || !made) return;
    const tick = setInterval(() => setLeft(l => { if (l <= 1) { setState('expired'); return 0; } return l - 1; }), 1000);
    const poll = setInterval(async () => {
      try { const s = await api<{ used: boolean; expired: boolean }>(`/api/qr/${made.token}`); if (s.used) setState('used'); else if (s.expired) setState('expired'); } catch { /* keep trying */ }
    }, 1500);
    return () => { clearInterval(tick); clearInterval(poll); };
  }, [state, made]);
  useEffect(() => {
    if (state !== 'used') return;
    toast(`${made?.who ?? 'Phone'} is logged in on the phone`);
    const t = setTimeout(onClose, 2600); return () => clearTimeout(t);
  }, [state]);

  const local = !!made && /\/\/(localhost|127\.)/.test(made.url);
  const mm = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;

  return (
    <Sheet open={open} onClose={onClose} label="Log in on a phone">
      <div className={'qr ' + state}>
        <div className="qr-h">
          <h2>{who ? `Log ${who} in on a phone` : 'Log in on your phone'}</h2>
          <p className="muted small">Point the phone's camera at the code and tap the link. No password needed.</p>
        </div>
        <div className="qr-stage">
          <div className="qr-frame" style={{ '--life': `${made?.seconds ?? 120}s` } as CSSProperties} key={made?.token ?? 'none'}>
            <svg className="qr-timer" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><rect x="1" y="1" width="98" height="98" rx="9" ry="9" pathLength="100" /></svg>
            <i className="qr-c tl" /><i className="qr-c tr" /><i className="qr-c bl" /><i className="qr-c br" />
            <div className="qr-code">
              {made ? <QrSvg text={made.url} /> : <div className="qr-ph" />}
              <span className="qr-scan" aria-hidden="true" />
            </div>
            {state === 'used' && <div className="qr-over ok"><svg viewBox="0 0 52 52"><circle cx="26" cy="26" r="24" /><path d="M15 27l7.5 7.5L38 19" /></svg><b>Logged in</b></div>}
            {state === 'expired' && <div className="qr-over"><b>Code expired</b><button className="btn sm" onClick={make}>Make a new code</button></div>}
            {state === 'error' && <div className="qr-over"><b>Couldn't make a code</b><span className="muted small">{err}</span><button className="btn sm" onClick={make}>Try again</button></div>}
          </div>
        </div>
        <div className="qr-meta">
          {state === 'ready' && <span className="qr-left"><i />Works once · expires in <b>{mm}</b></span>}
          {state === 'used' && <span className="qr-left done">The phone is in. Closing…</span>}
        </div>
        <ol className="qr-steps">
          <li style={{ '--i': 0 } as CSSProperties}><b>1</b>Connect the phone to the house Wi-Fi</li>
          <li style={{ '--i': 1 } as CSSProperties}><b>2</b>Open the camera and point it at the code</li>
          <li style={{ '--i': 2 } as CSSProperties}><b>3</b>Tap the link that pops up</li>
        </ol>
        {local && <p className="hint bad">This PC has no Wi-Fi address, so phones can't reach it. Connect the PC to the house Wi-Fi.</p>}
        <button className="btn ghost" onClick={onClose}>Close</button>
      </div>
    </Sheet>
  );
}
