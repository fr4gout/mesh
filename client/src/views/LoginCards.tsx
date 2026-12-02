import { useState, type CSSProperties } from 'react';
import { api, useResource } from '../lib.ts';
import { Avatar, ConfirmButton, Sheet, Skeleton, avatarUrl, useAvatar, useToast } from '../ui.tsx';
import { qrMatrix } from '../qr.ts';
import { APP, HOUSE } from '../brand.ts';

export type LoginCard = { id: number; display: string; username: string; member: string; role: string; url: string; made: string };

const qrPath = (text: string, q = 2) => {
  const m = qrMatrix(text); let d = '';
  m.forEach((row, y) => row.forEach((on, x) => { if (on) d += `M${x + q} ${y + q}h1v1h-1z`; }));
  return { d, n: m.length + q * 2 };
};
const svgString = (text: string) => { const { d, n } = qrPath(text); return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${n} ${n}" shape-rendering="crispEdges"><rect width="${n}" height="${n}" fill="#fff"/><path d="${d}" fill="#0B0B0B"/></svg>`; };
const esc = (t: string) => t.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]!));

function CardQr({ text }: { text: string }) {
  const { d, n } = qrPath(text);
  return <svg className="lc-qr" viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label="Login QR code"><rect width={n} height={n} fill="#fff" /><path d={d} fill="#0B0B0B" /></svg>;
}

/** Opens a print view of the cards (one or many), sized like ID cards. */
export function printCards(cards: LoginCard[], avatars: Record<string, number>) {
  const w = window.open('', '_blank', 'width=900,height=700');
  if (!w) return false;
  const one = (c: LoginCard) => {
    const name = c.member || c.display, v = avatars[name.trim().toLowerCase()];
    const ini = name.trim().split(/\s+/).map(x => x[0]).join('').slice(0, 2).toUpperCase();
    const av = v ? `<img class="av" src="${location.origin}${avatarUrl(name, v)}">` : `<span class="av">${esc(ini)}</span>`;
    return `<div class="card"><div class="top">${av}<div><b>${esc(c.display)}</b><small>@${esc(c.username)}</small></div></div>${svgString(c.url)}<p>Scan with the phone camera on the house Wi-Fi</p><footer>${esc(APP)} · ${esc(HOUSE)}</footer></div>`;
  };
  w.document.write(`<!doctype html><html><head><title>${esc(APP)} login cards</title><style>
    *{box-sizing:border-box;margin:0} body{font:14px/1.4 system-ui,-apple-system,"Segoe UI",sans-serif;color:#111;padding:10mm}
    .grid{display:grid;grid-template-columns:repeat(auto-fill,64mm);gap:6mm}
    .card{width:64mm;border:1px solid #bbb;border-radius:4mm;padding:5mm;break-inside:avoid;display:grid;gap:3mm}
    .top{display:flex;align-items:center;gap:3mm} .top b{display:block;font-size:15px} .top small{color:#666}
    .av{width:11mm;height:11mm;border-radius:50%;object-fit:cover;background:#111;color:#fff;display:grid;place-items:center;font-weight:700}
    svg{width:100%;height:auto;display:block} p{font-size:11px;color:#444;text-align:center} footer{font-size:10px;color:#888;text-align:center;letter-spacing:.06em;text-transform:uppercase}
    @page{margin:8mm}
  </style></head><body><div class="grid">${cards.map(one).join('')}</div><script>window.onload=()=>setTimeout(()=>window.print(),300)<\/script></body></html>`);
  w.document.close();
  return true;
}

/** Saves one card as a PNG (to send in WhatsApp or keep in photos). */
export async function saveCardImage(c: LoginCard) {
  const S = 2, W = 360 * S, H = 470 * S;
  const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
  const x = cv.getContext('2d')!;
  x.fillStyle = '#fff'; x.fillRect(0, 0, W, H);
  x.fillStyle = '#111'; x.font = `700 ${22 * S}px system-ui, -apple-system, "Segoe UI", sans-serif`; x.fillText(c.display, 24 * S, 44 * S);
  x.fillStyle = '#666'; x.font = `500 ${14 * S}px system-ui, sans-serif`; x.fillText('@' + c.username + '  ·  ' + HOUSE, 24 * S, 68 * S);
  const m = qrMatrix(c.url), q = 2, n = m.length + q * 2, size = 312 * S, cell = size / n, ox = 24 * S, oy = 88 * S;
  x.fillStyle = '#0B0B0B';
  m.forEach((row, yy) => row.forEach((on, xx) => { if (on) x.fillRect(Math.floor(ox + (xx + q) * cell), Math.floor(oy + (yy + q) * cell), Math.ceil(cell), Math.ceil(cell)); }));
  x.fillStyle = '#444'; x.font = `500 ${12.5 * S}px system-ui, sans-serif`; x.textAlign = 'center';
  x.fillText('Scan with the phone camera on the house Wi-Fi', W / 2, oy + size + 26 * S);
  x.fillStyle = '#999'; x.font = `600 ${11 * S}px system-ui, sans-serif`; x.fillText(`${APP} login card`.toUpperCase(), W / 2, oy + size + 48 * S);
  const a = document.createElement('a'); a.href = cv.toDataURL('image/png'); a.download = `${APP}-login-${c.username}.png`; a.click();
}

function Tile({ c, onReset, i, avatars }: { c: LoginCard; onReset: (c: LoginCard) => void; i: number; avatars: Record<string, number> }) {
  const toast = useToast();
  return (
    <article className="lc" style={{ '--i': i } as CSSProperties}>
      <div className="lc-shine" aria-hidden="true" />
      <header><Avatar name={c.member || c.display} size="lg" /><div className="lc-who"><b>{c.display}</b><span>@{c.username}</span></div><em className="lc-role">{c.role}</em></header>
      <div className="lc-code"><CardQr text={c.url} /></div>
      <div className="lc-btns">
        <button className="btn ghost sm" onClick={() => { if (!printCards([c], avatars)) toast('Allow pop-ups to print', true); }}>Print</button>
        <button className="btn ghost sm" onClick={() => saveCardImage(c)}>Save image</button>
      </div>
      <footer className="lc-foot"><span className="muted small">Made {c.made}</span><ConfirmButton className="btn danger sm lc-reset" onConfirm={() => onReset(c)}>Reset</ConfirmButton></footer>
    </article>
  );
}

/** Admin → Login cards */
export function LoginCards({ avatars }: { avatars: Record<string, number> }) {
  const toast = useToast();
  const list = useResource<LoginCard[]>('/api/cards', 0);
  const reset = async (c: LoginCard) => {
    try { await api(`/api/cards/${c.id}/reset`, 'POST'); await list.reload(); toast(`New card for ${c.display}. The old one no longer works.`); }
    catch (e) { toast((e as Error).message, true); }
  };
  return (
    <div className="lcs">
      <section className="card lcs-head">
        <div><h2>Login cards</h2><p className="muted small">Each person's own QR. Scanning it logs them in on their phone, any time. Keep the cards private: anyone holding one can open that account. Lost a card? Reset it and the old one stops working.</p></div>
        <button className="btn" disabled={!list.data?.length} onClick={() => { if (list.data && !printCards(list.data, avatars)) toast('Allow pop-ups to print', true); }}>Print all cards</button>
      </section>
      {!list.data ? <Skeleton h={320} /> : <div className="lc-grid">{list.data.map((c, i) => <Tile key={c.id + c.url} c={c} i={i} onReset={reset} avatars={avatars} />)}</div>}
    </div>
  );
}

/** My account → my own card */
export function MyCard({ open, onClose, avatars }: { open: boolean; onClose: () => void; avatars: Record<string, number> }) {
  const toast = useToast();
  const card = useResource<LoginCard>(open ? '/api/cards/me' : null, 0);
  const c = card.data;
  useAvatar(c?.member || c?.display || '');
  const reset = async () => {
    try { await api('/api/cards/me/reset', 'POST'); await card.reload(); toast('New card made. The old one no longer works.'); }
    catch (e) { toast((e as Error).message, true); }
  };
  return (
    <Sheet open={open} onClose={onClose} label="My login card">
      <div className="qr">
        <div className="qr-h"><h2>My login card</h2><p className="muted small">Your own QR that never expires. Print it or save it, then scan it with any phone on the house Wi-Fi.</p></div>
        {!c ? <Skeleton h={300} /> : <Tile c={c} i={0} onReset={reset} avatars={avatars} />}
        <p className="muted small">Keep it private: whoever has it can log in as you.</p>
        <button className="btn ghost" onClick={onClose}>Close</button>
      </div>
    </Sheet>
  );
}
