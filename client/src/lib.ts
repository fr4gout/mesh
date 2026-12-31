import { useEffect, useRef, useState, useCallback } from 'react';
import { dhaka, type Closes, type MealRow, type Slot, type Split } from '../../server/rules.ts';
export { SLOTS, closeAt, slotName, split, type Closes, type Slot, type Split } from '../../server/rules.ts';

// ---------------------------------------------------------------- types (mirror the server)
export type Role = 'admin' | 'member';
export type Me = { id: number; username: string; display: string; member: string; role: Role; mustChange: boolean };
export type Day = { row: number; date: string; day: string; shoppers: string[]; investor: string; amount: number; expr: string; desc: string; meals: Record<string, number>; guest: number };
export type SettleRow = { name: string; rentUtil: number; meals: number; bazar: number; balance: number; khala: number; elec: number; net: number; due: number; paid: number; total: number; totalNoMeal: number };
export type Month = {
  title: string; key: string;
  kpi: { spent: number; paidIn: number; meals: number; rate: number; bills: number; cashLeft: number };
  members: string[];
  summary: { name: string; bazarPaid: number; mealCost: number; status: number; trips: number }[];
  days: Day[]; settle: SettleRow[]; dueLabel: string;
  budget: { label: string; budget: number; actual: number | null; left: number | null }[];
  who: { name: string; amount: number; text: string }[];
};
export type Payment = { row: number; date: string; month: string; member: string; amount: number; type: string; method: string; note: string };
export type Item = { row: number; date: string; month: string; item: string; category: string; qty: string; unit: string; price: number; by: string; note: string };
export type Settings = {
  manager: string; managerFull: string; bkash: number;
  rates: { from: string; rent: number; utility: number; electricity: number; net: number; khala: number; full: number; mealOnly: number; note: string }[];
  members: { name: string; pays: string }[]; types: string[]; methods: string[]; categories: string[];
};
export type DashRow = { title: string; key: string; spent: number; paidIn: number; meals: number; rate: number; rentUtil: number; elec: number; net: number; khala: number; total: number };
export type Boot = { me: Me; months: { title: string; key: string }[]; open: string; settings: Settings; dashboard: DashRow[]; lan: string[]; online?: boolean; pending: number; avatars?: Record<string, number> };
export type UserRow = { id: number; username: string; display: string; member: string; role: Role; mustChange: number };

// ---------------------------------------------------------------- api
export class ApiError extends Error { status: number; constructor(s: number, m: string) { super(m); this.status = s; } }
export async function api<T = any>(path: string, method = 'GET', body?: unknown): Promise<T> {
  const res = await fetch(path, { method, credentials: 'same-origin', headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  let j: any = null;
  try { j = await res.json(); } catch { /* empty */ }
  if (!res.ok) throw new ApiError(res.status, (j && j.error) || `Request failed (${res.status})`);
  return j as T;
}

// ---------------------------------------------------------------- format
export const tk = (n: number, d = 0) => '৳' + (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
export const nf = (n: number, d = 0) => (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: d, maximumFractionDigits: d });
export const todayIso = () => dhaka().date; // the house's day, also on a phone set to another country
export const dayOf = (iso: string) => Number(iso.slice(8, 10));
export const weekday = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'short' });
export const longDate = (iso: string) => new Date(iso + 'T00:00:00').toLocaleDateString('en-GB', { weekday: 'long', day: 'numeric', month: 'long' });
export const short = (title: string) => title.replace(/ (\d{2})(\d{2})$/, ' ’$2');

/** Same rules as the server: numbers and + - * / ( ) only. */
export function calc(s: string): number {
  const e = String(s || '').replace(/[\s,৳]/g, ''); if (!e) return NaN; let i = 0;
  const num = (): number => { if (e[i] === '(') { i++; const x = add(); if (e[i++] !== ')') throw 0; return x; } if (e[i] === '-') { i++; return -num(); } const m = /^\d+(\.\d+)?/.exec(e.slice(i)); if (!m) throw 0; i += m[0].length; return +m[0]; };
  const mul = (): number => { let x = num(); while (e[i] === '*' || e[i] === '/') { const o = e[i++]; const y = num(); x = o === '*' ? x * y : x / y; } return x; };
  const add = (): number => { let x = mul(); while (e[i] === '+' || e[i] === '-') { const o = e[i++]; const y = mul(); x = o === '+' ? x + y : x - y; } return x; };
  try { const x = add(); return i === e.length && Number.isFinite(x) ? Math.round(x * 100) / 100 : NaN; } catch { return NaN; }
}
/** "4548-260+130+50" → ["4548", "−260", "+130", "+50"] for the itemised chips. */
export const terms = (expr: string) => (expr.match(/[+-]?[^+-]+/g) ?? []).map(t => t.replace(/^-/, '−').replace(/[()]/g, ''));

// ---------------------------------------------------------------- hooks
export function useCountUp(value: number, ms = 900) {
  const [v, setV] = useState(value);
  const from = useRef(value);
  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduce) { setV(value); from.current = value; return; }
    const start = performance.now(), a = from.current, b = value;
    let raf = 0;
    const tick = (t: number) => {
      const p = Math.min(1, (t - start) / ms), e = 1 - (1 - p) ** 3;
      setV(a + (b - a) * e);
      if (p < 1) raf = requestAnimationFrame(tick); else from.current = b;
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, ms]);
  return v;
}

/** Loads a resource, refreshes it every `poll` ms while the tab is visible. */
export function useResource<T>(path: string | null, poll = 20000) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string>('');
  const [busy, setBusy] = useState(false);
  const pathRef = useRef(path);
  pathRef.current = path;
  const load = useCallback(async () => {
    if (!pathRef.current) return;
    const p = pathRef.current;
    setBusy(true);
    try { const d = await api<T>(p); if (pathRef.current === p) { setData(d); setError(''); } }
    catch (e) { if (pathRef.current === p) setError((e as Error).message); }
    finally { setBusy(false); }
  }, []);
  useEffect(() => { setData(null); load(); }, [path, load]);
  useEffect(() => {
    if (!poll) return;
    const id = setInterval(() => { if (document.visibilityState === 'visible') load(); }, poll);
    const onVis = () => { if (document.visibilityState === 'visible') load(); };
    document.addEventListener('visibilitychange', onVis);
    return () => { clearInterval(id); document.removeEventListener('visibilitychange', onVis); };
  }, [poll, load]);
  return { data, error, busy, reload: load, setData };
}

export function useHash(def: string) {
  const read = () => (location.hash.slice(1) || def);
  const [h, setH] = useState(read);
  useEffect(() => { const on = () => setH(read()); window.addEventListener('hashchange', on); return () => window.removeEventListener('hashchange', on); }, []);
  return h;
}

/** "yyyy-mm" for this month plus `add` months. */
export const monthNow = (add = 0) => { const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + add); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`; };

export type Req = { id: number; at: string; userId: number; member: string; title: string; kind: string; date: string; was: number | null; value: number | null; note: string; status: 'pending' | 'accepted' | 'denied'; reply: string; decidedBy: string; decidedAt: string };
export type Guest = { id: number; at: string; title: string; date: string; host: string; count: number; note: string; by: string; slot: Slot | ''; status: 'ok' | 'pending' | 'removing' };
export type MealWait = MealRow & { title: string; date: string; member: string };
export type Trip = { id: number; at: number; userId: number; member: string; title: string; date: string; expr: string; shoppers: string[]; desc: string; photos: number[] };
export type Note = { id: number; at: number; title: string; body: string; link: string; read: number };
export type PhotoMeta = { id: number; date: string; by: string; at: string };
export type Claim = { id: number; at: string; userId: number; member: string; title: string; date: string; expr: string; type: string; method: string; txid: string; note: string; status: 'pending' | 'confirmed' | 'rejected'; reply: string; decidedBy: string; decidedAt: string; row: number | null };
export type Extras = { locked: string[]; rota: string[]; guests: Guest[]; photos: PhotoMeta[]; claims: Claim[]; pendingClaims: number; closes: Closes; splits: Record<string, Record<string, Split>>; waitingMeals: MealWait[]; waitingTrips: Trip[]; unread: number };

/** Shrinks a photo on the phone before upload: longest side 1400px, JPEG. */
export function fileToJpeg(file: File, max = 1400, q = 0.8): Promise<string> {
  return new Promise((ok, bad) => {
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
      ok(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('Could not read that photo')); };
    img.src = url;
  });
}
/** Profile photo: centre square crop, 512px, JPEG. */
export function fileToSquare(file: File, size = 512, q = 0.86): Promise<string> {
  return new Promise((ok, bad) => {
    if (!/^image\//.test(file.type)) { bad(new Error('Pick a photo (JPG, PNG or WebP)')); return; }
    const img = new Image(); const url = URL.createObjectURL(file);
    img.onload = () => {
      const side = Math.min(img.width, img.height), k = Math.min(1, size / side);
      const c = document.createElement('canvas'); c.width = c.height = Math.round(side * k);
      const x = c.getContext('2d')!; x.imageSmoothingQuality = 'high';
      x.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url); ok(c.toDataURL('image/jpeg', q));
    };
    img.onerror = () => { URL.revokeObjectURL(url); bad(new Error('Could not read that photo')); };
    img.src = url;
  });
}
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA'); };
export const seen = (k: string) => { try { return localStorage.getItem('mesh.seen.' + k) === '1'; } catch { return false; } };
export const markSeen = (k: string) => { try { localStorage.setItem('mesh.seen.' + k, '1'); } catch { /* private mode */ } };
