import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import path from 'path';
import {defineConfig} from 'vite';

export default defineConfig(() => {
  const disableHmr = process.env.DISABLE_HMR === 'true';

  return {
    plugins: [react(), tailwindcss()],
    resolve: {
      alias: {
        '@': path.resolve(__dirname, '.'),
      },
    },
    server: {
      // HMR is disabled in AI Studio via DISABLE_HMR env var.
      // File watching is disabled when HMR is off to prevent flickering during agent edits.
      hmr: !disableHmr,
      // Ignore local runtime state so API writes do not create reload loops.
      watch: disableHmr
        ? null
        : {
            ignored: ['**/db.json', '**/dist/**', '**/node_modules/**'],
          },
    },
  };
});
