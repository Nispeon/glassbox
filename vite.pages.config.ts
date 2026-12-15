import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

function renameDemoHtmlToIndex(): Plugin {
  return {
    name: 'rename-demo-html-to-index',
    enforce: 'post',
    generateBundle(_options, bundle) {
      const demoAsset = bundle['demo.html'];
      if (demoAsset) {
        demoAsset.fileName = 'index.html';
        bundle['index.html'] = demoAsset;
        delete bundle['demo.html'];
      }
    },
  };
}

export default defineConfig({
  plugins: [react(), renameDemoHtmlToIndex()],
  base: './',
  build: {
    outDir: 'dist/pages',
    emptyOutDir: true,
    rollupOptions: {
      input: path.resolve(__dirname, 'demo.html'),
    },
  },
});
