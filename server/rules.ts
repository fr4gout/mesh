// Lunch/dinner rules shared by the server and the browser. No imports, so both can load it.
// The Google Sheet keeps one meal total per person per day; Mesh remembers how it splits.
export type Slot = 'l' | 'd';
export const SLOTS: Slot[] = ['l', 'd'];
export const slotName = (s: Slot) => (s === 'l' ? 'Lunch' : 'Dinner');

/** Closing times, in minutes after 00:00 of the meal's own day (Bangladesh time). 0 = 12 midnight the night before. */
export type Closes = Record<Slot, number>;
export const DEFAULT_CLOSES: Closes = { l: 0, d: 17 * 60 };

const DHAKA = 6 * 3600_000; // no daylight saving in Bangladesh
/** Date (yyyy-mm-dd) and hour in Bangladesh, whatever clock the server uses. */
export function dhaka(t = Date.now()) {
  const iso = new Date(t + DHAKA).toISOString();
  return { date: iso.slice(0, 10), hour: Number(iso.slice(11, 13)) };
}
export const nextDate = (iso: string) => new Date(Date.parse(iso + 'T00:00:00Z') + 86400_000).toISOString().slice(0, 10);

/** The moment members can no longer change this meal. */
export function closeAt(date: string, slot: Slot, c: Closes) {
  // A new month's tab is usually made on the 1st itself, so that one lunch stays open until 10:00 am.
  const min = slot === 'l' && date.endsWith('-01') ? Math.max(c.l, 600) : c[slot];
  return Date.parse(date + 'T00:00:00Z') - DHAKA + min * 60_000;
}

/** l, d: approved counts (null = never split). wl, wd: what the member asked for. ml, md: 1 once somebody chose a number. */
export type MealRow = { l: number | null; d: number | null; wl: number | null; wd: number | null; ml: number; md: number };
export const EMPTY_ROW: MealRow = { l: null, d: null, wl: null, wd: null, ml: 0, md: 0 };
export type Split = { l: number; d: number; wl: number | null; wd: number | null; ml: boolean; md: boolean; guess: boolean };

/**
 * Splits the sheet's total for the day. The sheet always wins: if somebody typed a new total there,
 * the remembered split no longer adds up, so it is worked out again and marked as a guess.
 */
export function split(total: number, row?: MealRow | null): Split {
  const r = row ?? EMPTY_ROW;
  let l = 0, d = 0, guess = false;
  if (r.l !== null && r.d !== null && r.l + r.d === total) { l = r.l; d = r.d; }
  else if (total > 0) { l = r.l !== null ? Math.min(r.l, total) : total - Math.floor(total / 2); d = total - l; guess = true; }
  return { l, d, wl: r.wl, wd: r.wd, ml: !!r.ml || total > 0, md: !!r.md || total > 0, guess };
}
