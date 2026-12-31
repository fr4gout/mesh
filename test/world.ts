// A pretend house for testing: fake sheet, fake Google and a real Mesh server, all in one temp folder.
// Run it by hand to click around safely:  npm run demo   (then open http://localhost:8099, login "boss" / "secret1")
import { spawn, type ChildProcess } from 'node:child_process';
import { generateKeyPairSync } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { MONTH_NAMES, isoToSerial } from '../server/sheet.ts';

const ROOT = resolve(import.meta.dirname, '..');
export const titleOf = (key: string) => `${MONTH_NAMES[Number(key.slice(5)) - 1]} ${key.slice(0, 4)}`;

/** One month tab with the same labels as the real sheet. Formulas aren't worked out, so the money is fixed. */
function monthTab(key: string, members: string[], index: number) {
  const v: any[][] = Array.from({ length: 100 }, () => []);
  ['BAZAR SPENT', 'BAZAR PAID IN', 'TOTAL MEALS', 'MEAL RATE', 'HOUSE BILLS', 'CASH LEFT (MEAL)'].forEach((l, i) => { v[1][1 + i * 2] = l; v[2][1 + i * 2] = [8200, 9500, 120, 68.33, 0, 1300][i]; });
  v[5][1] = 'Member'; members.forEach((n, i) => { v[6 + i][1] = n; });
  ['Shopper(s)', '', 'Amount', 'Description', 'Date', ...members, 'Guest'].forEach((l, i) => { v[10][6 + i] = l; });
  const n = new Date(Number(key.slice(0, 4)), Number(key.slice(5)), 0).getDate();
  for (let d = 1; d <= n; d++) v[10 + d][10] = isoToSerial(`${key}-${String(d).padStart(2, '0')}`);
  v[11 + n][6] = 'TOTAL';
  const formulas = structuredClone(v);
  return { title: titleOf(key), sheetId: index + 1, index, hidden: false, values: v, formulas };
}

export async function startWorld(keys: string[], members: string[], port: number) {
  const dir = mkdtempSync(join(tmpdir(), 'mesh-test-'));
  const kids: ChildProcess[] = [];
  const google = `http://127.0.0.1:${port + 1}`;
  const file = (n: string, o: unknown) => { const p = join(dir, n); writeFileSync(p, JSON.stringify(o)); return p; };
  const empty = (title: string, index: number) => ({ title, sheetId: 100 + index, index, hidden: false, values: [], formulas: [] });
  const grid = file('grid.json', { sheets: [...keys.map((k, i) => monthTab(k, members, i)), ...['Settings', 'Dashboard', 'Payments Log', 'Bazar Items'].map((t, i) => empty(t, 50 + i))] });
  const keyFile = file('key.json', { client_email: 'robot@example.com', private_key: generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey.export({ type: 'pkcs8', format: 'pem' }) });
  const conf = file('config.json', { host: '127.0.0.1', sheetId: 'test', keyFile, dataDir: join(dir, 'data'), backupDir: join(dir, 'backups'), sheetsBase: google, driveBase: google, tokenUrl: google + '/token' });
  const run = async (args: string[], url: string) => {
    let log = '';
    const p = spawn(process.execPath, ['--experimental-strip-types', '--disable-warning=ExperimentalWarning', ...args], { cwd: ROOT, env: { ...process.env, NHL_CONFIG: conf, PORT: String(port) } });
    p.stdout!.on('data', d => { log += d; }); p.stderr!.on('data', d => { log += d; }); kids.push(p);
    for (let i = 0; i < 100; i++) { if (p.exitCode !== null) break; try { const r = await fetch(url); if (r.ok && (!url.endsWith('/api/status') || (await r.json()).google.connected)) return p; } catch { /* not up yet */ } await new Promise(r => setTimeout(r, 100)); }
    throw new Error('Did not start:\n' + log);
  };
  const base = `http://127.0.0.1:${port}`;
  const startServer = () => run(['server/index.ts'], base + '/api/status');
  const stop = async (p: ChildProcess) => { if (p.exitCode !== null || p.signalCode) return; const gone = new Promise(r => p.once('exit', r)); p.kill(); await gone; };
  await run(['test/mock-google.ts', grid, String(port + 1)], google + '/drive/v3/files/test');
  let server = await startServer();

  const call = async (cookie: string, path: string, method = 'GET', body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { 'content-type': 'application/json', cookie }, body: body ? JSON.stringify(body) : undefined });
    return { status: r.status, body: await r.json() as any, cookie: r.headers.get('set-cookie')?.split(';')[0] ?? '' };
  };
  const login = async (username: string, password: string) => { const r = await call('', '/api/login', 'POST', { username, password }); if (!r.cookie) throw new Error('login: ' + JSON.stringify(r)); return (p: string, m?: string, b?: unknown) => call(r.cookie, p, m, b); };
  await call('', '/api/setup', 'POST', { username: 'boss', display: 'Boss', member: members[0], password: 'secret1' });
  const boss = await login('boss', 'secret1');
  for (const m of members.slice(1)) await boss('/api/users', 'POST', { username: m.toLowerCase(), display: m, member: m, role: 'member', password: 'secret1' });
  return {
    base, dir, boss, login, db: join(dir, 'data', 'ledger.db'),
    async restart(between: () => void) { await stop(server); between(); server = await startServer(); },
    async close() { await Promise.all(kids.map(stop)); rmSync(dir, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); },
  };
}

if (process.argv[2] === 'demo') {
  const { dhaka } = await import('../server/rules.ts');
  const w = await startWorld([dhaka().date.slice(0, 7)], ['Asif', 'Rafi', 'Tanim', 'Sakib', 'Mahin'], 8099);
  console.log(`Demo house at ${w.base}. Logins: boss, rafi, tanim, sakib, mahin. Password: secret1. Ctrl+C stops it.`);
  process.on('SIGINT', () => w.close().then(() => process.exit()));
}
