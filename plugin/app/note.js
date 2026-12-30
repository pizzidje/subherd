// packages/engine/src/note-hook-main.ts
import { text } from "node:stream/consumers";

// packages/engine/src/note-hook.ts
import { lstat, open } from "node:fs/promises";
import { basename as basename2, dirname as dirname2, isAbsolute, join as join5 } from "node:path";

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
  if (row.type === "attachment") return isObj(row.attachment) ? readNote(row.attachment, base) : null;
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
var fingerprintOf = ({ name, input }) => {
  const { description, ...rest } = input;
  return createHash("sha256").update(JSON.stringify(name === "Bash" || name === "PowerShell" ? rest : input)).digest("hex");
};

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

// packages/engine/src/settings-shape.ts
var DEFAULT_SETTINGS = { tokenLimit: null, agentTokenLimits: {}, hideBuiltIn: false, mascots: {}, dismissed: [], addonOfferClosed: false, agentNotes: true };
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
    agentNotes: raw.agentNotes === void 0 ? d.agentNotes : raw.agentNotes === true
  };
}

// packages/engine/src/summaries.ts
import { homedir as homedir3 } from "node:os";
import { join as join4 } from "node:path";

// packages/engine/src/board.ts
var FINISHED_FOR = 12 * 36e5;

// packages/engine/src/summaries.ts
var defaultDataDir = () => process.env[HOME_VARIABLE] || join4(homedir3(), `.${APP_ID}`);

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
    const project = dirname2(mainLog), who = { project, agentType, runId }, store = new NoteStore(dataDir, now);
    if (whyRefused(dataDir) !== void 0 || !await isOn(dataDir)) return "";
    const say = (additionalContext) => JSON.stringify({ hookSpecificOutput: { hookEventName: event, additionalContext } });
    if (event === "SubagentStart") return say(await store.remind(who) ? `${ANNOUNCEMENT} ${REMINDER}` : ANNOUNCEMENT);
    if (event !== "PostToolUseFailure") return "";
    const { tool_use_id: id, tool_name: name, tool_input: toolInput, is_interrupt: isInterrupt } = input;
    if (isInterrupt === true || typeof id !== "string" || typeof name !== "string" || !isObj2(toolInput) || await store.has(who)) return "";
    const lines = await lastLines(join5(project, session, "subagents", `agent-${runId}.jsonl`));
    if (!keepsFailing(lines, { id, name, input: toolInput }) || !await store.claim(who)) return "";
    later?.(() => store.cleanUp());
    return say(FAILING_NOTE);
  } catch {
    return "";
  }
}
async function isOn(dataDir) {
  const path = join5(dataDir, "settings.json");
  let text2 = "{}";
  try {
    text2 = (await readOrdinary(path)).toString();
  } catch (error) {
    if (!isMissing(error)) throw error;
  }
  const raw = JSON.parse(text2);
  return isObj2(raw) && readSettings(raw).agentNotes;
}
async function lastLines(path) {
  if (!(await lstat(path)).isFile()) return [];
  const file = await open(path, "r");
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
