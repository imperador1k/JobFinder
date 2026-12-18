import { resolve } from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    strictPort: true,
    fs: {
      allow: [
        import.meta.dirname,
        resolve(import.meta.dirname, '../../packages/shared/dist'),
        resolve(import.meta.dirname, '../../node_modules'),
      ],
    },
    proxy: {
      '/api': {
        target: `http://127.0.0.1:${process.env.PORT || 4310}`,
        // Plays the part of Tailscale Serve. Production configuration rejects this identity.
        headers: { 'Tailscale-User-Login': 'developer@localhost' },
      },
    },
  },
});
