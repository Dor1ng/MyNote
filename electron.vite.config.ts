import { defineConfig, externalizeDepsPlugin } from 'electron-vite'
import react from '@vitejs/plugin-react'
import { resolve } from 'node:path'
import { cpSync, mkdirSync } from 'node:fs'

// Keep worker URLs and language filenames stable in dev and in app.asar.
const publicDir = resolve('node_modules/.cache/my-notes-static')
const media = resolve(publicDir, 'media')
mkdirSync(media, { recursive: true })
for (const path of [
  'pdfjs-dist/build/pdf.worker.min.mjs', 'pdfjs-dist/cmaps', 'pdfjs-dist/standard_fonts', 'pdfjs-dist/wasm',
  'tesseract.js/dist/worker.min.js', 'tesseract.js-core/tesseract-core-simd-lstm.wasm.js',
  ...['chi_sim', 'eng'].map(lang => '@tesseract.js-data/' + lang + '/4.0.0_best_int/' + lang + '.traineddata.gz')
]) {
  cpSync(resolve('node_modules', path), resolve(media, path.split('/').at(-1)!), { recursive: true })
}
for (const pkg of ['pdfjs-dist', 'tesseract.js', 'tesseract.js-core']) {
  cpSync(resolve('node_modules', pkg, pkg === 'tesseract.js' ? 'LICENSE.md' : 'LICENSE'), resolve(media, pkg + '-LICENSE'))
}

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()]
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    publicDir,
    resolve: {
      alias: {
        '@shared': resolve('src/shared'),
        '@renderer': resolve('src/renderer/src')
      }
    },
    plugins: [react()]
  }
})
