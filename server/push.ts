// Web Push without a library. The push itself is empty: it only wakes the phone, and the service
// worker then asks Mesh what is new. So no message text ever goes through Google, Apple or Mozilla.
import { createPrivateKey, generateKeyPairSync, sign, type JsonWebKey } from 'node:crypto';

export type Vapid = { pub: string; priv: JsonWebKey };
export function newVapid(): Vapid {
  const { publicKey, privateKey } = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const j = publicKey.export({ format: 'jwk' });
  const pub = Buffer.concat([Buffer.from([4]), Buffer.from(j.x!, 'base64url'), Buffer.from(j.y!, 'base64url')]).toString('base64url');
  return { pub, priv: privateKey.export({ format: 'jwk' }) };
}

/** Only real push services: the address comes from the browser, and the server must not call anything else. */
export function isPushService(endpoint: string) {
  let u: URL; try { u = new URL(endpoint); } catch { return false; }
  return u.protocol === 'https:' && !u.port && /(^|\.)(fcm\.googleapis\.com|push\.services\.mozilla\.com|push\.apple\.com|notify\.windows\.com)$/.test(u.hostname);
}

export function vapidAuth(endpoint: string, v: Vapid, subject: string, now = Date.now()) {
  const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const head = `${b64({ typ: 'JWT', alg: 'ES256' })}.${b64({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: subject })}`;
  const sig = sign('sha256', Buffer.from(head), { key: createPrivateKey({ key: v.priv, format: 'jwk' }), dsaEncoding: 'ieee-p1363' }).toString('base64url');
  return `vapid t=${head}.${sig}, k=${v.pub}`;
}

/** 'gone' means the phone unsubscribed, so forget it. */
export async function wake(endpoint: string, v: Vapid, subject: string): Promise<'ok' | 'gone' | 'failed'> {
  try {
    const r = await fetch(endpoint, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10_000), headers: { authorization: vapidAuth(endpoint, v, subject), ttl: '43200', urgency: 'high' } });
    if (r.ok) return 'ok';
    if (r.status === 404 || r.status === 410) return 'gone';
    console.error(`  Notification not sent: ${new URL(endpoint).hostname} answered ${r.status}`);
  } catch (e) { console.error('  Notification not sent:', e instanceof Error ? e.message : e); }
  return 'failed';
}
