import { defineConfig, loadEnv } from 'vite';
import react from '@vitejs/plugin-react';

// In development, relative /api requests are proxied to the backend so the
// browser only ever talks to the Vite origin (same-origin cookies, no CORS
// issues). Override the target with VITE_API_PROXY_TARGET when the backend
// is not on http://localhost:4000 (the committed backend/.env.example port;
// backend/src/config/env.js defaults PORT to 8000 when PORT is unset).
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), '');
  const target = (env.VITE_API_PROXY_TARGET || '').trim() || 'http://localhost:4000';

  return {
    plugins: [react()],
    server: {
      proxy: {
        '/uploads/items': { target, changeOrigin: false },
        '/api': {
          target,
          changeOrigin: false,
        },
      },
    },
    preview: {
      proxy: {
        '/uploads/items': { target, changeOrigin: false },
        '/api': {
          target,
          changeOrigin: false,
        },
      },
    },
  };
});
