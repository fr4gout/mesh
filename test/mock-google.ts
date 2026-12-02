// A small stand-in for the Google Sheets/Drive API, for testing without a real key.
// Usage: node --experimental-strip-types test/mock-google.ts grid.json 9999
import { createServer } from 'node:http';
import { readFileSync } from 'node:fs';

type Sheet = { title: string; sheetId: number; index: number; hidden: boolean; values: any[][]; formulas: any[][] };
const data = JSON.parse(readFileSync(process.argv[2], 'utf8')) as { sheets: Sheet[] };
const port = Number(process.argv[3] ?? 9999);
export const writes: any[] = [];
let modified = new Date().toISOString();
const touch = () => { modified = new Date().toISOString(); };

const colNum = (s: string) => s.split('').reduce((n, ch) => n * 26 + ch.charCodeAt(0) - 64, 0) - 1;
function parseRange(r: string) {
  const m = /^(?:'((?:[^']|'')+)'|([^!]+))!([A-Z]+)(\d+)(?::([A-Z]+)(\d+))?$/.exec(r);
  if (!m) throw new Error('bad range ' + r);
  const title = (m[1] ?? m[2]).replace(/''/g, "'");
  const sh = data.sheets.find(s => s.title === title);
  if (!sh) throw new Error('no sheet ' + title);
  const r1 = Number(m[4]) - 1, c1 = colNum(m[3]);
  const r2 = m[6] ? Number(m[6]) - 1 : r1, c2 = m[5] ? colNum(m[5]) : c1;
  return { sh, r1, c1, r2, c2 };
}
const serial = (iso: string) => Math.round(Date.parse(iso + 'T00:00:00Z') / 86400000) + 25569;
function evalSimple(f: string): number | null {
  if (!/^[-+*/().\d]+$/.test(f)) return null;
  try { return Function(`return (${f})`)() as number; } catch { return null; }
}
function setCell(sh: Sheet, r: number, c: number, v: any) {
  while (sh.values.length <= r) { sh.values.push([]); sh.formulas.push([]); }
  if (typeof v === 'string' && v.startsWith('=')) { sh.formulas[r][c] = v; const x = evalSimple(v.slice(1)); sh.values[r][c] = x ?? sh.values[r][c]; return; }
  if (typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v)) v = serial(v);
  else if (typeof v === 'string' && v !== '' && !Number.isNaN(Number(v))) v = Number(v);
  sh.formulas[r][c] = v === '' ? null : v; sh.values[r][c] = v === '' ? null : v;
}
function getRange(r: string, render: string) {
  const { sh, r1, c1, r2, c2 } = parseRange(r);
  const src = render === 'FORMULA' ? sh.formulas : sh.values;
  const rows: any[][] = [];
  for (let i = r1; i <= r2; i++) {
    const row: any[] = [];
    for (let j = c1; j <= c2; j++) { const v = src[i]?.[j]; row.push(v === null || v === undefined ? '' : v); }
    while (row.length && row[row.length - 1] === '') row.pop();
    rows.push(row);
  }
  while (rows.length && !rows[rows.length - 1].length) rows.pop();
  return { range: r, values: rows };
}

createServer(async (req, res) => {
  const url = new URL(req.url!, 'http://x');
  let body = ''; for await (const c of req) body += c;
  const json = (o: unknown, s = 200) => { res.writeHead(s, { 'content-type': 'application/json' }); res.end(JSON.stringify(o)); };
  try {
    if (url.pathname === '/token') return json({ access_token: 'test', expires_in: 3600 });
    // simulate someone editing the sheet in Google Sheets: POST /__edit {range, value}
    if (url.pathname === '/__edit') { const b = JSON.parse(body); const { sh, r1, c1 } = parseRange(b.range); setCell(sh, r1, c1, b.value); if (b.computed !== undefined) sh.values[r1][c1] = b.computed; touch(); return json({ ok: true }); }
    if (/\/drive\/v3\/files\/[^/]+$/.test(url.pathname)) return json({ modifiedTime: modified });
    if (url.pathname.endsWith('/export')) { res.writeHead(200); return res.end(Buffer.from('PK fake xlsx')); }
    if (url.pathname.endsWith('/values:batchGet')) {
      const render = url.searchParams.get('valueRenderOption') ?? 'UNFORMATTED_VALUE';
      return json({ valueRanges: url.searchParams.getAll('ranges').map(r => getRange(r, render)) });
    }
    if (url.pathname.endsWith('/values:batchUpdate')) {
      const b = JSON.parse(body); writes.push(b);
      for (const d of b.data) { const { sh, r1, c1 } = parseRange(d.range); d.values.forEach((row: any[], i: number) => row.forEach((v, j) => setCell(sh, r1 + i, c1 + j, v))); }
      console.log('WRITE', JSON.stringify(b.data)); touch();
      return json({});
    }
    if (url.pathname.endsWith('/values:batchClear')) {
      const b = JSON.parse(body);
      for (const r of b.ranges) { const { sh, r1, c1, r2, c2 } = parseRange(r); for (let i = r1; i <= r2; i++) for (let j = c1; j <= c2; j++) setCell(sh, i, j, ''); }
      console.log('CLEAR', JSON.stringify(b.ranges)); touch();
      return json({});
    }
    if (url.pathname.endsWith(':batchUpdate')) {
      const b = JSON.parse(body);
      for (const rq of b.requests) {
        if (rq.duplicateSheet) {
          const src = data.sheets.find(s => s.sheetId === rq.duplicateSheet.sourceSheetId)!;
          const idx = rq.duplicateSheet.insertSheetIndex;
          data.sheets.forEach(s => { if (s.index >= idx) s.index++; });
          data.sheets.push({ ...structuredClone(src), title: rq.duplicateSheet.newSheetName, sheetId: 5000 + data.sheets.length, index: idx, hidden: false });
          console.log('DUPLICATE', rq.duplicateSheet.newSheetName);
        }
      }
      return json({});
    }
    if (/\/v4\/spreadsheets\/[^/]+$/.test(url.pathname)) {
      return json({ sheets: data.sheets.slice().sort((a, b) => a.index - b.index).map(s => ({ properties: { title: s.title, sheetId: s.sheetId, index: s.index, hidden: s.hidden } })) });
    }
    json({ error: 'unknown ' + url.pathname }, 404);
  } catch (e) { json({ error: String(e) }, 400); }
}).listen(port, () => console.log('mock google on', port));
