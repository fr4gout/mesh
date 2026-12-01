import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';
import { useCountUp, nf, tk } from './lib.ts';

// ---------------------------------------------------------------- icons (one stroke style)
const P = { fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round' as const, strokeLinejoin: 'round' as const };
export const Icon = {
  home: () => <svg viewBox="0 0 24 24" {...P}><path d="M3.5 11 12 4l8.5 7" /><path d="M6 9.5V20h12V9.5" /><path d="M10 20v-5.5h4V20" /></svg>,
  meals: () => <svg viewBox="0 0 24 24" {...P}><path d="M4 13h16a8 8 0 0 1-16 0Z" /><path d="M9 4c0 1.5 1 1.5 1 3s-1 1.5-1 3M14 4c0 1.5 1 1.5 1 3s-1 1.5-1 3" /></svg>,
  bazar: () => <svg viewBox="0 0 24 24" {...P}><path d="M5 8h14l-1.3 11.2a1 1 0 0 1-1 .8H7.3a1 1 0 0 1-1-.8Z" /><path d="M9 8V6.5a3 3 0 0 1 6 0V8" /></svg>,
  money: () => <svg viewBox="0 0 24 24" {...P}><rect x="3" y="6" width="18" height="12" rx="2.5" /><circle cx="12" cy="12" r="2.6" /><path d="M6.5 9.5v5M17.5 9.5v5" /></svg>,
  settle: () => <svg viewBox="0 0 24 24" {...P}><path d="M5 4h11l3 3v13H5Z" /><path d="M8.5 10h7M8.5 13.5h7M8.5 17h4" /></svg>,
  items: () => <svg viewBox="0 0 24 24" {...P}><path d="M4 7h16M4 12h16M4 17h10" /><circle cx="19" cy="17" r="1.5" /></svg>,
  history: () => <svg viewBox="0 0 24 24" {...P}><path d="M4 20V10M10 20V5M16 20v-8M22 20H2" /></svg>,
  admin: () => <svg viewBox="0 0 24 24" {...P}><path d="M12 3 5 6v5c0 4.5 3 8 7 10 4-2 7-5.5 7-10V6Z" /><path d="m9 12 2 2 4-4" /></svg>,
  more: () => <svg viewBox="0 0 24 24" {...P}><circle cx="5" cy="12" r="1.4" /><circle cx="12" cy="12" r="1.4" /><circle cx="19" cy="12" r="1.4" /></svg>,
  user: () => <svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="8" r="4" /><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6" /></svg>,
  out: () => <svg viewBox="0 0 24 24" {...P}><path d="M14 4h5v16h-5M10 8l-4 4 4 4M6 12h10" /></svg>,
  plus: () => <svg viewBox="0 0 24 24" {...P}><path d="M12 5v14M5 12h14" /></svg>,
  refresh: () => <svg viewBox="0 0 24 24" {...P}><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 5v6h-6" /></svg>,
  edit: () => <svg viewBox="0 0 24 24" {...P}><path d="M4 20h4L19 9l-4-4L4 16Z" /></svg>,
  sheet: () => <svg viewBox="0 0 24 24" {...P}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 9h16M4 15h16M10 3v18" /></svg>,
};

/** Rubber-stamp watermark: the house mark with "NEW HOUSE · নতুন বাসা · KHATA" round the rim. */
export function Stamp({ className = 'watermark', size }: { className?: string; size?: number }) {
  return (
    <svg className={className} viewBox="0 0 200 200" width={size} height={size} aria-hidden="true">
      <defs><path id="rim" d="M100 100 m-74 0 a74 74 0 1 1 148 0 a74 74 0 1 1 -148 0" /></defs>
      <circle cx="100" cy="100" r="94" fill="none" stroke="currentColor" strokeWidth="4" />
      <circle cx="100" cy="100" r="86" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="100" cy="100" r="58" fill="none" stroke="currentColor" strokeWidth="1.5" strokeDasharray="3 4" />
      <text fill="currentColor" style={{ font: '700 15px "Space Grotesk","Hind Siliguri",sans-serif', letterSpacing: '3px' }}>
        <textPath href="#rim" startOffset="0">NEW HOUSE ✦ নতুন বাসা ✦ KHATA ✦ 2026 ✦</textPath>
      </text>
      <path d="M70 104 100 78l30 26" fill="none" stroke="currentColor" strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <path d="M78 98v28h44V98" fill="none" stroke="currentColor" strokeWidth="6" strokeLinejoin="round" />
      <rect x="94" y="108" width="12" height="18" rx="2" fill="currentColor" />
    </svg>
  );
}

export function Money({ value, d = 0, sign = false, className = '' }: { value: number; d?: number; sign?: boolean; className?: string }) {
  const v = useCountUp(value);
  return <span className={'num ' + className}>{sign && value > 0 ? '+' : ''}{tk(v, d)}</span>;
}
export function Count({ value, d = 0 }: { value: number; d?: number }) {
  const v = useCountUp(value);
  return <span className="num">{nf(v, d)}</span>;
}

export function Card({ title, aside, children, className = '', i = 0 }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; i?: number }) {
  return (
    <section className={'card ' + className} style={{ ['--i' as string]: i }}>
      {(title || aside) && <div className="card-h">{title && <h2>{title}</h2>}{aside}</div>}
      {children}
    </section>
  );
}

export function Skeleton({ h = 120 }: { h?: number }) { return <div className="skel" style={{ height: h }} />; }

export function Sheet({ open, onClose, children, label }: { open: boolean; onClose: () => void; children: ReactNode; label: string }) {
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    document.addEventListener('keydown', k);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', k); document.body.style.overflow = prev; };
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="backdrop" onClick={onClose}>
      <div className="modal" role="dialog" aria-modal="true" aria-label={label} onClick={e => e.stopPropagation()}>
        <div className="grab" />
        {children}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------- toasts
type Toast = { id: number; text: string; bad?: boolean };
const ToastCtx = createContext<(text: string, bad?: boolean) => void>(() => {});
export const useToast = () => useContext(ToastCtx);
export function ToastHost({ children }: { children: ReactNode }) {
  const [t, setT] = useState<Toast | null>(null);
  const show = (text: string, bad = false) => { const id = Date.now(); setT({ id, text, bad }); setTimeout(() => setT(x => (x && x.id === id ? null : x)), 2600); };
  return <ToastCtx.Provider value={show}>{children}{t && <div key={t.id} role="status" className={'toast' + (t.bad ? ' bad' : '')}>{t.text}</div>}</ToastCtx.Provider>;
}

/** Two-tap confirm for destructive buttons. */
export function ConfirmButton({ onConfirm, children, className = 'btn danger sm', disabled }: { onConfirm: () => void; children: ReactNode; className?: string; disabled?: boolean }) {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const id = setTimeout(() => setArmed(false), 3500); return () => clearTimeout(id); }, [armed]);
  return <button type="button" className={className} disabled={disabled} onClick={() => (armed ? (setArmed(false), onConfirm()) : setArmed(true))}>{armed ? 'Tap again' : children}</button>;
}
