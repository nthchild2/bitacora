import { defineConfig, searchForWorkspaceRoot } from 'vite';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  // while vault-kit is linked from a local folder, its code must use this app's copy of the libraries both share
  resolve: { dedupe: ['react', 'react-dom', 'd3-scale', 'd3-shape'] },
  server: {
    host: '127.0.0.1',
    port: 5173,
    proxy: { '/api': 'http://127.0.0.1:4317', '/files': 'http://127.0.0.1:4317' },
    // and the dev server must be allowed to hand out the kit's fonts from that folder
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), '../../vault-kit'] },
  },
});
