import { createContext, useContext, useEffect, useId, useRef, useState, useSyncExternalStore, type KeyboardEvent as RKeyboardEvent, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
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
  panel: () => <svg viewBox="0 0 24 24" {...P}><rect x="3.5" y="4.5" width="17" height="15" rx="2" /><path d="M9.5 4.5v15" /></svg>,
  plus: () => <svg viewBox="0 0 24 24" {...P}><path d="M12 5v14M5 12h14" /></svg>,
  refresh: () => <svg viewBox="0 0 24 24" {...P}><path d="M20 11a8 8 0 1 0-2.3 5.7" /><path d="M20 5v6h-6" /></svg>,
  edit: () => <svg viewBox="0 0 24 24" {...P}><path d="M4 20h4L19 9l-4-4L4 16Z" /></svg>,
  sheet: () => <svg viewBox="0 0 24 24" {...P}><rect x="4" y="3" width="16" height="18" rx="2" /><path d="M4 9h16M4 15h16M10 3v18" /></svg>,
  check: () => <svg viewBox="0 0 24 24" {...P}><circle cx="12" cy="12" r="9" /><path d="m8 12.5 2.6 2.5L16 9.5" /></svg>,
  arrow: () => <svg viewBox="0 0 24 24" {...P}><path d="M5 12h14M13 6l6 6-6 6" /></svg>,
  cart: () => <svg viewBox="0 0 24 24" {...P}><path d="M3 4h2l2.2 11h10.6L20 7H6.2" /><circle cx="9" cy="19" r="1.4" /><circle cx="17" cy="19" r="1.4" /></svg>,
  wallet: () => <svg viewBox="0 0 24 24" {...P}><path d="M4 7h14a2 2 0 0 1 2 2v9a2 2 0 0 1-2 2H5a1 1 0 0 1-1-1Z" /><path d="M4 7V6a2 2 0 0 1 2-2h10v3M16 13.5h.01" /></svg>,
  bell: () => <svg viewBox="0 0 24 24" {...P}><path d="M6 16.5V11a6 6 0 0 1 12 0v5.5l1.5 2h-15Z" /><path d="M10 21h4" /></svg>,
  bolt: () => <svg viewBox="0 0 24 24" {...P}><path d="M13 3 5 14h6l-1 7 8-11h-6Z" /></svg>,
};

/** Logo: an M made of two rooftops side by side (a shared house), joined by one bright point. */
export function Logo({ size = 36 }: { size?: number }) {
  const u = useId().replace(/:/g, '');
  const bg = `lg-bg-${u}`, mg = `lg-m-${u}`;
  return (
    <svg className="logo" viewBox="0 0 64 64" width={size} height={size} aria-hidden="true">
      <defs>
        <linearGradient id={bg} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#2A2A2A" /><stop offset="1" stopColor="#050505" /></linearGradient>
        <linearGradient id={mg} x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#FFFFFF" /><stop offset="1" stopColor="#BDBDBD" /></linearGradient>
      </defs>
      <rect width="64" height="64" rx="13" fill={`url(#${bg})`} />
      <rect x=".75" y=".75" width="62.5" height="62.5" rx="12.25" fill="none" stroke="#FFFFFF" strokeOpacity=".16" strokeWidth="1.5" />
      <path d="M14 46V27l11-10 7 6.5 7-6.5 11 10v19" fill="none" stroke={`url(#${mg})`} strokeWidth="6" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx="32" cy="36" r="4.6" fill="#FFFFFF" />
      <path d="M32 23.5V31" stroke={`url(#${mg})`} strokeWidth="3" strokeLinecap="round" opacity=".7" />
    </svg>
  );
}

/** Faint network of nodes in the page corner. Seeded so it never jumps between renders. */
export function MeshBg({ className = 'watermark' }: { className?: string }) {
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const pts = Array.from({ length: 34 }, () => [rnd() * 400, rnd() * 400] as const);
  const lines: [number, number][] = [];
  pts.forEach((a, i) => pts.forEach((b, j) => { if (j > i && Math.hypot(a[0] - b[0], a[1] - b[1]) < 92) lines.push([i, j]); }));
  return (
    <svg className={className} viewBox="0 0 400 400" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <g stroke="currentColor" strokeWidth=".8">{lines.map(([i, j]) => <line key={i + '-' + j} x1={pts[i][0]} y1={pts[i][1]} x2={pts[j][0]} y2={pts[j][1]} />)}</g>
      <g fill="currentColor">{pts.map(([x, y], i) => <circle key={i} cx={x} cy={y} r={i % 5 === 0 ? 3 : 1.8} />)}</g>
    </svg>
  );
}

const HUES = Array.from({ length: 8 }, (_, i) => `var(--hue-${i})`); // colours live in styles.css
// Profile photos: name (lowercase) → version. App sets it from /api/boot; every Avatar follows it.
let avatarVersions: Record<string, number> = {};
const avatarSubs = new Set<() => void>();
export function setAvatars(map: Record<string, number> | undefined) {
  const next = map ?? {};
  if (JSON.stringify(next) === JSON.stringify(avatarVersions)) return;
  avatarVersions = next; avatarSubs.forEach(f => f());
}
const subAvatars = (f: () => void) => { avatarSubs.add(f); return () => { avatarSubs.delete(f); }; };
export const avatarUrl = (name: string, v: number) => `/api/avatar/${encodeURIComponent(name.trim().toLowerCase())}?v=${v}`;
export function useAvatar(name: string) {
  return useSyncExternalStore(subAvatars, () => avatarVersions[name.trim().toLowerCase()] ?? 0);
}

export function Avatar({ name, size = '' }: { name: string; size?: '' | 'sm' | 'lg' | 'xl' }) {
  const n = name.trim() || '?';
  const v = useAvatar(n);
  const [broken, setBroken] = useState(0);
  let h = 0; for (const ch of n.toLowerCase()) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
  const parts = n.replace(/\b(vai|bhai|apu)\b/gi, '').trim().split(/\s+/);
  const ini = (parts[0]?.[0] ?? '?') + (parts[1]?.[0] ?? '');
  if (v && broken !== v) {
    return <span className={'av has-img ' + size} aria-hidden="true"><img key={v} src={avatarUrl(n, v)} alt="" loading="lazy" decoding="async" onError={() => setBroken(v)} /></span>;
  }
  return <span className={'av ' + size} style={{ background: HUES[h % HUES.length] }} aria-hidden="true">{ini.toUpperCase()}</span>;
}

export function Live({ ok, ago }: { ok: boolean; ago: string }) {
  return <span className={'live' + (ok ? '' : ' off')} title={ok ? 'Changes in the Google Sheet show up here within seconds' : 'Lost the live link. It reconnects by itself.'}><i />{ok ? `Live · ${ago}` : 'Reconnecting…'}</span>;
}

function useFlash(value: number) {
  const prev = useRef(value); const [k, setK] = useState(0);
  useEffect(() => { if (prev.current !== value) { prev.current = value; setK(x => x + 1); } }, [value]);
  return k;
}
export function Money({ value, d = 0, sign = false, className = '' }: { value: number; d?: number; sign?: boolean; className?: string }) {
  const v = useCountUp(value); const k = useFlash(value);
  return <span key={k} className={'num ' + (k ? 'flash ' : '') + className}>{sign && value > 0 ? '+' : ''}{tk(v, d)}</span>;
}
export function Count({ value, d = 0 }: { value: number; d?: number }) {
  const v = useCountUp(value); const k = useFlash(value);
  return <span key={k} className={'num' + (k ? ' flash' : '')}>{nf(v, d)}</span>;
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

// ---------------------------------------------------------------- themed dropdown
export type Opt = { value: string; label?: ReactNode; /** shown in the closed button, if different */ short?: ReactNode };
/** Replaces the browser's <select> so the open list matches the app on every PC and phone. */
export function Select({ id, value, onChange, options, disabled, ariaLabel, className = '', align = 'left' }: {
  id?: string; value: string; onChange: (v: string) => void; options: (Opt | string)[]; disabled?: boolean; ariaLabel?: string; className?: string; align?: 'left' | 'right';
}) {
  const opts: Opt[] = options.map(o => (typeof o === 'string' ? { value: o, label: o } : { label: o.value, ...o }));
  const [open, setOpen] = useState(false);
  const [hi, setHi] = useState(0);
  const [up, setUp] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLUListElement>(null);
  const cur = opts.find(o => o.value === value);
  const [sheet, setSheet] = useState(false);
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { const t = e.target as Node; if (!box.current?.contains(t) && !list.current?.contains(t) && !(t as Element).closest?.('.sel-backdrop')) setOpen(false); };
    // phones resize while scrolling (address bar), so only a real width change closes it
    let w = window.innerWidth;
    const resize = () => { if (Math.abs(window.innerWidth - w) > 40) setOpen(false); w = window.innerWidth; };
    document.addEventListener('pointerdown', close);
    window.addEventListener('resize', resize);
    let prev = '';
    if (sheet) { prev = document.body.style.overflow; document.body.style.overflow = 'hidden'; }
    return () => { document.removeEventListener('pointerdown', close); window.removeEventListener('resize', resize); if (sheet) document.body.style.overflow = prev; };
  }, [open, sheet]);
  useEffect(() => { if (open) (list.current?.querySelectorAll('[role=option]')[hi] as HTMLElement | undefined)?.scrollIntoView({ block: 'nearest' }); }, [hi, open]);
  const show = () => {
    const r = box.current?.getBoundingClientRect();
    setUp(!!r && window.innerHeight - r.bottom < 280 && r.top > 300);
    setSheet(window.matchMedia('(max-width: 640px), (pointer: coarse) and (max-width: 900px)').matches);
    setHi(Math.max(0, opts.findIndex(o => o.value === value)));
    setOpen(true);
  };
  const pick = (v: string) => { if (v !== value) onChange(v); setOpen(false); box.current?.querySelector('button')?.focus(); };
  const key = (e: RKeyboardEvent) => {
    if (disabled) return;
    if (e.key === 'ArrowDown') { e.preventDefault(); open ? setHi(h => Math.min(opts.length - 1, h + 1)) : show(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); open ? setHi(h => Math.max(0, h - 1)) : show(); }
    else if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open ? pick(opts[hi].value) : show(); }
    else if (e.key === 'Escape' && open) { e.preventDefault(); setOpen(false); }
    else if (e.key === 'Tab') setOpen(false);
    else if (e.key.length === 1) { const i = opts.findIndex(o => String(o.label ?? o.value).toLowerCase().startsWith(e.key.toLowerCase())); if (i >= 0) { setHi(i); if (!open) show(); } }
  };
  return (
    <div className={'sel ' + className + (open ? ' open' : '')} ref={box}>
      <button type="button" id={id} className="sel-btn" aria-haspopup="listbox" aria-expanded={open} aria-label={ariaLabel} disabled={disabled}
        onClick={() => (open ? setOpen(false) : show())} onKeyDown={key}>
        <span className="sel-val">{cur ? (cur.short ?? cur.label) : '—'}</span>
        <svg viewBox="0 0 12 8" aria-hidden="true"><path d="M1 1.5l5 5 5-5" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
      </button>
      {open && (() => {
        const ul = (
        <ul className={'sel-list' + (sheet ? ' sheet' : '') + (up ? ' up' : '') + (align === 'right' ? ' right' : '')} role="listbox" ref={list} aria-label={ariaLabel}>
          {sheet && ariaLabel && <li className="sel-title" role="presentation">{ariaLabel}</li>}
          {opts.map((o, i) => (
            // Pick on click, not on touch-down: a tap's click would otherwise land on whatever is under the closed list.
            <li key={o.value + i} role="option" aria-selected={o.value === value} className={(i === hi ? 'hi' : '') + (o.value === value ? ' on' : '')}
              onPointerEnter={e => { if (e.pointerType === 'mouse') setHi(i); }}
              onPointerDown={e => { if (e.pointerType === 'mouse') e.preventDefault(); }}
              onClick={() => pick(o.value)}>
              <span>{o.label}</span>
              {o.value === value && <svg viewBox="0 0 16 16" aria-hidden="true"><path d="m3.5 8.5 3 3 6-7" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
            </li>))}
        </ul>
        );
        return sheet ? createPortal(<><div className="sel-backdrop" onClick={() => setOpen(false)} aria-hidden="true" />{ul}</>, document.body) : ul;
      })()}
    </div>
  );
}

/** On phones, wide tables (class "stack") turn into label/value rows; this copies each column
 *  heading onto its cells so every number says what it is. Watches the page, so new rows get labels too. */
export function useStackLabels() {
  useEffect(() => {
    const label = () => document.querySelectorAll<HTMLTableElement>('table.stack').forEach(t => {
      const heads = [...t.querySelectorAll('thead th')].map(th => th.textContent?.trim() ?? '');
      t.querySelectorAll('tbody tr, tfoot tr').forEach(tr => [...tr.children].forEach((td, i) => { if (heads[i] && td.getAttribute('data-l') !== heads[i]) td.setAttribute('data-l', heads[i]); }));
    });
    label();
    let q = 0;
    const mo = new MutationObserver(() => { cancelAnimationFrame(q); q = requestAnimationFrame(label); });
    mo.observe(document.body, { childList: true, subtree: true });
    return () => { mo.disconnect(); cancelAnimationFrame(q); };
  }, []);
}
