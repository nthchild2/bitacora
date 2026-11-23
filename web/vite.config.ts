import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';

// the API server; the tests start one on another port
const api = process.env.BITACORA_API ?? 'http://127.0.0.1:4317';
// the lab report intake helper, which lives in the same process
const intake = process.env.BITACORA_INTAKE ?? 'http://127.0.0.1:4318';

export default defineConfig({
  plugins: [react()],
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': api, '/files': api, '/intake': intake },
  },
});
