import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { SECURITY_HEADERS } from './security-headers';

/** Netlify reads response headers from a `_headers` file in the published folder. */
const netlifyHeaders = (): Plugin => ({
  name: 'netlify-headers',
  apply: 'build',
  generateBundle() {
    const lines = Object.entries(SECURITY_HEADERS).map(([k, v]) => `  ${k}: ${v}`);
    this.emitFile({ type: 'asset', fileName: '_headers', source: `/*\n${lines.join('\n')}\n` });
  },
});

export default defineConfig({
  plugins: [react(), netlifyHeaders()],
  server: { proxy: { '/api': `http://127.0.0.1:${process.env.PORT ?? 8787}` } },
});
