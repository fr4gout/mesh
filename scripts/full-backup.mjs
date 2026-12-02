// Full backup of everything Mesh keeps outside the Google Sheet, as one .tgz:
//   config.json, google-key.json, data/ledger.db (logins, history, requests...), data/photos, data/avatars, manifest.json
// The layout matches what deploy uploads, so `Deploy -Restore` can put it on a new server as is.
//
//   node scripts/full-backup.mjs --config C:\Mesh\var\config.json --out backup.tgz
import { DatabaseSync } from 'node:sqlite';
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');

export function fullBackup(confPath, out) {
  const conf = JSON.parse(readFileSync(confPath, 'utf8').replace(/^\uFEFF/, ''));
  const dataDir = resolve(ROOT, conf.dataDir ?? 'data');
  const keyFile = resolve(ROOT, conf.keyFile ?? 'google-key.json');
  const tmp = mkdtempSync(join(tmpdir(), 'mesh-full-'));
  try {
    mkdirSync(join(tmp, 'data'), { recursive: true });
    let users = 0;
    const db = join(dataDir, 'ledger.db');
    if (existsSync(db)) {
      let src;
      try { src = new DatabaseSync(db, { readOnly: true }); } catch { src = new DatabaseSync(db); }
      src.prepare('VACUUM INTO ?').run(join(tmp, 'data', 'ledger.db'));
      try { users = src.prepare('SELECT COUNT(*) AS n FROM users').get().n; } catch { /* old file */ }
      src.close();
    }
    for (const d of ['photos', 'avatars']) if (existsSync(join(dataDir, d))) cpSync(join(dataDir, d), join(tmp, 'data', d), { recursive: true });
    writeFileSync(join(tmp, 'config.json'), JSON.stringify(conf, null, 2));
    if (existsSync(keyFile)) cpSync(keyFile, join(tmp, 'google-key.json'));
    const domainFile = join(dirname(confPath), 'domain');
    const domain = existsSync(domainFile) ? readFileSync(domainFile, 'utf8').trim() : (conf.publicUrl ?? '').replace(/^https?:\/\//, '');
    writeFileSync(join(tmp, 'manifest.json'), JSON.stringify({ app: 'mesh', made: new Date().toISOString(), domain, users, sheetId: conf.sheetId ?? '' }, null, 2));
    mkdirSync(dirname(resolve(out)), { recursive: true });
    execFileSync('tar', ['-czf', resolve(out), '-C', tmp, '.'], { stdio: 'ignore' });
    return resolve(out);
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
}

// command line
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const arg = (k) => { const i = process.argv.indexOf(k); return i > 0 ? process.argv[i + 1] : undefined; };
  const conf = arg('--config') ?? process.env.NHL_CONFIG ?? join(ROOT, 'config.json');
  const out = arg('--out') ?? join(process.cwd(), `mesh-full-${new Date().toISOString().slice(0, 10)}.tgz`);
  try { console.log(fullBackup(conf, out)); } catch (e) { console.error('Backup failed:', e instanceof Error ? e.message : e); process.exit(1); }
}
