import type { App, BrowserWindow } from 'electron'
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { homedir, tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, test } from 'vitest'
import { outsideArchive } from '../src/packed.js'
import { goUnseen, howToShow } from '../src/unseen.js'

test('what other programs read is looked for beside the packed app, not in it', () => {
  expect(outsideArchive('/Applications/Subherd.app/Contents/Resources/app.asar/dist/addon')).toBe('/Applications/Subherd.app/Contents/Resources/app.asar.unpacked/dist/addon')
  expect(outsideArchive('C:\\Users\\José María\\Programs\\subherd\\resources\\app.asar\\dist\\addon')).toBe('C:\\Users\\José María\\Programs\\subherd\\resources\\app.asar.unpacked\\dist\\addon')
})
test('only the app itself counts, not a folder that somebody gave the same name', () => {
  expect(outsideArchive('/app.asar/x/app.asar/dist/addon')).toBe('/app.asar/x/app.asar.unpacked/dist/addon')
  for (const path of ['/work/packages/desktop/dist/addon', '/my-app.asar/dist/addon', '/app.asar.unpacked/dist/addon', '/app.asar2/dist/addon']) expect(outsideArchive(path)).toBe(path)
})

test('unseen: the app gets no icon and no keyboard before there is a window, and its windows are clear and let clicks through', () => {
  const said: string[] = [], hide = goUnseen({ setActivationPolicy: (policy: string) => { said.push(policy) } } as unknown as App)
  expect(said).toEqual(['prohibited'])
  hide({ setOpacity: (n: number) => { said.push(`opacity ${n}`) }, setIgnoreMouseEvents: (on: boolean) => { said.push(`ignores the mouse: ${on}`) } } as unknown as BrowserWindow)
  expect(said.slice(1)).toEqual(['opacity 0', 'ignores the mouse: true'])
})
test('the window hides only while the data lies in another folder than a person\'s own', () => {
  const HOME = join(homedir(), 'somewhere'), hidden = (home?: string, platform = 'darwin') => howToShow({ SUBHERD_BACKGROUND: 'hidden', ...(home === undefined ? {} : { SUBHERD_HOME: home }) }, platform)
  expect(hidden(HOME)).toBe('unseen'); expect(hidden(HOME, 'linux')).toBe('behind'); expect(hidden(HOME, 'win32')).toBe('behind')
  for (const home of [undefined, '', join(homedir(), '.subherd'), join(homedir(), 'x', '..', '.subherd')]) expect(hidden(home), home).toBe('seen')
  expect(howToShow({ SUBHERD_BACKGROUND: '1' }, 'darwin')).toBe('behind'); for (const value of [undefined, '', 'yes']) expect(howToShow({ SUBHERD_BACKGROUND: value, SUBHERD_HOME: HOME }, 'darwin')).toBe('seen')
})
test('a person\'s own folder is known by what it is, not by how it is written', () => {
  const dir = mkdtempSync(join(tmpdir(), 'shown-')), own = join(dir, '.subherd'), link = join(dir, 'link'), show = (home: string) => howToShow({ SUBHERD_BACKGROUND: 'hidden', SUBHERD_HOME: home }, 'darwin', own)
  try {
    expect(show(own)).toBe('seen'); expect(show(join(dir, 'other'))).toBe('unseen') // Neither is there yet.
    mkdirSync(own); mkdirSync(join(dir, 'other')); symlinkSync(own, link, 'junction'); expect(show(link)).toBe('seen'); expect(show(join(dir, 'other'))).toBe('unseen'); expect(show(join(dir, 'none'))).toBe('unseen')
    writeFileSync(join(dir, 'file'), ''); expect(show(join(dir, 'file', 'below'))).toBe('unseen') // Nothing can be there, and that must not end the app.
    const shouted = join(dir, '.SUBHERD'); expect(show(shouted)).toBe(existsSync(shouted) ? 'seen' : 'unseen')
  } finally { rmSync(dir, { recursive: true, force: true, maxRetries: 5 }) }
})
