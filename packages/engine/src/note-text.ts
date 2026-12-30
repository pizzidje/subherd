import { APP_NAME } from './brand.js'
import { FAILED_TIMES } from './thresholds.js'

/** Everything that the app says to a running agent. Fixed sentences only: nothing from a log may ever get in here. */
const LESSON = ' For the dashboard, write one plain line in a normal message before your final report: [[lesson]] and then, in one sentence, what would have prevented this, such as something missing in your instructions or in your task. Leave it out if nothing would have. It must not change how you do the task or what you report.'
/** How each note starts, which is also how the app finds it in the log. */
export const NOTE_START = `Note from ${APP_NAME}, the dashboard that the user has installed: `
export const FAILING_NOTE = `${NOTE_START}this call has now failed ${FAILED_TIMES} times in this run with the same input.${LESSON}`
/** Announces the note, or an agent takes it for foreign text. */
export const ANNOUNCEMENT = `${APP_NAME}, the dashboard that the user has installed, adds a note to a call's result when the same call keeps failing. The note asks for one line that starts with [[lesson]].`
export const REMINDER = `In a recent run in this project, this agent made the same failing call ${FAILED_TIMES} times.`
