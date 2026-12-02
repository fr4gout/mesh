import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from './App.tsx';
import './styles.css';

/** Opened from a QR code: swap the one-time code for a login before the app starts. */
async function claimQr() {
  const m = /^#(qr|card)=([\w-]+)/.exec(location.hash);
  if (!m) return;
  history.replaceState(null, '', location.pathname + location.search);
  try {
    const r = await fetch(m[1] === 'card' ? '/api/card-claim' : '/api/qr-claim', { method: 'POST', credentials: 'same-origin', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ t: m[2] }) });
    if (!r.ok) { const j = await r.json().catch(() => null); sessionStorage.setItem('mesh.qr', (j && j.error) || 'That QR code did not work. Make a new one.'); }
  } catch { sessionStorage.setItem('mesh.qr', 'Could not reach the PC. Is the phone on the house Wi-Fi?'); }
}

claimQr().finally(() => createRoot(document.getElementById('root')!).render(<StrictMode><App /></StrictMode>));
