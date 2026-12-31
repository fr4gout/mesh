// Phone and browser notifications: asking for permission and telling the server about this device.
import { api } from './lib.ts';

export type PushState = 'on' | 'off' | 'blocked' | 'ios' | 'insecure' | 'unsupported';
const FLAG = 'mesh.push'; // the person wants notifications on this device, also after logging in again
const flag = (v?: string) => { try { if (v === undefined) return localStorage.getItem(FLAG) === '1'; v ? localStorage.setItem(FLAG, v) : localStorage.removeItem(FLAG); } catch { /* private mode */ } return false; };
const current = async () => (await navigator.serviceWorker?.getRegistration())?.pushManager?.getSubscription() ?? null;
const bytes = (b64: string) => Uint8Array.from(atob(b64.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));

export async function pushState(): Promise<PushState> {
  if (!window.isSecureContext) return 'insecure';
  if (!('serviceWorker' in navigator) || !('PushManager' in window) || !('Notification' in window))
    return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1) ? 'ios' : 'unsupported';
  if (Notification.permission === 'denied') return 'blocked';
  return Notification.permission === 'granted' && (await current()) ? 'on' : 'off';
}

async function subscribe() {
  await navigator.serviceWorker.register('/sw.js');
  const reg = await navigator.serviceWorker.ready;
  const { key } = await api<{ key: string }>('/api/push/key');
  const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: bytes(key) });
  await api('/api/push', 'POST', { endpoint: sub.endpoint });
}
/** Call straight from a tap: iPhones only show the question then. */
export async function enablePush() {
  if (await Notification.requestPermission() !== 'granted') return;
  await (await current())?.unsubscribe(); // an old one may belong to another server key
  await subscribe(); flag('1');
}
/** After opening the app: this device now belongs to whoever is logged in. */
export async function syncPush() {
  if (!flag() || !['on', 'off'].includes(await pushState()) || Notification.permission !== 'granted') return;
  const sub = await current();
  if (sub) await api('/api/push', 'POST', { endpoint: sub.endpoint }); else await subscribe();
}
/** forget = the person turned it off; otherwise (logging out) it comes back at the next login. */
export async function stopPush(forget: boolean) {
  if (forget) flag('');
  const sub = await current(); if (!sub) return;
  await api('/api/push/off', 'POST', { endpoint: sub.endpoint }).catch(() => {});
  await sub.unsubscribe();
}
