import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import electron from 'vite-plugin-electron'

// Release builds only (the dev server needs inline scripts): the page may run only its own scripts and load nothing
// from the network. Everything the app shows comes from the main process over IPC.
const CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "connect-src 'none'",
  "frame-src 'none'",
].join('; ')

export default defineConfig({
  plugins: [
    react(),
    {
      name: 'hub-csp',
      apply: 'build',
      transformIndexHtml: (html: string) =>
        html.replace('<meta charset="UTF-8" />', `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${CSP}" />`),
    },
    electron([
      {
        entry: 'electron/main.ts',
        vite: {
          build: {
            outDir: 'dist-electron',
            sourcemap: false,
            rollupOptions: { external: ['electron', 'koffi'] },     // koffi carries native code: loaded at run time
          },
        },
      },
      {
        // the small program that types into a session's console (see electron/typer.ts)
        entry: 'electron/typer.ts',
        vite: { build: { outDir: 'dist-electron', sourcemap: false, rollupOptions: { external: ['koffi'] } } },
      },
      {
        entry: 'electron/preload.ts',
        onstart(options) { options.reload() },
        vite: { build: { outDir: 'dist-electron', sourcemap: false } },
      },
    ]),
  ],
  server: { port: 5183, strictPort: true },
  base: './',
  build: { outDir: 'dist', sourcemap: false },
})
