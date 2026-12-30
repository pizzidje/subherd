import { defineConfig } from 'vitest/config'

// Its own config, because these tests open a real VS Code: `npm run test:vscode`. On a Mac nobody sees it, except with TEST_WINDOWS=show.
// They test the extension as it is installed from the packed .vsix, which is made and installed first.
// GitHub's Windows stands still for up to 25 seconds now and then, and a test starts VS Code up to three times, which may take a minute each. So the whole test has longer than its parts, and the part that fails gets named.
// Each result is printed at once, and the run stops after eight failures: with a broken extension every test takes a minute or more, and the job would be cancelled before it says anything. Not earlier, because a second cause may show only later.
export default defineConfig({ test: {
  include: ['packages/vscode/test/*.vscode.ts'], globalSetup: ['packages/vscode/test/install-vsix.ts'], fileParallelism: false, testTimeout: 240_000, hookTimeout: 90_000,
  bail: 8, reporters: ['verbose', ...(process.env.GITHUB_ACTIONS ? ['github-actions'] : [])],
} })
