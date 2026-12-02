import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

/**
 * Safari before 17.5 (every iPhone 8 / X, which stop at iOS 16) ignores CSS light-dark(),
 * so most colours vanished there. At build time each light-dark(A, B) becomes a custom
 * property set to A for light and B for dark, following the system theme and the app's
 * own light/dark setting (data-theme on <html>). Only CSS files use light-dark().
 */
function lowerLightDark(): Plugin {
  const hash = (t: string) => { let h = 5381; for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) >>> 0; return h.toString(36); };
  return {
    name: 'lower-light-dark',
    enforce: 'pre',
    transform(code, id) {
      if (!/\.css($|\?)/.test(id) || !code.includes('light-dark(') || id.includes('node_modules')) return null;
      const pairs = new Map<string, [string, string]>();
      let out = '', i = 0;
      for (;;) {
        const at = code.indexOf('light-dark(', i);
        if (at < 0) { out += code.slice(i); break; }
        out += code.slice(i, at);
        let depth = 0, j = at + 'light-dark'.length, comma = -1;
        for (; j < code.length; j++) {
          const ch = code[j];
          if (ch === '(') depth++;
          else if (ch === ')') { depth--; if (depth === 0) break; }
          else if (ch === ',' && depth === 1 && comma < 0) comma = j;
        }
        if (comma < 0 || j >= code.length) throw new Error(`light-dark() without two values in ${id}`);
        const a = code.slice(at + 'light-dark('.length, comma).trim(), b = code.slice(comma + 1, j).trim();
        const name = '--ld-' + hash(a + '|' + b);
        pairs.set(name, [a, b]);
        out += `var(${name})`;
        i = j + 1;
      }
      const light = [...pairs].map(([n, [a]]) => `${n}: ${a};`).join(' ');
      const dark = [...pairs].map(([n, [, b]]) => `${n}: ${b};`).join(' ');
      const head = `:root { ${light} }\n@media (prefers-color-scheme: dark) { :root:not([data-theme=light]) { ${dark} } }\n:root[data-theme=dark] { ${dark} }\n`;
      return { code: head + out, map: null };
    },
  };
}

// The React app lives in client/; `npm run build` writes client/dist, which the server serves.
export default defineConfig({
  root: 'client',
  plugins: [lowerLightDark(), react()],
  build: {
    outDir: 'dist', emptyOutDir: true,
    // iPhone 8 / 8 Plus / X run at most iOS 16: build for Safari 15+ so CSS gets -webkit- prefixes.
    target: ['es2020', 'safari15', 'chrome100', 'firefox100'],
    cssTarget: ['safari15', 'chrome100', 'firefox100'],
  },
  server: { proxy: { '/api': 'http://localhost:8080' } },
});
