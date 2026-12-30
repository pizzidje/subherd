import { readFile, readdir, realpath, stat } from 'node:fs/promises'
import { basename, join, sep } from 'node:path'
import type { CustomAgent } from './feedback.js'
import { shorten } from './words.js'

const LARGEST = 256 * 1024

/** The name in the header between two lines of dashes, or else the file's own name. */
function nameIn(text: string, file: string): string {
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? ''
  const name = /^name:(.*)$/m.exec(header)?.[1]?.trim().replace(/^(["'])(.*)\1$/, '$2')
  return shorten(name || basename(file, '.md'))
}

/** For real paths. */
const isInside = (path: string, folder: string) => path.startsWith(folder.endsWith(sep) ? folder : folder + sep)

/**
 * The agent files in a folder. The user's own folder and the files in it may be links to anywhere, because only the user puts them there.
 * A project may come from somebody else, who could point at any file of the user. So there the folder must really be inside the project,
 * and each file inside the folder.
 */
async function agentsIn(dir: string, project?: string): Promise<CustomAgent[]> {
  const [root, within] = await Promise.all([dir, project ?? dir].map((path) => realpath(path).catch(() => null)))
  if (!root || !within || (project !== undefined && !isInside(root, within))) return []
  const files = (await readdir(root).catch(() => [])).filter((f) => f.endsWith('.md'))
  return (await Promise.all(files.map(async (f): Promise<CustomAgent[]> => {
    try {
      const path = await realpath(join(root, f))
      if (project !== undefined && !isInside(path, root)) return []
      const file = await stat(path)
      if (!file.isFile() || file.size > LARGEST) return []
      // Some systems don't record when a file was made.
      return [{ name: nameIn(await readFile(path, 'utf8'), f), addedAt: file.birthtimeMs || file.mtimeMs }]
    } catch { return [] }
  }))).flat()
}

const ofUser = (claudeDir: string) => agentsIn(join(claudeDir, 'agents'))
/** A path that starts like this is a computer in the network on Windows, and the app looks at none. The path comes from a log. */
const NETWORK = /^[\\/]{2}/
const ofProject = async (project: string) => (NETWORK.test(project) ? [] : agentsIn(join(project, '.claude', 'agents'), project))

/** Agents the user wrote, for every project and for the given ones. The newest file counts when a name appears twice. */
export async function readCustomAgents(claudeDir: string, projects: string[]): Promise<CustomAgent[]> {
  const all = (await Promise.all([ofUser(claudeDir), ...projects.map(ofProject)])).flat()
  const byName = new Map<string, CustomAgent>()
  for (const a of all) if (a.addedAt >= (byName.get(a.name)?.addedAt ?? 0)) byName.set(a.name, a)
  return [...byName.values()]
}
