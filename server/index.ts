// New House Ledger server. Run with: npm start (Node 22.6+; Node 24 recommended).
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync, existsSync, statSync, createReadStream, mkdirSync, writeFileSync, readdirSync, unlinkSync } from 'node:fs';
import { join, extname, resolve, normalize } from 'node:path';
import { networkInterfaces } from 'node:os';
import { makeGoogle } from './google.ts';
import { makeSheet, monthKey } from './sheet.ts';
import { openDb, type User, type Role } from './db.ts';

const ROOT = resolve(import.meta.dirname, '..');
const confPath = process.env.NHL_CONFIG ?? join(ROOT, 'config.json');
if (!existsSync(confPath)) { console.error(`\n  Missing ${confPath}. Copy config.example.json to config.json and fill it in (see README).\n`); process.exit(1); }
const conf = JSON.parse(readFileSync(confPath, 'utf8')) as {
  port?: number; sheetId: string; keyFile?: string; dataDir?: string; backupDays?: number;
  sheetsBase?: string; driveBase?: string; tokenUrl?: string;
};
const keyFile = resolve(ROOT, conf.keyFile ?? 'google-key.json');
if (!existsSync(keyFile)) { console.error(`\n  Missing Google key file ${keyFile}. See README, step 2.\n`); process.exit(1); }
const dataDir = resolve(ROOT, conf.dataDir ?? 'data');
const db = openDb(join(dataDir, 'ledger.db'));
const sheet = makeSheet(makeGoogle({ keyFile, sheetId: conf.sheetId, sheetsBase: conf.sheetsBase, driveBase: conf.driveBase, tokenUrl: conf.tokenUrl }));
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
  for await (const c of req) { size += (c as Buffer).length; if (size > 200_000) fail(413, 'Too much data'); chunks.push(c as Buffer); }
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
  if (!e || !/^[-+*/().\d]+$/.test(e)) fail(400, 'Amount should be a number or a sum like 130+1500');
  let i = 0;
  const num = (): number => { if (e[i] === '(') { i++; const x = add(); if (e[i++] !== ')') throw 0; return x; } if (e[i] === '-') { i++; return -num(); } const m = /^\d+(\.\d+)?/.exec(e.slice(i)); if (!m) throw 0; i += m[0].length; return +m[0]; };
  const mul = (): number => { let x = num(); while (e[i] === '*' || e[i] === '/') { const o = e[i++]; const y = num(); x = o === '*' ? x * y : x / y; } return x; };
  const add = (): number => { let x = mul(); while (e[i] === '+' || e[i] === '-') { const o = e[i++]; const y = mul(); x = o === '+' ? x + y : x - y; } return x; };
  try { const x = add(); if (i !== e.length || !Number.isFinite(x)) throw 0; } catch { fail(400, 'Amount should be a number or a sum like 130+1500'); }
  return e;
}

const fails = new Map<string, { n: number; until: number }>();
function lanAddresses() {
  return Object.values(networkInterfaces()).flat().filter(a => a && a.family === 'IPv4' && !a.internal).map(a => `http://${a!.address}:${PORT}`);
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

route('GET', '/api/status', 'none', async ({ user }) => ({ setup: db.userCount() === 0, me: pub(user), serviceEmail: sheet.email }));

route('POST', '/api/setup', 'none', async ({ body, res }) => {
  if (db.userCount() > 0) fail(403, 'Already set up');
  const pw = s(body.password, 200); if (pw.length < 6) fail(400, 'Password needs at least 6 characters');
  const id = db.createUser({ username: s(body.username, 40) || fail(400, 'Pick a username'), display: s(body.display, 40) || s(body.username, 40), member: s(body.member, 40), role: 'admin', password: pw });
  db.log(s(body.display, 40), 'created the first admin account');
  const token = db.newSession(id);
  res.setHeader('set-cookie', `nhl=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 86400}`);
  return { ok: true };
});

route('POST', '/api/login', 'none', async ({ body, req, res }) => {
  const ip = req.socket.remoteAddress ?? '';
  const f = fails.get(ip);
  if (f && f.n >= 8 && f.until > Date.now()) fail(429, 'Too many tries. Wait 10 minutes.');
  const u = db.login(s(body.username, 40), s(body.password, 200));
  if (!u) { fails.set(ip, { n: (f && f.until > Date.now() ? f.n : 0) + 1, until: Date.now() + 600_000 }); fail(401, 'Wrong username or password'); }
  fails.delete(ip);
  const token = db.newSession(u!.id);
  res.setHeader('set-cookie', `nhl=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 86400}`);
  return { me: pub(u) };
});
route('POST', '/api/logout', 'user', async ({ req, res }) => {
  const t = cookie(req, 'nhl'); if (t) db.endSession(t);
  res.setHeader('set-cookie', 'nhl=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0');
  return { ok: true };
});
route('POST', '/api/password', 'user', async ({ body, user, res }) => {
  const next = s(body.next, 200); if (next.length < 6) fail(400, 'New password needs at least 6 characters');
  if (!db.login(user!.username, s(body.current, 200))) fail(400, 'Current password is wrong');
  db.setPassword(user!.id, next, false);
  const token = db.newSession(user!.id);
  res.setHeader('set-cookie', `nhl=${token}; HttpOnly; SameSite=Lax; Path=/; Max-Age=${60 * 86400}`);
  return { ok: true };
});

route('GET', '/api/boot', 'user', async ({ user }) => {
  const [months, settings, dashboard] = await Promise.all([sheet.months(), sheet.settings(), sheet.dashboard()]);
  return { me: pub(user), months, open: months[0]?.title ?? '', settings, dashboard, lan: user!.role === 'admin' ? lanAddresses() : [] };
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

/** Members may only change the newest (open) month. */
async function guardMonth(user: User, title: string) {
  if (!(await sheet.months()).some(m => m.title === title)) fail(404, 'No such month');
  if (user.role !== 'admin' && title !== await openMonth()) fail(403, 'Only admins can change a past month');
}

route('PUT', '/api/meals', 'user', async ({ body, user }) => {
  const title = s(body.title); const date = isoDate(body.date);
  await guardMonth(user!, title);
  const counts: Record<string, number> = {};
  for (const [k, v] of Object.entries(body.counts ?? {})) {
    const n = Number(v); if (!Number.isFinite(n) || n < 0 || n > 20) fail(400, 'Meal count must be 0–20');
    if (user!.role !== 'admin' && k !== user!.member) fail(403, 'You can only change your own meals');
    counts[k] = n;
  }
  await sheet.setMeals(title, date, counts);
  db.log(who(user), 'meals', `${date} ${Object.entries(counts).map(([k, v]) => `${k}=${v}`).join(', ')}`);
  return { ok: true };
});
route('POST', '/api/bazar', 'user', async ({ body, user }) => {
  const title = s(body.title); const date = isoDate(body.date); const expr = amountExpr(body.expr);
  await guardMonth(user!, title);
  const shoppers = Array.isArray(body.shoppers) ? body.shoppers.map((x: unknown) => s(x, 40)).filter(Boolean).slice(0, 8) : [];
  await sheet.addBazar(title, date, expr, shoppers, s(body.desc, 200));
  db.log(who(user), 'added bazar', `${date} ৳${expr} ${shoppers.join(', ')}`);
  return { ok: true };
});
route('PUT', '/api/bazar', 'admin', async ({ body, user }) => {
  const title = s(body.title); const date = isoDate(body.date);
  const expr = s(body.expr) ? amountExpr(body.expr) : '';
  const shoppers = Array.isArray(body.shoppers) ? body.shoppers.map((x: unknown) => s(x, 40)).filter(Boolean).slice(0, 8) : [];
  await sheet.setBazarDay(title, date, expr, shoppers, s(body.desc, 200));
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
route('PUT', '/api/settings/general', 'admin', async ({ body, user }) => {
  const b = Number(body.bkash); if (!(b >= 0 && b < 0.2)) fail(400, 'bKash charge looks wrong');
  await sheet.saveGeneral(s(body.manager, 40), s(body.managerFull, 60), b);
  db.log(who(user), 'changed settings'); return { ok: true };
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
route('POST', '/api/refresh', 'user', async () => { sheet.invalidate(); return { ok: true }; });

// ---------------------------------------------------------------- backups
const backupDir = join(ROOT, 'backups');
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

// ---------------------------------------------------------------- static files
const TYPES: Record<string, string> = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.json': 'application/json', '.webmanifest': 'application/manifest+json', '.woff2': 'font/woff2', '.ico': 'image/x-icon' };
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
    send(res, 200, await r!.fn({ req, res, url, user, body }) ?? { ok: true });
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 502;
    if (!(e instanceof HttpError)) console.error(new Date().toISOString(), e);
    send(res, status, { error: e instanceof Error ? e.message : 'Something went wrong' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log('\n  New House Ledger is running');
  console.log(`  On this PC:     http://localhost:${PORT}`);
  for (const a of lanAddresses()) console.log(`  On phones (same Wi-Fi): ${a}`);
  console.log(`  Google account: ${sheet.email}  (share the sheet with this email as Editor)\n`);
  sheet.months().then(m => console.log(`  Connected to the sheet: ${m.length} month tabs, newest is ${m[0]?.title ?? 'none'}\n`))
    .catch(e => console.error('  Could not read the sheet yet:', e.message, '\n'));
  setTimeout(() => backup().catch(e => console.error('Backup failed:', e.message)), 15_000);
  setInterval(() => backup().catch(e => console.error('Backup failed:', e.message)), 6 * 3600_000);
});
