// Reads the New House Google Sheet into plain objects, and writes changes back
// into the same cells a person would type into. Every position is found by its
// label, so older month tabs (with an extra Investor column) work too.
import type { Cell, Google, Grid } from './google.ts';
import { q } from './google.ts';

export const MONTH_NAMES = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const MONTH_RE = /^(January|February|March|April|May|June|July|August|September|October|November|December) (\d{4})$/;

export const col = (i: number) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26); } return s; };
const a1 = (r: number, c: number) => `${col(c)}${r + 1}`;
const str = (v: Cell | undefined) => (v === null || v === undefined ? '' : String(v)).trim();
const num = (v: Cell | undefined) => (typeof v === 'number' ? v : Number.parseFloat(String(v ?? '').replace(/,/g, '')) || 0);
const at = (g: Grid, r: number, c: number): Cell => (g[r] && g[r][c] !== undefined ? g[r][c] : null);

/** Google/Excel serial day <-> ISO date (yyyy-mm-dd). */
export const serialToIso = (n: number) => new Date(Math.round((n - 25569) * 86400000)).toISOString().slice(0, 10);
export const isoToSerial = (iso: string) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000) + 25569;

export function monthKey(title: string): string | null {
  const m = MONTH_RE.exec(title);
  return m ? `${m[2]}-${String(MONTH_NAMES.indexOf(m[1]) + 1).padStart(2, '0')}` : null;
}
export const monthTitle = (key: string) => `${MONTH_NAMES[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

function findCell(g: Grid, test: (s: string) => boolean, rows: [number, number] = [0, g.length], cols: [number, number] = [0, 40]) {
  for (let r = rows[0]; r < Math.min(rows[1], g.length); r++)
    for (let c = cols[0]; c < cols[1]; c++) if (test(str(at(g, r, c)))) return { r, c };
  return null;
}

// ---------------------------------------------------------------- types
export type Day = {
  row: number; date: string; day: string; shoppers: string[]; investor: string;
  amount: number; expr: string; desc: string; meals: Record<string, number>; guest: number;
};
export type SettleRow = {
  row: number; name: string; rentUtil: number; meals: number; bazar: number; balance: number; khala: number;
  elec: number; net: number; due: number; paid: number; total: number; totalNoMeal: number;
};
export type Month = {
  title: string; key: string;
  kpi: { spent: number; paidIn: number; meals: number; rate: number; bills: number; cashLeft: number };
  members: string[];
  summary: { name: string; bazarPaid: number; mealCost: number; status: number; trips: number }[];
  days: Day[];
  settle: SettleRow[];
  dueLabel: string;
  budget: { label: string; budget: number; actual: number | null; left: number | null; row: number }[];
  who: { name: string; amount: number; text: string }[];
  /** Internal cell positions used for writing. */
  pos: { amountCol: number; descCol: number; shopCol: number; dateCol: number; memberCols: Record<string, number>; guestCol: number; dueCol: number; actualCol: number; nameCol: number };
};

// ---------------------------------------------------------------- month tab
export function parseMonth(title: string, v: Grid, f: Grid): Month {
  const key = monthKey(title) ?? title;
  // daily log header: the row with "Amount"
  const amt = findCell(v, s => s === 'Amount', [0, 20], [6, 40]);
  if (!amt) throw new Error(`Can't find the daily log in "${title}"`);
  const hr = amt.r;
  const lab: Record<string, number> = {};
  for (let c = 0; c < 40; c++) { const s = str(at(v, hr, c)); if (s && !(s in lab)) lab[s] = c; }
  const dateCol = lab['Date'];
  const shopCol = lab['Shopper(s)'];
  const memberCols: Record<string, number> = {};
  let guestCol = -1;
  for (let c = dateCol + 1; c < dateCol + 12; c++) {
    const s = str(at(v, hr, c));
    if (s === 'Guest') { guestCol = c; break; }
    if (s && s !== '0' && typeof at(v, hr, c) === 'string') memberCols[s] = c;
  }
  const totalRow = findCell(v, s => s === 'TOTAL', [hr + 1, hr + 45], [6, 40])?.r ?? hr + 36;
  const days: Day[] = [];
  for (let r = hr + 1; r < totalRow; r++) {
    const d = at(v, r, dateCol);
    if (typeof d !== 'number') continue;
    const iso = serialToIso(d);
    if (iso.slice(0, 7) !== key) continue;
    const meals: Record<string, number> = {};
    for (const [n, c] of Object.entries(memberCols)) { const x = num(at(v, r, c)); if (x) meals[n] = x; }
    const fx = at(f, r, lab['Amount']);
    days.push({
      row: r, date: iso, day: new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', timeZone: 'UTC' }),
      shoppers: [str(at(v, r, shopCol)), str(at(v, r, shopCol + 1))].join(', ').split(',').map(s => s.trim()).filter(Boolean),
      investor: lab['Investor'] !== undefined ? str(at(v, r, lab['Investor'])) : '',
      amount: num(at(v, r, lab['Amount'])),
      expr: typeof fx === 'string' && fx.startsWith('=') ? fx.slice(1) : str(fx),
      desc: str(at(v, r, lab['Description'])),
      meals, guest: guestCol >= 0 ? num(at(v, r, guestCol)) : 0,
    });
  }
  // KPI cards (labels in caps, values one row below)
  const k = (label: string) => { const p = findCell(v, s => s === label, [0, 8], [0, 20]); return p ? num(at(v, p.r + 1, p.c)) : 0; };
  // member summary (header "Member" in column B)
  const sh = findCell(v, s => s === 'Member', [0, 12], [0, 4]);
  const summary: Month['summary'] = [];
  if (sh) for (let r = sh.r + 1; r < sh.r + 9; r++) {
    const n = str(at(v, r, sh.c)); if (!n) continue;
    summary.push({ name: n, bazarPaid: num(at(v, r, sh.c + 1)), mealCost: num(at(v, r, sh.c + 2)), status: num(at(v, r, sh.c + 3)), trips: num(at(v, r, sh.c + 4)) });
  }
  // settlement table
  const st = findCell(v, s => s === 'Name/Category', [40, 70], [0, 4]);
  const settle: SettleRow[] = [];
  let dueLabel = 'Due', dueCol = -1, nameCol = 1;
  if (st) {
    nameCol = st.c;
    const map: Record<string, number> = {};
    for (let c = st.c; c < st.c + 14; c++) {
      const s = str(at(v, st.r, c)).toLowerCase();
      if (!s) continue;
      if (s.includes('due') || s.includes('advanced') || s.includes('fridge')) { map.due = c; dueLabel = str(at(v, st.r, c)); }
      else map[s] = c;
    }
    dueCol = map.due ?? -1;
    const g = (r: number, key2: string) => (map[key2] === undefined ? 0 : num(at(v, r, map[key2])));
    for (let r = st.r + 1; r < st.r + 12; r++) {
      const n = str(at(v, r, st.c));
      if (n === 'Total') break;
      if (!n) continue;
      settle.push({
        row: r, name: n, rentUtil: g(r, 'rent + utility'), meals: g(r, 'meal'), bazar: g(r, 'total bazar'), balance: g(r, 'balance'),
        khala: g(r, 'khala +'), elec: g(r, 'electricity +'), net: g(r, 'net +'), due: dueCol >= 0 ? num(at(v, r, dueCol)) : 0,
        paid: g(r, 'already paid -'), total: g(r, 'total'), totalNoMeal: g(r, 'total without meal'),
      });
    }
  }
  // budget vs actual
  const bh = findCell(v, s => s === 'Budget', [55, 75], [6, 16]);
  const budget: Month['budget'] = [];
  let actualCol = -1;
  if (bh) {
    actualCol = bh.c + 1;
    for (let r = bh.r + 1; r < bh.r + 8; r++) {
      const l = str(at(v, r, bh.c - 1));
      if (!l || l === 'Balance') break;
      const act = at(v, r, bh.c + 1), left = at(v, r, bh.c + 2);
      budget.push({ label: l, budget: num(at(v, r, bh.c)), actual: act === null || act === '' ? null : num(act), left: left === null || left === '' ? null : num(left), row: r });
    }
  }
  // who pays whom
  const wh = findCell(v, s => s.includes('WHO PAYS WHOM'), [70, 100], [0, 4]);
  const who: Month['who'] = [];
  if (wh) for (let r = wh.r + 2; r < wh.r + 11; r++) {
    const n = str(at(v, r, 1)); if (!n || n.startsWith('Manager collects')) continue;
    who.push({ name: n, amount: num(at(v, r, 2)), text: str(at(v, r, 3)) });
  }
  return {
    title, key,
    kpi: { spent: k('BAZAR SPENT'), paidIn: k('BAZAR PAID IN'), meals: k('TOTAL MEALS'), rate: k('MEAL RATE'), bills: k('HOUSE BILLS'), cashLeft: k('CASH LEFT (MEAL)') },
    members: Object.keys(memberCols), summary, days, settle, dueLabel, budget, who,
    pos: { amountCol: lab['Amount'], descCol: lab['Description'], shopCol, dateCol, memberCols, guestCol, dueCol, actualCol, nameCol },
  };
}

// ---------------------------------------------------------------- other tabs
export type Payment = { row: number; date: string; month: string; member: string; amount: number; type: string; method: string; note: string };
export type Item = { row: number; date: string; month: string; item: string; category: string; qty: string; unit: string; price: number; by: string; note: string };
export type Settings = {
  manager: string; managerFull: string; bkash: number;
  rates: { row: number; from: string; rent: number; utility: number; electricity: number; net: number; khala: number; full: number; mealOnly: number; note: string }[];
  members: { row: number; name: string; pays: string }[];
  types: string[]; methods: string[]; categories: string[];
};

export const PAY_FIRST = 6, PAY_LAST = 600, ITEM_FIRST = 6, ITEM_LAST = 1500;

export function parsePayments(g: Grid): Payment[] {
  const out: Payment[] = [];
  g.forEach((row, i) => {
    const d = row[0];
    if (typeof d !== 'number') return;
    const iso = serialToIso(d);
    out.push({ row: PAY_FIRST + i, date: iso, month: iso.slice(0, 7), member: str(row[2]), amount: num(row[3]), type: str(row[4]), method: str(row[5]), note: str(row[6]) });
  });
  return out;
}
export function parseItems(g: Grid): Item[] {
  const out: Item[] = [];
  g.forEach((row, i) => {
    const d = row[0];
    if (typeof d !== 'number') return;
    const iso = serialToIso(d);
    out.push({ row: ITEM_FIRST + i, date: iso, month: iso.slice(0, 7), item: str(row[2]), category: str(row[3]), qty: str(row[4]), unit: str(row[5]), price: num(row[6]), by: str(row[7]), note: str(row[8]) });
  });
  return out;
}
export function parseSettings(g: Grid): Settings {
  // range is Settings!A1:J45 so row/col indexes are sheet positions
  const rates: Settings['rates'] = [];
  for (let r = 10; r < 18; r++) {
    const d = at(g, r, 1);
    if (typeof d !== 'number') continue;
    rates.push({ row: r, from: serialToIso(d).slice(0, 7), rent: num(at(g, r, 2)), utility: num(at(g, r, 3)), electricity: num(at(g, r, 4)), net: num(at(g, r, 5)), khala: num(at(g, r, 6)), full: num(at(g, r, 7)), mealOnly: num(at(g, r, 8)), note: str(at(g, r, 9)) });
  }
  const members: Settings['members'] = [];
  for (let r = 24; r < 32; r++) members.push({ row: r, name: str(at(g, r, 1)), pays: str(at(g, r, 2)) });
  const list = (c: number, n: number) => Array.from({ length: n }, (_, i) => str(at(g, 24 + i, c))).filter(Boolean);
  return {
    manager: str(at(g, 3, 2)), managerFull: str(at(g, 4, 2)), bkash: num(at(g, 5, 2)) || 0.01815,
    rates, members, types: list(4, 8), methods: list(6, 8), categories: list(8, 20),
  };
}

// ---------------------------------------------------------------- the store (cache + writes)
const hash = (t: string) => { let h = 0; for (let i = 0; i < t.length; i++) h = (h * 31 + t.charCodeAt(i)) | 0; return h; };

export function makeSheet(g: Google) {
  // Data stays cached until something changes: our own writes and the sheet watcher
  // call invalidate(). The TTL is only a safety net. Stale data is kept so that, if
  // Google is slow or over quota, people still see the last data and can keep working.
  const cache = new Map<string, { at: number; value: unknown; stale: boolean }>();
  const loading = new Map<string, Promise<unknown>>();
  const TTL = 120_000;
  const STALE_WAIT = 2500;
  let gen = 0; // goes up on every change; a read that began before the change must not count as new
  function load<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const running = loading.get(key) as Promise<T> | undefined;
    if (running) return running;
    const began = gen;
    const p: Promise<T> = fn().then(value => { if (began === gen || !cache.has(key)) cache.set(key, { at: Date.now(), value, stale: began !== gen }); return value; })
      .finally(() => { if (loading.get(key) === p) loading.delete(key); });
    loading.set(key, p);
    return p;
  }
  async function cached<T>(key: string, fn: () => Promise<T>): Promise<T> {
    const hit = cache.get(key);
    if (hit && !hit.stale && Date.now() - hit.at < TTL) return hit.value as T;
    const p = load(key, fn);
    if (!hit) return p;
    // Have an older copy: use the fresh one if it comes quickly, otherwise serve the old one.
    p.catch(e => console.error(`  Sheet read failed (${key}), using last data:`, e instanceof Error ? e.message.slice(0, 120) : e));
    const old = new Promise<T>(r => setTimeout(() => r(hit.value as T), STALE_WAIT));
    return Promise.race([p.catch(() => hit.value as T), old]);
  }
  const invalidate = () => { gen++; loading.clear(); for (const v of cache.values()) v.stale = true; };

  let written = 0; // when Mesh itself last changed the sheet
  const wrote = () => { written = Date.now(); invalidate(); };

  async function tabs() { return cached('tabs', () => g.tabs()); }
  async function months() {
    const t = await tabs();
    return t.map(x => ({ title: x.title, key: monthKey(x.title) })).filter((x): x is { title: string; key: string } => !!x.key).sort((a, b) => (a.key < b.key ? 1 : -1));
  }
  /** fresh: skip any cached copy (for writes that add to what is already in a cell). */
  async function month(title: string, fresh = false): Promise<Month> {
    const fn = async () => {
      const range = `${q(title)}!A1:Z100`;
      const [[v], [f]] = await Promise.all([g.batchGet([range]), g.batchGet([range], 'FORMULA')]);
      return parseMonth(title, v, f);
    };
    return fresh ? load('m:' + title, fn) : cached('m:' + title, fn);
  }
  async function payments() { return cached('pay', async () => parsePayments((await g.batchGet([`'Payments Log'!B${PAY_FIRST}:H${PAY_LAST}`]))[0])); }
  async function items() { return cached('items', async () => parseItems((await g.batchGet([`'Bazar Items'!B${ITEM_FIRST}:J${ITEM_LAST}`]))[0])); }
  async function settings() { return cached('set', async () => parseSettings((await g.batchGet(['Settings!A1:J45']))[0])); }
  async function dashboard() {
    return cached('dash', async () => {
      const [rows] = await g.batchGet(['Dashboard!B6:K20']);
      return rows.filter(r => monthKey(str(r[0]))).map(r => ({ title: str(r[0]), key: monthKey(str(r[0]))!, spent: num(r[1]), paidIn: num(r[2]), meals: num(r[3]), rate: num(r[4]), rentUtil: num(r[5]), elec: num(r[6]), net: num(r[7]), khala: num(r[8]), total: num(r[9]) }))
        .filter(x => x.meals || x.spent);
    });
  }
  async function write(data: { range: string; values: Cell[][] }[]) { await g.update(data); wrote(); }

  /**
   * Bill-row shares for a freshly made month, from Settings members: everyone named pays khala;
   * "Rent + ..." members also pay rent+utility, electricity and net. The TEMPLATE only does this for
   * fixed rows (rent on the first 4, no khala on the 7th), which is wrong when the list changes.
   */
  async function fixShares(title: string) {
    const range = `${q(title)}!A1:Z100`;
    const [[v], [f]] = await Promise.all([g.batchGet([range]), g.batchGet([range], 'FORMULA')]);
    const sh = findCell(v, s2 => s2 === 'Member', [0, 12], [0, 4]);
    const st = findCell(v, s2 => s2 === 'Name/Category', [40, 70], [0, 4]);
    if (!sh || !st) return;
    const hc: Record<string, number> = {};
    for (let c = st.c; c < st.c + 14; c++) { const s2 = str(at(v, st.r, c)).toLowerCase(); if (s2 && !(s2 in hc)) hc[s2] = c; }
    const fx = (r: number, c: number) => { const x = at(f, r, c); return typeof x === 'string' ? x : ''; };
    // the share formulas, taken from the template's own first row (they point at fixed cells)
    const first = st.r + 1;
    const src: Record<string, string> = {};
    for (const l of ['rent + utility', 'khala +', 'electricity +', 'net +']) if (hc[l] !== undefined && fx(first, hc[l])) src[l] = fx(first, hc[l]);
    if (Object.keys(src).length < 4) return; // unfamiliar layout: leave it as the template made it
    const set = parseSettings((await g.batchGet(['Settings!A1:J45']))[0]);
    const data: { range: string; values: Cell[][] }[] = [];
    for (let k = 0; k < 8; k++) {
      const r = st.r + 1 + k;
      if (str(at(v, r, st.c)) === 'Total' || at(v, r, st.c) === null && !fx(r, st.c)) break;
      const name = str(at(v, sh.r + 1 + k, sh.c)).toLowerCase();
      const mem = set.members.find(x => x.name && x.name.toLowerCase() === name);
      const rent = !!mem && /^rent/i.test(mem.pays);
      const want: Record<string, string> = { 'khala +': name ? src['khala +'] : '', 'rent + utility': rent ? src['rent + utility'] : '', 'electricity +': rent ? src['electricity +'] : '', 'net +': rent ? src['net +'] : '' };
      for (const [l, x] of Object.entries(want)) if (fx(r, hc[l]) !== x) data.push({ range: `${q(title)}!${a1(r, hc[l])}`, values: [[x]] });
    }
    if (data.length) await write(data);
  }

  /**
   * Month tabs made before the TEMPLATE had it type "Already Paid" by hand, so House Bill payments
   * in the Payments Log never reach them. Keep the hand-typed part and add the log's SUMIFS.
   */
  async function linkPaid(key: string) {
    const t = (await months()).find(x => x.key === key); if (!t) return;
    const range = `${q(t.title)}!A1:Z100`;
    const [[v], [f]] = await Promise.all([g.batchGet([range]), g.batchGet([range], 'FORMULA')]);
    const st = findCell(v, s2 => s2 === 'Name/Category', [40, 70], [0, 4]); if (!st) return;
    let col = -1;
    for (let c = st.c; c < st.c + 14; c++) if (str(at(v, st.r, c)).toLowerCase() === 'already paid -') col = c;
    if (col < 0) return;
    const [y, mo] = key.split('-').map(Number);
    const data: { range: string; values: Cell[][] }[] = [];
    for (let r = st.r + 1; r < st.r + 12 && str(at(v, r, st.c)) !== 'Total'; r++) {
      if (!str(at(v, r, st.c))) continue;
      const old = at(f, r, col);
      if (typeof old === 'string' && old.includes('Payments Log')) continue;
      const kept = typeof old === 'string' ? old.replace(/^=/, '').trim() : typeof old === 'number' ? String(old) : '';
      const name = a1(r, st.c);
      const sum = `SUMIFS('Payments Log'!$E:$E,'Payments Log'!$D:$D,${name},'Payments Log'!$F:$F,"House Bill",'Payments Log'!$C:$C,DATE(${y},${mo},1))`;
      data.push({ range: `${q(t.title)}!${a1(r, col)}`, values: [[`=${kept ? `(${kept})+` : ''}${sum}`]] });
    }
    if (data.length) await write(data);
  }

  /** "130+50" stays a formula so the sheet keeps the itemised sum, like before. */
  const asEntry = (expr: string): Cell => {
    const e = expr.replace(/\s|,|৳/g, '');
    return /^-?\d+(\.\d+)?$/.test(e) ? Number(e) : '=' + e;
  };

  return {
    tabs, months, month, payments, items, settings, dashboard, invalidate, email: g.email, exportXlsx: () => g.exportXlsx(), modifiedTime: () => g.modifiedTime(),
    /** Fallback fingerprint when Drive can't be asked: open month + payments. */
    writtenAt: () => written,
    async fingerprint() { const m = (await months())[0]; const r = await g.batchGet([...(m ? [`${q(m.title)}!A1:Z100`] : []), `'Payments Log'!B6:H600`, 'Settings!A1:J45']); return JSON.stringify(r).length + ':' + hash(JSON.stringify(r)); },

    async setMeal(title: string, date: string, member: string, count: number) {
      const m = await month(title);
      const d = m.days.find(x => x.date === date); const c = m.pos.memberCols[member];
      if (!d || c === undefined) throw new Error('That day or member is not in this month');
      await write([{ range: `${q(title)}!${a1(d.row, c)}`, values: [[count ? count : '']] }]);
    },
    async setMeals(title: string, date: string, counts: Record<string, number>) {
      const m = await month(title);
      const d = m.days.find(x => x.date === date);
      if (!d) throw new Error('That day is not in this month');
      const data = Object.entries(counts).filter(([n]) => m.pos.memberCols[n] !== undefined)
        .map(([n, v]) => ({ range: `${q(title)}!${a1(d.row, m.pos.memberCols[n])}`, values: [[v ? v : '']] as Cell[][] }));
      await write(data);
    },
    /** Adds a bazar trip to that day's cell: 500 then 300 becomes =500+300. */
    async addBazar(title: string, date: string, expr: string, shoppers: string[], desc: string) {
      const m = await month(title, true);
      const d = m.days.find(x => x.date === date);
      if (!d) throw new Error('That day is not in this month');
      const e = expr.replace(/\s|,|৳/g, '');
      const add = /^\d+(\.\d+)?$/.test(e) ? e : `(${e})`;
      const next = d.expr ? `=${d.expr}+${add}` : asEntry(e);
      const names = [...new Set([...d.shoppers, ...shoppers])];
      const descs = [d.desc, desc.trim()].filter(Boolean).join(', ');
      await write([
        { range: `${q(title)}!${a1(d.row, m.pos.amountCol)}`, values: [[next]] },
        { range: `${q(title)}!${a1(d.row, m.pos.shopCol)}:${a1(d.row, m.pos.shopCol + 1)}`, values: [[names[0] ?? '', names.slice(1).join(', ')]] },
        { range: `${q(title)}!${a1(d.row, m.pos.descCol)}`, values: [[descs]] },
      ]);
    },
    async setBazarDay(title: string, date: string, expr: string, shoppers: string[], desc: string) {
      const m = await month(title);
      const d = m.days.find(x => x.date === date);
      if (!d) throw new Error('That day is not in this month');
      await write([
        { range: `${q(title)}!${a1(d.row, m.pos.amountCol)}`, values: [[expr.trim() ? asEntry(expr) : '']] },
        { range: `${q(title)}!${a1(d.row, m.pos.shopCol)}:${a1(d.row, m.pos.shopCol + 1)}`, values: [[shoppers[0] ?? '', shoppers.slice(1).join(', ')]] },
        { range: `${q(title)}!${a1(d.row, m.pos.descCol)}`, values: [[desc.trim()]] },
      ]);
    },
    async setDue(title: string, member: string, expr: string) {
      const m = await month(title);
      const s = m.settle.find(x => x.name === member);
      if (!s || m.pos.dueCol < 0) throw new Error('No due column for that member');
      await write([{ range: `${q(title)}!${a1(s.row, m.pos.dueCol)}`, values: [[expr.trim() ? asEntry(expr) : '']] }]);
    },
    async setActual(title: string, label: string, expr: string) {
      const m = await month(title);
      const b = m.budget.find(x => x.label === label);
      if (!b || m.pos.actualCol < 0) throw new Error('No such bill');
      await write([{ range: `${q(title)}!${a1(b.row, m.pos.actualCol)}`, values: [[expr.trim() ? asEntry(expr) : '']] }]);
    },
    async addPayment(p: { date: string; member: string; expr: string; type: string; method: string; note: string }) {
      const rows = (await g.batchGet([`'Payments Log'!B${PAY_FIRST}:B${PAY_LAST}`]))[0];
      let r = PAY_FIRST; while (r - PAY_FIRST < rows.length && str(rows[r - PAY_FIRST]?.[0])) r++;
      if (r > PAY_LAST) throw new Error('Payments Log is full: add more rows in the sheet');
      await write([
        { range: `'Payments Log'!B${r}`, values: [[p.date]] },
        { range: `'Payments Log'!D${r}:H${r}`, values: [[p.member, asEntry(p.expr), p.type, p.method, p.note]] },
      ]);
      if (p.type === 'House Bill') await linkPaid(p.date.slice(0, 7));
      return r;
    },
    async editPayment(row: number, p: { date: string; member: string; expr: string; type: string; method: string; note: string }) {
      await write([
        { range: `'Payments Log'!B${row}`, values: [[p.date]] },
        { range: `'Payments Log'!D${row}:H${row}`, values: [[p.member, asEntry(p.expr), p.type, p.method, p.note]] },
      ]);
      if (p.type === 'House Bill') await linkPaid(p.date.slice(0, 7));
    },
    linkPaid,
    async deletePayment(row: number) { await g.clear([`'Payments Log'!B${row}`, `'Payments Log'!D${row}:H${row}`]); wrote(); },
    async addItem(i: { date: string; item: string; category: string; qty: string; unit: string; price: string; by: string; note: string }) {
      const rows = (await g.batchGet([`'Bazar Items'!B${ITEM_FIRST}:B${ITEM_LAST}`]))[0];
      let r = ITEM_FIRST; while (r - ITEM_FIRST < rows.length && str(rows[r - ITEM_FIRST]?.[0])) r++;
      if (r > ITEM_LAST) throw new Error('Bazar Items is full');
      await write([
        { range: `'Bazar Items'!B${r}`, values: [[i.date]] },
        { range: `'Bazar Items'!D${r}:J${r}`, values: [[i.item, i.category, i.qty, i.unit, asEntry(i.price), i.by, i.note]] },
      ]);
    },
    async deleteItem(row: number) { await g.clear([`'Bazar Items'!B${row}`, `'Bazar Items'!D${row}:J${row}`]); wrote(); },
    async saveGeneral(manager: string, managerFull: string, bkash: number) {
      await write([{ range: 'Settings!C4:C6', values: [[manager], [managerFull], [bkash]] }]);
    },
    async saveRate(r: { from: string; rent: number; utility: number; electricity: number; net: number; khala: number; full: number; mealOnly: number; note: string }) {
      const s = await settings();
      const same = s.rates.find(x => x.from === r.from);
      const row = same ? same.row : 10 + s.rates.length;
      if (row > 17) throw new Error('The rates table is full (8 rows)');
      await write([{ range: `Settings!B${row + 1}:J${row + 1}`, values: [[r.from + '-01', r.rent, r.utility, r.electricity, r.net, r.khala, r.full, r.mealOnly, r.note]] }]);
    },
    async saveMembers(list: { name: string; pays: string }[]) {
      const values: Cell[][] = Array.from({ length: 8 }, (_, i) => [list[i]?.name ?? '', list[i]?.pays ?? (i < 4 ? 'Rent + meals + bills' : 'Meals + khala')]);
      await write([{ range: 'Settings!B25:C32', values }]);
    },
    /**
     * Adds someone to an existing month tab, in the next free member slot, so every part of the
     * month counts them: the meal chart column and who-pays-whom (already formulas on the slot),
     * the bazar payments list (name + its SUMIFS), khala on their bill row, rent/electricity/net
     * for a full boarder, and the boarder counts in Settings rates for this month. Also adds them
     * to Settings members so the next new month includes them.
     * Plans every write first and only writes if the whole plan is possible.
     */
    async addToMonth(title: string, name: string, full: boolean) {
      name = name.trim();
      if (!name) throw new Error('Type their name');
      const key = monthKey(title); if (!key) throw new Error('No such month');
      const range = `${q(title)}!A1:Z100`;
      const [[v], [f]] = await Promise.all([g.batchGet([range]), g.batchGet([range], 'FORMULA')]);
      const m = parseMonth(title, v, f);
      const lower = name.toLowerCase();
      if (m.members.some(x => x.toLowerCase() === lower)) throw new Error(`${name} is already in ${title}`);
      const fx = (r: number, c: number) => { const x = at(f, r, c); return typeof x === 'string' ? x : ''; };
      const A = (r: number, c: number) => `${q(title)}!${a1(r, c)}`;
      const plan: { range: string; values: Cell[][] }[] = [];

      // 1. member summary: next empty name cell
      const sh = findCell(v, s2 => s2 === 'Member', [0, 12], [0, 4]);
      if (!sh) throw new Error(`Can't find the member summary in ${title}`);
      let k = -1;
      for (let i = 0; i < 8; i++) if (!str(at(v, sh.r + 1 + i, sh.c))) { k = i; break; }
      if (k < 0) throw new Error(`${title} has no free member slot`);
      const sumRow = sh.r + 1 + k;
      // the log header for this slot must already point at that name cell
      const head = fx(findCell(v, s2 => s2 === 'Amount', [0, 20], [6, 40])!.r, m.pos.dateCol + 1 + k);
      if (!new RegExp(`^=\\$?${col(sh.c)}\\$?${sumRow + 1}$`).test(head)) throw new Error(`The meal chart column for slot ${k + 1} in ${title} isn't linked to the member list. Add them in the sheet by hand.`);
      plan.push({ range: A(sumRow, sh.c), values: [[name]] });

      // 2. bazar payments list: same slot, name + a copy of the first row's SUMIFS
      const pay = findCell(v, s2 => s2 === 'Taka', [15, 45], [1, 6]);
      if (!pay) throw new Error(`Can't find the bazar payments list in ${title}`);
      const firstPay = pay.r + 1, payRow = pay.r + 1 + k, nameC = pay.c - 1;
      const base = fx(firstPay, pay.c);
      if (!base.includes(`${col(nameC)}${firstPay + 1}`)) throw new Error(`The bazar payments formula in ${title} looks different. Add them in the sheet by hand.`);
      if (str(at(v, payRow, nameC))) throw new Error(`Row ${payRow + 1} of the bazar payments list in ${title} isn't empty`);
      plan.push({ range: A(payRow, nameC), values: [[name]] });
      if (!fx(payRow, pay.c)) plan.push({ range: A(payRow, pay.c), values: [[base.split(`${col(nameC)}${firstPay + 1}`).join(`${col(nameC)}${payRow + 1}`)]] });

      // 3. bill row for this slot (its name, meals, bazar, balance, paid and total are already formulas)
      const st = findCell(v, s2 => s2 === 'Name/Category', [40, 70], [0, 4]);
      if (!st) throw new Error(`Can't find the bill table in ${title}`);
      const billRow = st.r + 1 + k;
      if (str(at(v, billRow, st.c)) === 'Total') throw new Error(`${title}'s bill table has no row for person ${k + 1}. Add them in the sheet by hand.`);
      const hc: Record<string, number> = {};
      for (let c = st.c; c < st.c + 14; c++) { const s2 = str(at(v, st.r, c)).toLowerCase(); if (s2 && !(s2 in hc)) hc[s2] = c; }
      // the bill row's name links to the member list (=B9, =B10, ...); some tabs left the last slot unlinked
      const link = (r: number) => `=${col(sh.c)}${r + 1}`;
      if (fx(st.r + 1, st.c) !== link(sh.r + 1)) throw new Error(`${title}'s bill table isn't linked to the member list the usual way. Add them in the sheet by hand.`);
      if (!fx(billRow, st.c)) plan.push({ range: A(billRow, st.c), values: [[link(sumRow)]] });
      else if (fx(billRow, st.c) !== link(sumRow)) throw new Error(`${title}'s bill row ${billRow + 1} points somewhere unexpected. Add them in the sheet by hand.`);
      // their meals must come from their own meal-chart column, and the total must be a formula
      const mealC = hc['meal'], logCol = col(m.pos.dateCol + 1 + k);
      if (mealC === undefined || !new RegExp(`^=\\$?${logCol}\\$?\\d+$`).test(fx(billRow, mealC))) throw new Error(`${title}'s bill row ${billRow + 1} doesn't take meals from column ${logCol}. Add them in the sheet by hand.`);
      for (const need of ['total', 'balance', 'already paid -']) if (hc[need] !== undefined && !fx(billRow, hc[need])) throw new Error(`${title}'s bill row ${billRow + 1} has no "${need}" formula. Add them in the sheet by hand.`);
      // copy a share formula from the first row that has one; these point at fixed cells, not at a person
      const share = (label: string) => {
        const c = hc[label]; if (c === undefined) return;
        if (fx(billRow, c)) return;
        for (let r = st.r + 1; r < billRow; r++) {
          const x = fx(r, c);
          const ownRow = [...x.matchAll(/\$?[A-Z]{1,2}\$?(\d+)/g)].some(mm => Number(mm[1]) === r + 1);
          if (x && !ownRow) { plan.push({ range: A(billRow, c), values: [[x]] }); return; }
        }
        throw new Error(`Can't find a "${label}" formula to copy in ${title}`);
      };
      share('khala +');
      if (full) { share('rent + utility'); share('electricity +'); share('net +'); }

      // 4. boarder counts for this month in Settings rates (rent, net and electricity divide by full; khala counts both)
      const s = parseSettings((await g.batchGet(['Settings!A1:J45']))[0]); // fresh, not cached
      const rate = [...s.rates].filter(r => r.from <= key).sort((a, b) => (a.from < b.from ? 1 : -1))[0];
      if (!rate) throw new Error(`No rates in Settings for ${title}`);
      if (rate.from !== key && s.rates.some(r => r.from > key)) throw new Error(`A later month already has its own rates row. Change the boarder count for ${title} in Settings by hand.`);
      const counts = { full: rate.full + (full ? 1 : 0), mealOnly: rate.mealOnly + (full ? 0 : 1) };
      const rateRow = rate.from === key ? rate.row : 10 + s.rates.length;
      if (rateRow > 17) throw new Error('The Settings rates table is full (8 rows)');
      plan.push({ range: `Settings!B${rateRow + 1}:J${rateRow + 1}`, values: [[key + '-01', rate.rent, rate.utility, rate.electricity, rate.net, rate.khala, counts.full, counts.mealOnly, rate.from === key ? rate.note : `${name} joined`]] });

      // 5. Settings members, for months started from now on
      if (!s.members.some(x => x.name.toLowerCase() === lower)) {
        const free = s.members.find(x => !x.name);
        if (free) plan.push({ range: `Settings!B${free.row + 1}:C${free.row + 1}`, values: [[name, full ? 'Rent + meals + bills' : 'Meals + khala']] });
      }

      await write(plan);
      return { slot: k + 1, full, counts, writes: plan.length };
    },
    /** Copies TEMPLATE into a new tab like "January 2027" and sets its first date. */
    async newMonth(key: string) {
      const title = monthTitle(key);
      const t = await g.tabs();
      if (t.some(x => x.title === title)) return title;
      const tpl = t.find(x => x.title === 'TEMPLATE');
      if (!tpl) throw new Error('The sheet has no TEMPLATE tab');
      const monthIdx = t.filter(x => monthKey(x.title)).map(x => x.index);
      await g.duplicate(tpl.sheetId, title, monthIdx.length ? Math.min(...monthIdx) : t.length);
      wrote();
      const m = await month(title).catch(() => null);
      const dateCol = m ? m.pos.dateCol : 13, firstRow = m ? (m.days[0]?.row ?? 8) : 8;
      await write([{ range: `${q(title)}!${a1(firstRow, dateCol)}`, values: [[key + '-01']] }]);
      await fixShares(title);
      return title;
    },
  };
}
export type Sheet = ReturnType<typeof makeSheet>;
