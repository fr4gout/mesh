// Mesh server (New House). Run with: npm start (Node 22.6+; Node 24 recommended).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, existsSync, statSync, createReadStream, mkdirSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join, extname, resolve, normalize } from 'node:path';
import { networkInterfaces } from 'node:os';
import { randomBytes } from 'node:crypto';
import { tmpdir } from 'node:os';
// @ts-ignore plain JS helper shared with the command line
import { fullBackup } from '../scripts/full-backup.mjs';
import { makeGoogle } from './google.ts';
import { makeSheet, monthKey, type Sheet } from './sheet.ts';
import { openDb, type MealRec, type User, type Role } from './db.ts';
import { DEFAULT_CLOSES, EMPTY_ROW, SLOTS, closeAt, dhaka, nextDate, slotName, split, type Closes, type Slot, type Split } from './rules.ts';
import { isPushService, newVapid, wake, type Vapid } from './push.ts';

const ROOT = resolve(import.meta.dirname, '..');
const confPath = process.env.NHL_CONFIG ?? join(ROOT, 'config.json');
// First run: make config.json from the example so nothing has to be copied by hand.
if (!existsSync(confPath)) {
  const ex = join(ROOT, 'config.example.json');
  writeFileSync(confPath, existsSync(ex) ? readFileSync(ex) : JSON.stringify({ port: 8080, sheetId: '', keyFile: 'google-key.json', backupDays: 30 }, null, 2));
}
type Conf = { port?: number; host?: string; backupDir?: string; publicUrl?: string; trustProxy?: boolean; sheetId: string; keyFile?: string; dataDir?: string; backupDays?: number; sheetsBase?: string; driveBase?: string; tokenUrl?: string };
const conf = JSON.parse(readFileSync(confPath, 'utf8')) as Conf;
const saveConf = () => writeFileSync(confPath, JSON.stringify(conf, null, 2));
const keyFile = resolve(ROOT, conf.keyFile ?? 'google-key.json');
const dataDir = resolve(ROOT, conf.dataDir ?? 'data');
// Behind a reverse proxy (the Azure VM runs Caddy in front): trust its X-Forwarded-* headers.
const trustProxy = !!conf.trustProxy || process.env.TRUST_PROXY === '1';
const fwd = (req: IncomingMessage, h: string) => String(req.headers[h] ?? '').split(',')[0].trim();
const clientIp = (req: IncomingMessage) => (trustProxy && fwd(req, 'x-forwarded-for')) || req.socket.remoteAddress || '';
const isHttps = (req: IncomingMessage) => trustProxy && fwd(req, 'x-forwarded-proto') === 'https';
const sessionCookie = (req: IncomingMessage, token: string, maxAge = 60 * 86400) =>
  `nhl=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${maxAge}${isHttps(req) ? '; Secure' : ''}`;
const db = openDb(join(dataDir, 'ledger.db'));

// The Google connection can be set up later from the browser, so it starts empty.
let live: Sheet | null = null;
const google = { email: '', error: '', months: 0, newest: '' };
async function connect(): Promise<void> {
  live = null; google.email = ''; google.error = ''; google.months = 0; google.newest = '';
  if (!conf.sheetId) { google.error = 'Paste the link of your Google Sheet first.'; return; }
  if (!existsSync(keyFile)) { google.error = 'No Google key yet.'; return; }
  try {
    const s = makeSheet(makeGoogle({ keyFile, sheetId: conf.sheetId, sheetsBase: conf.sheetsBase, driveBase: conf.driveBase, tokenUrl: conf.tokenUrl }));
    google.email = s.email;
    const m = await s.months();
    if (!m.length) throw new Error('The sheet has no month tabs like "December 2026".');
    google.months = m.length; google.newest = m[0].title;
    live = s;
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    google.error = /403|refused|PERMISSION/i.test(msg) ? `The sheet isn't shared with ${google.email} yet. Share it as Editor, then check again.`
      : /404|not found/i.test(msg) ? 'Google can\'t find that sheet. Check the sheet link.'
      : /sign-in|invalid_grant|private key/i.test(msg) ? 'Google didn\'t accept this key. Make a new JSON key and upload it again.'
      : /Sheets API has not been used|disabled|SERVICE_DISABLED/i.test(msg) ? 'Turn on the Google Sheets API for your project (step 2), wait a minute, then check again.'
      : msg.slice(0, 240);
  }
}
/** Every route uses this; it explains the problem instead of crashing when Google isn't connected. */
const sheet = new Proxy({} as Sheet, {
  get(_t, k) {
    if (!live) throw new HttpError(503, 'Google isn\'t connected yet. An admin can finish it in Admin → Google.');
    return (live as any)[k];
  },
});
const DIST = join(ROOT, 'client', 'dist');
const PORT = Number(process.env.PORT ?? conf.port ?? 8080);

// ---------------------------------------------------------------- helpers
class HttpError extends Error { status: number; constructor(status: number, msg: string) { super(msg); this.status = status; } }
const fail = (status: number, msg: string): never => { throw new HttpError(status, msg); };

function send(res: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(JSON.stringify(body));
}
async function readBody(req: IncomingMessage): Promise<any> {
  let size = 0; const chunks: Buffer[] = [];
  for await (const c of req) { size += (c as Buffer).length; if (size > 4_000_000) fail(413, 'Too much data. Photos must be under 3 MB.'); chunks.push(c as Buffer); }
  if (!chunks.length) return {};
  try { return JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return fail(400, 'Bad JSON'); }
}
const cookie = (req: IncomingMessage, name: string) =>
  (req.headers.cookie ?? '').split(';').map(s => s.trim().split('=')).find(([k]) => k === name)?.[1];
const s = (v: unknown, max = 120) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const isoDate = (v: unknown) => { const d = s(v, 10); if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) fail(400, 'Pick a valid date'); return d; };

/** Accepts sums like 130+1500-60; rejects anything else. */
function amountExpr(v: unknown): string {
  const e = s(v, 200).replace(/[\s,৳]/g, '');
  amountValue(e);
  return e;
}
const taka = (expr: string) => '৳' + amountValue(expr).toLocaleString('en-IN', { maximumFractionDigits: 2 });
function amountValue(e: string): number {
  if (!e || !/^[-+*/().\d]+$/.test(e)) fail(400, 'Amount should be a number or a sum like 130+1500');
  let i = 0;
  const num = (): number => { if (e[i] === '(') { i++; const x = add(); if (e[i++] !== ')') throw 0; return x; } if (e[i] === '-') { i++; return -num(); } const m = /^\d+(\.\d+)?/.exec(e.slice(i)); if (!m) throw 0; i += m[0].length; return +m[0]; };
  const mul = (): number => { let x = num(); while (e[i] === '*' || e[i] === '/') { const o = e[i++]; const y = num(); x = o === '*' ? x * y : x / y; } return x; };
  const add = (): number => { let x = mul(); while (e[i] === '+' || e[i] === '-') { const o = e[i++]; const y = mul(); x = o === '+' ? x + y : x - y; } return x; };
  try { const x = add(); if (i !== e.length || !Number.isFinite(x)) throw 0; return x; } catch { return fail(400, 'Amount should be a number or a sum like 130+1500'); }
}

const fails = new Map<string, { n: number; until: number }>();
// Addresses phones can use: home-network IPs only. VPN and virtual adapters (Radmin, ZeroTier,
// Tailscale, Hamachi, WSL, VirtualBox...) are skipped because a phone on Wi-Fi can't reach them.
const VIRTUAL = /vpn|radmin|zerotier|tailscale|hamachi|wireguard|vethernet|virtualbox|vmware|wsl|docker|loopback|bluetooth/i;
const homeIp = (ip: string) => /^192\.168\./.test(ip) || /^10\./.test(ip) || /^172\.(1[6-9]|2\d|3[01])\./.test(ip);
function lanAddresses() {
  const all = Object.entries(networkInterfaces()).flatMap(([name, list]) =>
    (list ?? []).filter(a => a.family === 'IPv4' && !a.internal).map(a => ({ name, ip: a.address })));
  const good = all.filter(a => !VIRTUAL.test(a.name) && homeIp(a.ip));
  return (good.length ? good : all).map(a => `http://${a.ip}:${PORT}`);
}
const strip = <T extends { pos?: unknown }>(m: T) => { const { pos: _p, ...rest } = m; return rest; };

async function openMonth() { return (await sheet.months())[0]?.title ?? ''; }

// ---------------------------------------------------------------- routes
type Ctx = { req: IncomingMessage; res: ServerResponse; url: URL; user: User | null; body: any };
type Handler = (c: Ctx) => Promise<unknown>;
const routes: { method: string; path: RegExp; auth: 'none' | 'user' | 'admin'; fn: Handler }[] = [];
const route = (method: string, path: string, auth: 'none' | 'user' | 'admin', fn: Handler) =>
  routes.push({ method, path: new RegExp('^' + path.replace(/:(\w+)/g, '(?<$1>[^/]+)') + '$'), auth, fn });

const who = (u: User | null) => (u ? u.display : 'someone');
const pub = (u: User | null) => u && { id: u.id, username: u.username, display: u.display, member: u.member, role: u.role, mustChange: !!u.mustChange };

const googleStatus = () => ({ connected: !!live, email: google.email, error: google.error, months: google.months, newest: google.newest, sheetId: conf.sheetId, hasKey: existsSync(keyFile) });
route('GET', '/api/status', 'none', async ({ user }) => {
  const g = googleStatus();
  // Only whoever may set up Google sees the sheet's ID and the robot's email. Deploy reads the rest without a login.
  const google = canSetupGoogle(user) ? g : { connected: g.connected, months: g.months, newest: g.newest };
  return { setup: db.userCount() === 0, me: pub(user), google };
});

// Google setup from the browser: allowed before anyone has a login, and later only for admins.
const canSetupGoogle = (u: User | null) => db.userCount() === 0 || u?.role === 'admin';
route('POST', '/api/google/key', 'none', async ({ body, user }) => {
  if (!canSetupGoogle(user)) fail(403, 'Only admins can change the Google key');
  let k: any; try { k = JSON.parse(String(body.json ?? '')); } catch { fail(400, 'That file isn\'t a Google JSON key.'); }
  if (k.type !== 'service_account' || !k.client_email || !String(k.private_key ?? '').includes('PRIVATE KEY')) fail(400, 'That isn\'t a service-account key. Download a JSON key from the service account (step 2).');
  writeFileSync(keyFile, JSON.stringify(k, null, 2));
  db.log(user?.display ?? 'setup', 'uploaded the Google key', k.client_email);
  await connect();
  return googleStatus();
});
route('POST', '/api/google/sheet', 'none', async ({ body, user }) => {
  if (!canSetupGoogle(user)) fail(403, 'Only admins can change the sheet');
  const raw = s(body.url, 400); const id = (/\/d\/([a-zA-Z0-9_-]{20,})/.exec(raw)?.[1]) ?? (/^[a-zA-Z0-9_-]{20,}$/.test(raw) ? raw : '');
  if (!id) fail(400, 'Paste the full link of the Google Sheet.');
  conf.sheetId = id; saveConf();
  await connect();
  return googleStatus();
});
route('POST', '/api/google/check', 'none', async ({ user }) => {
  if (!canSetupGoogle(user)) fail(403, 'Only admins can do that');
  await connect();
  return googleStatus();
});

route('POST', '/api/setup', 'none', async ({ body, req, res }) => {
  if (db.userCount() > 0) fail(403, 'Already set up');
  const pw = s(body.password, 200); if (pw.length < 6) fail(400, 'Password needs at least 6 characters');
  const id = db.createUser({ username: s(body.username, 40) || fail(400, 'Pick a username'), display: s(body.display, 40) || s(body.username, 40), member: s(body.member, 40), role: 'admin', password: pw });
  db.log(s(body.display, 40), 'created the first admin account');
  const token = db.newSession(id);
  res.setHeader('set-cookie', sessionCookie(req, token));
  return { ok: true };
});

route('POST', '/api/login', 'none', async ({ body, req, res }) => {
  const ip = clientIp(req);
  const f = fails.get(ip);
  if (f && f.n >= 8 && f.until > Date.now()) fail(429, 'Too many tries. Wait 10 minutes.');
  const u = db.login(s(body.username, 40), s(body.password, 200));
  if (!u) { fails.set(ip, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 600_000 }); fail(401, 'Wrong username or password'); }
  fails.delete(ip);
  const token = db.newSession(u!.id);
  res.setHeader('set-cookie', sessionCookie(req, token));
  return { me: pub(u) };
});
route('POST', '/api/logout', 'user', async ({ req, res }) => {
  const t = cookie(req, 'nhl'); if (t) db.endSession(t);
  res.setHeader('set-cookie', sessionCookie(req, '', 0));
  return { ok: true };
});
route('POST', '/api/password', 'user', async ({ body, user, req, res }) => {
  const next = s(body.next, 200); if (next.length < 6) fail(400, 'New password needs at least 6 characters');
  if (!db.login(user!.username, s(body.current, 200))) fail(400, 'Current password is wrong');
  db.setPassword(user!.id, next, false);
  const token = db.newSession(user!.id);
  res.setHeader('set-cookie', sessionCookie(req, token));
  return { ok: true };
});

route('GET', '/api/sync', 'user', async () => ({ version: sync.version, at: sync.at, mode: sync.mode }));
route('GET', '/api/boot', 'user', async ({ user }) => {
  const [months, settings, dashboard] = await Promise.all([sheet.months(), sheet.settings(), sheet.dashboard()]);
  return { me: pub(user), months, open: months[0]?.title ?? '', settings, dashboard, lan: user!.role === 'admin' ? (conf.publicUrl ? [conf.publicUrl.replace(/\/+$/, '')] : lanAddresses()) : [], online: !!conf.publicUrl, pending: db.pending(user!.role === 'admin' ? undefined : user!.id), avatars: avatarVersions() };
});
route('GET', '/api/month', 'user', async ({ url }) => {
  const title = s(url.searchParams.get('title'));
  if (!(await sheet.months()).some(m => m.title === title)) fail(404, 'No such month');
  return strip(await sheet.month(title));
});
route('GET', '/api/payments', 'user', async ({ url }) => {
  const key = s(url.searchParams.get('month'), 7);
  return (await sheet.payments()).filter(p => !key || p.month === key);
});
route('GET', '/api/items', 'user', async ({ url }) => {
  const key = s(url.searchParams.get('month'), 7);
  return (await sheet.items()).filter(p => !key || p.month === key);
});

/** Members may only change the newest (open) month. Meals are the exception: their closing times already protect the past,
 *  and on the 31st today's dinner must stay open even if next month's tab exists. */
const lockedMonths = () => db.kvGet<string[]>('locked', []);
async function guardMonth(user: User, title: string, meals = false) {
  if (!(await sheet.months()).some(m => m.title === title)) fail(404, 'No such month');
  if (lockedMonths().includes(title)) fail(423, `${title} is closed. Send a fix request if something is wrong.`);
  if (!meals && user.role !== 'admin' && title !== await openMonth()) fail(403, 'Only admins can change a past month');
}

route('PUT', '/api/meals', 'user', async ({ body, user }) => {
  const title = s(body.title); const date = isoDate(body.date);
  await guardMonth(user!, title, true);
  if (!body.slots) fail(400, 'Mesh was updated. Refresh this page, then try again.');
  const next: Record<string, Partial<Record<Slot, number>>> = {};
  for (const [k, v] of Object.entries(body.slots as Record<string, Record<string, unknown>>)) {
    next[k] = {};
    for (const slot of SLOTS) if (v?.[slot] !== undefined) {
      const n = Number(v[slot]); if (!Number.isFinite(n) || n < 0 || n > 10) fail(400, 'Meal count must be 0–10');
      next[k][slot] = n;
    }
  }
  return { ok: true, waiting: await serial(() => changeMeals(user!, title, date, next)) };
});
route('POST', '/api/meals/decide', 'admin', async ({ body, user }) => {
  // The page sends the numbers the admin was looking at, so a change made a second ago is never approved unseen.
  const picks = new Set((Array.isArray(body.items) ? body.items : []).map((x: any) => [x.title, x.date, x.member, x.slot, x.want].join('|')));
  const done = await decideMeals((r, slot) => picks.has([r.title, r.date, r.member, slot, r[`w${slot}`]].join('|')), body.accept === true, user!);
  return { done, skipped: picks.size - done };
});
route('POST', '/api/bazar', 'user', async ({ body, user }) => {
  const title = s(body.title); const date = isoDate(body.date); const expr = amountExpr(body.expr);
  await guardMonth(user!, title);
  if (monthKey(title) !== date.slice(0, 7)) fail(400, 'That day is not in this month');
  const shoppers: string[] = Array.isArray(body.shoppers) ? body.shoppers.map((x: unknown) => s(x, 40)).filter(Boolean).slice(0, 8) : [];
  const desc = s(body.desc, 200);
  if (user!.role !== 'admin') {
    const id = db.addTrip({ userId: user!.id, member: user!.member || user!.display, title, date, expr, shoppers, desc });
    db.log(who(user), 'sent bazar for approval', `${date} ৳${expr} ${shoppers.join(', ')}`);
    notify(admins(), 'Bazar waiting for approval', `${who(user)}: ${taka(expr)} on ${dayText(date)}${desc ? `, ${desc}` : ''}`, 'approve');
    return { ok: true, waiting: true, id };
  }
  await serial(() => sheet.addBazar(title, date, expr, shoppers, desc));
  await rotaDone(shoppers);
  db.log(who(user), 'added bazar', `${date} ৳${expr} ${shoppers.join(', ')}`);
  return { ok: true };
});
route('POST', '/api/bazar/:id', 'admin', async ({ body, user, url }) => {
  const id = Number(url.pathname.split('/').pop()), accept = body.accept === true, reply = s(body.reply, 200);
  const t = await serial(async () => {
    const x = db.trip(id) ?? fail(404, 'No such bazar trip');
    if (x!.status !== 'pending') fail(400, 'Already decided');
    if (accept) { await guardMonth(user!, x!.title); await sheet.addBazar(x!.title, x!.date, x!.expr, x!.shoppers, x!.desc); }
    db.decideTrip(id, accept ? 'approved' : 'rejected', reply, user!.display);
    return x!;
  });
  if (accept) await rotaDone(t.shoppers);
  db.log(who(user), accept ? 'approved bazar' : 'rejected bazar', `${t.date} ৳${t.expr} ${t.member}`);
  notify([t.userId], accept ? 'Bazar approved' : 'Bazar not approved', `${taka(t.expr)} on ${dayText(t.date)}${reply ? `: ${reply}` : accept ? '. It is in the sheet now.' : ''}`, 'bazar', user!.id);
  return { ok: true };
});
route('DELETE', '/api/bazar/:id', 'user', async ({ user, url }) => serial(async () => {
  const t = db.trip(Number(url.pathname.split('/').pop())) ?? fail(404, 'No such bazar trip');
  if (t!.userId !== user!.id) fail(403, 'Only the person who sent it can take it back');
  if (t!.status !== 'pending') fail(400, 'Already decided');
  db.decideTrip(t!.id, 'rejected', 'Taken back', user!.display);
  db.log(who(user), 'took back a bazar trip', `${t!.date} ৳${t!.expr}`); return { ok: true };
}));
route('PUT', '/api/bazar', 'admin', async ({ body, user }) => {
  const title = s(body.title); const date = isoDate(body.date);
  const expr = s(body.expr) ? amountExpr(body.expr) : '';
  const shoppers = Array.isArray(body.shoppers) ? body.shoppers.map((x: unknown) => s(x, 40)).filter(Boolean).slice(0, 8) : [];
  await serial(() => sheet.setBazarDay(title, date, expr, shoppers, s(body.desc, 200)));
  db.log(who(user), 'edited bazar day', `${date} → ${expr || 'empty'}`);
  return { ok: true };
});

function payBody(body: any, user: User) {
  const p = { date: isoDate(body.date), member: s(body.member, 40), expr: amountExpr(body.expr), type: s(body.type, 30) || 'Bazar', method: s(body.method, 30), note: s(body.note, 200) };
  if (user.role !== 'admin' && p.member !== user.member) fail(403, 'You can only add your own payments');
  return p;
}
route('POST', '/api/payments', 'user', async ({ body, user }) => {
  const p = payBody(body, user!);
  const open = await openMonth();
  if (user!.role !== 'admin' && monthKey(open) !== p.date.slice(0, 7)) fail(403, 'Members can only add payments for the open month');
  const lockedKeys = lockedMonths().map(monthKey);
  if (lockedKeys.includes(p.date.slice(0, 7))) fail(423, 'That month is closed. Send a fix request if something is wrong.');
  const row = await sheet.addPayment(p);
  db.log(who(user), 'added payment', `row ${row}: ${p.member} ৳${p.expr} ${p.type}`);
  return { ok: true, row };
});
route('PUT', '/api/payments/:row', 'admin', async ({ body, user, url }) => {
  const row = Number(url.pathname.split('/').pop()); if (!(row >= 6 && row <= 600)) fail(400, 'Bad row');
  const p = payBody(body, user!);
  await sheet.editPayment(row, p);
  db.log(who(user), 'edited payment', `row ${row}: ${p.member} ৳${p.expr}`);
  return { ok: true };
});
route('DELETE', '/api/payments/:row', 'admin', async ({ user, url }) => {
  const row = Number(url.pathname.split('/').pop()); if (!(row >= 6 && row <= 600)) fail(400, 'Bad row');
  const old = (await sheet.payments()).find(p => p.row === row);
  await sheet.deletePayment(row);
  db.log(who(user), 'deleted payment', old ? `row ${row}: ${old.member} ৳${old.amount} ${old.date}` : `row ${row}`);
  return { ok: true };
});
route('POST', '/api/items', 'user', async ({ body, user }) => {
  const i = { date: isoDate(body.date), item: s(body.item, 60) || fail(400, 'Write the item name'), category: s(body.category, 40), qty: s(body.qty, 12), unit: s(body.unit, 12), price: amountExpr(body.price), by: s(body.by, 40), note: s(body.note, 120) };
  const open = await openMonth();
  if (user!.role !== 'admin' && monthKey(open) !== i.date.slice(0, 7)) fail(403, 'Members can only add items for the open month');
  await sheet.addItem(i);
  db.log(who(user), 'added item', `${i.date} ${i.item} ৳${i.price}`);
  return { ok: true };
});
route('DELETE', '/api/items/:row', 'admin', async ({ user, url }) => {
  const row = Number(url.pathname.split('/').pop()); if (!(row >= 6 && row <= 1500)) fail(400, 'Bad row');
  await sheet.deleteItem(row);
  db.log(who(user), 'deleted item', `row ${row}`);
  return { ok: true };
});
route('PUT', '/api/due', 'admin', async ({ body, user }) => {
  const expr = s(body.expr) ? amountExpr(body.expr) : '';
  await sheet.setDue(s(body.title), s(body.member, 40), expr);
  db.log(who(user), 'set due', `${s(body.title)} ${s(body.member)} → ${expr || 'empty'}`);
  return { ok: true };
});
route('PUT', '/api/actual', 'admin', async ({ body, user }) => {
  const expr = s(body.expr) ? amountExpr(body.expr) : '';
  await sheet.setActual(s(body.title), s(body.label, 40), expr);
  db.log(who(user), 'set bill paid out', `${s(body.title)} ${s(body.label)} → ${expr || 'empty'}`);
  return { ok: true };
});
route('POST', '/api/months', 'admin', async ({ body, user }) => {
  const key = s(body.key, 7); if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(key)) fail(400, 'Pick a month');
  const title = await sheet.newMonth(key);
  db.log(who(user), 'started month', title);
  return { title };
});
route('POST', '/api/months/member', 'admin', async ({ body, user }) => {
  const title = s(body.title, 40); const name = s(body.name, 40).replace(/\s+/g, ' ');
  if (!name) fail(400, 'Type their name as it should appear in the sheet');
  if (lockedMonths().includes(title)) fail(423, `${title} is closed. Reopen it first.`);
  if (!(await sheet.months()).some(m => m.title === title)) fail(404, 'No such month');
  let r: Awaited<ReturnType<typeof sheet.addToMonth>>;
  try { r = await sheet.addToMonth(title, name, body.kind === 'full'); } catch (e) { fail(400, e instanceof Error ? e.message : String(e)); }
  db.log(who(user), 'added a member to the month', `${title}: ${name} (${body.kind === 'full' ? 'rent + meals + bills' : 'meals + khala'})`);
  return { ok: true, ...r! };
});
route('PUT', '/api/settings/general', 'admin', async ({ body, user }) => {
  const b = Number(body.bkash); if (!(b >= 0 && b < 0.2)) fail(400, 'bKash charge looks wrong');
  await sheet.saveGeneral(s(body.manager, 40), s(body.managerFull, 60), b);
  db.log(who(user), 'changed settings'); return { ok: true };
});
route('PUT', '/api/settings/closes', 'admin', async ({ body, user }) => {
  const l = Number(body.l), d = Number(body.d);
  if (!Number.isInteger(l) || l < -360 || l > 600) fail(400, 'Lunch can close between 6 pm the day before and 10 am');
  if (!Number.isInteger(d) || d < 720 || d > 1260) fail(400, 'Dinner can close between 12 pm and 9 pm');
  db.kvSet('closes', { l, d }); db.log(who(user), 'changed meal closing times'); return { ok: true };
});
route('PUT', '/api/settings/rate', 'admin', async ({ body, user }) => {
  const from = s(body.from, 7); if (!/^\d{4}-\d{2}$/.test(from)) fail(400, 'Pick a month');
  const n = (k: string) => { const x = Number(body[k]); if (!Number.isFinite(x) || x < 0) fail(400, `Check ${k}`); return x; };
  await sheet.saveRate({ from, rent: n('rent'), utility: n('utility'), electricity: n('electricity'), net: n('net'), khala: n('khala'), full: n('full'), mealOnly: n('mealOnly'), note: s(body.note, 80) });
  db.log(who(user), 'saved rates', from); return { ok: true };
});
route('PUT', '/api/settings/members', 'admin', async ({ body, user }) => {
  const list = (Array.isArray(body.members) ? body.members : []).slice(0, 8).map((m: any) => ({ name: s(m.name, 40), pays: s(m.pays, 40) }));
  await sheet.saveMembers(list);
  db.log(who(user), 'changed members', list.map((m: { name: string }) => m.name).filter(Boolean).join(', ')); return { ok: true };
});

// ---------------------------------------------------------------- extras
// rota for bazar duty, guest meals, bazar slip photos, "I paid" claims, month lock, change history
const photoDir = join(dataDir, 'photos');
async function rotaDone(shoppers: string[]) {
  if (!shoppers.length) return;
  const q = await rota(); db.kvSet('rota', [...q.filter(n => !shoppers.includes(n)), ...q.filter(n => shoppers.includes(n))]);
}
async function rota(): Promise<string[]> {
  const ms = await sheet.months(); const members = ms[0] ? (await sheet.month(ms[0].title)).members : [];
  let q = db.kvGet<string[]>('rota', []).filter(n => members.includes(n));
  if (!q.length && ms[0]) {
    const m = await sheet.month(ms[0].title);
    const last = (n: string) => [...m.days].reverse().find(d => d.shoppers.includes(n))?.date ?? '';
    q = [...members].sort((a, b) => (last(a) < last(b) ? -1 : 1));
  }
  for (const n of members) if (!q.includes(n)) q.push(n);
  return q;
}
route('GET', '/api/extras', 'user', async ({ url, user }) => {
  const title = s(url.searchParams.get('title'), 40);
  const isA = user!.role === 'admin';
  return {
    locked: lockedMonths(), rota: await rota(), guests: db.guests(title),
    photos: db.photos(title).map(p => ({ id: p.id, date: p.date, by: p.by, at: p.at })),
    claims: db.claims(isA ? undefined : user!.id), pendingClaims: isA ? db.pendingClaims() : 0,
    closes: closes(), splits: await splits(title), waitingMeals: isA ? db.waitingMeals() : [],
    waitingTrips: db.waitingTrips().map(t => ({ ...t, photos: db.tripPhotos(t.id) })), unread: db.unread(user!.id),
  };
});
route('POST', '/api/lock', 'admin', async ({ body, user }) => {
  const title = s(body.title, 40); if (!(await sheet.months()).some(m => m.title === title)) fail(404, 'No such month');
  const waiting = db.waitingTrips().filter(t => t.title === title).length + db.waitingMeals().filter(r => r.title === title).length;
  if (body.lock && waiting) fail(409, `Approve or reject the ${waiting} waiting ${waiting === 1 ? 'entry' : 'entries'} in ${title} first`);
  const cur = lockedMonths().filter(t => t !== title);
  db.kvSet('locked', body.lock ? [...cur, title] : cur);
  db.log(who(user), body.lock ? 'closed month' : 'reopened month', title); return { ok: true };
});
route('POST', '/api/rota/swap', 'user', async ({ body, user }) => {
  const a = s(body.a, 40), b = s(body.b, 40); const q = await rota();
  const i = q.indexOf(a), j = q.indexOf(b); if (i < 0 || j < 0 || i === j) fail(400, 'Pick two different people');
  if (user!.role !== 'admin' && user!.member !== a && user!.member !== b) fail(403, 'You can only swap your own turn');
  [q[i], q[j]] = [q[j], q[i]]; db.kvSet('rota', q);
  db.log(who(user), 'swapped bazar turn', `${a} ↔ ${b}`); return { ok: true };
});
route('POST', '/api/guests', 'user', async ({ body, user }) => {
  const title = s(body.title, 40); const date = isoDate(body.date); await guardMonth(user!, title, true);
  const host = s(body.host, 40) || user!.member; if (user!.role !== 'admin' && host !== user!.member) fail(403, 'You can only add your own guests');
  const count = Number(body.count); if (!Number.isInteger(count) || count < 1 || count > 10) fail(400, 'Guests: 1 to 10 meals');
  const slot: Slot = body.slot === 'l' ? 'l' : body.slot === 'd' ? 'd' : fail(400, 'Pick lunch or dinner');
  const waiting = await serial(async () => {
    const cur = await mealNow(title, date, host, user!.role === 'admin');
    const w = await changeMeals(user!, title, date, { [cur.member]: { [slot]: (cur[`w${slot}`] ?? cur[slot]) + count } });
    db.addGuest({ title, date, host: cur.member, count, note: s(body.note, 80), by: user!.display, slot, status: w ? 'pending' : 'ok' });
    return w;
  });
  db.log(who(user), 'added guest meals', `${date} ${host}+${count} ${slotName(slot).toLowerCase()}`); return { ok: true, waiting };
});
route('DELETE', '/api/guests/:id', 'user', async ({ user, url }) => {
  const g = db.guest(Number(url.pathname.split('/').pop())) ?? fail(404, 'No such guest');
  if (user!.role !== 'admin' && g!.host !== user!.member) fail(403, 'Only the host or an admin can remove this');
  await guardMonth(user!, g!.title, true);
  await serial(async () => {
    const now = db.guest(g!.id) ?? fail(404, 'No such guest');
    if (now!.status === 'removing') fail(400, 'Already waiting for approval');
    const cur = await mealNow(g!.title, g!.date, g!.host, user!.role === 'admin');
    const slot: Slot = g!.slot || (cur.d >= g!.count ? 'd' : 'l'); // guests from before lunch/dinner have no slot
    // Leave the list first: undoing a waiting guest puts the count back, which settles the guests still on it.
    if (now!.status === 'pending') db.delGuest(g!.id);
    const w = await changeMeals(user!, g!.title, g!.date, { [cur.member]: { [slot]: Math.max(0, (cur[`w${slot}`] ?? cur[slot]) - g!.count) } });
    if (now!.status === 'ok') { if (w && g!.slot) db.guestLeaving(g!.id); else db.delGuest(g!.id); }
  });
  db.log(who(user), 'removed guest meals', `${g!.date} ${g!.host}−${g!.count}`); return { ok: true };
});
route('POST', '/api/photos', 'user', async ({ body, user }) => {
  const title = s(body.title, 40); const date = isoDate(body.date); await guardMonth(user!, title);
  const trip = body.trip ? db.trip(Number(body.trip)) : undefined;
  if (body.trip && (!trip || trip.userId !== user!.id || trip.title !== title || trip.date !== date)) fail(400, 'That bazar trip is not yours');
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data ?? '')); if (!m) fail(400, 'That is not a photo');
  const buf = Buffer.from(m![2], 'base64'); if (buf.length > 3_000_000) fail(413, 'Photo is too big');
  mkdirSync(photoDir, { recursive: true });
  const file = `${date}-${Date.now()}.${m![1] === 'jpeg' ? 'jpg' : m![1]}`;
  writeFileSync(join(photoDir, file), buf);
  db.addPhoto({ title, date, file, by: user!.display, userId: user!.id, trip: trip?.id ?? null });
  db.log(who(user), 'added bazar slip photo', `${date}`); return { ok: true };
});
route('GET', '/api/photos/:id', 'user', async ({ url, res }) => {
  const p = db.photo(Number(url.pathname.split('/').pop())) ?? fail(404, 'No such photo');
  const f = join(photoDir, p!.file); if (!existsSync(f)) fail(404, 'Photo file is missing');
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'image/jpeg', 'cache-control': 'private, max-age=86400' });
  createReadStream(f).pipe(res);
});
route('DELETE', '/api/photos/:id', 'user', async ({ url, user }) => {
  const p = db.photo(Number(url.pathname.split('/').pop())) ?? fail(404, 'No such photo');
  if (user!.role !== 'admin' && p!.userId !== user!.id) fail(403, 'Only the person who added it or an admin can remove it');
  try { unlinkSync(join(photoDir, p!.file)); } catch { /* already gone */ }
  db.delPhoto(p!.id); return { ok: true };
});
// profile photos: one per member name, stored on this PC (not in the Google Sheet)
const avatarDir = join(dataDir, 'avatars');
type AvatarMap = Record<string, { file: string; v: number }>;
const avatarKey = (n: string) => n.trim().toLowerCase();
const avatarMap = () => db.kvGet<AvatarMap>('avatars', {});
const avatarVersions = () => Object.fromEntries(Object.entries(avatarMap()).map(([k, a]) => [k, a.v]));
function avatarFor(user: User, body: any) {
  const name = user.role === 'admin' && body?.member ? s(body.member, 40) : (user.member || user.display);
  if (!name) fail(400, 'Your login has no name yet');
  return name;
}
route('POST', '/api/avatar', 'user', async ({ body, user }) => {
  const name = avatarFor(user!, body);
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(body.data ?? '')); if (!m) fail(400, 'That is not a photo');
  const buf = Buffer.from(m![2], 'base64'); if (buf.length > 1_500_000) fail(413, 'Photo is too big');
  mkdirSync(avatarDir, { recursive: true });
  const map = avatarMap(); const k = avatarKey(name);
  if (map[k]) { try { unlinkSync(join(avatarDir, map[k].file)); } catch { /* already gone */ } }
  const file = `${k.replace(/[^a-z0-9]+/g, '-') || 'member'}-${Date.now()}.${m![1] === 'jpeg' ? 'jpg' : m![1]}`;
  writeFileSync(join(avatarDir, file), buf);
  map[k] = { file, v: Date.now() }; db.kvSet('avatars', map);
  db.log(who(user), 'changed profile photo', name); broadcast('app', user!.display);
  return { ok: true, avatars: avatarVersions() };
});
route('DELETE', '/api/avatar', 'user', async ({ url, user }) => {
  const name = avatarFor(user!, { member: url.searchParams.get('member') });
  const map = avatarMap(); const k = avatarKey(name);
  if (map[k]) { try { unlinkSync(join(avatarDir, map[k].file)); } catch { /* already gone */ } delete map[k]; db.kvSet('avatars', map); }
  db.log(who(user), 'removed profile photo', name); broadcast('app', user!.display);
  return { ok: true, avatars: avatarVersions() };
});
route('GET', '/api/avatar/:name', 'user', async ({ url, res }) => {
  const a = avatarMap()[avatarKey(decodeURIComponent(url.pathname.split('/').pop() ?? ''))] ?? fail(404, 'No photo');
  const f = join(avatarDir, a!.file); if (!existsSync(f)) fail(404, 'Photo file is missing');
  res.writeHead(200, { 'content-type': TYPES[extname(f)] ?? 'image/jpeg', 'cache-control': 'private, max-age=31536000, immutable' });
  createReadStream(f).pipe(res);
});
// QR login: a logged-in PC shows a one-time code; the phone scans it and is logged in.
const qrCodes = new Map<string, { userId: number; by: string; exp: number; used: boolean }>();
const QR_LIFE = 120_000;
route('POST', '/api/qr', 'user', async ({ body, user, req }) => {
  let target = user!;
  if (body.userId && Number(body.userId) !== user!.id) {
    if (user!.role !== 'admin') fail(403, 'Only admins can make a code for someone else');
    target = db.user(Number(body.userId)) ?? fail(404, 'No such login');
  }
  for (const [k, q] of qrCodes) if (q.exp < Date.now() - 600_000) qrCodes.delete(k);
  const t = randomBytes(18).toString('base64url');
  qrCodes.set(t, { userId: target.id, by: user!.display, exp: Date.now() + QR_LIFE, used: false });
  return { token: t, url: `${baseUrl(req)}/#qr=${t}`, seconds: QR_LIFE / 1000, who: target.display };
});
route('GET', '/api/qr/:t', 'user', async ({ url }) => {
  const q = qrCodes.get(url.pathname.split('/').pop() ?? '');
  return { used: !!q?.used, expired: !q || (!q.used && q.exp < Date.now()) };
});
route('POST', '/api/qr-claim', 'none', async ({ body, req, res }) => {
  const q = qrCodes.get(s(body.t, 64));
  if (!q || q.used || q.exp < Date.now()) fail(410, 'This QR code has expired. Make a new one on the PC.');
  const u = db.user(q!.userId) ?? fail(404, 'That login no longer exists');
  q!.used = true;
  const token = db.newSession(u!.id);
  res.setHeader('set-cookie', sessionCookie(req, token));
  db.log(u!.display, 'logged in on a phone with a QR code', q!.by !== u!.display ? `code from ${q!.by}` : '');
  return { me: pub(u!) };
});
// Login cards: a permanent QR per login. Scanning it logs that person in on the phone.
// Admins see and print everyone's; each person can see their own. Reset makes a new code and kills the old card.
type Card = { token: string; at: string };
const cardsAll = () => db.kvGet<Record<string, Card>>('cards', {});
function baseUrl(req: IncomingMessage) {
  if (conf.publicUrl) return conf.publicUrl.replace(/\/+$/, '');
  if (trustProxy) return `${isHttps(req) ? 'https' : 'http'}://${fwd(req, 'x-forwarded-host') || req.headers.host}`;
  const host = String(req.headers.host ?? '');
  const local = !host || /^(localhost|127\.|\[::1\])/.test(host);
  return local ? (lanAddresses()[0] ?? `http://${host}`) : `http://${host}`;
}
function cardFor(userId: number, reset = false): Card {
  const all = cardsAll();
  if (!all[userId] || reset) { all[userId] = { token: randomBytes(24).toString('base64url'), at: new Date().toLocaleString('sv-SE').slice(0, 16) }; db.kvSet('cards', all); }
  return all[userId];
}
const cardOut = (u: User, req: IncomingMessage, reset = false) => {
  const c = cardFor(u.id, reset);
  return { id: u.id, display: u.display, username: u.username, member: u.member, role: u.role, url: `${baseUrl(req)}/#card=${c.token}`, made: c.at };
};
route('GET', '/api/cards', 'admin', async ({ req }) => db.users().map(u => cardOut(u, req)));
route('GET', '/api/cards/me', 'user', async ({ req, user }) => cardOut(user!, req));
route('POST', '/api/cards/:id/reset', 'user', async ({ req, user, url }) => {
  const id = url.pathname.split('/')[3] === 'me' ? user!.id : Number(url.pathname.split('/')[3]);
  if (id !== user!.id && user!.role !== 'admin') fail(403, 'Only admins can reset someone else\'s card');
  const u = db.user(id) ?? fail(404, 'No such login');
  db.log(who(user), 'reset a login card', u!.display);
  return cardOut(u!, req, true);
});
route('POST', '/api/card-claim', 'none', async ({ body, req, res }) => {
  const ip = clientIp(req);
  const f = fails.get(ip);
  if (f && f.n >= 8 && f.until > Date.now()) fail(429, 'Too many tries. Wait 10 minutes.');
  const t = s(body.t, 64);
  const hit = Object.entries(cardsAll()).find(([, c]) => t && c.token === t);
  const u = hit ? db.user(Number(hit[0])) : undefined;
  if (!u) { fails.set(ip, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 600_000 }); fail(410, 'This login card no longer works. Ask an admin for a new one.'); }
  const token = db.newSession(u!.id);
  res.setHeader('set-cookie', sessionCookie(req, token));
  db.log(u!.display, 'logged in with their login card');
  return { me: pub(u!) };
});
route('POST', '/api/claims', 'user', async ({ body, user }) => {
  const title = s(body.title, 40); await guardMonth(user!, title);
  if (!user!.member) fail(400, 'Your login is not linked to a name in the sheet yet');
  const expr = amountExpr(body.expr); const date = isoDate(body.date);
  const txid = s(body.txid, 40); const method = s(body.method, 20) || 'bKash';
  if (method !== 'Cash' && !txid) fail(400, `Write the ${method} transaction ID`);
  db.addClaim({ userId: user!.id, member: user!.member, title, date, expr, type: s(body.type, 30) || 'House Bill', method, txid, note: s(body.note, 120) });
  db.log(who(user), 'said they paid', `${user!.member} ৳${expr} ${method} ${txid}`); return { ok: true };
});
route('POST', '/api/claims/:id', 'admin', async ({ body, url, user }) => {
  const c = db.claim(Number(url.pathname.split('/').pop())) ?? fail(404, 'No such payment');
  if (c!.status !== 'pending') fail(400, 'Already decided');
  let row: number | null = null;
  if (body.accept === true) row = await sheet.addPayment({ date: c!.date, member: c!.member, expr: c!.expr, type: c!.type, method: c!.method, note: [c!.txid && `TrxID ${c!.txid}`, c!.note].filter(Boolean).join('. ') });
  db.decideClaim(c!.id, body.accept === true ? 'confirmed' : 'rejected', s(body.reply, 200), user!.display, row);
  db.log(who(user), body.accept === true ? 'confirmed payment' : 'rejected payment', `${c!.member} ৳${c!.expr} ${c!.method} ${c!.txid}`); return { ok: true };
});
route('GET', '/api/changes', 'user', async ({ url, user }) => {
  const name = user!.role === 'admin' && url.searchParams.get('member') ? s(url.searchParams.get('member'), 40) : user!.member;
  if (!name) return [];
  const esc = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const re = new RegExp(`(^|[\\s,:(])${esc}([=+−\\-\\s:,)]|$)`, 'i');
  return db.auditAll().filter(a => re.test(a.detail) || a.who === name).slice(0, 150);
});

// fix requests: members ask, admins accept or deny. Accepting a meal request writes it to the sheet.
const KINDS = ['meals', 'bazar', 'payment', 'bill', 'other'];
route('GET', '/api/requests', 'user', async ({ user }) => db.requests(user!.role === 'admin' ? undefined : user!.id));
route('POST', '/api/requests', 'user', async ({ body, user }) => {
  const kind = s(body.kind, 20); if (!KINDS.includes(kind)) fail(400, 'Pick what is wrong');
  const title = s(body.title, 40) || fail(400, 'Pick a month');
  const note = s(body.note, 500);
  const member = user!.role === 'admin' && body.member ? s(body.member, 40) : user!.member;
  if (!member) fail(400, 'Your login is not linked to a name in the sheet yet. Ask an admin to link it.');
  let date = '', value: number | null = null, was: number | null = null;
  if (kind === 'meals') {
    date = isoDate(body.date);
    value = Number(body.value); if (!Number.isInteger(value) || value < 0 || value > 20) fail(400, 'Meals should be a number from 0 to 20');
    was = Number.isFinite(Number(body.was)) ? Number(body.was) : null;
    if (was === value) fail(400, 'That is already what the sheet says');
  } else if (!note) fail(400, 'Write what is wrong so an admin can fix it');
  if (body.date && kind !== 'meals') date = isoDate(body.date);
  const id = db.addRequest({ userId: user!.id, member, title, kind, date, was, value, note });
  db.log(who(user), 'asked for a fix', `${kind} ${title}${date ? ' ' + date : ''}${value !== null ? ` → ${value}` : ''}`);
  return { ok: true, id };
});
route('POST', '/api/requests/:id', 'admin', async ({ body, user, url }) => {
  const id = Number(url.pathname.split('/').pop());
  const r = db.request(id) ?? fail(404, 'No such request');
  if (r!.status !== 'pending') fail(400, 'This request was already decided');
  const accept = body.accept === true; const reply = s(body.reply, 300);
  if (accept && r!.kind === 'meals' && r!.date && r!.value !== null) await serial(() => sheet.setMeals(r!.title, r!.date, { [r!.member]: r!.value! }));
  db.decide(id, accept ? 'accepted' : 'denied', reply, user!.display);
  db.log(who(user), accept ? 'accepted a fix' : 'denied a fix', `${r!.member}: ${r!.kind} ${r!.title}${r!.date ? ' ' + r!.date : ''}`);
  return { ok: true };
});

// ---------------------------------------------------------------- approvals
// Members' meals and bazar wait here until an admin approves; only then are they written to the sheet.
// Waiting meals approve themselves at closing time. Bazar never does: a wrong amount changes everyone's bill.
let queue: Promise<unknown> = Promise.resolve();
/** One at a time: each step reads the sheet, adds to it and writes it back. */
function serial<T>(fn: () => Promise<T>): Promise<T> { const p = queue.then(fn); queue = p.catch(() => {}); return p; }
const closes = () => db.kvGet<Closes>('closes', DEFAULT_CLOSES);
const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();
const dayText = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const plural = (n: number, w: string) => `${n} ${w}${n === 1 ? '' : 's'}`;

async function splits(title: string) {
  const months = await sheet.months(); if (!months.some(m => m.title === title)) return {};
  const m = await sheet.month(title), rows = new Map(db.meals(title).map(r => [`${r.date}|${r.member}`, r]));
  const out: Record<string, Record<string, Split>> = {};
  for (const d of m.days) for (const n of m.members) {
    const row = rows.get(`${d.date}|${n}`), total = d.meals[n] ?? 0;
    if (row || total) (out[d.date] ??= {})[n] = split(total, row);
  }
  return out;
}
async function mealNow(title: string, date: string, name: string, fresh: boolean) {
  const m = await sheet.month(title, fresh);
  const d = m.days.find(x => x.date === date) ?? fail(400, 'That day is not in this month');
  const member = m.members.find(n => same(n, name)) ?? fail(400, `${name || 'That login'} is not in ${title}`);
  return { member: member!, ...split(d!.meals[member!] ?? 0, db.meal(title, date, member!)) };
}
/** Admins write straight to the sheet; a member's change waits. Call inside serial(). Returns true if something now waits. */
async function changeMeals(user: User, title: string, date: string, next: Record<string, Partial<Record<Slot, number>>>) {
  // A member only asks, so the cached month will do; approving reads the sheet again.
  const admin = user.role === 'admin', m = await sheet.month(title, admin), c = closes();
  const day = m.days.find(x => x.date === date) ?? fail(400, 'That day is not in this month');
  const list = Object.entries(next).map(([name, want]) => {
    if (!admin && !same(name, user.member)) fail(403, 'You can only change your own meals');
    const member = m.members.find(n => same(n, name)) ?? fail(400, `${name || 'Your login'} is not in ${title}`);
    if (!admin) for (const slot of SLOTS) if (want[slot] !== undefined && Date.now() >= closeAt(date, slot, c)) fail(423, `${slotName(slot)} for ${dayText(date)} is closed. Ask the manager to change it.`);
    const row = db.meal(title, date, member!);
    return { member: member!, want, row, cur: split(day!.meals[member!] ?? 0, row) };
  });
  if (admin) await sheet.setMeals(title, date, Object.fromEntries(list.map(x => [x.member, (x.want.l ?? x.cur.l) + (x.want.d ?? x.cur.d)])));
  let waiting = false;
  for (const { member, want, row, cur } of list) {
    const r: MealRec = { ...EMPTY_ROW, ...row, title, date, member };
    if (admin || !cur.guess) { r.l = cur.l; r.d = cur.d; }
    for (const slot of SLOTS) {
      const n = want[slot]; if (n === undefined) continue;
      r[`m${slot}`] = 1;
      if (admin) { r[slot] = n; r[`w${slot}`] = null; db.settleGuests(title, date, member, slot, true); }
      else if (n === cur[slot]) { r[`w${slot}`] = null; db.settleGuests(title, date, member, slot, false); }
      else { r[`w${slot}`] = n; waiting = true; }
    }
    db.saveMeal(r);
  }
  db.log(user.display, admin ? 'meals' : waiting ? 'asked for meals' : 'marked meals',
    `${date} ${list.map(x => `${x.member}: ${SLOTS.filter(k => x.want[k] !== undefined).map(k => `${slotName(k).toLowerCase()} ${x.want[k]}`).join(' ')}`).join(', ')}`);
  if (waiting) nudgeAdmins();
  return waiting;
}
/** Approves or rejects the waiting meals that `pick` chooses. by = null: closing time did it. */
const decideMeals = (pick: (r: MealRec, slot: Slot) => boolean, accept: boolean, by: User | null) => serial(async () => {
  const todo = db.waitingMeals().map(r => ({ r, slots: SLOTS.filter(k => r[`w${k}`] !== null && pick(r, k)) })).filter(x => x.slots.length);
  if (!todo.length) return 0;
  const months = await sheet.months(), told = new Map<string, string[]>();
  let done = 0;
  for (const title of new Set(todo.map(x => x.r.title))) {
    // tab renamed or deleted in the sheet: nothing left to approve
    const m = months.some(x => x.title === title) ? await sheet.month(title, true) : null;
    const mine = todo.filter(x => x.r.title === title);
    for (const date of new Set(mine.map(x => x.r.date))) {
      const day = m?.days.find(d => d.date === date);
      const rows = mine.filter(x => x.r.date === date).map(({ r, slots }) => {
        const ok = accept && !!day && m!.members.includes(r.member);
        const cur = split(day?.meals[r.member] ?? 0, r), next: MealRec = { ...r };
        if (ok) { next.l = cur.l; next.d = cur.d; }
        for (const k of slots) { if (ok) next[k] = r[`w${k}`]; next[`w${k}`] = null; }
        return { r, slots, ok, next };
      });
      const counts = Object.fromEntries(rows.filter(x => x.ok).map(x => [x.r.member, x.next.l! + x.next.d!]));
      if (Object.keys(counts).length) await sheet.setMeals(title, date, counts); // throws: everything stays waiting
      for (const { r, slots, ok, next } of rows) {
        db.saveMeal(next); done += slots.length;
        for (const k of slots) db.settleGuests(title, date, r.member, k, ok);
        const text = slots.map(k => `${slotName(k).toLowerCase()} ${r[`w${k}`]}`).join(', ');
        db.log(by?.display ?? 'Mesh', ok ? (by ? 'approved meals' : 'auto-approved meals') : 'rejected meals', `${date} ${r.member}: ${text.replace(', ', ' ')}`);
        told.set(r.member, [...(told.get(r.member) ?? []), `${dayText(date)}: ${text}`]);
      }
    }
  }
  for (const [member, lines] of told)
    notify(usersOf(member), accept ? (by ? 'Meals approved' : 'Meals auto-approved') : 'Meals not approved', lines.join('. '), 'meals', by?.id);
  return done;
});

// ---------------------------------------------------------------- notifications
const admins = () => db.users().filter(u => u.role === 'admin').map(u => u.id);
const usersOf = (member: string) => db.users().filter(u => u.member && same(u.member, member)).map(u => u.id);
function vapid() { let v = db.kvGet<Vapid | null>('vapid', null); if (!v) { v = newVapid(); db.kvSet('vapid', v); } return v; }
/** Puts a note in each person's bell list and wakes their devices. `except` is whoever did it. */
function notify(users: number[], title: string, body: string, link: string, except?: number) {
  const subject = conf.publicUrl?.startsWith('https://') ? conf.publicUrl : 'mailto:admin@example.com';
  for (const id of new Set(users)) {
    if (id === except) continue;
    db.addNote(id, title, body, link);
    for (const e of db.devices(id)) wake(e, vapid(), subject).then(r => { if (r === 'gone') db.unsubscribe(e); });
  }
}
// Tapping + five times is one notification: wait a minute, then say what is waiting.
let nudge: NodeJS.Timeout | undefined;
function nudgeAdmins() {
  if (nudge) return;
  nudge = setTimeout(() => {
    nudge = undefined;
    const rows = db.waitingMeals(); if (!rows.length) return;
    notify(admins(), 'Meals waiting for approval', `From ${[...new Set(rows.map(r => r.member))].join(', ')}`, 'approve');
    broadcast('note');
  }, 60_000);
}
route('GET', '/api/notes', 'user', async ({ user }) => db.notes(user!.id));
route('POST', '/api/notes/read', 'user', async ({ user }) => { db.readNotes(user!.id); return { ok: true }; });
route('GET', '/api/push/key', 'user', async () => ({ key: vapid().pub }));
route('POST', '/api/push', 'user', async ({ body, user }) => {
  const e = s(body.endpoint, 1000); if (!isPushService(e)) fail(400, 'This browser\'s notification service is not supported');
  db.subscribe(e, user!.id); return { ok: true };
});
route('POST', '/api/push/off', 'user', async ({ body, user }) => { const e = s(body.endpoint, 1000); if (db.devices(user!.id).includes(e)) db.unsubscribe(e); return { ok: true }; });
route('POST', '/api/push/pull', 'user', async ({ body, user }) => db.pull(s(body.endpoint, 1000), user!.id));
route('POST', '/api/push/test', 'user', async ({ user }) => { notify([user!.id], 'Notifications work', 'Mesh will tell you here when something needs you.', 'today'); return { ok: true }; });

const sent = (k: string) => db.kvGet<string[]>('sent', []).includes(k);
const markSent = (k: string) => db.kvSet('sent', [...db.kvGet<string[]>('sent', []), k].slice(-60));
/** Every half minute: approve what closed, remind an hour before closing, and give the final count for khala. */
let ticking = false;
async function tick() {
  if (!live || ticking) return;
  ticking = true;
  try {
    const now = Date.now(), c = closes(), today = dhaka(now);
    let news = await decideMeals((r, k) => now >= closeAt(r.date, k, c), true, null) > 0;
    const say = (key: string, users: number[], title: string, body: string, link: string) => { if (users.length) { notify(users, title, body, link); news = true; } markSent(key); };
    for (const date of [today.date, nextDate(today.date)]) for (const k of SLOTS) {
      const at = closeAt(date, k, c), soon = now < at && at - now <= 3600_000, over = now >= at && now - at < 2 * 3600_000;
      const key = `${soon ? 'soon' : 'final'}:${date}:${k}`;
      if ((!soon && !over) || sent(key)) continue;
      const month = (await sheet.months()).find(m => m.key === date.slice(0, 7));
      if (!month || lockedMonths().includes(month.title)) continue;
      const m = await sheet.month(month.title, true), day = m.days.find(d => d.date === date); if (!day) continue;
      const all = m.members.map(n => ({ n, x: split(day.meals[n] ?? 0, db.meal(month.title, date, n)) }));
      const name = `${slotName(k)}, ${dayText(date)}`;
      if (over) {
        const eat = all.filter(a => a.x[k] > 0);
        say(key, admins(), `${name}: ${plural(eat.reduce((a, b) => a + b.x[k], 0), 'meal')}`, eat.length ? `Final count for khala. ${eat.map(a => `${a.n} ${a.x[k]}`).join(', ')}` : 'Final count for khala: nobody is eating.', 'meals');
      } else {
        const waiting = all.filter(a => a.x[`w${k}`] !== null), quiet = all.filter(a => !a.x[`m${k}`]);
        if (waiting.length) say(key, admins(), `${name} closes within an hour`, `Waiting for approval: ${waiting.map(a => a.n).join(', ')}. They are approved by themselves at closing.`, 'approve');
        say(key, quiet.flatMap(a => usersOf(a.n)), `${name} closes within an hour`, 'You haven\'t marked it yet. Choose your meals, or 0 if you are out.', 'meals');
      }
    }
    if (today.hour === 10 || today.hour === 20) {
      const key = `bazar:${today.date}:${today.hour}`, old = db.waitingTrips().filter(t => now - t.at > 3600_000);
      if (old.length && !sent(key)) say(key, admins(), `${plural(old.length, 'bazar trip')} still waiting`, old.map(t => `${t.member} ${taka(t.expr)}`).join(', '), 'approve');
    }
    if (news) broadcast('note');
  } catch (e) { console.error('  Meal check failed, trying again soon:', e instanceof Error ? e.message : e); }
  finally { ticking = false; }
}
setInterval(tick, 30_000);

// users (admin)
route('GET', '/api/users', 'admin', async () => db.users());
route('POST', '/api/users', 'admin', async ({ body, user }) => {
  const pw = s(body.password, 200); if (pw.length < 6) fail(400, 'Password needs at least 6 characters');
  const role: Role = body.role === 'admin' ? 'admin' : 'member';
  try { db.createUser({ username: s(body.username, 40) || fail(400, 'Pick a username'), display: s(body.display, 40) || s(body.username, 40), member: s(body.member, 40), role, password: pw, mustChange: true }); }
  catch (e) { if (e instanceof HttpError) throw e; fail(400, 'That username is taken'); }
  db.log(who(user), 'added login', `${s(body.username)} (${role})`); return { ok: true };
});
route('PATCH', '/api/users/:id', 'admin', async ({ body, user, url }) => {
  const id = Number(url.pathname.split('/').pop());
  const target = db.user(id) ?? fail(404, 'No such user');
  const role: Role | undefined = body.role === 'admin' || body.role === 'member' ? body.role : undefined;
  if (role === 'member' && target!.role === 'admin' && db.users().filter(x => x.role === 'admin').length < 2) fail(400, 'Keep at least one admin');
  db.updateUser(id, { display: body.display !== undefined ? s(body.display, 40) : undefined, member: body.member !== undefined ? s(body.member, 40) : undefined, role });
  if (body.password) { const pw = s(body.password, 200); if (pw.length < 6) fail(400, 'Password needs at least 6 characters'); db.setPassword(id, pw, true); }
  db.log(who(user), 'changed login', `${target!.username}${role ? ' → ' + role : ''}${body.password ? ' (new password)' : ''}`); return { ok: true };
});
route('DELETE', '/api/users/:id', 'admin', async ({ user, url }) => {
  const id = Number(url.pathname.split('/').pop());
  if (id === user!.id) fail(400, 'You can\'t remove yourself');
  const t = db.user(id) ?? fail(404, 'No such user');
  if (t!.role === 'admin' && db.users().filter(x => x.role === 'admin').length < 2) fail(400, 'Keep at least one admin');
  db.deleteUser(id); db.log(who(user), 'removed login', t!.username); return { ok: true };
});
route('GET', '/api/audit', 'admin', async () => db.audit());
route('GET', '/api/backups', 'admin', async () => listBackups());
route('POST', '/api/backups', 'admin', async ({ user }) => { const f = await backup(true); db.log(who(user), 'made a backup', f); return { file: f }; });
route('POST', '/api/refresh', 'user', async () => { if (live) live.invalidate(); else await connect(); return { ok: true }; });

// ---------------------------------------------------------------- live sync
// Every open app keeps one /api/events stream. When the sheet changes (edited in Google
// Sheets or through the app), the server tells every device to reload at once.
const streams = new Set<ServerResponse>();
const sync = { version: 0, at: Date.now(), mode: 'drive' as 'drive' | 'hash', last: '' };
function broadcast(kind: 'sheet' | 'app' | 'note', by = '') {
  sync.version++; sync.at = Date.now();
  const msg = `data: ${JSON.stringify({ kind, by, version: sync.version, at: sync.at })}\n\n`;
  for (const r of streams) r.write(msg);
}
route('GET', '/api/events', 'user', async ({ req, res }) => {
  res.writeHead(200, { 'content-type': 'text/event-stream', 'cache-control': 'no-store', connection: 'keep-alive', 'x-accel-buffering': 'no' });
  res.write(`retry: 3000\ndata: ${JSON.stringify({ kind: 'hello', version: sync.version, at: sync.at })}\n\n`);
  streams.add(res);
  const ping = setInterval(() => res.write(': ping\n\n'), 25_000);
  req.on('close', () => { clearInterval(ping); streams.delete(res); });
  return new Promise<void>(() => {}); // stays open
});
let lastHashCheck = 0;
async function watch() {
  if (!live) return;
  // Without the Drive API every check costs sheet reads, so check less often.
  if (sync.mode === 'hash' && Date.now() - lastHashCheck < 20_000) return;
  if (sync.mode === 'hash') lastHashCheck = Date.now();
  try {
    let mark: string;
    if (sync.mode === 'drive') {
      try { mark = await live.modifiedTime(); }
      catch { sync.mode = 'hash'; console.log('  Live sync: Drive API not available, checking the sheet contents instead (slightly slower).'); return; }
    } else mark = await live.fingerprint();
    if (sync.last && mark !== sync.last && Date.now() > live.writtenAt() + 9000) { // our own write also bumps the sheet's edit time
      live.invalidate(); broadcast('sheet'); }
    sync.last = mark;
  } catch { /* network blip: try again next tick */ }
}
setInterval(watch, 4000);

// ---------------------------------------------------------------- backups
const backupDir = conf.backupDir ? resolve(ROOT, conf.backupDir) : join(ROOT, 'backups');
function listBackups() {
  if (!existsSync(backupDir)) return [];
  return readdirSync(backupDir).filter(f => f.endsWith('.xlsx')).sort().reverse().map(f => ({ file: f, size: statSync(join(backupDir, f)).size }));
}
async function backup(force = false) {
  mkdirSync(backupDir, { recursive: true });
  const day = new Date().toISOString().slice(0, 10);
  const name = `New-House-${day}.xlsx`;
  if (!force && existsSync(join(backupDir, name))) return name;
  const buf = await sheet.exportXlsx();
  writeFileSync(join(backupDir, force ? name.replace('.xlsx', `-${Date.now() % 100000}.xlsx`) : name), buf);
  const keep = conf.backupDays ?? 30;
  for (const f of listBackups().slice(keep)) unlinkSync(join(backupDir, f.file));
  return name;
}

// ---------------------------------------------------------------- full backups (local + Google Drive)
// A full backup = everything outside the sheet: logins, history, photos, profile photos, config, Google key.
// One is kept on this machine every day (last 7) and, once set up, sent to the admin's own Google Drive
// through a small Apps Script that runs as them (service accounts have no Drive storage of their own).
type DriveConf = { url: string; secret: string; hours: number; keep: number; last?: string; lastOk?: string; error?: string; folder?: string; file?: string; size?: number };
const driveConf = () => db.kvGet<DriveConf>('drive', { url: '', secret: randomBytes(18).toString('base64url'), hours: 24, keep: 30 });
const saveDrive = (d: DriveConf) => db.kvSet('drive', d);
const stamp = () => new Date().toLocaleString('sv-SE').slice(0, 16).replace(' ', '_').replace(':', '');
function makeFull(out: string) { return fullBackup(confPath, out) as string; }
function localFull() {
  const dir = join(backupDir, 'full'); mkdirSync(dir, { recursive: true });
  const day = new Date().toLocaleDateString('sv-SE');
  if (!readdirSync(dir).some(f => f.includes(day))) makeFull(join(dir, `mesh-full-${day}.tgz`));
  for (const f of readdirSync(dir).filter(f => f.endsWith('.tgz')).sort().reverse().slice(7)) unlinkSync(join(dir, f));
}
let driveBusy = false;
async function driveBackup(test = false): Promise<DriveConf> {
  const d = driveConf();
  if (!d.url) throw new HttpError(400, 'Paste the Apps Script web app link first.');
  if (driveBusy) throw new HttpError(409, 'A backup is already being sent.');
  driveBusy = true;
  const tmp = join(tmpdir(), `mesh-full-${Date.now()}.tgz`);
  try {
    let body: Record<string, unknown> = { secret: d.secret, test: true };
    if (!test) {
      makeFull(tmp);
      const buf = readFileSync(tmp);
      if (buf.length > 45_000_000) throw new Error('The backup is over 45 MB, too big for Apps Script. Remove old photos.');
      body = { secret: d.secret, name: `mesh-full-${stamp()}.tgz`, made: new Date().toISOString(), keep: d.keep, data: buf.toString('base64') };
      d.size = buf.length;
    }
    d.last = new Date().toISOString();
    const res = await fetch(d.url, { method: 'POST', headers: { 'content-type': 'text/plain' }, body: JSON.stringify(body), redirect: 'follow' });
    const text = await res.text();
    let j: any; try { j = JSON.parse(text); } catch { throw new Error(res.ok ? 'The link did not answer like the Mesh script. Check it is the web app link (ends in /exec) with access "Anyone".' : `Google answered ${res.status}`); }
    if (!j.ok) throw new Error(j.error === 'bad secret' ? 'The script has a different secret. Copy the script from here again and redeploy it.' : String(j.error ?? 'failed'));
    d.folder = j.folder ?? d.folder;
    if (!test) { d.lastOk = d.last; d.file = j.url; }
    d.error = '';
    saveDrive(d);
    return d;
  } catch (e) {
    d.error = e instanceof Error ? e.message : String(e); d.last = new Date().toISOString(); saveDrive(d);
    throw e instanceof HttpError ? e : new HttpError(502, d.error);
  } finally {
    driveBusy = false;
    try { unlinkSync(tmp); } catch { /* not made */ }
  }
}
async function backupTick() {
  try { localFull(); } catch (e) { console.error('Local full backup failed:', e instanceof Error ? e.message : e); }
  const d = driveConf();
  if (!d.url) return;
  const due = !d.lastOk || Date.now() - Date.parse(d.lastOk) > d.hours * 3600_000;
  const retry = !d.last || Date.now() - Date.parse(d.last) > 20 * 60_000; // don't hammer after a failure
  if (due && retry) driveBackup().then(() => console.log('  Backup sent to Google Drive.')).catch(e => console.error('  Drive backup failed:', e.message));
}
setTimeout(backupTick, 60_000);
setInterval(backupTick, 15 * 60_000);

const pubDrive = (d: DriveConf) => ({ url: d.url, hours: d.hours, keep: d.keep, last: d.last ?? '', lastOk: d.lastOk ?? '', error: d.error ?? '', folder: d.folder ?? '', file: d.file ?? '', size: d.size ?? 0 });
route('GET', '/api/drive', 'admin', async () => { const d = driveConf(); saveDrive(d); return pubDrive(d); });
route('GET', '/api/drive/script', 'admin', async () => { const d = driveConf(); saveDrive(d); return { script: driveScript(d.secret) }; });
route('POST', '/api/drive', 'admin', async ({ body, user }) => {
  const d = driveConf();
  if (body.url !== undefined) {
    const url = s(body.url, 300);
    if (url && !/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(url)) fail(400, 'That is not an Apps Script web app link. It looks like https://script.google.com/macros/s/.../exec');
    d.url = url; d.error = '';
  }
  if (body.hours !== undefined) d.hours = Math.min(168, Math.max(1, Number(body.hours) || 24));
  if (body.keep !== undefined) d.keep = Math.min(365, Math.max(3, Number(body.keep) || 30));
  saveDrive(d);
  db.log(who(user), 'changed Google Drive backup settings', d.url ? 'on' : 'off');
  if (d.url && body.url) await driveBackup(true);
  return pubDrive(driveConf());
});
route('POST', '/api/drive/run', 'admin', async ({ user }) => { const d = await driveBackup(); db.log(who(user), 'sent a backup to Google Drive'); return pubDrive(d); });
route('GET', '/api/backup/full', 'admin', async ({ res, user }) => {
  const tmp = join(tmpdir(), `mesh-full-${Date.now()}.tgz`);
  makeFull(tmp);
  db.log(who(user), 'downloaded a full backup');
  res.writeHead(200, { 'content-type': 'application/gzip', 'content-disposition': `attachment; filename="mesh-full-${stamp()}.tgz"`, 'cache-control': 'no-store' });
  const st = createReadStream(tmp); st.pipe(res); st.on('close', () => { try { unlinkSync(tmp); } catch { /* gone */ } });
});

function driveScript(secret: string) {
  return `// Mesh backups -> your Google Drive. Paste all of this into a new Apps Script project.
// Folder: My Drive / Mesh Backups / <year> / <month>. Keeps the newest backups, deletes older ones.
const SECRET = '${secret}';
const ROOT = 'Mesh Backups';

function doPost(e) {
  const b = JSON.parse(e.postData.contents);
  if (b.secret !== SECRET) return reply({ ok: false, error: 'bad secret' });
  const root = folder_(DriveApp.getRootFolder(), ROOT);
  if (b.test) return reply({ ok: true, folder: root.getUrl() });
  const made = new Date(b.made), tz = Session.getScriptTimeZone();
  const month = folder_(folder_(root, Utilities.formatDate(made, tz, 'yyyy')), Utilities.formatDate(made, tz, 'MM MMMM'));
  const file = month.createFile(Utilities.newBlob(Utilities.base64Decode(b.data), 'application/gzip', b.name));
  file.setDescription('Mesh full backup: logins, history, photos, config. Restore with: Deploy user@server -Restore <this file>');
  prune_(root, Number(b.keep) || 30);
  return reply({ ok: true, url: file.getUrl(), folder: month.getUrl() });
}

function folder_(parent, name) {
  const it = parent.getFoldersByName(name);
  return it.hasNext() ? it.next() : parent.createFolder(name);
}

function prune_(root, keep) {
  const all = [];
  (function walk(f) {
    const files = f.getFiles();
    while (files.hasNext()) { const x = files.next(); if (/^mesh-full-/.test(x.getName())) all.push(x); }
    const subs = f.getFolders();
    while (subs.hasNext()) walk(subs.next());
  })(root);
  all.sort(function (a, b) { return b.getDateCreated() - a.getDateCreated(); });
  all.slice(keep).forEach(function (x) { x.setTrashed(true); });
}

function reply(o) {
  return ContentService.createTextOutput(JSON.stringify(o)).setMimeType(ContentService.MimeType.JSON);
}
`;
}

// ---------------------------------------------------------------- static files
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.woff': 'font/woff', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon' };
function serveStatic(req: IncomingMessage, res: ServerResponse, url: URL) {
  if (!existsSync(DIST)) { res.writeHead(500, { 'content-type': 'text/plain' }); return res.end('The app is not built yet. Run: npm run build'); }
  let p = normalize(decodeURIComponent(url.pathname)).replace(/^(\.\.[/\\])+/, '');
  let file = join(DIST, p);
  if (!file.startsWith(DIST) || !existsSync(file) || statSync(file).isDirectory()) file = join(DIST, 'index.html');
  const ext = extname(file);
  res.writeHead(200, {
    'content-type': TYPES[ext] ?? 'application/octet-stream',
    'cache-control': file.includes(`${join(DIST, 'assets')}`) ? 'public, max-age=31536000, immutable' : 'no-cache',
    'x-content-type-options': 'nosniff', 'referrer-policy': 'same-origin', 'x-frame-options': 'DENY',
  });
  createReadStream(file).pipe(res);
}

// ---------------------------------------------------------------- server
const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? '/', 'http://x');
  if (!url.pathname.startsWith('/api/')) return serveStatic(req, res, url);
  try {
    const r = routes.find(x => x.method === req.method && x.path.test(url.pathname));
    if (!r) fail(404, 'Not found');
    const token = cookie(req, 'nhl');
    const user = token ? db.session(token) : null;
    if (r!.auth !== 'none' && !user) fail(401, 'Please log in');
    if (r!.auth === 'admin' && user!.role !== 'admin') fail(403, 'Only admins can do that');
    if (req.method !== 'GET' && req.headers.origin && new URL(req.headers.origin).host !== req.headers.host) fail(403, 'Blocked');
    const body = req.method === 'GET' ? {} : await readBody(req);
    const out = await r!.fn({ req, res, url, user, body });
    if (res.headersSent) return; // event stream
    send(res, 200, out ?? { ok: true });
    if (req.method !== 'GET' && user && !/^\/api\/(login|logout|password|refresh|users|backups|avatar|qr|card|drive|backup|notes|push)/.test(url.pathname)) broadcast('app', user.display);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 502;
    if (!(e instanceof HttpError)) console.error(new Date().toISOString(), e);
    send(res, status, { error: e instanceof Error ? e.message : 'Something went wrong' });
  }
});

server.on('error', (e: NodeJS.ErrnoException) => {
  if (e.code === 'EADDRINUSE') { console.log(`\n  Mesh is already running at http://localhost:${PORT}\n`); process.exit(0); }
  throw e;
});
server.listen(PORT, conf.host ?? '0.0.0.0', async () => {
  console.log('\n  Mesh (New House) is running. Keep this window open.');
  if (conf.publicUrl) console.log(`  Online at:      ${conf.publicUrl}`);
  console.log(`  On this PC:     http://localhost:${PORT}`);
  for (const a of lanAddresses()) console.log(`  On phones (same Wi-Fi): ${a}`);
  console.log('  (Phones need the firewall opened once: run allow-firewall.bat)');
  await connect();
  if (live) console.log(`\n  Connected to the sheet: ${google.months} month tabs, newest is ${google.newest}\n`);
  else console.log(`\n  Google not connected yet: ${google.error}\n  Finish it in the browser page that just opened.\n`);
  tick(); // catch up on meals that closed while Mesh was off
  setTimeout(() => live && backup().catch(e => console.error('Backup failed:', e.message)), 15_000);
  setInterval(() => live && backup().catch(e => console.error('Backup failed:', e.message)), 6 * 3600_000);
  setInterval(() => { if (!live && existsSync(keyFile)) connect().catch(() => {}); }, 60_000);
});
