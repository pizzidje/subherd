// packages/engine/src/note-hook-main.ts
import { text } from "node:stream/consumers";

// packages/engine/src/note-hook.ts
import { lstat, open as open2 } from "node:fs/promises";
import { basename as basename2, dirname as dirname3, isAbsolute, join as join6 } from "node:path";

// packages/engine/src/data-folder.ts
import { readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { basename, dirname, join as join2, resolve } from "node:path";

// packages/engine/src/addon-state.ts
import { homedir } from "node:os";
import { join } from "node:path";

// packages/engine/src/brand.ts
var APP_ID = "subherd";
var APP_NAME = "Subherd";
var HOME_VARIABLE = "SUBHERD_HOME";
var REPOSITORY = "https://github.com/pizzidje/subherd";
var RELEASES = `${REPOSITORY}/releases`;

// packages/engine/src/files.ts
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
var LARGEST = 5 * 1024 * 1024;
var isMissing = (error) => error.code === "ENOENT";
async function readOrdinary(path, largest = LARGEST) {
  const file = await stat(path);
  if (!file.isFile()) throw Object.assign(new Error("This is no ordinary file"), { code: "EISDIR" });
  if (file.size > largest) throw Object.assign(new Error("This file is too large"), { code: "EFBIG" });
  return readFile(path);
}

// packages/engine/src/addon-state.ts
var ID = `${APP_ID}@${APP_ID}`;
function pluginsDirOf(claudeDir, env = process.env, home = homedir()) {
  const named = env.CLAUDE_CODE_PLUGIN_CACHE_DIR;
  return named ? named.replace(/^~(?=$|[\\/])/, () => home) : join(claudeDir, "plugins");
}

// packages/engine/src/data-folder.ts
var MOST_LINKS = 40;
function placeOf(path, links = 0) {
  const missing = [];
  for (let at = resolve(path); ; at = dirname(at)) {
    try {
      return { real: realpathSync.native(at), missing };
    } catch {
    }
    let target;
    try {
      target = resolve(realpathSync.native(dirname(at)), readlinkSync(at));
    } catch {
    }
    if (target !== void 0 && links < MOST_LINKS) return placeOf(join2(target, ...missing), links + 1);
    if (dirname(at) === at) return { real: at, missing };
    missing.unshift(basename(at));
  }
}
function isSame(a, b) {
  if (a === b) return true;
  try {
    const x = statSync(a, { bigint: true }), y = statSync(b, { bigint: true });
    return x.ino !== 0n && x.ino === y.ino && x.dev === y.dev;
  } catch {
    return false;
  }
}
var plain = (name) => name.normalize("NFC").toLowerCase();
function isWithin(inner, outer) {
  if (outer.missing.length) return isSame(inner.real, outer.real) && outer.missing.every((name, i) => inner.missing[i] !== void 0 && plain(inner.missing[i]) === plain(name));
  for (let at = inner.real; ; at = dirname(at)) {
    if (isSame(at, outer.real)) return true;
    if (dirname(at) === at) return false;
  }
}
function claudeFolders(env = process.env, home = homedir2()) {
  const usual = join2(home, ".claude"), named = env.CLAUDE_CONFIG_DIR || usual;
  return [named, usual, pluginsDirOf(named, env, home)];
}
var OURS = ["addon", "desktop", "notes", "open", "ratings", "summaries"];
function whyRefused(dataDir, folders = claudeFolders()) {
  const theirs = folders.map((folder) => placeOf(folder)), isClaudes = (place) => theirs.some((folder) => isWithin(place, folder) || isWithin(folder, place));
  if (isClaudes(placeOf(dataDir))) return `${APP_NAME} can't start, because its data folder is Claude Code's own folder, or is in it or around it: set ${HOME_VARIABLE} to another folder.`;
  const link = OURS.find((name) => isClaudes(placeOf(join2(dataDir, name))));
  return link && `${APP_NAME} can't start, because "${link}" in its data folder is a link to Claude Code's own folder, or into it or around it: remove that link.`;
}

// packages/engine/src/ids.ts
var isId = (v) => typeof v === "string" && /^[\w-][\w.@-]{0,199}$/.test(v);

// packages/engine/src/tokens.ts
function addTokens(a, b) {
  return {
    input: a.input + b.input,
    output: a.output + b.output,
    cacheRead: a.cacheRead + b.cacheRead,
    cacheWrite5m: a.cacheWrite5m + b.cacheWrite5m,
    cacheWrite1h: a.cacheWrite1h + b.cacheWrite1h
  };
}
var NO_TOKENS = { input: 0, output: 0, cacheRead: 0, cacheWrite5m: 0, cacheWrite1h: 0 };
var totalOf = (t) => t.input + t.output + t.cacheRead + t.cacheWrite5m + t.cacheWrite1h;

// packages/engine/src/format.ts
function formatCount(n) {
  if (n < 1e3) return String(n);
  if (n < 999500) return `${Math.round(n / 1e3)}k`;
  return n < 99995e4 ? `${(n / 1e6).toFixed(1)}M` : `${(n / 1e9).toFixed(1)}B`;
}

// packages/engine/src/thresholds.ts
var MINUTE = 6e4;
var DAY = 24 * 60 * MINUTE;
var FAILED_TIMES = 3;
var STUCK_AFTER = 10 * MINUTE;
var SAME_PROBLEM_RUNS = 3;
var PERIOD = 30 * DAY;

// packages/engine/src/note-text.ts
var LESSON = " For the dashboard, write one plain line in a normal message before your final report: [[lesson]] and then, in one sentence, what would have prevented this, such as something missing in your instructions or in your task. Leave it out if nothing would have. It must not change how you do the task or what you report.";
var NOTE_START = `Note from ${APP_NAME}, the dashboard that the user has installed: `;
var FAILING_NOTE = `${NOTE_START}this call has now failed ${FAILED_TIMES} times in this run with the same input.${LESSON}`;
var ANNOUNCEMENT = `${APP_NAME}, the dashboard that the user has installed, adds a note to a call's result when the same call keeps failing. The note asks for one line that starts with [[lesson]].`;
var REMINDER = `In a recent run in this project, this agent made the same failing call ${FAILED_TIMES} times.`;
var STOP_START = `${APP_NAME} stopped this agent at the user's token limit: `;
var stopReason = (used, limit) => `${STOP_START}it has used ${formatCount(used)} tokens, and the limit for one run is ${formatCount(limit)}. Don't continue it or start it again without asking the user.`;

// packages/engine/src/checklist.ts
var MAX_STEPS = 20;
var LONGEST_LESSON = 300;
var LESSON_LINE = /^\[\[lesson\]\](.*)$/;
function* outsideCode(lines) {
  let fence = "";
  for (const [i, line] of lines.entries()) {
    const marks = /^\s*(`{3,}|~{3,})(.*)$/s.exec(line);
    if (!fence && marks) {
      fence = marks[1];
      continue;
    }
    if (fence) {
      if (marks?.[1].startsWith(fence) && !marks[2].trim()) fence = "";
      continue;
    }
    yield i;
  }
}
function* plainLines(text2) {
  const lines = text2.split(/\r?\n/);
  for (const i of outsideCode(lines)) yield lines[i];
}
function lessonIn(text2) {
  let lesson;
  for (const line of plainLines(text2)) lesson = LESSON_LINE.exec(line)?.[1] ?? lesson;
  lesson = lesson?.replace(/\s+/g, " ").trim();
  if (!lesson) return void 0;
  return lesson.length > LONGEST_LESSON ? `${firstOf(lesson, LONGEST_LESSON)}\u2026` : lesson;
}
function withoutLessons(text2) {
  const parts = text2.split(/(?<=\n)/), lines = parts.map((p) => p.replace(/\r?\n$/, ""));
  for (const i of outsideCode(lines)) if (LESSON_LINE.test(lines[i])) parts[i] = "";
  return parts.join("");
}
function updateChecklist(prev, text2) {
  let list = prev;
  for (const line of plainLines(text2)) {
    const plan = /^\[\[plan\]\](.*)$/.exec(line);
    if (plan) {
      const steps = plan[1].split("|").map((s) => s.trim()).filter(Boolean);
      const same = list !== void 0 && steps.join("|") === list.steps.join("|");
      if (steps.length >= 2 && steps.length <= MAX_STEPS && !same) list = { steps, current: 0, revised: list !== void 0 };
      continue;
    }
    const step = /^\[\[step (\d+)\/(\d+)\]\]/.exec(line);
    if (step && list) {
      const n = Number(step[1]);
      if (Number(step[2]) === list.steps.length && n >= 1 && n <= list.steps.length) list = { ...list, current: n };
    }
  }
  return list;
}

// packages/engine/src/status.ts
var MINUTE2 = 6e4;
var QUIET_AFTER = 2 * MINUTE2;
var LONG_STEP_AFTER = 5 * MINUTE2;
var ENDED_AFTER = 60 * MINUTE2;
var ENDED_AFTER_IN_CALL = 180 * MINUTE2;

// packages/engine/src/words.ts
var LONGEST_TEXT = 200;
var firstOf = (s, most) => s.slice(0, most).replace(/[\ud800-\udbff]$/, "");
var shorten = (s) => s.length > LONGEST_TEXT ? `${firstOf(s, LONGEST_TEXT)}\u2026` : s;

// packages/engine/src/rows.ts
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var count = (v) => typeof v === "number" && v > 0 && v < 1e9 ? v : 0;
var str = (v, fallback) => typeof v === "string" ? v : fallback;
function readUsage(usage) {
  const split = isObj(usage.cache_creation) ? usage.cache_creation : null;
  return {
    input: count(usage.input_tokens),
    output: count(usage.output_tokens),
    cacheRead: count(usage.cache_read_input_tokens),
    cacheWrite5m: split ? count(split.ephemeral_5m_input_tokens) : count(usage.cache_creation_input_tokens),
    cacheWrite1h: split ? count(split.ephemeral_1h_input_tokens) : 0
  };
}
var INTERRUPTED = /^\[Request interrupted by user( for tool use)?\]$/;
function isAutomatic({ isMeta, origin }) {
  const from = isObj(origin) ? origin.kind : void 0;
  return isMeta === true && from !== "coordinator" && from !== "peer";
}
function readNote({ type, hookEvent, toolUseID, content }, base) {
  if (type !== "hook_additional_context" || hookEvent !== "PostToolUseFailure") return null;
  if (!Array.isArray(content) || !content.every((c) => typeof c === "string") || !content[0]?.startsWith(NOTE_START)) return null;
  return { ...base, kind: "note", ...typeof toolUseID === "string" ? { callId: toolUseID } : {} };
}
var readStop = ({ type, message }, base) => type === "hook_stopped_continuation" && typeof message === "string" && message.includes(STOP_START) ? { ...base, kind: "interrupted", atLimit: true } : null;
function parseRow(line) {
  let row;
  try {
    row = JSON.parse(line);
  } catch {
    return null;
  }
  if (!isObj(row)) return null;
  const at = typeof row.timestamp === "string" ? Date.parse(row.timestamp) : NaN;
  if (Number.isNaN(at)) return null;
  const base = { at, ...typeof row.cwd === "string" ? { cwd: row.cwd } : {} };
  if (row.type === "attachment") return isObj(row.attachment) ? readStop(row.attachment, base) ?? readNote(row.attachment, base) : null;
  const { message } = row;
  if (!isObj(message) || row.type !== "user" && row.type !== "assistant") return null;
  const blocks = Array.isArray(message.content) ? message.content.filter(isObj) : [];
  const texts = typeof message.content === "string" ? [message.content] : blocks.filter((b) => b.type === "text" && typeof b.text === "string").map((b) => b.text);
  if (row.type === "user") {
    const results = blocks.filter((b) => b.type === "tool_result" && typeof b.tool_use_id === "string");
    if (!results.length && INTERRUPTED.test(texts.join("\n"))) return { ...base, kind: "interrupted" };
    return results.length ? { ...base, kind: "tool-results", results: results.map((b) => ({ id: b.tool_use_id, isError: b.is_error === true })) } : { ...base, kind: "prompt", text: texts.join("\n"), automatic: isAutomatic(row) };
  }
  const usage = isObj(message.usage) ? message.usage : {};
  const toolUses = blocks.filter((b) => b.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string").map((b) => ({ id: b.id, name: shorten(b.name), input: isObj(b.input) ? b.input : {} }));
  return {
    ...base,
    kind: "response",
    messageId: str(message.id, ""),
    model: str(message.model, "unknown"),
    speed: str(usage.speed, "standard"),
    usage: readUsage(usage),
    usageKnown: typeof usage.output_tokens === "number",
    texts,
    toolUses,
    stopReason: typeof message.stop_reason === "string" ? message.stop_reason : null,
    apiError: row.isApiErrorMessage === true
  };
}

// packages/engine/src/tracker.ts
import { createHash } from "node:crypto";
var HANDBACK = "SubagentHandback";
var LONGEST_ABOUT = 200;
var LONGEST_MESSAGE = 2e3;
var LONGEST_REQUEST = 5e3;
var MOST_MESSAGES = 200;
var MARKS = /^\[\[(?:plan|step \d+\/\d+)\]\].*$/gm;
var RunTracker = class {
  rounds = [];
  /** Every counted response in the order it was read, so totals can be kept up to date without starting over. */
  uses = [];
  cwd;
  /** Kept for the whole log, because one message is written as several rows. */
  seenMessages = /* @__PURE__ */ new Set();
  calls = /* @__PURE__ */ new Map();
  openCalls = [];
  lastText = "";
  /**
   * When the agent last ended its turn without handing back. That alone doesn't mean it finished: after a cut-off response
   * or while a background task runs, Claude Code continues the same work minutes later. A new request does end the round.
   */
  turnEndedAt;
  push(row) {
    this.cwd ??= row.cwd;
    let round = this.rounds.at(-1);
    if (row.kind === "note") {
      if (round) round.note ??= { at: row.at, ...row.callId === void 0 ? {} : { callId: row.callId }, ...stepOf(round) };
      return;
    }
    if (row.kind === "interrupted") {
      if (round && round.closedAt === void 0) {
        round.interruptedAt = row.at;
        if (row.atLimit) round.stoppedAtLimit = true;
        round.lastActivityAt = Math.max(round.lastActivityAt, row.at);
      }
      return;
    }
    if (row.kind === "prompt" && !row.automatic && round) round.closedAt ??= this.turnEndedAt ?? round.interruptedAt;
    if (!round || row.kind === "prompt" && round.closedAt !== void 0) round = this.open(row.at);
    if (row.kind === "prompt" && !row.automatic) round.request ??= cut(row.text.trim(), LONGEST_REQUEST);
    round.lastActivityAt = Math.max(round.lastActivityAt, row.at);
    if (row.kind !== "tool-results") round.interruptedAt = void 0;
    if (row.kind === "prompt" || row.kind === "response" && !(row.messageId && this.seenMessages.has(row.messageId))) round.stoppedAtLimit = void 0;
    if (row.kind === "tool-results") {
      for (const { id, isError } of row.results) {
        const call = this.calls.get(id);
        if (call && call.isError === void 0) {
          call.endedAt = row.at;
          call.isError = isError;
        }
      }
    } else if (row.kind === "response") {
      this.addResponse(round, row);
    }
  }
  /** Adds usage recorded outside the log to the round it happened in. False if it was already counted. */
  addUse(use) {
    const round = this.rounds.findLast((r) => r.startedAt <= use.at) ?? this.rounds[0];
    if (!round || this.seenMessages.has(use.messageId)) return false;
    this.count(round, use);
    return true;
  }
  count(round, use) {
    this.seenMessages.add(use.messageId);
    round.responses.push(use);
    this.uses.push(use);
  }
  open(at) {
    const round = { index: this.rounds.length, startedAt: at, lastActivityAt: at, toolCalls: [], responses: [], said: [], endedOnApiError: false };
    this.rounds.push(round);
    this.lastText = "";
    this.turnEndedAt = void 0;
    return round;
  }
  addResponse(round, row) {
    if (!row.messageId || !this.seenMessages.has(row.messageId)) {
      for (const call of this.openCalls) call.endedAt ??= row.at;
      this.openCalls = [];
      this.count(round, { messageId: row.messageId, at: row.at, model: row.model, speed: row.speed, usage: row.usage, ...row.usageKnown || row.apiError ? {} : { unknownUsage: true } });
    }
    round.endedOnApiError = row.apiError;
    for (const text2 of row.texts) {
      follow(round, text2);
      readLesson(round, text2);
      const rest = withoutLessons(text2);
      if (rest.trim()) this.lastText = rest;
      const message = rest.replace(MARKS, "").trim();
      if (message) round.said.push({ at: row.at, text: cut(message, LONGEST_MESSAGE), ...stepOf(round) });
      if (round.said.length > MOST_MESSAGES) {
        round.said.shift();
        round.saidBefore = (round.saidBefore ?? 0) + 1;
      }
    }
    for (const use of row.toolUses) this.addToolUse(round, use, row.at);
    const handback = row.toolUses.find((u) => u.name === HANDBACK);
    const endedTurn = !handback && row.stopReason === "end_turn" && !row.apiError;
    const report = handback?.input.message;
    if (typeof report === "string") readLesson(round, report);
    if (handback) round.closedAt = row.at;
    this.turnEndedAt = endedTurn ? row.at : void 0;
    if (handback || endedTurn) {
      const handed = typeof report === "string" ? withoutLessons(report) : "";
      round.result = (handed.trim() ? handed : this.lastText) || void 0;
    } else if (round.closedAt === void 0) {
      round.result = void 0;
    }
  }
  addToolUse(round, use, at) {
    if (use.name === HANDBACK || this.calls.has(use.id)) return;
    const call = {
      id: use.id,
      name: use.name,
      startedAt: at,
      inputHash: fingerprintOf(use),
      ...targetOf(use),
      ...aboutOf(use),
      ...linesOf(use),
      ...stepOf(round)
    };
    this.calls.set(use.id, call);
    this.openCalls.push(call);
    round.toolCalls.push(call);
  }
};
function follow(round, text2) {
  const before = round.checklist, list = round.checklist = updateChecklist(before, text2);
  if (list && list !== before) round.step = list.current ? { number: list.current, name: list.steps[list.current - 1] } : void 0;
}
function readLesson(round, text2) {
  const lesson = lessonIn(text2);
  if (lesson) round.lesson = copyOf(lesson);
}
var fingerprintOf = ({ name, input }) => {
  const { description, ...rest } = input;
  return createHash("sha256").update(JSON.stringify(name === "Bash" || name === "PowerShell" ? rest : input)).digest("hex");
};
var stepOf = ({ step }) => step ? { step } : {};
var FILE_TOOLS = /* @__PURE__ */ new Set(["Read", "Edit", "MultiEdit", "Write", "NotebookEdit", "NotebookRead"]);
function targetOf({ name, input }) {
  const file = input.file_path ?? input.notebook_path;
  if (FILE_TOOLS.has(name)) return typeof file === "string" && !file.includes("://") ? { target: file } : {};
  if (name === "Bash" && typeof input.command === "string") {
    const program = /^\s*(?:\w+=(?:"[^"\\$`]*"|'[^']*'|[\w./:@%+,-]*)\s+)*([\w./~+-]+)(?=\s|;|$)/.exec(input.command)?.[1];
    if (program) return { target: copyOf(program) };
  }
  return {};
}
var linesIn = (text2) => typeof text2 === "string" && text2 ? text2.replace(/\r?\n$/, "").split("\n") : [];
function changeOf(before, after) {
  const most = Math.min(before.length, after.length);
  let start = 0, end2 = 0;
  while (start < most && before[start] === after[start]) start++;
  while (end2 < most - start && before.at(-1 - end2) === after.at(-1 - end2)) end2++;
  return { added: after.length - start - end2, removed: before.length - start - end2 };
}
function linesOf({ name, input }) {
  const lines = name === "Write" ? changeOf([], linesIn(input.content)) : name === "Edit" && !input.replace_all ? changeOf(linesIn(input.old_string), linesIn(input.new_string)) : void 0;
  return lines && lines.added + lines.removed ? { lines } : {};
}
var ABOUT = { Bash: "description", Grep: "pattern", Glob: "pattern", WebSearch: "query", Agent: "description", Task: "description", Skill: "skill" };
var siteOf = (url) => typeof url === "string" && URL.canParse(url) ? new URL(url).hostname : void 0;
function aboutConnected({ action_summary, description, query, action, element, url }) {
  const steps = [action, element].filter((s) => typeof s === "string").join(" ").replaceAll("_", " ");
  return [action_summary, description, query, steps].find((s) => typeof s === "string" && s) ?? siteOf(url);
}
function aboutOf({ name, input }) {
  const about = name.startsWith("mcp__") ? aboutConnected(input) : name === "WebFetch" ? siteOf(input.url) : Object.hasOwn(ABOUT, name) ? input[ABOUT[name]] : void 0;
  const text2 = typeof about === "string" ? about.replace(/\s+/g, " ").trim() : "";
  return text2 ? { about: cut(text2, LONGEST_ABOUT) } : {};
}
var copyOf = (part) => Buffer.from(part).toString();
var cut = (text2, most) => text2.length > most ? `${copyOf(firstOf(text2, most))}\u2026` : text2;

// packages/engine/src/note-rule.ts
var LOOKING = /* @__PURE__ */ new Set(["Read", "Grep", "Glob", "WebSearch", "WebFetch", "ToolSearch", "TodoWrite"]);
var LOOKING_COMMAND = /^(?:(?:ls|cat|head|tail|grep|rg|wc|pwd|echo|which|cd|sort|stat|file|tree|sleep|true)|git\s+(?:status|log|diff|show))(?!\S)/;
var DOUBTFUL = /[<>`(){}]/;
var DOUBTFUL_OPTION = /(?:^|\s)(?:-(?!-)\S*o|--(?:o|(?:pre|hostname-bin)(?![\w-])))/;
function onlyLooks({ name, input: { command } }) {
  if (LOOKING.has(name)) return true;
  if (name !== "Bash" && name !== "PowerShell" || typeof command !== "string" || DOUBTFUL.test(command) || command.replaceAll("&&", "").includes("&")) return false;
  const parts = command.split(/&&|\|\||[;|\r\n]/).map((part) => part.trim()).filter(Boolean);
  return parts.length > 0 && parts.every((part) => LOOKING_COMMAND.test(part) && !DOUBTFUL_OPTION.test(part.replace(/["'\\]/g, "")));
}
function keepsFailing(lines, call) {
  const fingerprint = fingerprintOf(call), isSame2 = (use) => use.name === call.name && fingerprintOf(use) === fingerprint;
  const waiting = /* @__PURE__ */ new Map(), answered = /* @__PURE__ */ new Set();
  let failed = /* @__PURE__ */ new Set();
  for (const line of lines) {
    const row = parseRow(line);
    if (row?.kind === "prompt" && !row.automatic) {
      failed = /* @__PURE__ */ new Set();
      waiting.clear();
    } else if (row?.kind === "response") {
      for (const use of row.toolUses) if (!answered.has(use.id)) waiting.set(use.id, use);
    } else if (row?.kind === "tool-results") for (const { id, isError } of row.results) {
      if (answered.has(id)) continue;
      const use = waiting.get(id);
      waiting.delete(id);
      answered.add(id);
      if (!isError) {
        if (!use || isSame2(use) || !onlyLooks(use)) failed = /* @__PURE__ */ new Set();
      } else if (use && isSame2(use)) failed.add(id);
    }
  }
  if (failed.add(call.id).size < FAILED_TIMES) return false;
  return [...waiting.values()].every((use) => use.id === call.id || isSame2(use) || onlyLooks(use));
}

// packages/engine/src/note-store.ts
import { createHash as createHash2 } from "node:crypto";
import { access, mkdir as mkdir2, readdir, rm as rm2, stat as stat2, writeFile as writeFile2 } from "node:fs/promises";
import { join as join3 } from "node:path";
var isRecord = (name) => isId(/^[0-9a-f]{16}-(.+)\.json$/.exec(name)?.[1]);
var TOLD = ".told";
var DAY2 = 24 * 60 * 6e4;
var NoteStore = class {
  constructor(dataDir, now = Date.now) {
    this.now = now;
    this.dir = join3(dataDir, "notes");
  }
  now;
  dir;
  has(who) {
    return access(join3(this.dir, nameOf(who))).then(() => true, () => false);
  }
  /** True for one caller only, who then gives the note. When the record can't be written, nobody may. */
  async claim(who) {
    try {
      await mkdir2(this.dir, { recursive: true, mode: 448 });
      await create(join3(this.dir, nameOf(who)), JSON.stringify({ version: 1, at: this.now() }));
      return true;
    } catch {
      return false;
    }
  }
  /** Whether this run starts with the reminder: once for each note, and always when several runs got one. */
  async remind(who) {
    try {
      const own = nameOf(who), others = (await this.records()).filter((name) => name.startsWith(`${keyOf(who)}-`) && name !== own);
      const recent = [];
      for (const name of others) if (!await this.isOld(name).catch(() => true)) recent.push(name);
      if (recent.length >= SAME_PROBLEM_RUNS) return true;
      for (const name of recent) if (await create(join3(this.dir, name + TOLD), "").then(() => true, () => false)) return true;
    } catch {
    }
    return false;
  }
  /** Deletes old records. It can take its time, so whoever claimed gives the note first. */
  async cleanUp() {
    for (const name of await this.records().catch(() => [])) {
      if (!await this.isOld(name).catch(() => false)) continue;
      try {
        for (const file of [name + TOLD, name]) await rm2(join3(this.dir, file), { force: true });
      } catch {
      }
    }
  }
  async records() {
    return (await readdir(this.dir, { withFileTypes: true })).filter((e) => e.isFile() && isRecord(e.name)).map((e) => e.name);
  }
  /** Also when its time is more than a day ahead: then a clock was wrong, and it would stay for ever. */
  async isOld(name) {
    const path = join3(this.dir, name), text2 = (await readOrdinary(path)).toString();
    let at;
    try {
      at = JSON.parse(text2)?.at;
    } catch {
    }
    const age = this.now() - (typeof at === "number" ? at : (await stat2(path)).mtimeMs);
    return age > PERIOD || age < -DAY2;
  }
};
var keyOf = ({ project, agentType }) => createHash2("sha256").update(JSON.stringify([project, agentType])).digest("hex").slice(0, 16);
var nameOf = (who) => `${keyOf(who)}-${who.runId}.json`;
var create = (path, text2) => writeFile2(path, text2, { flag: "wx", mode: 384 });

// packages/engine/src/run-tokens.ts
import { readdir as readdir2 } from "node:fs/promises";
import { dirname as dirname2, join as join4 } from "node:path";

// packages/engine/src/tail.ts
import { open, stat as stat3 } from "node:fs/promises";
import { setImmediate as nextTurn } from "node:timers/promises";
var CHUNK = 1024 * 1024;
var NEWLINE = 10;
var REMEMBERED = 256;
var LONGEST_LINE = 50 * 1024 * 1024;
var FileTail = class {
  constructor(path, handlers) {
    this.path = path;
    this.handlers = handlers;
  }
  path;
  handlers;
  offset = 0;
  /** Bytes of the last, still unfinished line. Kept as bytes so split characters survive. */
  partial = [];
  /** How long that line is so far. One that is too long isn't kept, and the next line counts again. */
  length = 0;
  /** The last bytes before `offset`. A file that has others there is a new one, even if it is longer. */
  before = Buffer.alloc(0);
  running;
  again = false;
  /** True when the last read didn't work, for example because the file was locked. */
  failed = false;
  /** Resolves once everything written before this call has been delivered. */
  read() {
    if (this.running) {
      this.again = true;
      return this.running;
    }
    this.running = this.run().finally(() => {
      this.running = void 0;
    });
    return this.running;
  }
  async run() {
    do {
      this.again = false;
      await this.readNew();
    } while (this.again);
  }
  async readNew() {
    let file;
    this.failed = true;
    try {
      if (!(await stat3(this.path)).isFile()) return;
      file = await open(this.path, "r");
    } catch {
      return;
    }
    try {
      const { size } = await file.stat();
      if (size < this.offset) this.startAgain();
      while (this.offset < size) {
        const known = this.before.length;
        const { bytesRead, buffer } = await file.read(Buffer.allocUnsafe(known + Math.min(CHUNK, size - this.offset)), 0, null, this.offset - known);
        const read = buffer.subarray(0, bytesRead);
        if (!read.subarray(0, known).equals(this.before)) {
          this.startAgain();
          continue;
        }
        if (bytesRead === known) break;
        this.offset += bytesRead - known;
        this.before = Buffer.from(read.subarray(-REMEMBERED));
        this.split(read.subarray(known));
        await nextTurn();
      }
      this.failed = false;
    } catch {
    } finally {
      await file.close().catch(() => {
      });
    }
  }
  startAgain() {
    this.offset = 0;
    this.partial = [];
    this.length = 0;
    this.before = Buffer.alloc(0);
    this.handlers.onReset();
  }
  split(chunk) {
    let start = 0;
    for (let end2 = chunk.indexOf(NEWLINE); end2 !== -1; end2 = chunk.indexOf(NEWLINE, start)) {
      const piece = chunk.subarray(start, end2);
      const line = this.partial.length ? Buffer.concat([...this.partial, piece]) : piece;
      const isTooLong = this.length > LONGEST_LINE;
      this.partial = [];
      this.length = 0;
      start = end2 + 1;
      if (!isTooLong) this.handlers.onLine(line.toString("utf8"));
    }
    this.length += chunk.length - start;
    if (this.length > LONGEST_LINE) this.partial = [];
    else if (start < chunk.length) this.partial.push(chunk.subarray(start));
  }
};

// packages/engine/src/compactions.ts
var CompactionReader = class {
  found = [];
  requests = /* @__PURE__ */ new Map();
  push(line) {
    let row;
    try {
      row = JSON.parse(line);
    } catch {
      return;
    }
    if (typeof row?.uuid !== "string") return;
    const { sent, came } = row.attachment ?? {};
    const from = sent?.from?.runs?.[0]?.first;
    const request = typeof from === "string" && typeof sent.model === "string" ? { model: sent.model, from } : this.requests.get(row.parentUuid);
    if (!request) return;
    this.requests.set(row.uuid, request);
    const at = Date.parse(row.timestamp);
    if (!came?.usage || typeof came.requestId !== "string" || Number.isNaN(at)) return;
    const { speed } = came.usage;
    this.found.push({
      from: request.from,
      use: { messageId: came.requestId, at, model: request.model, speed: typeof speed === "string" ? speed : "standard", usage: readUsage(came.usage) }
    });
  }
};
var CompactionLog = class {
  reader = new CompactionReader();
  tail;
  constructor(path) {
    this.tail = new FileTail(path, { onLine: (l) => this.reader.push(l), onReset: () => {
    } });
  }
  read() {
    return this.tail.read();
  }
  assign(logs) {
    const waiting = this.reader.found.filter((c) => !logs.some((l) => l.addCompaction(c)));
    this.reader.found.splice(0, Infinity, ...waiting);
  }
};

// packages/engine/src/totals.ts
var RunningTotal = class {
  tokens = NO_TOKENS;
  /** Some response said its tokens in a shape that can't be read, so the sum is short. */
  unknownUsage = false;
  add(use) {
    this.unknownUsage ||= use.unknownUsage === true;
    this.tokens = addTokens(this.tokens, use.usage);
  }
};

// packages/engine/src/settings-shape.ts
var DEFAULT_SETTINGS = { tokenLimit: null, agentTokenLimits: {}, hideBuiltIn: false, mascots: {}, dismissed: [], addonOfferClosed: false, agentNotes: true, limitAsked: false, notify: true, stopAtLimit: false };
var MOST_DISMISSED = 1e3;
var isObj2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isLimit = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
var isBoolean = (v) => typeof v === "boolean";
function mascotOf(v) {
  if (!isObj2(v)) return null;
  const parts = ["body", "colour", "accessory", "activity"].flatMap((k) => typeof v[k] === "string" ? [[k, v[k]]] : []);
  return parts.length ? Object.fromEntries(parts) : null;
}
function readSettings(raw) {
  const d = DEFAULT_SETTINGS;
  return {
    tokenLimit: isLimit(raw.tokenLimit) ? raw.tokenLimit : d.tokenLimit,
    agentTokenLimits: isObj2(raw.agentTokenLimits) ? Object.fromEntries(Object.entries(raw.agentTokenLimits).filter((e) => isLimit(e[1]))) : {},
    hideBuiltIn: isBoolean(raw.hideBuiltIn) ? raw.hideBuiltIn : d.hideBuiltIn,
    mascots: isObj2(raw.mascots) ? Object.fromEntries(Object.entries(raw.mascots).flatMap(([name, v]) => {
      const m = mascotOf(v);
      return m ? [[name, m]] : [];
    })) : {},
    dismissed: Array.isArray(raw.dismissed) ? raw.dismissed.filter((s) => typeof s === "string").slice(-MOST_DISMISSED) : [],
    addonOfferClosed: isBoolean(raw.addonOfferClosed) ? raw.addonOfferClosed : d.addonOfferClosed,
    agentNotes: raw.agentNotes === void 0 ? d.agentNotes : raw.agentNotes === true,
    limitAsked: isBoolean(raw.limitAsked) ? raw.limitAsked : d.limitAsked,
    notify: isBoolean(raw.notify) ? raw.notify : d.notify,
    stopAtLimit: raw.stopAtLimit === true
  };
}
var limitOf = (s, agentType) => Object.hasOwn(s.agentTokenLimits, agentType) ? s.agentTokenLimits[agentType] : s.tokenLimit;

// packages/engine/src/board.ts
var FINISHED_FOR = 12 * 36e5;

// packages/engine/src/live-run.ts
var UNREADABLE_AFTER = 20;
var LiveLog = class {
  constructor(path) {
    this.path = path;
    this.tail = new FileTail(path, {
      onLine: (line) => {
        this.lines++;
        for (const [, id] of line.matchAll(/"uuid":"([^"]+)"/g)) this.ids.add(copyOf(id));
        const row = parseRow(line);
        if (row) {
          this.recognised++;
          this.version++;
          this.tracker.push(row);
        }
      },
      onReset: () => {
        this.tracker = new RunTracker();
        this.total = new RunningTotal();
        this.lines = this.recognised = this.counted = 0;
        this.version++;
      }
    });
  }
  path;
  tracker = new RunTracker();
  /** Goes up on every new row, so results can be cached until something changes. */
  version = 0;
  lines = 0;
  recognised = 0;
  total = new RunningTotal();
  counted = 0;
  tail;
  ids = /* @__PURE__ */ new Set();
  compactions = [];
  async read() {
    await this.tail.read();
    this.countCompactions();
  }
  /** False when the compaction belongs to another log. */
  addCompaction({ from, use }) {
    if (!this.ids.has(from)) return false;
    this.compactions.push(use);
    this.countCompactions();
    return true;
  }
  countCompactions() {
    for (const use of this.compactions) if (this.tracker.addUse(use)) this.version++;
  }
  getTotals() {
    const { uses } = this.tracker;
    for (; this.counted < uses.length; this.counted++) this.total.add(uses[this.counted]);
    return this.total;
  }
  get failed() {
    return this.tail.failed;
  }
  get unreadable() {
    return this.lines >= UNREADABLE_AFTER && this.recognised === 0;
  }
  get usageUnknown() {
    return this.getTotals().unknownUsage;
  }
};

// packages/engine/src/run-tokens.ts
async function tokensIn(log, compactions, limit = Infinity) {
  const run2 = new LiveLog(log), others = new CompactionLog(compactions), mine = [];
  await Promise.all([run2.read(), others.read()]);
  if (run2.failed || run2.unreadable) return null;
  const own = totalOf(run2.getTotals().tokens);
  others.assign([{ addCompaction: (c) => run2.addCompaction(c) && mine.push(c) > 0 }]);
  const all = totalOf(run2.getTotals().tokens);
  return own <= limit && all > limit && await isShared(mine, log) ? own : all;
}
async function isShared(compactions, log) {
  const folder = dirname2(log), logs = (await readdir2(folder)).filter((name) => /^agent-.*\.jsonl$/.test(name)).map((name) => join4(folder, name));
  for (const path of [...logs, `${dirname2(folder)}.jsonl`]) {
    if (path === log) continue;
    const other = new LiveLog(path);
    await other.read();
    if (compactions.some((c) => other.addCompaction(c))) return true;
  }
  return false;
}

// packages/engine/src/summaries.ts
import { homedir as homedir3 } from "node:os";
import { join as join5 } from "node:path";
var defaultDataDir = () => process.env[HOME_VARIABLE] || join5(homedir3(), `.${APP_ID}`);

// packages/engine/src/note-hook.ts
var LONGEST_TYPE = 200;
var MOST_READ = 5 * 1024 * 1024;
async function answer(input, { dataDir = defaultDataDir(), now = Date.now, later } = {}) {
  try {
    if (!isObj2(input)) return "";
    const { hook_event_name: event, agent_id: runId, session_id: session, agent_type: agentType, transcript_path: mainLog } = input;
    if (!isId(runId) || !isId(session) || typeof agentType !== "string" || agentType.length > LONGEST_TYPE) return "";
    if (typeof mainLog !== "string" || !isAbsolute(mainLog) || basename2(mainLog) !== `${session}.jsonl`) return "";
    if (!isAbsolute(dataDir)) return "";
    const project = dirname3(mainLog), who = { project, agentType, runId }, store = new NoteStore(dataDir, now);
    if (whyRefused(dataDir) !== void 0) return "";
    const settings = await lookAtSettings(dataDir), subagents = join6(project, session, "subagents"), log = join6(subagents, `agent-${runId}.jsonl`);
    if (event === "PostToolBatch" && settings.stopAtLimit && Array.isArray(input.tool_calls) && !input.tool_calls.some((c) => isObj2(c) && c.tool_name === "SubagentHandback")) {
      const limit = limitOf(settings, agentType), used = limit === null ? null : await tokensIn(log, join6(subagents, "model-calls", "calls.jsonl.record"), limit);
      if (limit !== null && used !== null && used > limit) return JSON.stringify({ continue: false, stopReason: stopReason(used, limit) });
    }
    if (!settings.agentNotes) return "";
    const say = (additionalContext) => JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext } });
    if (event === "SubagentStart") return say(await store.remind(who) ? `${ANNOUNCEMENT} ${REMINDER}` : ANNOUNCEMENT);
    if (event !== "PostToolUseFailure") return "";
    const { tool_use_id: id, tool_name: name, tool_input: toolInput, is_interrupt: isInterrupt } = input;
    if (isInterrupt === true || typeof id !== "string" || typeof name !== "string" || !isObj2(toolInput) || await store.has(who)) return "";
    const lines = await lastLines(log);
    if (!keepsFailing(lines, { id, name, input: toolInput }) || !await store.claim(who)) return "";
    later?.(() => store.cleanUp());
    return say(FAILING_NOTE);
  } catch {
    return "";
  }
}
async function lookAtSettings(dataDir) {
  const path = join6(dataDir, "settings.json");
  let text2 = "{}";
  try {
    text2 = (await readOrdinary(path)).toString();
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  const raw = JSON.parse(text2);
  if (!isObj2(raw)) throw new Error("These are no settings");
  return readSettings(raw);
}
async function lastLines(path) {
  if (!(await lstat(path)).isFile()) return [];
  const file = await open2(path, "r");
  try {
    const { size } = await file.stat(), from = Math.max(0, size - MOST_READ - 1), buffer = Buffer.allocUnsafe(size - from);
    let length = 0;
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, from + length);
      if (!bytesRead) break;
      length += bytesRead;
    }
    const lines = buffer.toString("utf8", 0, length).split("\n");
    return from ? lines.slice(1) : lines;
  } finally {
    await file.close();
  }
}

// packages/engine/src/note-hook-main.ts
var LONGEST = 3e3;
var end = () => process.exit(0);
process.on("uncaughtException", end);
process.stdout.on("error", end);
setTimeout(end, LONGEST);
var cleanUp = async () => {
};
async function run() {
  const said = await answer(JSON.parse(await text(process.stdin)), { later: (work) => {
    cleanUp = work;
  } });
  await new Promise((done) => {
    process.stdout.write(said, () => done());
  });
  await cleanUp();
}
void run().then(end, end);
