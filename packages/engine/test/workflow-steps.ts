// What the three workflows have to be, whole. Whoever changes one of them says it here a second time,
// so nothing gets into a job by accident or unseen. An action stands here by its name, and ACTIONS has its commit.
/** The only actions that may run, each in one version. Read a new commit from the action's own repository: git ls-remote https://github.com/actions/<name> */
export const ACTIONS: Record<string, { version: string; commit: string }> = {
  checkout: { version: 'v7.0.1', commit: '3d3c42e5aac5ba805825da76410c181273ba90b1' }, 'setup-node': { version: 'v7.2.0', commit: '8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce' },
  'upload-artifact': { version: 'v7.0.2', commit: 'cf430e030ddbb5b0abf93d22962f4752f3646cd9' }, 'download-artifact': { version: 'v8.0.2', commit: '9000827ccba6bdab643e8b6fd33ac0654aef8333' },
  attest: { version: 'v4.2.2', commit: '1e69f48acb82d1966a394da916b4c1698aa569d6' },
}

const from = (job: string, output: string) => `\${{ needs.${job}.outputs.${output} }}`, secret = (name: string) => `\${{ secrets.${name} }}`
const KEY = { GH_TOKEN: '${{ github.token }}' }, READ = { contents: 'read' }, LINUX = 'ubuntu-latest'

const checkout = { uses: 'checkout', with: { 'persist-credentials': false } }
const node = (version: number) => ({ uses: 'setup-node', with: { 'node-version': version, 'package-manager-cache': false } })
const fresh = [checkout, node(22)], packages = { run: 'npm ci --ignore-scripts' }, electron = { run: 'node node_modules/electron/install.js' }
const keep = (name: string, path: string) => ({ uses: 'upload-artifact', with: { name, path, 'if-no-files-found': 'error', 'retention-days': 7, 'compression-level': 0 } })
const fetch = (name: string, path: string) => ({ uses: 'download-artifact', with: { name, path } })
const takeApp = [fetch('app', 'handed'), { env: { SUM: from('app', 'sum') }, run: 'node scripts/release/app.mjs take handed/app.json' }]
const give = (part: string, folder: string) => ({ id: 'files', run: `node scripts/release/files.mjs give ${part} ${folder}` }), OWN = '${{ steps.files.outputs.sums }}'

const installer = (system: string, computer: string, end: string) => ({
  needs: ['check', 'test'], permissions: READ, 'runs-on': computer, 'timeout-minutes': 30, outputs: { sums: OWN },
  steps: [...fresh, packages, electron, { run: 'npm run build' }, { run: 'node packages/desktop/package.mjs' }, give(system, 'packages/desktop/release'), keep(system, `packages/desktop/release/*.${end}`), { env: { SUMS: OWN }, run: 'node scripts/try-installer.mjs packages/desktop/release' }],
})
const store = (name: string, { rights = {}, version = 22, kind = 'vsix', needsPackages = true, env, run }: { rights?: object; version?: number; kind?: string; needsPackages?: boolean; env: object; run: string }) => ({
  needs: 'check', environment: name, permissions: { ...READ, attestations: 'read', ...rights }, 'runs-on': LINUX, 'timeout-minutes': needsPackages ? 15 : 10,
  steps: [checkout, node(version), ...(needsPackages ? [packages] : []), { id: 'get', env: KEY, run: `node scripts/release/published.mjs ${kind} files` }, { env: { FILE: '${{ steps.get.outputs.file }}', ...env }, run }],
})
const shell = { run: { shell: 'bash' } }
/** In the tests npm may keep what it fetched: nothing from there gets to people. */
const cached = (version: number) => ({ uses: 'setup-node', with: { 'node-version': version, cache: 'npm' } }), onLinux = "runner.os == 'Linux'", elsewhere = "runner.os != 'Linux'"
const sandbox = { if: onLinux, run: 'sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0' }, SYSTEMS = ['macos-latest', 'windows-latest', LINUX], onEach = { 'runs-on': '${{ matrix.os }}' }

/** What somebody reads whose pull request goes to `main`. CONTRIBUTING.md and docs/releasing.md say it too. */
const NOT_TO_MAIN = 'Pull requests go to next, not to main. Edit this one, change its base to next, then close and reopen it.'

export const EXPECTED: Record<string, { [key: string]: unknown; jobs: Record<string, unknown> }> = {
  'release.yml': {
    name: 'Release', on: { push: { tags: ['v*'] } }, permissions: {}, concurrency: { group: 'release-${{ github.ref }}' }, defaults: shell,
    jobs: {
      check: {
        permissions: { ...READ, actions: 'read' }, 'runs-on': LINUX, 'timeout-minutes': 10,
        steps: [...fresh, { run: 'node scripts/release/tag.mjs' }, { env: KEY, run: 'node scripts/release/branches.mjs' }, { env: KEY, run: 'node scripts/release/environments.mjs mac-app' }, packages, { run: 'node scripts/release-check.mjs' }, { env: KEY, run: 'node scripts/release/addon.mjs' }],
      },
      test: { needs: 'check', permissions: READ, uses: './.github/workflows/test.yml' },
      app: {
        needs: 'check', permissions: READ, 'runs-on': LINUX, 'timeout-minutes': 10, outputs: { sum: '${{ steps.app.outputs.sum }}' },
        steps: [...fresh, packages, { run: 'npm run build' }, { id: 'app', run: 'node scripts/release/app.mjs give app.json' }, keep('app', 'app.json')],
      },
      mac: {
        needs: ['check', 'test', 'app'], environment: 'mac-app', permissions: READ, 'runs-on': 'macos-latest', 'timeout-minutes': 90, outputs: { signed: '${{ steps.build.outputs.signed }}', sums: OWN },
        steps: [
          ...fresh, ...takeApp, { run: 'npm ci --ignore-scripts --workspace packages/desktop --include-workspace-root=false' }, { run: 'node scripts/release/electron.mjs' },
          { id: 'build', env: Object.fromEntries(['CSC_LINK', 'CSC_KEY_PASSWORD', 'APPLE_API_KEY_BASE64', 'APPLE_API_KEY_ID', 'APPLE_API_ISSUER'].map((name) => [name, secret(name)])), run: 'exec node scripts/release/mac.mjs' },
          give('mac', 'packages/desktop/release'), keep('mac', 'packages/desktop/release/*.dmg'),
        ],
      },
      'mac-try': {
        needs: ['app', 'mac'], permissions: READ, strategy: { matrix: { os: ['macos-latest', 'macos-15-intel'] } }, 'runs-on': '${{ matrix.os }}', 'timeout-minutes': 30,
        steps: [...fresh, ...takeApp, packages, fetch('mac', 'installers'), { env: { SIGNED: from('mac', 'signed'), SUMS: from('mac', 'sums') }, run: 'node scripts/try-installer.mjs installers' }],
      },
      windows: installer('windows', 'windows-latest', 'exe'), linux: installer('linux', 'ubuntu-24.04', 'deb'),
      packages: {
        needs: ['check', 'test'], permissions: READ, 'runs-on': LINUX, 'timeout-minutes': 30, outputs: { sums: OWN },
        steps: [
          ...fresh, packages, { run: 'npm run package:terminal' }, { run: 'npm run package:vscode' },
          { run: 'mkdir packed\nnpm pack ./packages/terminal/package --pack-destination packed\nmv packages/vscode/subherd-*.vsix packed/\n' }, give('packages', 'packed'), keep('packages', 'packed/*'),
          { run: 'sudo sysctl -w kernel.apparmor_restrict_unprivileged_userns=0' }, { run: 'node scripts/get-vscode.mjs stable' }, { env: { SUMS: OWN }, run: 'TEST_VSIX="$(ls packed/*.vsix)" xvfb-run -a npm run test:vscode' },
          { env: { SUMS: OWN }, run: 'node scripts/try-npm-package.mjs packed/*.tgz' }, node(18), { env: { SUMS: OWN }, run: 'node scripts/try-npm-package.mjs packed/*.tgz' },
        ],
      },
      sums: {
        needs: ['mac', 'mac-try', 'windows', 'linux', 'packages'], permissions: { ...READ, 'id-token': 'write', attestations: 'write' }, 'runs-on': LINUX, 'timeout-minutes': 10, outputs: { sums: OWN },
        steps: [
          ...fresh, ...['mac', 'windows', 'linux', 'packages'].map((part) => fetch(part, `parts/${part}`)),
          { id: 'files', env: Object.fromEntries(['mac', 'windows', 'linux', 'packages'].map((part) => [part.toUpperCase(), from(part, 'sums')])), run: 'node scripts/release/files.mjs collect parts files' },
          { uses: 'attest', if: '${{ !github.event.repository.private }}', with: { 'subject-checksums': 'files/SHA256SUMS' } }, keep('release', 'files/*'),
        ],
      },
      draft: {
        needs: ['mac', 'sums'], permissions: { contents: 'write' }, 'runs-on': LINUX, 'timeout-minutes': 10,
        steps: [...fresh, fetch('release', 'files'), { env: { ...KEY, SIGNED: from('mac', 'signed'), SUMS: from('sums', 'sums') }, run: 'node scripts/release/draft.mjs files' }],
      },
    },
  },
  'publish.yml': {
    name: 'Stores', on: { release: { types: ['published'] } }, permissions: {}, defaults: shell,
    jobs: {
      check: {
        if: "github.repository == 'pizzidje/subherd'", permissions: { ...READ, actions: 'read' }, 'runs-on': LINUX, 'timeout-minutes': 10,
        steps: [...fresh, { env: KEY, run: 'node scripts/release/published.mjs check' }, { env: KEY, run: 'node scripts/release/environments.mjs npm marketplace open-vsx' }],
      },
      npm: store('npm', { rights: { 'id-token': 'write' }, version: 24, kind: 'npm', needsPackages: false, env: { TAG: '${{ steps.get.outputs.tag }}' }, run: 'npm publish "./$FILE" --tag "$TAG" --access public --ignore-scripts' }),
      marketplace: store('marketplace', { rights: { 'id-token': 'write' }, env: {}, run: 'npx --no -- vsce publish --oidc --packagePath "$FILE"' }),
      'open-vsx': store('open-vsx', { env: { OVSX_PAT: secret('OVSX_PAT') }, run: 'npx --no -- ovsx publish "$FILE"' }),
    },
  },
  'test.yml': {
    name: 'Tests', on: { push: { branches: ['main', 'next'] }, pull_request: null, workflow_call: null }, permissions: READ,
    jobs: {
      base: { permissions: {}, 'runs-on': LINUX, 'timeout-minutes': 5, steps: [{ if: "github.base_ref == 'main'", run: `echo "::error::${NOT_TO_MAIN}"\nexit 1\n` }] },
      addresses: {
        'runs-on': LINUX, 'timeout-minutes': 5,
        steps: [{ ...checkout, with: { ...checkout.with, 'fetch-depth': 0 } }, node(22), { if: '${{ !github.event.repository.private }}', run: 'node scripts/release/addresses.mjs' }],
      },
      test: {
        strategy: { 'fail-fast': false, matrix: { os: SYSTEMS } }, ...onEach, 'timeout-minutes': 45,
        steps: [checkout, cached(22), { run: 'npm ci' }, electron, { run: 'npm run typecheck' }, sandbox, { if: elsewhere, run: 'npm test' }, { if: onLinux, run: 'xvfb-run -a npm test' }],
      },
      vscode: {
        strategy: { 'fail-fast': false, matrix: { os: SYSTEMS, version: ['stable'], include: [{ os: LINUX, version: '1.101.0' }] } }, ...onEach, 'timeout-minutes': 20,
        steps: [checkout, cached(22), { run: 'npm ci' }, sandbox, { shell: 'bash', env: { VERSION: '${{ matrix.version }}' }, run: 'node scripts/get-vscode.mjs "$VERSION"' }, { if: elsewhere, run: 'npm run test:vscode' }, { if: onLinux, run: 'xvfb-run -a npm run test:vscode' }],
      },
      node: {
        'runs-on': LINUX, 'timeout-minutes': 10,
        steps: [checkout, cached(22), { run: 'npm ci' }, { run: 'npm run package:terminal' }, { run: 'npm pack ./packages/terminal/package' }, { run: 'node scripts/try-npm-package.mjs subherd-*.tgz' }, { uses: 'setup-node', with: { 'node-version': 18 } }, { run: 'node scripts/try-npm-package.mjs subherd-*.tgz' }],
      },
    },
  },
}
