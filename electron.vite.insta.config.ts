import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

/** Build do ARTHENA Insta (app irmão do ARTHENA Zap). Saída em out-insta/. */
export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: resolve('out-insta/main'),
      rollupOptions: {
        input: { index: resolve('src/insta/principal/index.ts') }
      }
    }
  },
  preload: {
    // Os dois preloads não podem dividir nenhum módulo local: em modo sandbox o Electron não carrega arquivos locais.
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: resolve('out-insta/preload'),
      rollupOptions: {
        input: {
          pagina: resolve('src/insta/pagina/preload.ts'),
          painel: resolve('src/insta/preload-painel.ts')
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].js'
        }
      }
    }
  },
  renderer: {
    root: resolve('src/insta/painel'),
    plugins: [react(), tailwindcss()],
    build: {
      outDir: resolve('out-insta/renderer'),
      rollupOptions: {
        input: resolve('src/insta/painel/index.html')
      }
    }
  }
});
