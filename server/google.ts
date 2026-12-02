// Google Sheets + Drive access with a service account. No npm packages:
// the JWT is signed with node:crypto and the REST API is called with fetch.
import { createSign } from 'node:crypto';
import { readFileSync } from 'node:fs';

export type GoogleConfig = {
  keyFile: string;
  sheetId: string;
  /** Overrides for testing against a fake API. */
  sheetsBase?: string;
  driveBase?: string;
  tokenUrl?: string;
};

export type Cell = string | number | boolean | null;
export type Grid = Cell[][];
type ValueRange = { range: string; values?: Grid };

export type Google = ReturnType<typeof makeGoogle>;

export const q = (title: string) => `'${title.replace(/'/g, "''")}'`;

export function makeGoogle(c: GoogleConfig) {
  const key = JSON.parse(readFileSync(c.keyFile, 'utf8')) as { client_email: string; private_key: string; token_uri?: string };
  const tokenUrl = c.tokenUrl ?? key.token_uri ?? 'https://oauth2.googleapis.com/token';
  const sheets = (c.sheetsBase ?? 'https://sheets.googleapis.com') + '/v4/spreadsheets/' + encodeURIComponent(c.sheetId);
  const drive = (c.driveBase ?? 'https://www.googleapis.com') + '/drive/v3/files/' + encodeURIComponent(c.sheetId);
  let token: { value: string; exp: number } | null = null;

  async function getToken(): Promise<string> {
    if (token && token.exp > Date.now() + 60_000) return token.value;
    const now = Math.floor(Date.now() / 1000);
    const b64 = (o: unknown) => Buffer.from(JSON.stringify(o)).toString('base64url');
    const head = b64({ alg: 'RS256', typ: 'JWT' });
    const claim = b64({
      iss: key.client_email,
      scope: 'https://www.googleapis.com/auth/spreadsheets https://www.googleapis.com/auth/drive.readonly',
      aud: tokenUrl, iat: now, exp: now + 3600,
    });
    const sig = createSign('RSA-SHA256').update(`${head}.${claim}`).sign(key.private_key, 'base64url');
    const res = await fetch(tokenUrl, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${head}.${claim}.${sig}` }),
    });
    if (!res.ok) throw new Error(`Google sign-in failed (${res.status}): ${await res.text()}`);
    const j = await res.json() as { access_token: string; expires_in: number };
    token = { value: j.access_token, exp: Date.now() + j.expires_in * 1000 };
    return token.value;
  }

  // Google allows 60 sheet reads per minute for this key. Stay under it so we never get 429.
  const READS_PER_MIN = 55;
  const reads: number[] = [];
  async function readSlot(): Promise<void> {
    for (;;) {
      const now = Date.now();
      while (reads.length && now - reads[0] > 60_000) reads.shift();
      if (reads.length < READS_PER_MIN) { reads.push(now); return; }
      await new Promise(r => setTimeout(r, 60_000 - (now - reads[0]) + 50));
    }
  }

  async function call(url: string, init: RequestInit = {}, raw = false): Promise<any> {
    const isRead = (init.method ?? 'GET') === 'GET' && url.startsWith(sheets);
    for (let attempt = 0; ; attempt++) {
      if (isRead) await readSlot();
      const res = await fetch(url, {
        ...init,
        headers: { authorization: `Bearer ${await getToken()}`, 'content-type': 'application/json', ...(init.headers ?? {}) },
      });
      if (res.ok) return raw ? Buffer.from(await res.arrayBuffer()) : res.json();
      // Quota is per minute, so keep waiting (about 45 s in total) before giving up.
      if (res.status === 429 && attempt < 5) {
        await new Promise(r => setTimeout(r, 1500 * 2 ** attempt + Math.random() * 500));
        continue;
      }
      if (res.status >= 500 && attempt < 4) {
        await new Promise(r => setTimeout(r, 400 * 2 ** attempt + Math.random() * 300));
        continue;
      }
      const text = await res.text();
      if (res.status === 429) throw new Error('Google is busy right now (too many reads this minute). Wait a minute and try again.');
      if (res.status === 403) throw new Error(`Google refused access. Share the sheet with ${key.client_email} as Editor. (${text.slice(0, 200)})`);
      throw new Error(`Google API ${res.status}: ${text.slice(0, 300)}`);
    }
  }

  return {
    email: key.client_email,
    /** Sheet tabs: title + numeric sheetId + hidden flag. */
    async tabs(): Promise<{ title: string; sheetId: number; index: number; hidden: boolean }[]> {
      const j = await call(`${sheets}?fields=sheets.properties(title,sheetId,index,hidden)`);
      return (j.sheets ?? []).map((s: any) => ({ title: s.properties.title, sheetId: s.properties.sheetId, index: s.properties.index, hidden: !!s.properties.hidden }));
    },
    async batchGet(ranges: string[], render: 'UNFORMATTED_VALUE' | 'FORMULA' = 'UNFORMATTED_VALUE'): Promise<Grid[]> {
      const p = new URLSearchParams({ valueRenderOption: render, dateTimeRenderOption: 'SERIAL_NUMBER', majorDimension: 'ROWS' });
      for (const r of ranges) p.append('ranges', r);
      const j = await call(`${sheets}/values:batchGet?${p}`);
      return (j.valueRanges as ValueRange[]).map(v => v.values ?? []);
    },
    async update(data: { range: string; values: Grid }[]): Promise<void> {
      if (!data.length) return;
      await call(`${sheets}/values:batchUpdate`, { method: 'POST', body: JSON.stringify({ valueInputOption: 'USER_ENTERED', data }) });
    },
    async clear(ranges: string[]): Promise<void> {
      await call(`${sheets}/values:batchClear`, { method: 'POST', body: JSON.stringify({ ranges }) });
    },
    async duplicate(sourceSheetId: number, newTitle: string, index: number): Promise<void> {
      await call(`${sheets}:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({ requests: [
          { duplicateSheet: { sourceSheetId, newSheetName: newTitle, insertSheetIndex: index } },
        ] }),
      });
    },
    async showTab(title: string, sheetId: number): Promise<void> {
      await call(`${sheets}:batchUpdate`, {
        method: 'POST',
        body: JSON.stringify({ requests: [{ updateSheetProperties: { properties: { sheetId, hidden: false, title }, fields: 'hidden' } }] }),
      });
    },
    /** Last edit time of the sheet (any user, any tab). Cheap; used to notice sheet edits fast. */
    async modifiedTime(): Promise<string> {
      const j = await call(`${drive}?fields=modifiedTime&supportsAllDrives=true`);
      return String(j.modifiedTime ?? '');
    },
    async exportXlsx(): Promise<Buffer> {
      const mime = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      return call(`${drive}/export?mimeType=${encodeURIComponent(mime)}`, {}, true);
    },
  };
}
