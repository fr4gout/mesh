// Set a new password for a login, from a terminal on the PC that runs Mesh.
//   npm run reset-password -- nabil NewPassword123
// If there is no login with that name, it creates an admin with it (handy when every login was lost).
import { join } from 'node:path';
import { openDb } from '../server/db.ts';

const [username, password] = process.argv.slice(2);
if (!username || !password || password.length < 6) {
  console.log('\n  Usage: npm run reset-password -- <username> <new password (6+ characters)>\n');
  process.exit(1);
}
const db = openDb(join(import.meta.dirname, '..', 'data', 'ledger.db'));
const u = db.users().find(x => x.username.toLowerCase() === username.toLowerCase());
if (u) {
  db.setPassword(u.id, password, false);
  console.log(`\n  New password set for ${u.username} (${u.role}). Log in with it now.\n`);
} else {
  db.createUser({ username, display: username, member: '', role: 'admin', password });
  console.log(`\n  No login called "${username}" existed, so it was created as an admin. Log in with it now.\n`);
}
