import { resolve } from 'node:path';
import { defineConfig, externalizeDepsPlugin } from 'electron-vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// isolatedEntries (electron-vite 5) move o cursor do terminal sem checar se a saída é um terminal: fora de um terminal
// (saída redirecionada, automação) o build cairia. Os métodos só viram no-op quando a saída não é um terminal.
if (!process.stdout.isTTY) {
  for (const metodo of ['clearLine', 'moveCursor', 'cursorTo'] as const) {
    process.stdout[metodo] ??= () => true;
  }
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: resolve('out/main'),
      rollupOptions: {
        input: { index: resolve('src/desktop/index.ts') }
      }
    }
  },
  preload: {
    // Em modo sandbox o Electron não carrega arquivo local via require, então um módulo usado por dois preloads não pode
    // virar bloco compartilhado. isolatedEntries faz cada preload ser um arquivo completo: o módulo entra nos dois, copiado.
    plugins: [externalizeDepsPlugin()],
    build: {
      outDir: resolve('out/preload'),
      isolatedEntries: true,
      rollupOptions: {
        input: {
          whatsapp: resolve('src/whatsapp/preload.ts'),
          paginaInsta: resolve('src/insta/pagina/preload.ts'),
          painel: resolve('src/desktop/painel-preload.ts')
        },
        output: {
          format: 'cjs',
          entryFileNames: '[name].js'
        }
      }
    }
  },
  renderer: {
    root: resolve('src/painel'),
    plugins: [react(), tailwindcss()],
    build: {
      outDir: resolve('out/renderer'),
      rollupOptions: {
        input: resolve('src/painel/index.html')
      }
    }
  }
});
