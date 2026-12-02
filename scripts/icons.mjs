// Writes the PNG app icons (stored as text so the repo stays text-only).
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const dir = new URL('../client/public/', import.meta.url);
mkdirSync(dir, { recursive: true });
const icons = JSON.parse(readFileSync(new URL('./icons.json', import.meta.url), 'utf8'));
for (const [name, b64] of Object.entries(icons)) writeFileSync(new URL(name, dir), Buffer.from(b64, 'base64'));
