import { fileURLToPath } from 'node:url'
import tailwindcss from '@tailwindcss/vite'
import react from '@vitejs/plugin-react'
import { defineConfig } from 'vitest/config'

/** Un téléphone a souvent un moteur web plus ancien : même lecteur PDF, prévu pour lui. */
const olderPdfjs = [
  { find: /^pdfjs-dist$/, replacement: fileURLToPath(new URL('node_modules/pdfjs-dist/legacy/build/pdf.mjs', import.meta.url)) },
  { find: /^pdfjs-dist\/(build|web)\//, replacement: fileURLToPath(new URL('node_modules/pdfjs-dist/legacy/$1/', import.meta.url)) },
]

export default defineConfig(({ mode }) => ({
  plugins: [react(), tailwindcss()],
  resolve: { alias: mode === 'phone' ? olderPdfjs : [] },
  server: {
    proxy: { '/api': process.env.STUDYHUB_API ?? 'http://localhost:8080' },
  },
  test: {
    environment: 'jsdom',
    setupFiles: './src/test-setup.ts',
  },
}))
