import { expect, test } from 'vitest'
import { problemsOf } from '../../../scripts/try-npm-package.mjs'

const SENTENCE = 'Subherd needs Node 22.12 or later. You have 18.20.8.\n', old = { status: 1, stdout: '', stderr: SENTENCE }, fine = { status: 0, stdout: '1.0.0\n', stderr: '' }
test('an old Node has to say the plain sentence and nothing else', () => {
  expect(problemsOf('18.20.8', '1.0.0', old)).toEqual([])
  for (const wrong of [{ ...old, status: 0 }, { ...old, stderr: `SyntaxError\n${SENTENCE}` }, { ...old, stdout: '1.0.0\n' }, fine]) expect(problemsOf('18.20.8', '1.0.0', wrong)).toHaveLength(1)
  expect(problemsOf('22.11.0', '1.0.0', { ...old, stderr: SENTENCE.replace('18.20.8', '22.11.0') })).toEqual([])
})
test('a new one has to say the version', () => {
  for (const node of ['22.12.0', '24.0.0']) { expect(problemsOf(node, '1.0.0', fine)).toEqual([]); for (const wrong of [old, { ...fine, stdout: '2.0.0\n' }, { ...fine, stderr: 'x' }, { ...fine, status: 1 }]) expect(problemsOf(node, '1.0.0', wrong)).toHaveLength(1) }
})
