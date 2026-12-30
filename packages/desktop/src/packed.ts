/**
 * Where a file of the app is for other programs. The packed app is one file, `app.asar`, that only the app itself can look into.
 * What Claude Code has to read lies in a folder beside it (`asarUnpack` in electron-builder.json).
 */
export const outsideArchive = (path: string) => path.replace(/^(.*[\\/]app\.asar)(?=[\\/])/, '$1.unpacked')
