// Fetches a VS Code for the window tests, and tells the next steps on GitHub where it is: node scripts/get-vscode.mjs <version|stable>
import { appendFileSync } from 'node:fs'
import { downloadAndUnzipVSCode } from '@vscode/test-electron'

const version = process.argv[2]
if (!/^(stable|\d+\.\d+\.\d+)$/.test(version ?? '')) { console.error('Usage: node scripts/get-vscode.mjs <version|stable>'); process.exit(1) }
const program = await downloadAndUnzipVSCode(version)
console.log(program)
if (process.env.GITHUB_ENV) appendFileSync(process.env.GITHUB_ENV, `VSCODE_APP=${program}\n`)
