// Makes a clean, self-contained copy of the SQLite database, safe while Mesh is running.
//   node scripts/snapshot-db.mjs data/ledger.db out/ledger.db
import { DatabaseSync } from 'node:sqlite';
import { existsSync, unlinkSync } from 'node:fs';

const [src, dst] = process.argv.slice(2);
if (!src || !dst) { console.error('usage: snapshot-db.mjs <source.db> <copy.db>'); process.exit(1); }
if (existsSync(dst)) unlinkSync(dst);
let db;
try { db = new DatabaseSync(src, { readOnly: true }); } catch { db = new DatabaseSync(src); }
db.prepare('VACUUM INTO ?').run(dst);
db.close();
