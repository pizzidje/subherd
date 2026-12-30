import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import { APP_NAME } from '../engine/src/brand.js'

export default defineConfig({
  root: import.meta.dirname,
  plugins: [react(), { name: 'app-name', transformIndexHtml: (html) => html.replace('%APP_NAME%', APP_NAME) }],
  resolve: { alias: { '@subherd/engine/browser': fileURLToPath(new URL('../engine/src/browser.ts', import.meta.url)) } },
  build: { modulePreload: { polyfill: false } },
})
