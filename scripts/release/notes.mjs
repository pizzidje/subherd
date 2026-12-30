// The text of a release.
import { isTrial } from './project.mjs'
import { namesFor } from './files.mjs'

/** What the changelog says about a version, without its heading. */
function entryOf(changes, version) {
  const [, entry] = (changes ?? '').split(/^(?=## )/m).map((part) => /^## \[?v?([^\]\s]+)\]?[^\n]*\n([^]*)$/.exec(part)).find((found) => found?.[1] === version)?.slice(1) ?? []
  return entry?.trim()
}

/** `npmTag` is the one that this version gets on npm. Whoever names none there gets `latest`. */
export function notesFor({ version, extension, repository, isSigned, changes, npmTag }) {
  const [deb, arm, intel, windows, vsix, npm] = namesFor({ version, extension })
  return [
    ...(isTrial(version) ? ['**A trial. Do not publish it.**', ''] : []),
    entryOf(changes, version) || `CHANGELOG.md has no entry for ${version}. Write one here before you publish.`, '',
    '## Which file', '',
    `- Mac with an Apple chip: \`${arm}\``, `- Mac with an Intel chip: \`${intel}\``, `- Windows: \`${windows}\``, `- Ubuntu and Debian: \`${deb}\``,
    `- Terminal, with Node 22.12 or later: \`npm install -g subherd${npmTag === 'latest' ? '' : `@${npmTag}`}\`, or \`${npm}\``, `- VS Code: from its store, or \`${vsix}\``, '',
    isSigned ? 'The Mac app is signed, and Apple has checked it.' : "The Mac app is **not signed** in this version, and Apple has not checked it. So macOS will not open it just like that. Don't switch off a protection for it: take the terminal app or the VS Code extension until there is a signed one.",
    'The Windows installer is not signed, so Windows warns about it.', '',
    '## Is a file the right one', '',
    '`SHA256SUMS` lists the sum of every file. With the GitHub command line you can also see that a file was built here, from the source of this version:', '', '```', `gh attestation verify <file> --repo ${repository} --source-ref refs/tags/v${version}`, '```', '',
  ].join('\n')
}
