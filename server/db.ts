// Logins, sessions and the activity log, kept in a small SQLite file on the PC.
// The money data itself lives only in the Google Sheet.
import { DatabaseSync } from 'node:sqlite';
import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export type Role = 'admin' | 'member';
export type User = { id: number; username: string; display: string; member: string; role: Role; mustChange: number };

export function openDb(file: string) {
  mkdirSync(dirname(file), { recursive: true });
  const db = new DatabaseSync(file);
  db.exec(`
    PRAGMA journal_mode = WAL;
    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY, username TEXT UNIQUE NOT NULL COLLATE NOCASE, display TEXT NOT NULL,
      member TEXT NOT NULL DEFAULT '', role TEXT NOT NULL DEFAULT 'member', pass TEXT NOT NULL,
      mustChange INTEGER NOT NULL DEFAULT 0, created TEXT NOT NULL DEFAULT (datetime('now')));
    CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, userId INTEGER NOT NULL, expires INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS audit (id INTEGER PRIMARY KEY, at TEXT NOT NULL DEFAULT (datetime('now','localtime')), who TEXT NOT NULL, action TEXT NOT NULL, detail TEXT NOT NULL DEFAULT '');
  `);

  const hash = (pw: string) => { const salt = randomBytes(16); return `scrypt$${salt.toString('hex')}$${scryptSync(pw, salt, 64).toString('hex')}`; };
  const check = (pw: string, stored: string) => {
    const [, s, h] = stored.split('$');
    const a = scryptSync(pw, Buffer.from(s, 'hex'), 64), b = Buffer.from(h, 'hex');
    return a.length === b.length && timingSafeEqual(a, b);
  };
  const cols = 'id, username, display, member, role, mustChange';

  return {
    userCount: () => (db.prepare('SELECT COUNT(*) AS n FROM users').get() as { n: number }).n,
    users: () => db.prepare(`SELECT ${cols} FROM users ORDER BY role, display`).all() as User[],
    user: (id: number) => db.prepare(`SELECT ${cols} FROM users WHERE id = ?`).get(id) as User | undefined,
    createUser(u: { username: string; display: string; member: string; role: Role; password: string; mustChange?: boolean }) {
      const r = db.prepare('INSERT INTO users (username, display, member, role, pass, mustChange) VALUES (?, ?, ?, ?, ?, ?)')
        .run(u.username.trim(), u.display.trim(), u.member, u.role, hash(u.password), u.mustChange ? 1 : 0);
      return Number(r.lastInsertRowid);
    },
    updateUser(id: number, u: { display?: string; member?: string; role?: Role }) {
      const cur = db.prepare(`SELECT ${cols} FROM users WHERE id = ?`).get(id) as User | undefined;
      if (!cur) throw new Error('No such user');
      db.prepare('UPDATE users SET display = ?, member = ?, role = ? WHERE id = ?').run(u.display ?? cur.display, u.member ?? cur.member, u.role ?? cur.role, id);
    },
    setPassword(id: number, pw: string, mustChange: boolean) {
      db.prepare('UPDATE users SET pass = ?, mustChange = ? WHERE id = ?').run(hash(pw), mustChange ? 1 : 0, id);
      db.prepare('DELETE FROM sessions WHERE userId = ?').run(id);
    },
    deleteUser(id: number) { db.prepare('DELETE FROM sessions WHERE userId = ?').run(id); db.prepare('DELETE FROM users WHERE id = ?').run(id); },
    login(username: string, pw: string): User | null {
      const row = db.prepare('SELECT * FROM users WHERE username = ?').get(username.trim()) as (User & { pass: string }) | undefined;
      if (!row || !check(pw, row.pass)) return null;
      const { pass: _p, ...u } = row;
      return u;
    },
    newSession(userId: number) {
      const token = randomBytes(32).toString('base64url');
      db.prepare('INSERT INTO sessions (token, userId, expires) VALUES (?, ?, ?)').run(token, userId, Date.now() + 60 * 86400000);
      db.prepare('DELETE FROM sessions WHERE expires < ?').run(Date.now());
      return token;
    },
    session(token: string): User | null {
      const s = db.prepare('SELECT userId, expires FROM sessions WHERE token = ?').get(token) as { userId: number; expires: number } | undefined;
      if (!s || s.expires < Date.now()) return null;
      return (db.prepare(`SELECT ${cols} FROM users WHERE id = ?`).get(s.userId) as User | undefined) ?? null;
    },
    endSession: (token: string) => { db.prepare('DELETE FROM sessions WHERE token = ?').run(token); },
    log: (who: string, action: string, detail = '') => { db.prepare('INSERT INTO audit (who, action, detail) VALUES (?, ?, ?)').run(who, action, detail); },
    audit: (limit = 200) => db.prepare('SELECT at, who, action, detail FROM audit ORDER BY id DESC LIMIT ?').all(limit),
  };
}
export type Db = ReturnType<typeof openDb>;
