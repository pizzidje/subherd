/**
 * The only place where code says the app's name. What can't read it from here, such as a manifest, repeats it, and
 * brand.test.ts compares the two.
 */
export const APP_ID = 'subherd'
/** The name as people read it. */
export const APP_NAME = 'Subherd'
/** Names another folder for the app's data. */
export const HOME_VARIABLE = 'SUBHERD_HOME'
/** For tests: `1` opens the desktop app's window without taking the screen, and never a terminal. `hidden` does the same, and on a Mac nobody sees the window. */
export const BACKGROUND_VARIABLE = 'SUBHERD_BACKGROUND'
/** For tests: how long the extension goes on after its list and tab went out of sight, in milliseconds. */
export const GRACE_VARIABLE = 'SUBHERD_GRACE_MS'
/** The public repository of the project. What can't read it from here, such as a manifest, repeats it. */
export const REPOSITORY = 'https://github.com/pizzidje/subherd'
/** Where new versions appear. The apps only show it as text: none of them opens it or asks it anything. */
export const RELEASES: string = `${REPOSITORY}/releases`
