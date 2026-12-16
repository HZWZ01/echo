import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  root: 'src/renderer',
  base: './',
  plugins: [react(), {
    name: 'echo-dev-hmr',
    apply: 'serve',
    transformIndexHtml(html) {
      return html.replace("connect-src 'self'", "connect-src 'self' ws://localhost:5183");
    },
  }],
  build: { outDir: '../../dist/renderer', emptyOutDir: true },
  server: { port: 5183, strictPort: true },
});
