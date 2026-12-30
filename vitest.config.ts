import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const src = (path: string) => fileURLToPath(new URL(`packages/${path}`, import.meta.url))

export default defineConfig({
  plugins: [react()],
  // Keeps every test out of the folders of whoever runs it.
  test: { setupFiles: [src('engine/test/made-up-home.ts')] },
  resolve: {
    alias: [
      { find: '@subherd/engine/browser', replacement: src('engine/src/browser.ts') },
      { find: '@subherd/engine', replacement: src('engine/src/index.ts') },
      { find: '@subherd/host', replacement: src('host/src') },
    ],
  },
})
