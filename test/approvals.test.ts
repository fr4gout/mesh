// Meals, guests and bazar must reach the sheet only after approval. Runs against a fake Google.
import assert from 'node:assert/strict';
import { createPublicKey, verify } from 'node:crypto';
import { after, before, test } from 'node:test';
import { DatabaseSync } from 'node:sqlite';
import { DEFAULT_CLOSES, EMPTY_ROW, closeAt, dhaka, split } from '../server/rules.ts';
import { isPushService, newVapid, vapidAuth } from '../server/push.ts';
import { startWorld, titleOf } from './world.ts';

test('closing times are Bangladesh time', () => {
  assert.equal(new Date(closeAt('2027-01-15', 'l', DEFAULT_CLOSES)).toISOString(), '2027-01-14T18:00:00.000Z'); // 12 midnight
  assert.equal(new Date(closeAt('2027-01-15', 'd', DEFAULT_CLOSES)).toISOString(), '2027-01-15T11:00:00.000Z'); // 5 pm
  assert.equal(new Date(closeAt('2027-01-01', 'l', DEFAULT_CLOSES)).toISOString(), '2027-01-01T04:00:00.000Z'); // the 1st: 10 am
  assert.deepEqual(dhaka(Date.parse('2026-12-31T19:00:00Z')), { date: '2027-01-01', hour: 1 });
});

test('a split always adds up to the sheet', () => {
  const row = { ...EMPTY_ROW, l: 1, d: 2 };
  assert.deepEqual([split(3, row).l, split(3, row).d, split(3, row).guess], [1, 2, false]);
  for (const total of [0, 1, 2, 5]) for (const r of [null, row]) { const s = split(total, r); assert.equal(s.l + s.d, total); }
});

test('push is signed correctly and only goes to real push services', () => {
  const v = newVapid(), auth = vapidAuth('https://fcm.googleapis.com/fcm/send/x', v, 'mailto:a@example.com');
  const [, jwt] = /t=([^,]+)/.exec(auth)!, [h, p, sig] = jwt.split('.');
  assert.ok(verify('sha256', Buffer.from(`${h}.${p}`), { key: createPublicKey({ key: v.priv, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }, Buffer.from(sig, 'base64url')));
  assert.equal(JSON.parse(Buffer.from(p, 'base64url').toString()).aud, 'https://fcm.googleapis.com');
  assert.ok(isPushService('https://web.push.apple.com/abc'));
  for (const bad of ['http://fcm.googleapis.com/x', 'https://evil-fcm.googleapis.com.evil.com/x', 'https://127.0.0.1/x', 'https://notfcm.googleapis.com.x/']) assert.ok(!isPushService(bad), bad);
});

// ---------------------------------------------------------------- the whole server
const soon = new Date(); soon.setDate(1); soon.setMonth(soon.getMonth() + 2);
const key = `${soon.getFullYear()}-${String(soon.getMonth() + 1).padStart(2, '0')}`, title = titleOf(key), day = (d: number) => `${key}-${d}`;
let w: Awaited<ReturnType<typeof startWorld>>, rafi: Awaited<ReturnType<Awaited<ReturnType<typeof startWorld>>['login']>>, tanim: typeof rafi;
before(async () => { w = await startWorld([key], ['Asif', 'Rafi', 'Tanim'], 18473); rafi = await w.login('rafi', 'secret1'); tanim = await w.login('tanim', 'secret1'); });
after(() => w?.close());

const ok = <T extends { status: number; body: any }>(r: T) => { assert.equal(r.status, 200, JSON.stringify(r.body)); return r.body; };
const inSheet = async (d: number) => ok(await w.boss(`/api/month?title=${encodeURIComponent(title)}`)).days.find((x: any) => x.date === day(d));
const extras = async (who = w.boss) => ok(await who(`/api/extras?title=${encodeURIComponent(title)}`));
const ask = (who: typeof rafi, d: number, member: string, v: object) => who('/api/meals', 'PUT', { title, date: day(d), slots: { [member]: v } });
const item = (d: number, member: string, slot: string, want: number) => ({ title, date: day(d), member, slot, want });

test('only admins see the sheet ID and the robot email', async () => {
  const open = await (await fetch(w.base + '/api/status')).json() as any;
  assert.deepEqual(open.google, { connected: true, months: 1, newest: title });
  assert.equal(ok(await rafi('/api/status')).google.sheetId, undefined);
  assert.equal(ok(await w.boss('/api/status')).google.sheetId, 'test');
});

test('a member\'s meal waits, then the approved total goes to the sheet', async () => {
  assert.equal(ok(await ask(rafi, 10, 'Rafi', { l: 1, d: 2 })).waiting, true);
  assert.equal((await inSheet(10)).meals.Rafi, undefined);
  assert.equal((await rafi('/api/meals/decide', 'POST', { accept: true, items: [item(10, 'Rafi', 'l', 1)] })).status, 403);
  // stale number: the member changed it after the admin's page loaded
  assert.deepEqual(ok(await w.boss('/api/meals/decide', 'POST', { accept: true, items: [item(10, 'Rafi', 'd', 1)] })), { done: 0, skipped: 1 });
  ok(await w.boss('/api/meals/decide', 'POST', { accept: true, items: [item(10, 'Rafi', 'l', 1), item(10, 'Rafi', 'd', 2)] }));
  assert.equal((await inSheet(10)).meals.Rafi, 3);
  const s = (await extras()).splits[day(10)].Rafi;
  assert.deepEqual([s.l, s.d, s.wl, s.wd, s.guess], [1, 2, null, null, false]);
  assert.equal(ok(await rafi('/api/notes'))[0].title, 'Meals approved');
});

test('rejecting leaves the sheet alone, and members only touch their own meals', async () => {
  ok(await ask(rafi, 10, 'Rafi', { l: 0 }));
  ok(await w.boss('/api/meals/decide', 'POST', { accept: false, items: [item(10, 'Rafi', 'l', 0)] }));
  assert.equal((await inSheet(10)).meals.Rafi, 3);
  assert.equal((await ask(rafi, 10, 'Tanim', { l: 1 })).status, 403);
  assert.equal((await rafi('/api/meals', 'PUT', { title, date: day(10), counts: { Rafi: 9 } })).status, 400); // page from before the update
});

test('an admin\'s change goes straight to the sheet', async () => {
  ok(await ask(tanim, 11, 'Tanim', { d: 1 }));
  assert.equal(ok(await ask(w.boss, 11, 'Tanim', { d: 2 })).waiting, false);
  assert.equal((await inSheet(11)).meals.Tanim, 2);
  assert.equal((await extras()).waitingMeals.length, 0);
});

test('guests follow the host\'s approval', async () => {
  ok(await rafi('/api/guests', 'POST', { title, date: day(12), slot: 'd', host: 'Rafi', count: 2, note: 'Cousins' }));
  assert.equal((await extras()).guests[0].status, 'pending');
  ok(await w.boss('/api/meals/decide', 'POST', { accept: true, items: [item(12, 'Rafi', 'd', 2)] }));
  assert.equal((await inSheet(12)).meals.Rafi, 2);
  const g = (await extras()).guests[0]; assert.equal(g.status, 'ok');
  ok(await rafi(`/api/guests/${g.id}`, 'DELETE'));
  assert.equal((await extras()).guests[0].status, 'removing');
  ok(await w.boss('/api/meals/decide', 'POST', { accept: true, items: [item(12, 'Rafi', 'd', 0)] }));
  assert.equal((await inSheet(12)).meals.Rafi, undefined);
  assert.equal((await extras()).guests.length, 0);
});

test('taking back a waiting guest leaves no trace', async () => {
  ok(await rafi('/api/guests', 'POST', { title, date: day(13), slot: 'l', host: 'Rafi', count: 1 }));
  ok(await rafi(`/api/guests/${(await extras()).guests[0].id}`, 'DELETE'));
  const e = await extras(); assert.equal(e.guests.length, 0); assert.equal(e.waitingMeals.length, 0);
});

test('bazar never reaches the sheet without an admin, and only once', async () => {
  const { id } = ok(await rafi('/api/bazar', 'POST', { title, date: day(10), expr: '500+20', shoppers: ['Rafi'], desc: 'chal' }));
  assert.equal((await inSheet(10)).amount, 0);
  assert.equal((await extras(tanim)).waitingTrips.length, 1);
  assert.equal((await w.boss('/api/lock', 'POST', { title, lock: true })).status, 409);
  assert.equal((await rafi(`/api/bazar/${id}`, 'POST', { accept: true })).status, 403);
  assert.equal((await tanim(`/api/bazar/${id}`, 'DELETE')).status, 403);
  const both = await Promise.all([1, 2].map(() => w.boss(`/api/bazar/${id}`, 'POST', { accept: true })));
  assert.deepEqual(both.map(r => r.status).sort(), [200, 400]);
  assert.equal((await inSheet(10)).amount, 520);
  const no = ok(await rafi('/api/bazar', 'POST', { title, date: day(10), expr: '900', shoppers: [] })).id;
  ok(await w.boss(`/api/bazar/${no}`, 'POST', { accept: false, reply: 'Wrong amount' }));
  assert.equal((await inSheet(10)).amount, 520);
  assert.match(ok(await rafi('/api/notes'))[0].body, /Wrong amount/);
});

test('waiting meals approve themselves at closing; bazar keeps waiting; members are locked out', async () => {
  ok(await ask(tanim, 14, 'Tanim', { l: 1, d: 1 }));
  ok(await tanim('/api/bazar', 'POST', { title, date: day(14), expr: '300', shoppers: [] }));
  await w.restart(() => { // lunch closed long ago
    const db = new DatabaseSync(w.db);
    db.prepare('INSERT OR REPLACE INTO kv (k, v) VALUES (?, ?)').run('closes', JSON.stringify({ l: -200 * 1440, d: 1020 })); db.close();
  });
  for (let i = 0; i < 50 && (await extras()).waitingMeals[0]?.wl !== null; i++) await new Promise(r => setTimeout(r, 100));
  const e = await extras();
  assert.deepEqual([e.waitingMeals.length, e.waitingMeals[0].wl, e.waitingMeals[0].wd], [1, null, 1]);
  assert.equal((await inSheet(14)).meals.Tanim, 1);
  assert.equal((await inSheet(14)).amount, 0); assert.equal(e.waitingTrips.length, 1);
  assert.equal(ok(await tanim('/api/notes'))[0].title, 'Meals auto-approved');
  assert.equal((await ask(tanim, 14, 'Tanim', { l: 0 })).status, 423);
  assert.equal(ok(await ask(tanim, 14, 'Tanim', { d: 0 })).waiting, false); // dinner is still open
  assert.equal(ok(await ask(w.boss, 14, 'Tanim', { l: 2 })).waiting, false); // the manager still can
  assert.equal((await inSheet(14)).meals.Tanim, 2);
});

test('devices: strange addresses are refused and nobody reads another person\'s notes', async () => {
  assert.equal((await rafi('/api/push', 'POST', { endpoint: 'https://127.0.0.1/x' })).status, 400);
  const endpoint = 'https://fcm.googleapis.com/fcm/send/test-device';
  // written directly, so the test never contacts a real push service
  const db = new DatabaseSync(w.db); const id = (db.prepare("SELECT id FROM users WHERE username = 'rafi'").get() as any).id;
  db.prepare('INSERT INTO push (endpoint, userId, lastId) VALUES (?, ?, 0)').run(endpoint, id); db.close();
  assert.deepEqual(ok(await tanim('/api/push/pull', 'POST', { endpoint })), []);
  assert.ok(ok(await rafi('/api/push/pull', 'POST', { endpoint })).length > 1);
  assert.equal(ok(await rafi('/api/push/pull', 'POST', { endpoint })).length, 1); // seen all: repeats the newest
  ok(await tanim('/api/push/off', 'POST', { endpoint })); assert.equal(ok(await rafi('/api/push/pull', 'POST', { endpoint })).length, 1);
});
