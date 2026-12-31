import { useEffect, useState } from 'react';
import { useApp } from '../App.tsx';
import { api, useResource, type Note } from '../lib.ts';
import { enablePush, pushState, stopPush, type PushState } from '../push.ts';
import { Icon, Sheet, Skeleton, useToast } from '../ui.tsx';

const WHY: Partial<Record<PushState, string>> = {
  blocked: 'Notifications are blocked for Mesh. Allow them in this browser’s site settings, then open Mesh again.',
  ios: 'On iPhone: tap Share, then “Add to Home Screen”. Open Mesh from that icon and allow notifications there. It needs iOS 16.4 or newer.',
  insecure: 'Notifications only work on the https:// address of Mesh.',
  unsupported: 'This browser can’t show notifications. Try Chrome, Edge, Firefox or Safari.',
};

/** Turns notifications on or off for this phone or computer. */
export function PushSwitch() {
  const toast = useToast();
  const [st, setSt] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState().then(setSt, () => setSt('unsupported')); }, []);
  const run = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast((e as Error).message || 'Could not change notifications', true); }
    setSt(await pushState()); setBusy(false);
  };
  if (!st) return null;
  if (st === 'on') return (
    <div className="push-row"><p><b>Notifications are on</b> for this device.</p>
      <div className="row"><button className="btn ghost sm" disabled={busy} onClick={() => run(async () => { await api('/api/push/test', 'POST'); toast('Test sent. It arrives in a few seconds.'); })}>Send a test</button>
        <button className="btn ghost sm" disabled={busy} onClick={() => run(() => stopPush(true))}>Turn off</button></div></div>);
  if (st === 'off') return (
    <div className="push-row"><p>Get told about approvals and closing times, even when Mesh is closed.</p>
      <button className="btn sm" disabled={busy} onClick={() => run(enablePush)}>{busy ? 'Turning on…' : 'Allow notifications'}</button></div>);
  return <div className="push-row"><p className="muted">{WHY[st]}</p></div>;
}

const ago = (t: number) => { const m = Math.round((Date.now() - t) / 60000); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }); };

export function Bell() {
  const { extras } = useApp();
  const [open, setOpen] = useState(false);
  const n = extras?.unread ?? 0;
  return (
    <>
      <button className="icon-btn bell" onClick={() => setOpen(true)} aria-label={n ? `Notifications, ${n} new` : 'Notifications'} title="Notifications"><Icon.bell />{n > 0 && <span className="tab-badge">{n > 9 ? '9+' : n}</span>}</button>
      <Sheet open={open} onClose={() => setOpen(false)} label="Notifications">{open && <NoteList onPick={() => setOpen(false)} />}</Sheet>
    </>
  );
}

function NoteList({ onPick }: { onPick: () => void }) {
  const { reloadExtras } = useApp();
  const notes = useResource<Note[]>('/api/notes', 0);
  const loaded = !!notes.data;
  // Marked read on the server once seen; the dots stay until this list is closed.
  useEffect(() => { if (loaded) api('/api/notes/read', 'POST').then(reloadExtras, () => {}); }, [loaded]);
  return (
    <>
      <h2>Notifications</h2>
      <PushSwitch />
      {notes.error ? <p className="hint bad">{notes.error}</p> : !notes.data ? <Skeleton h={160} /> : notes.data.length ? <ul className="notes">{notes.data.map(n => (
        <li key={n.id}><a href={'#' + n.link} className={n.read ? '' : 'new'} onClick={onPick}><b>{n.title}</b><time>{ago(n.at)}</time><span>{n.body}</span></a></li>))}</ul>
        : <p className="empty">Nothing yet. Approvals and reminders show up here.</p>}
    </>
  );
}
