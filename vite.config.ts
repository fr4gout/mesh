import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// The React app lives in client/; `npm run build` writes client/dist, which the server serves.
export default defineConfig({
  root: 'client',
  plugins: [react()],
  build: { outDir: 'dist', emptyOutDir: true },
  server: { proxy: { '/api': 'http://localhost:8080' } },
});
