import react from '@vitejs/plugin-react'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vitest/config'

const isWindows = process.platform === 'win32'
const src = (path: string) => fileURLToPath(new URL(`packages/${path}`, import.meta.url))

export default defineConfig({
  plugins: [react()],
  // Keeps every test out of the folders of whoever runs it.
  // Windows starts programs and writes files several times slower. With a test for each processor, one of GitHub's now and then stood still for 15 seconds.
  test: { setupFiles: [src('engine/test/made-up-home.ts')], testTimeout: isWindows ? 60_000 : 5_000, ...(isWindows ? { maxWorkers: 2 } : {}) },
  resolve: {
    alias: [
      { find: '@subherd/engine/browser', replacement: src('engine/src/browser.ts') },
      { find: '@subherd/engine', replacement: src('engine/src/index.ts') },
      { find: '@subherd/host', replacement: src('host/src') },
    ],
  },
})
