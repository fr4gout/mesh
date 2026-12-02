import { useRef, useState, type DragEvent, type ReactNode } from 'react';
import { api } from '../lib.ts';
import { useToast } from '../ui.tsx';

export type GoogleStatus = { connected: boolean; email: string; error: string; months: number; newest: string; sheetId: string; hasKey: boolean };

const LINKS = {
  project: 'https://console.cloud.google.com/projectcreate',
  sheetsApi: 'https://console.cloud.google.com/apis/library/sheets.googleapis.com',
  driveApi: 'https://console.cloud.google.com/apis/library/drive.googleapis.com',
  account: 'https://console.cloud.google.com/iam-admin/serviceaccounts/create',
  accounts: 'https://console.cloud.google.com/iam-admin/serviceaccounts',
};

function Step({ n, done, title, children }: { n: number; done: boolean; title: string; children: ReactNode }) {
  return (
    <section className="gstep">
      <div className={'gnum' + (done ? ' done' : '')} aria-hidden="true">{done ? '✓' : n}</div>
      <div><h3 style={{ marginBottom: 8 }}>{title}</h3>{children}</div>
    </section>
  );
}

/** Connects the app to the Google Sheet: sheet link, JSON key upload, sharing. */
export function GoogleSetup({ status, onChange, onContinue }: { status: GoogleStatus; onChange: (s: GoogleStatus) => void; onContinue?: () => void }) {
  const toast = useToast();
  const sheetUrl = status.sheetId ? `https://docs.google.com/spreadsheets/d/${status.sheetId}/edit` : '';
  const [url, setUrl] = useState(sheetUrl);
  const [busy, setBusy] = useState('');
  const [drag, setDrag] = useState(false);
  const file = useRef<HTMLInputElement>(null);

  const call = async (what: string, path: string, body?: object) => {
    setBusy(what);
    try { const s = await api<GoogleStatus>(path, 'POST', body ?? {}); onChange(s); if (s.connected) toast('Connected to the sheet'); }
    catch (e) { toast((e as Error).message, true); } finally { setBusy(''); }
  };
  const upload = async (f: File | undefined) => {
    if (!f) return;
    if (f.size > 20000) return toast('That file is too big to be a Google key', true);
    await call('key', '/api/google/key', { json: await f.text() });
  };
  const onDrop = (e: DragEvent) => { e.preventDefault(); setDrag(false); upload(e.dataTransfer.files[0]); };
  const copy = async () => { try { await navigator.clipboard.writeText(status.email); toast('Email copied'); } catch { toast('Select the email and copy it', true); } };

  return (
    <div className="gsetup">
      {status.connected
        ? <div className="note" style={{ background: 'var(--sage-t)', marginBottom: 16 }}>Connected to your sheet: {status.months} month tabs, newest is <b>{status.newest}</b>.</div>
        : status.error && status.hasKey && <div className="note" style={{ background: 'var(--clay-t)', marginBottom: 16 }} role="alert">{status.error}</div>}

      <Step n={1} done={!!status.sheetId} title="Your Google Sheet">
        <div className="row" style={{ alignItems: 'end' }}>
          <label className="f">Sheet link<input id="g-url" value={url} onChange={e => setUrl(e.target.value)} placeholder="https://docs.google.com/spreadsheets/d/…/edit" /></label>
          <div style={{ display: 'flex', gap: 8 }}>
            <button className="btn ghost" disabled={!url || url === sheetUrl || !!busy} onClick={() => call('sheet', '/api/google/sheet', { url })}>{busy === 'sheet' ? 'Saving…' : 'Save'}</button>
            {sheetUrl && <a className="btn ghost" href={sheetUrl} target="_blank" rel="noreferrer">Open sheet</a>}
          </div>
        </div>
      </Step>

      <Step n={2} done={status.hasKey && !/key/i.test(status.error)} title="Make a free Google key (about 5 minutes, once)">
        <ol className="gl">
          <li><a href={LINKS.project} target="_blank" rel="noreferrer">Create a project</a>, name it <b>new-house</b>, click Create.</li>
          <li>Turn on <a href={LINKS.sheetsApi} target="_blank" rel="noreferrer">Google Sheets API</a> and <a href={LINKS.driveApi} target="_blank" rel="noreferrer">Google Drive API</a> (click Enable on each).</li>
          <li><a href={LINKS.account} target="_blank" rel="noreferrer">Create a service account</a>: name <b>house-app</b>, click Create and continue, then Done.</li>
          <li>In <a href={LINKS.accounts} target="_blank" rel="noreferrer">Service accounts</a>, open house-app → <b>Keys</b> → <b>Add key</b> → <b>Create new key</b> → <b>JSON</b>. A file downloads.</li>
          <li>Drop that file here:</li>
        </ol>
        <div className={'drop' + (drag ? ' on' : '')} onDragOver={e => { e.preventDefault(); setDrag(true); }} onDragLeave={() => setDrag(false)} onDrop={onDrop}
          onClick={() => file.current?.click()} role="button" tabIndex={0} onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && file.current?.click()}>
          <input ref={file} type="file" accept=".json,application/json" hidden onChange={e => upload(e.target.files?.[0])} />
          <b>{busy === 'key' ? 'Checking the key…' : status.hasKey ? 'Key saved. Drop a new one to replace it' : 'Drop the .json key here, or click to choose it'}</b>
          <span className="muted small">It stays on this PC. It never goes to GitHub or the sheet.</span>
        </div>
      </Step>

      <Step n={3} done={status.connected} title="Share the sheet with the app">
        {status.email ? <>
          <p className="muted" style={{ marginBottom: 10 }}>In the sheet, click <b>Share</b>, paste this email, choose <b>Editor</b>, untick “Notify”, then <b>Share</b>.</p>
          <div className="email-box"><code>{status.email}</code><button className="btn sm" onClick={copy}>Copy</button></div>
          <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
            {sheetUrl && <a className="btn ghost" href={sheetUrl} target="_blank" rel="noreferrer">Open the sheet to share it</a>}
            <button className="btn" disabled={!!busy} onClick={() => call('check', '/api/google/check')}>{busy === 'check' ? 'Checking…' : 'I shared it, check now'}</button>
          </div>
        </> : <p className="muted">The email to share with appears here after step 2.</p>}
      </Step>

      {status.connected && onContinue && <button className="btn" style={{ width: '100%', marginTop: 8 }} onClick={onContinue}>Continue</button>}
    </div>
  );
}
