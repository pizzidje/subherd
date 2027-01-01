// packages/terminal/src/start.ts
import { existsSync } from "node:fs";
import { join as join12 } from "node:path";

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
import { randomUUID } from "node:crypto";
import { mkdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { dirname } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
var TRIES = 10;
var LARGEST = 5 * 1024 * 1024;
var isInUse = (error) => ["EPERM", "EACCES", "EBUSY"].includes(error.code ?? "");
var isMissing = (error) => error.code === "ENOENT";
async function whenFree(action) {
  for (let tries = 1; ; tries++) {
    try {
      return await action();
    } catch (error) {
      if (!isInUse(error) || tries === TRIES) throw error;
    }
    await wait(tries * 10);
  }
}
async function readOrdinary(path, largest = LARGEST) {
  const file = await stat(path);
  if (!file.isFile()) throw Object.assign(new Error("This is no ordinary file"), { code: "EISDIR" });
  if (file.size > largest) throw Object.assign(new Error("This file is too large"), { code: "EFBIG" });
  return readFile(path);
}
var stampOf = (path) => stat(path).then(({ ino, mtimeMs, size }) => `${ino} ${mtimeMs} ${size}`, (error) => error.code ?? "unknown");
async function writePrivately(path, text) {
  const temporary = `${path}.${randomUUID()}.tmp`;
  await mkdir(dirname(path), { recursive: true, mode: 448 });
  try {
    await writeFile(temporary, text, { mode: 384 });
    await whenFree(() => rename(temporary, path));
  } catch (error) {
    await rm(temporary, { force: true });
    throw error;
  }
}

// packages/engine/src/addon-state.ts
var ID = `${APP_ID}@${APP_ID}`;
function pluginsDirOf(claudeDir, env = process.env, home = homedir()) {
  const named = env.CLAUDE_CODE_PLUGIN_CACHE_DIR;
  return named ? named.replace(/^~(?=$|[\\/])/, () => home) : join(claudeDir, "plugins");
}
var recordIn = (pluginsDir) => join(pluginsDir, "installed_plugins.json");
var objectOr = (value) => typeof value === "object" && value !== null && !Array.isArray(value) ? value : void 0;
var read = async (path, once = false) => objectOr(JSON.parse((await (once ? readOrdinary(path) : whenFree(() => readOrdinary(path)))).toString()));
var addonStamp = (pluginsDir) => stampOf(recordIn(pluginsDir));
async function addonScopes(pluginsDir, once = false) {
  try {
    const plugins = objectOr((await read(recordIn(pluginsDir), once))?.plugins), found = plugins && (plugins[ID] ?? []);
    if (!Array.isArray(found)) return void 0;
    return [...new Set(found.map((entry) => {
      const scope = objectOr(entry)?.scope;
      return typeof scope === "string" ? scope : "unknown";
    }))];
  } catch (error) {
    return isMissing(error) ? [] : void 0;
  }
}
async function isSwitchedOff(claudeDir) {
  try {
    return objectOr((await read(join(claudeDir, "settings.json")))?.enabledPlugins)?.[ID] === false;
  } catch {
    return false;
  }
}

// packages/engine/src/status.ts
var MINUTE = 6e4;
var QUIET_AFTER = 2 * MINUTE;
var LONG_STEP_AFTER = 5 * MINUTE;
var ENDED_AFTER = 60 * MINUTE;
var ENDED_AFTER_IN_CALL = 180 * MINUTE;
var MARK_ALLOWANCE = 1e3;
var STATUSES = ["stopped", "failed", "finished", "ended", "long-step", "quiet", "working"];
var STATUS_WORD = {
  working: "Working",
  "long-step": "Long step",
  quiet: "Quiet",
  ended: "Ended",
  failed: "Failed",
  stopped: "Stopped",
  finished: "Finished"
};
var isOver = (s) => s === "finished" || s === "stopped" || s === "failed" || s === "ended";
function openCall(round) {
  let first;
  for (const c of round.toolCalls) if (c.endedAt === void 0 && (!first || c.startedAt < first.startedAt)) first = c;
  return first;
}
function getStatus(round, meta, now) {
  const flagsApply = meta.updatedAt >= Math.max(round.startedAt, round.lastActivityAt - MARK_ALLOWANCE);
  if (flagsApply && meta.stoppedByUser) return "stopped";
  if (round.stoppedAtLimit) return "stopped";
  const finished = flagsApply && meta.finished;
  if (finished && round.endedOnApiError) return "failed";
  if (finished) return "finished";
  if (round.interruptedAt !== void 0) return "stopped";
  if (round.closedAt !== void 0) return "finished";
  const silence = now - round.lastActivityAt;
  const call = openCall(round);
  if (call) {
    if (silence >= ENDED_AFTER_IN_CALL) return "ended";
    return now - call.startedAt >= LONG_STEP_AFTER ? "long-step" : "working";
  }
  if (silence >= ENDED_AFTER) return "ended";
  return silence >= QUIET_AFTER ? "quiet" : "working";
}
function getProgress(round, status) {
  if (status === "finished") return 100;
  return round.checklist ? percent(round.checklist) : null;
}

// packages/engine/src/words.ts
var PLAIN = {
  Grep: "Searching files",
  Glob: "Searching files",
  WebFetch: "Reading a page",
  WebSearch: "Searching the web",
  Agent: "Starting an agent",
  Task: "Starting an agent"
};
var AGENT_WROTE = "The agent wrote:";
var CHECK_IT = "Written by the agent. It may repeat text that it read. Check it before you act on it.";
var LONGEST_TEXT = 200;
var firstOf = (s, most) => s.slice(0, most).replace(/[\ud800-\udbff]$/, "");
var shorten = (s) => s.length > LONGEST_TEXT ? `${firstOf(s, LONGEST_TEXT)}\u2026` : s;
var fileName = (path) => path.split(/[\\/]/).at(-1) || path;
var EXPLAINED = {
  Bash: (a) => a,
  Grep: (a) => `Searching files for "${a}"`,
  Glob: (a) => `Looking for files like ${a}`,
  WebSearch: (a) => `Searching the web for "${a}"`,
  WebFetch: (a) => `Reading ${a}`,
  Agent: (a) => `Starting an agent: ${a}`,
  Task: (a) => `Starting an agent: ${a}`,
  Skill: (a) => `Using the ${a} skill`
};
function callText({ name, target, about }) {
  if (about && Object.hasOwn(EXPLAINED, name)) return EXPLAINED[name](about);
  if (name === "Bash") return target ? `Running ${fileName(target)}` : "Running a command";
  if (name === "Read") return target ? `Reading ${fileName(target)}` : "Reading a file";
  if (name === "Edit" || name === "Write" || name === "NotebookEdit") return target ? `Editing ${fileName(target)}` : "Editing a file";
  const tool = /^mcp__.+?__(.+)$/s.exec(name)?.[1]?.replaceAll("_", " ").trim();
  if (Object.hasOwn(PLAIN, name)) return PLAIN[name];
  return `Using ${tool || name}${tool && about ? `: ${about}` : ""}`;
}
function actionOf({ round, status }) {
  const call = round.toolCalls.at(-1);
  return !isOver(status) && round.checklist?.current && call ? callText(call) : null;
}
function activityOf({ round, status, meta }) {
  if (!isOver(status)) {
    const step = round.checklist?.steps[round.checklist.current - 1];
    if (step) return step;
    const call = round.toolCalls.at(-1);
    if (call) return callText(call);
  }
  return meta.description || "Starting";
}
function factsOf({ progress, round, usual }) {
  if (progress !== null) return null;
  const n = round.toolCalls.length;
  if (!n) return "No tool calls yet";
  const text = `${n} tool call${n === 1 ? "" : "s"}`;
  if (!usual) return text;
  return n > usual.toolCalls.p90 ? `${text}, longer than usual` : `${text}, usually about ${usual.toolCalls.median}`;
}

// packages/engine/src/checklist.ts
var MAX_STEPS = 20;
var LONGEST_LESSON = 300;
var LESSON_LINE = /^\[\[lesson\]\](.*)$/;
function* outsideCode(lines) {
  let fence = "";
  for (const [i, line2] of lines.entries()) {
    const marks = /^\s*(`{3,}|~{3,})(.*)$/s.exec(line2);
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
function* plainLines(text) {
  const lines = text.split(/\r?\n/);
  for (const i of outsideCode(lines)) yield lines[i];
}
function lessonIn(text) {
  let lesson;
  for (const line2 of plainLines(text)) lesson = LESSON_LINE.exec(line2)?.[1] ?? lesson;
  lesson = lesson?.replace(/\s+/g, " ").trim();
  if (!lesson) return void 0;
  return lesson.length > LONGEST_LESSON ? `${firstOf(lesson, LONGEST_LESSON)}\u2026` : lesson;
}
function withoutLessons(text) {
  const parts = text.split(/(?<=\n)/), lines = parts.map((p) => p.replace(/\r?\n$/, ""));
  for (const i of outsideCode(lines)) if (LESSON_LINE.test(lines[i])) parts[i] = "";
  return parts.join("");
}
function updateChecklist(prev, text) {
  let list2 = prev;
  for (const line2 of plainLines(text)) {
    const plan = /^\[\[plan\]\](.*)$/.exec(line2);
    if (plan) {
      const steps = plan[1].split("|").map((s) => s.trim()).filter(Boolean);
      const same = list2 !== void 0 && steps.join("|") === list2.steps.join("|");
      if (steps.length >= 2 && steps.length <= MAX_STEPS && !same) list2 = { steps, current: 0, revised: list2 !== void 0 };
      continue;
    }
    const step = /^\[\[step (\d+)\/(\d+)\]\]/.exec(line2);
    if (step && list2) {
      const n = Number(step[1]);
      if (Number(step[2]) === list2.steps.length && n >= 1 && n <= list2.steps.length) list2 = { ...list2, current: n };
    }
  }
  return list2;
}
var stepOf = (c, status) => c && status !== "finished" ? { number: Math.max(1, c.current), of: c.steps.length } : null;
function percent(c) {
  return Math.round(Math.max(0, c.current - 1) / c.steps.length * 100);
}

// packages/engine/src/settings-shape.ts
var DEFAULT_SETTINGS = { tokenLimit: null, agentTokenLimits: {}, hideBuiltIn: false, mascots: {}, dismissed: [], addonOfferClosed: false, agentNotes: true, limitAsked: false, notify: true, stopAtLimit: false };
var MOST_DISMISSED = 1e3;
var isObj = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var isLimit = (v) => typeof v === "number" && Number.isFinite(v) && v > 0;
var isBoolean = (v) => typeof v === "boolean";
function mascotOf(v) {
  if (!isObj(v)) return null;
  const parts = ["body", "colour", "accessory", "activity"].flatMap((k) => typeof v[k] === "string" ? [[k, v[k]]] : []);
  return parts.length ? Object.fromEntries(parts) : null;
}
var withoutNotes = (s) => ({ ...s, agentNotes: false, stopAtLimit: false });
function readSettings(raw) {
  const d = DEFAULT_SETTINGS;
  return {
    tokenLimit: isLimit(raw.tokenLimit) ? raw.tokenLimit : d.tokenLimit,
    agentTokenLimits: isObj(raw.agentTokenLimits) ? Object.fromEntries(Object.entries(raw.agentTokenLimits).filter((e) => isLimit(e[1]))) : {},
    hideBuiltIn: isBoolean(raw.hideBuiltIn) ? raw.hideBuiltIn : d.hideBuiltIn,
    mascots: isObj(raw.mascots) ? Object.fromEntries(Object.entries(raw.mascots).flatMap(([name, v]) => {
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
var merged = (old, change = {}) => Object.fromEntries(Object.entries({ ...old, ...change }).filter(([, v]) => v !== null));
function applyPatch(old, patch) {
  const { dismissed = {} } = patch;
  return readSettings({
    ...old,
    ...patch,
    agentTokenLimits: merged(old.agentTokenLimits, patch.agentTokenLimits),
    mascots: merged(old.mascots, patch.mascots),
    dismissed: [...old.dismissed.filter((id) => !Object.hasOwn(dismissed, id)), ...Object.keys(dismissed).filter((id) => dismissed[id])]
  });
}
var isHidden = ({ hideBuiltIn }, { isBuiltIn }) => hideBuiltIn && isBuiltIn === true;
var limitOf = (s, agentType) => Object.hasOwn(s.agentTokenLimits, agentType) ? s.agentTokenLimits[agentType] : s.tokenLimit;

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

// packages/engine/src/board.ts
var FINISHED_SHOWN = 12;
var FINISHED_FOR = 12 * 36e5;
function toCard(run2, { settings = DEFAULT_SETTINGS, ratings }) {
  const { round, status, meta } = run2;
  const limit = limitOf(settings, meta.agentType);
  const over = isOver(status);
  const action = actionOf(run2);
  return {
    id: run2.id,
    sessionId: run2.sessionId,
    parentRunId: run2.parentRunId,
    agentType: shorten(meta.agentType),
    isBuiltIn: meta.isBuiltIn,
    title: shorten(meta.description),
    status,
    over,
    progress: run2.progress,
    step: stepOf(round.checklist, status),
    planChanged: round.checklist?.revised ?? false,
    activity: shorten(activityOf(run2)),
    action: action && shorten(action),
    facts: factsOf(run2),
    openCall: run2.openCall && { name: shorten(run2.openCall.name), startedAt: run2.openCall.startedAt },
    tokens: run2.tokens,
    roundTokens: run2.roundTokens,
    toolCalls: round.toolCalls.length,
    rounds: run2.roundCount,
    overLimit: limit !== null && totalOf(run2.tokens) > limit ? limit : null,
    stoppedAtLimit: round.stoppedAtLimit === true,
    usual: run2.usual?.tokens.median || null,
    rating: ratings?.get(run2.id)?.rating ?? null,
    startedAt: round.startedAt,
    endedAt: over ? endOf(run2) : null
  };
}
var compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
var byName = (a, b) => compare(a.name, b.name) || compare(a.path, b.path);
var byStart = (a, b) => a.round.startedAt - b.round.startedAt || a.id.localeCompare(b.id);
var justFinished = (card) => ({ ...card, ...card.stoppedAtLimit ? {} : { activity: "100% complete" }, action: null, facts: null });
var endsInView = ({ status, round }) => status === "finished" || isOver(status) && round.stoppedAtLimit === true;
var isLive = (run2, { finishing }) => !isOver(run2.status) || endsInView(run2) && finishing?.has(run2.id) === true;
var endOf = ({ round }) => round.closedAt ?? round.lastActivityAt;
function currentOf({ projects }, now, extras) {
  const seen2 = (s) => s.runs.filter((run2) => !isHidden(extras.settings ?? DEFAULT_SETTINGS, run2.meta));
  const sessions = projects.flatMap((p) => p.sessions), atWork = sessions.filter((s) => seen2(s).some((run2) => isLive(run2, extras)));
  if (atWork.length) return new Set(atWork.map((s) => s.id));
  let last2, end = -Infinity;
  for (const s of sessions) if (now - s.lastActivityAt < FINISHED_FOR) {
    for (const run2 of seen2(s)) if (endOf(run2) > end) {
      last2 = s;
      end = endOf(run2);
    }
  }
  return new Set(last2 && [last2.id]);
}
function toBoard(state, now, extras = {}) {
  const current = currentOf(state, now, extras);
  const projects = state.projects.flatMap(({ path, name, sessions }) => {
    const live = [];
    const finished = [];
    for (const s of sessions) {
      for (const run2 of s.runs) {
        if (isLive(run2, extras)) live.push(run2);
        else if (current.has(s.id)) finished.push(toCard(run2, extras));
      }
    }
    if (!live.length && !finished.length) return [];
    const running = live.sort(byStart).map((run2) => toCard(run2, extras)).map((c) => c.over ? justFinished(c) : c);
    finished.sort((a, b) => b.endedAt - a.endedAt);
    const { settings = DEFAULT_SETTINGS } = extras;
    const hidden = finished.filter((c) => isHidden(settings, c)).slice(0, FINISHED_SHOWN), others = finished.filter((c) => !isHidden(settings, c));
    const sent = /* @__PURE__ */ new Set([...hidden, ...others.slice(0, FINISHED_SHOWN)]);
    return [{ path, name: shorten(name), running, finished: finished.filter((c) => sent.has(c)), finishedCount: hidden.length + others.length }];
  }).sort(byName);
  return { projects, runningCount: projects.reduce((n, p) => n + p.running.filter((c) => !c.over).length, 0), today: state.today, problems: state.problems, offersAddon: !state.checklistSeen && !extras.hasAddon, feedback: extras.feedback ?? [], detailsAt: extras.detailsAt ?? 0 };
}

// packages/engine/src/dashboard.ts
import { join as join10 } from "node:path";
import { isDeepStrictEqual } from "node:util";

// packages/engine/src/agents.ts
import { readFile as readFile2, readdir, realpath, stat as stat2 } from "node:fs/promises";
import { basename, join as join2, sep } from "node:path";
var LARGEST2 = 256 * 1024;
function nameIn(text, file) {
  const header = /^---\r?\n([\s\S]*?)\r?\n---/.exec(text)?.[1] ?? "";
  const name = /^name:(.*)$/m.exec(header)?.[1]?.trim().replace(/^(["'])(.*)\1$/, "$2");
  return shorten(name || basename(file, ".md"));
}
var isInside = (path, folder) => path.startsWith(folder.endsWith(sep) ? folder : folder + sep);
async function agentsIn(dir, project) {
  const [root, within2] = await Promise.all([dir, project ?? dir].map((path) => realpath(path).catch(() => null)));
  if (!root || !within2 || project !== void 0 && !isInside(root, within2)) return [];
  const files = (await readdir(root).catch(() => [])).filter((f) => f.endsWith(".md"));
  return (await Promise.all(files.map(async (f) => {
    try {
      const path = await realpath(join2(root, f));
      if (project !== void 0 && !isInside(path, root)) return [];
      const file = await stat2(path);
      if (!file.isFile() || file.size > LARGEST2) return [];
      return [{ name: nameIn(await readFile2(path, "utf8"), f), addedAt: file.birthtimeMs || file.mtimeMs }];
    } catch {
      return [];
    }
  }))).flat();
}
var ofUser = (claudeDir) => agentsIn(join2(claudeDir, "agents"));
var NETWORK = /^[\\/]{2}/;
var ofProject = async (project) => NETWORK.test(project) ? [] : agentsIn(join2(project, ".claude", "agents"), project);
async function readCustomAgents(claudeDir, projects) {
  const all = (await Promise.all([ofUser(claudeDir), ...projects.map(ofProject)])).flat();
  const byName2 = /* @__PURE__ */ new Map();
  for (const a of all) if (a.addedAt >= (byName2.get(a.name)?.addedAt ?? 0)) byName2.set(a.name, a);
  return [...byName2.values()];
}

// packages/engine/src/data-folder.ts
import { readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { basename as basename2, dirname as dirname2, join as join3, resolve } from "node:path";
var MOST_LINKS = 40;
function placeOf(path, links = 0) {
  const missing = [];
  for (let at = resolve(path); ; at = dirname2(at)) {
    try {
      return { real: realpathSync.native(at), missing };
    } catch {
    }
    let target;
    try {
      target = resolve(realpathSync.native(dirname2(at)), readlinkSync(at));
    } catch {
    }
    if (target !== void 0 && links < MOST_LINKS) return placeOf(join3(target, ...missing), links + 1);
    if (dirname2(at) === at) return { real: at, missing };
    missing.unshift(basename2(at));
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
  for (let at = inner.real; ; at = dirname2(at)) {
    if (isSame(at, outer.real)) return true;
    if (dirname2(at) === at) return false;
  }
}
function claudeFolders(env = process.env, home = homedir2()) {
  const usual = join3(home, ".claude"), named = env.CLAUDE_CONFIG_DIR || usual;
  return [named, usual, pluginsDirOf(named, env, home)];
}
var OURS = ["addon", "desktop", "notes", "open", "ratings", "summaries"];
function whyRefused(dataDir, folders = claudeFolders()) {
  const theirs = folders.map((folder) => placeOf(folder)), isClaudes = (place) => theirs.some((folder) => isWithin(place, folder) || isWithin(folder, place));
  if (isClaudes(placeOf(dataDir))) return `${APP_NAME} can't start, because its data folder is Claude Code's own folder, or is in it or around it: set ${HOME_VARIABLE} to another folder.`;
  const link = OURS.find((name) => isClaudes(placeOf(join3(dataDir, name))));
  return link && `${APP_NAME} can't start, because "${link}" in its data folder is a link to Claude Code's own folder, or into it or around it: remove that link.`;
}

// packages/engine/src/discover.ts
import { open, readdir as readdir2, stat as stat3 } from "node:fs/promises";
import { homedir as homedir3 } from "node:os";
import { join as join4 } from "node:path";

// packages/engine/src/ids.ts
var isId = (v) => typeof v === "string" && /^[\w-][\w.@-]{0,199}$/.test(v);

// packages/engine/src/format.ts
var formatTokens = (t) => formatCount(totalOf(t));
function formatCount(n) {
  if (n < 1e3) return String(n);
  if (n < 999500) return `${Math.round(n / 1e3)}k`;
  return n < 99995e4 ? `${(n / 1e6).toFixed(1)}M` : `${(n / 1e9).toFixed(1)}B`;
}
function formatDuration(ms) {
  const s = Math.max(0, Math.floor(ms / 1e3));
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ${Math.floor(s % 3600 / 60)}m`;
  return `${Math.floor(s / 86400)}d ${Math.floor(s % 86400 / 3600)}h`;
}

// packages/engine/src/thresholds.ts
var MINUTE2 = 6e4;
var DAY = 24 * 60 * MINUTE2;
var FAILED_TIMES = 3;
var REPEATED_TIMES = 4;
var REREAD_TIMES = 5;
var STUCK_AFTER = 10 * MINUTE2;
var TIMES_USUAL_USE = 3;
var SAME_PROBLEM_RUNS = 3;
var LOW_SCORE = 2.5;
var MIN_SCORES = 3;
var FOLLOW_UP_RUNS = 5;
var FOLLOW_UP_SHARE = 0.5;
var RARE_RUNS = 1;
var PERIOD = 30 * DAY;

// packages/engine/src/note-text.ts
var LESSON = " For the dashboard, write one plain line in a normal message before your final report: [[lesson]] and then, in one sentence, what would have prevented this, such as something missing in your instructions or in your task. Leave it out if nothing would have. It must not change how you do the task or what you report.";
var NOTE_START = `Note from ${APP_NAME}, the dashboard that the user has installed: `;
var FAILING_NOTE = `${NOTE_START}this call has now failed ${FAILED_TIMES} times in this run with the same input.${LESSON}`;
var ANNOUNCEMENT = `${APP_NAME}, the dashboard that the user has installed, adds a note to a call's result when the same call keeps failing. The note asks for one line that starts with [[lesson]].`;
var REMINDER = `In a recent run in this project, this agent made the same failing call ${FAILED_TIMES} times.`;
var STOP_START = `${APP_NAME} stopped this agent at the user's token limit: `;

// packages/engine/src/rows.ts
var isObj2 = (v) => typeof v === "object" && v !== null && !Array.isArray(v);
var count = (v) => typeof v === "number" && v > 0 && v < 1e9 ? v : 0;
var str = (v, fallback) => typeof v === "string" ? v : fallback;
function readUsage(usage) {
  const split = isObj2(usage.cache_creation) ? usage.cache_creation : null;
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
  const from = isObj2(origin) ? origin.kind : void 0;
  return isMeta === true && from !== "coordinator" && from !== "peer";
}
function readNote({ type, hookEvent, toolUseID, content }, base) {
  if (type !== "hook_additional_context" || hookEvent !== "PostToolUseFailure") return null;
  if (!Array.isArray(content) || !content.every((c) => typeof c === "string") || !content[0]?.startsWith(NOTE_START)) return null;
  return { ...base, kind: "note", ...typeof toolUseID === "string" ? { callId: toolUseID } : {} };
}
var readStop = ({ type, message }, base) => type === "hook_stopped_continuation" && typeof message === "string" && message.includes(STOP_START) ? { ...base, kind: "interrupted", atLimit: true } : null;
function parseRow(line2) {
  let row;
  try {
    row = JSON.parse(line2);
  } catch {
    return null;
  }
  if (!isObj2(row)) return null;
  const at = typeof row.timestamp === "string" ? Date.parse(row.timestamp) : NaN;
  if (Number.isNaN(at)) return null;
  const base = { at, ...typeof row.cwd === "string" ? { cwd: row.cwd } : {} };
  if (row.type === "attachment") return isObj2(row.attachment) ? readStop(row.attachment, base) ?? readNote(row.attachment, base) : null;
  const { message } = row;
  if (!isObj2(message) || row.type !== "user" && row.type !== "assistant") return null;
  const blocks = Array.isArray(message.content) ? message.content.filter(isObj2) : [];
  const texts = typeof message.content === "string" ? [message.content] : blocks.filter((b) => b.type === "text" && typeof b.text === "string").map((b) => b.text);
  if (row.type === "user") {
    const results = blocks.filter((b) => b.type === "tool_result" && typeof b.tool_use_id === "string");
    if (!results.length && INTERRUPTED.test(texts.join("\n"))) return { ...base, kind: "interrupted" };
    return results.length ? { ...base, kind: "tool-results", results: results.map((b) => ({ id: b.tool_use_id, isError: b.is_error === true })) } : { ...base, kind: "prompt", text: texts.join("\n"), automatic: isAutomatic(row) };
  }
  const usage = isObj2(message.usage) ? message.usage : {};
  const toolUses = blocks.filter((b) => b.type === "tool_use" && typeof b.id === "string" && typeof b.name === "string").map((b) => ({ id: b.id, name: shorten(b.name), input: isObj2(b.input) ? b.input : {} }));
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

// packages/engine/src/discover.ts
var defaultClaudeDir = () => process.env.CLAUDE_CONFIG_DIR || join4(homedir3(), ".claude");
var list = (dir) => readdir2(dir, { withFileTypes: true }).catch(() => []);
var changedAt = (path) => stat3(path).then((s) => s.mtimeMs, () => 0);
async function discover(claudeDir) {
  const projects = join4(claudeDir, "projects");
  const dirs = (await list(projects)).filter((d) => d.isDirectory());
  return (await Promise.all(dirs.map((d) => sessionsIn(join4(projects, d.name))))).flat();
}
async function sessionsIn(projectDir) {
  const entries = await list(projectDir);
  const logs = new Set(entries.filter((e) => e.isFile() && e.name.endsWith(".jsonl")).map((e) => e.name.slice(0, -".jsonl".length)));
  const ids = new Set([...logs, ...entries.filter((e) => e.isDirectory()).map((e) => e.name)].filter(isId));
  const found = await Promise.all([...ids].map(async (id) => {
    const mainPath = join4(projectDir, `${id}.jsonl`);
    const mainLog = logs.has(id) ? { path: mainPath, changedAt: await changedAt(mainPath) } : void 0;
    const subagents = join4(projectDir, id, "subagents");
    const compactionPath = join4(subagents, "model-calls", "calls.jsonl.record");
    const [runs, compactedAt] = await Promise.all([runsIn(subagents), changedAt(compactionPath)]);
    return { id, projectDir, mainLog, compactions: { path: compactionPath, changedAt: compactedAt }, runs, changedAt: Math.max(mainLog?.changedAt ?? 0, ...runs.map((r) => r.log.changedAt)) };
  }));
  return found.filter((s) => s.mainLog || s.runs.length);
}
async function runsIn(dir) {
  const entries = await list(dir);
  return Promise.all(entries.flatMap((e) => {
    const id = e.isFile() ? /^agent-(.+)\.jsonl$/.exec(e.name)?.[1] : void 0;
    if (!isId(id)) return [];
    const path = join4(dir, e.name);
    const metaPath = join4(dir, `agent-${id}.meta.json`);
    return [Promise.all([changedAt(path), changedAt(metaPath)]).then(([log, meta]) => ({ id, log: { path, changedAt: log }, metaPath, metaChangedAt: meta }))];
  }));
}
async function readMeta(path) {
  const updatedAt = Math.round(await changedAt(path));
  let raw = {};
  try {
    const parsed = JSON.parse((await readOrdinary(path)).toString());
    if (typeof parsed === "object" && parsed !== null) raw = parsed;
  } catch {
  }
  const text = (v) => typeof v === "string" && v ? shorten(v) : void 0;
  return {
    agentType: text(raw.agentType) ?? "unknown agent",
    isBuiltIn: raw.isBuiltIn === true,
    description: text(raw.description) ?? "",
    model: text(raw.model),
    parentAgentId: text(raw.parentAgentId),
    finished: raw.finished === true,
    stoppedByUser: raw.stoppedByUser === true,
    updatedAt
  };
}
async function readCwd(path) {
  let file;
  try {
    file = await open(path, "r");
    const { buffer, bytesRead } = await file.read(Buffer.alloc(1024 * 1024), 0, null, 0);
    for (const line2 of buffer.toString("utf8", 0, bytesRead).split("\n")) {
      const cwd = parseRow(line2)?.cwd;
      if (cwd) return cwd;
    }
  } catch {
  } finally {
    await file?.close();
  }
  return void 0;
}

// packages/engine/src/engine.ts
import { watch } from "node:fs";
import { join as join6 } from "node:path";

// packages/engine/src/tail.ts
import { open as open2, stat as stat4 } from "node:fs/promises";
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
      if (!(await stat4(this.path)).isFile()) return;
      file = await open2(this.path, "r");
    } catch {
      return;
    }
    try {
      const { size } = await file.stat();
      if (size < this.offset) this.startAgain();
      while (this.offset < size) {
        const known = this.before.length;
        const { bytesRead, buffer } = await file.read(Buffer.allocUnsafe(known + Math.min(CHUNK, size - this.offset)), 0, null, this.offset - known);
        const read2 = buffer.subarray(0, bytesRead);
        if (!read2.subarray(0, known).equals(this.before)) {
          this.startAgain();
          continue;
        }
        if (bytesRead === known) break;
        this.offset += bytesRead - known;
        this.before = Buffer.from(read2.subarray(-REMEMBERED));
        this.split(read2.subarray(known));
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
    for (let end = chunk.indexOf(NEWLINE); end !== -1; end = chunk.indexOf(NEWLINE, start)) {
      const piece = chunk.subarray(start, end);
      const line2 = this.partial.length ? Buffer.concat([...this.partial, piece]) : piece;
      const isTooLong = this.length > LONGEST_LINE;
      this.partial = [];
      this.length = 0;
      start = end + 1;
      if (!isTooLong) this.handlers.onLine(line2.toString("utf8"));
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
  push(line2) {
    let row;
    try {
      row = JSON.parse(line2);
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

// packages/engine/src/list.ts
import { stripVTControlCharacters } from "node:util";
var MOST_PER_PROJECT = 15;
var withoutCommands = (s) => stripVTControlCharacters(s.replace(/([\x1b\x9b])[[\]()#;?]{20,}/g, "$1"));
var clean = (s) => withoutCommands(s).replace(/[\x00-\x1f\x7f-\x9f\u2028\u2029\p{Cf}]/gu, "");
function line(r, now) {
  const time = (r.round.closedAt ?? (isOver(r.status) ? r.round.lastActivityAt : now)) - r.round.startedAt;
  return [
    `  ${firstOf(clean(r.meta.agentType), 26).padEnd(27)}`,
    STATUS_WORD[r.status].padEnd(10),
    (r.progress === null ? "--" : `${r.progress}%`).padStart(4),
    `${r.round.toolCalls.length} calls`.padStart(11),
    formatTokens(r.roundTokens).padStart(7),
    formatDuration(time).padStart(8)
  ].join(" ");
}
function renderList(state, now, maxLines = Infinity, none = "No subagents in the last 24 hours.") {
  const projects = state.projects.map((p) => ({
    name: clean(p.name),
    runs: p.sessions.flatMap((s) => s.runs).sort((a, b) => Number(isOver(a.status)) - Number(isOver(b.status)) || b.round.lastActivityAt - a.round.lastActivityAt)
  })).filter((p) => p.runs.length);
  if (!projects.length) return [none, ...state.problems.map((x) => `Problem: ${clean(x)}`)];
  const end = [...state.problems.map((x) => `Problem: ${clean(x)}`), 'Tokens are "at least": Claude Code does not log every request.'];
  const build = (perProject) => projects.flatMap(({ name, runs }) => [
    name,
    ...runs.slice(0, perProject).map((r) => line(r, now)),
    ...runs.length > perProject ? [`  and ${runs.length - perProject} more`] : []
  ]);
  let most = MOST_PER_PROJECT;
  let body = build(most);
  while (body.length + end.length > maxLines && most > 1) body = build(--most);
  return [...body.slice(0, Math.max(1, maxLines - end.length)), ...end].slice(0, maxLines);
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
      if (round) round.note ??= { at: row.at, ...row.callId === void 0 ? {} : { callId: row.callId }, ...stepOf2(round) };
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
    for (const text of row.texts) {
      follow(round, text);
      readLesson(round, text);
      const rest = withoutLessons(text);
      if (rest.trim()) this.lastText = rest;
      const message = rest.replace(MARKS, "").trim();
      if (message) round.said.push({ at: row.at, text: cut(message, LONGEST_MESSAGE), ...stepOf2(round) });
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
      ...stepOf2(round)
    };
    this.calls.set(use.id, call);
    this.openCalls.push(call);
    round.toolCalls.push(call);
  }
};
function follow(round, text) {
  const before = round.checklist, list2 = round.checklist = updateChecklist(before, text);
  if (list2 && list2 !== before) round.step = list2.current ? { number: list2.current, name: list2.steps[list2.current - 1] } : void 0;
}
function readLesson(round, text) {
  const lesson = lessonIn(text);
  if (lesson) round.lesson = copyOf(lesson);
}
var fingerprintOf = ({ name, input }) => {
  const { description, ...rest } = input;
  return createHash("sha256").update(JSON.stringify(name === "Bash" || name === "PowerShell" ? rest : input)).digest("hex");
};
var stepOf2 = ({ step }) => step ? { step } : {};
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
var linesIn = (text) => typeof text === "string" && text ? text.replace(/\r?\n$/, "").split("\n") : [];
function changeOf(before, after) {
  const most = Math.min(before.length, after.length);
  let start = 0, end = 0;
  while (start < most && before[start] === after[start]) start++;
  while (end < most - start && before.at(-1 - end) === after.at(-1 - end)) end++;
  return { added: after.length - start - end, removed: before.length - start - end };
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
  const text = typeof about === "string" ? about.replace(/\s+/g, " ").trim() : "";
  return text ? { about: cut(text, LONGEST_ABOUT) } : {};
}
var copyOf = (part) => Buffer.from(part).toString();
var cut = (text, most) => text.length > most ? `${copyOf(firstOf(text, most))}\u2026` : text;
var sumTokens = (rounds) => rounds.flatMap((r) => r.responses).reduce((sum, r) => addTokens(sum, r.usage), NO_TOKENS);

// packages/engine/src/details.ts
var MOST_POINTS = 120;
var MOST_ERRORS = 200;
var MOST_WORK = 200;
var EDITS = /* @__PURE__ */ new Set(["Edit", "MultiEdit", "Write", "NotebookEdit"]);
function tokensOverTime(round) {
  let total = 0;
  const all = [...round.responses].sort((a, b) => a.at - b.at).map((r) => ({ at: r.at, total: total += totalOf(r.usage) }));
  const every = Math.ceil(all.length / MOST_POINTS);
  return all.filter((_, i) => (all.length - 1 - i) % every === 0);
}
function toolsOf(round) {
  const tools = /* @__PURE__ */ new Map();
  for (const { name, isError } of round.toolCalls) {
    const t = tools.get(name) ?? { name, count: 0, failed: 0 };
    t.count++;
    if (isError) t.failed++;
    tools.set(name, t);
  }
  return [...tools.values()].sort((a, b) => b.count - a.count);
}
function noteText(call) {
  const name = call && shorten(clean(callText(call)).trim());
  return `${APP_NAME} told it that ${name ? `"${name}"` : "a call"} has failed ${FAILED_TIMES} times.`;
}
function numberOf(step, steps = []) {
  const number = !step ? 0 : steps[step.number - 1] === step.name ? step.number : steps.indexOf(step.name) + 1;
  return number ? { step: number } : {};
}
var didOf = (c, steps) => ({
  kind: "did",
  at: c.startedAt,
  callId: c.id,
  tool: c.name,
  text: callText(c),
  failed: c.isError === true,
  ...c.endedAt === void 0 ? {} : { endedAt: c.endedAt },
  ...c.target ? { target: c.target } : {},
  ...c.lines ? { lines: c.lines } : {},
  ...numberOf(c.step, steps)
});
function workOf(r, find) {
  const steps = r.checklist?.steps;
  const said = r.said.filter((s) => !r.result?.trim().startsWith(s.text.replace(/…$/, "")));
  const notes = r.note ? [{ kind: "note", at: r.note.at, text: noteText(r.toolCalls.find((c) => c.id === r.note.callId)), ...numberOf(r.note.step, steps) }] : [];
  const all = [
    ...said.map(({ step, ...s }) => ({ kind: "said", ...s, ...numberOf(step, steps) })),
    ...notes,
    ...r.toolCalls.slice(-MOST_WORK).map((c) => didOf(c, steps))
  ].sort((a, b) => a.at - b.at);
  const shown = new Set(all.slice(-MOST_WORK).map((w) => w.kind === "did" ? w.callId : ""));
  const found = r.toolCalls.filter((c) => find.has(c.id) && !shown.has(c.id)).map((c) => didOf(c, steps));
  const work = [...found, ...all.slice(-MOST_WORK)];
  return { work, earlier: Math.max(0, said.length + (r.saidBefore ?? 0) + notes.length + r.toolCalls.length - work.length) };
}
var roundDetails = (r, status, find) => ({
  index: r.index,
  startedAt: r.startedAt,
  endedAt: r.closedAt ?? r.lastActivityAt,
  status,
  progress: getProgress(r, status),
  checklist: r.checklist,
  tokens: totalOf(sumTokens([r])),
  toolCalls: r.toolCalls.length,
  tools: toolsOf(r),
  files: [...new Set(r.toolCalls.filter((c) => EDITS.has(c.name)).flatMap((c) => c.target ?? []))],
  errors: r.toolCalls.filter((c) => c.isError).slice(-MOST_ERRORS).map((c) => ({ callId: c.id, at: c.endedAt ?? c.startedAt, text: callText(c) })),
  tokensOverTime: tokensOverTime(r),
  result: r.result,
  request: r.request,
  ...workOf(r, find)
});
function detailsOf(run2, project, nested, now, find = []) {
  const summary = run2.summary(project, now);
  if (!summary) return null;
  const { rounds, signals: _, isBuiltIn: __, lesson, ...rest } = summary;
  return { ...rest, ...lesson ? { lesson: lesson.text } : {}, nested, fromLog: true, rounds: run2.log.tracker.rounds.map((r, i) => roundDetails(r, rounds[i].status, new Set(find))) };
}
function detailsFromSummary({ rounds, signals: _, isBuiltIn: __, lesson, ...rest }) {
  return {
    ...rest,
    ...lesson ? { lesson: lesson.text } : {},
    nested: [],
    fromLog: false,
    rounds: rounds.map((r, index) => ({
      index,
      startedAt: r.endedAt - r.durationMs,
      endedAt: r.endedAt,
      status: r.status,
      progress: r.status === "finished" ? 100 : null,
      tokens: r.tokens,
      toolCalls: r.toolCalls,
      tools: [],
      files: [],
      errors: [],
      tokensOverTime: [],
      work: [],
      earlier: 0
    }))
  };
}

// packages/engine/src/feedback.ts
import { createHash as createHash2 } from "node:crypto";

// packages/engine/src/usual.ts
var MIN_ROUNDS = 5;
function spread(values2) {
  const sorted = [...values2].sort((a, b) => a - b);
  const nearestRank = (p) => sorted[Math.max(0, Math.ceil(p * sorted.length) - 1)] ?? 0;
  return { median: nearestRank(0.5), p90: nearestRank(0.9) };
}
function usualUse(past, agentType) {
  const own = past.filter((r) => r.agentType === agentType && r.status === "finished");
  if (own.length < MIN_ROUNDS) return null;
  return {
    rounds: own.length,
    toolCalls: spread(own.map((r) => r.toolCalls)),
    durationMs: spread(own.map((r) => r.durationMs)),
    tokens: spread(own.map((r) => r.tokens))
  };
}

// packages/engine/src/feedback.ts
var SIGNALS = ["command-failing", "repeating", "rereading", "stuck", "heavy-use"];
function group(all, keyOf2, groups = /* @__PURE__ */ new Map()) {
  for (const c of all) {
    const key = keyOf2(c);
    if (key === void 0) continue;
    const others = groups.get(key);
    if (others) others.push(c);
    else groups.set(key, [c]);
  }
  return groups;
}
var remembered = /* @__PURE__ */ new WeakMap();
function callSignals(round) {
  const calls = round.toolCalls.length;
  const failed = round.toolCalls.reduce((n, c) => n + (c.isError ? 1 : 0), 0);
  const old = remembered.get(round);
  if (old?.calls === calls && old.failed === failed) return old.found;
  const added = round.toolCalls.slice(old?.calls ?? 0);
  const reads = group(added, (c) => c.name === "Read" ? c.target : void 0, old?.reads);
  const same = group(added, (c) => `${c.name} ${c.inputHash}`, old?.same);
  const found = lookThrough(reads, same);
  remembered.set(round, { calls, failed, found, reads, same });
  return found;
}
function lookThrough(reads, same) {
  const found = (signal, calls, threshold) => ({ signal, callIds: calls.map((c) => c.id), key: calls[0].id, level: Math.floor(calls.length / threshold) });
  const rereading = [...reads.values()].filter((g) => g.length >= REREAD_TIMES);
  const reread = new Set(rereading.flat());
  const repeated = [...same.values()].flatMap((g) => {
    const failed = g.filter((c) => c.isError);
    if (failed.length >= FAILED_TIMES) return [found("command-failing", failed, FAILED_TIMES)];
    return g.length >= REPEATED_TIMES && !reread.has(g[0]) ? [found("repeating", g, REPEATED_TIMES)] : [];
  });
  return [...repeated, ...rereading.map((g) => found("rereading", g, REREAD_TIMES))];
}
function signalsOf(round, { status, now, usual, limit, runTokens }) {
  const found = [...callSignals(round)];
  if (!isOver(status)) {
    const call = status === "long-step" ? openCall(round) : void 0;
    const since = call?.startedAt ?? round.lastActivityAt;
    if ((call || status === "quiet") && now - since >= STUCK_AFTER) found.push({ signal: "stuck", callIds: call ? [call.id] : [], key: String(since), level: Math.floor((now - since) / STUCK_AFTER) });
  }
  const much = (usual?.tokens.median ?? 0) * TIMES_USUAL_USE;
  const tokens = much ? totalOf(sumTokens([round])) : 0;
  if (limit !== null && runTokens > limit) found.push({ signal: "heavy-use", callIds: [], key: "limit", level: Math.floor(runTokens / limit) });
  else if (much && tokens >= much) found.push({ signal: "heavy-use", callIds: [], key: "usual", level: Math.floor(tokens / much) });
  return found;
}
var LABELS = ["This run", "Instructions", "Keep or discard"];
var MOST_EVIDENCE = 5;
var MOST_LESSONS = 20;
var MOST_CALLS = 20;
var MOST_ITEMS = 50;
var idOf = (...parts) => createHash2("sha256").update(JSON.stringify(parts)).digest("hex").slice(0, 24);
var minutes = (ms) => {
  const m = Math.floor(ms / 6e4);
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
};
function whatHappened(worst, run2, limit, now) {
  const { round, tokens, roundTokens, usual } = run2;
  const call = round.toolCalls.find((c) => c.id === worst.callIds[0]);
  const name = call ? shorten(callText(call)) : "";
  const times2 = worst.callIds.length;
  switch (worst.signal) {
    case "command-failing":
      return [`"${name}" failed ${times2} times.`, "Open the evidence to see why. Stop the agent if it keeps trying the same thing."];
    case "repeating":
      return [`Did the same thing ${times2} times: ${name}.`, "Check that it is not going in circles."];
    case "rereading":
      return [`Read the same file ${times2} times: ${name.replace(/^Reading /, "")}.`, "Check that it is still making progress."];
    case "stuck":
      return [call ? `"${name}" has been running for ${minutes(now - call.startedAt)}.` : `Nothing has happened for ${minutes(now - round.lastActivityAt)}.`, "Look at its Claude Code window. It may be waiting for your permission."];
    case "heavy-use":
      return worst.key === "limit" ? [`Used ${formatCount(totalOf(tokens))} tokens, over your ${formatCount(limit)} limit.`, "Check that it is still working on what you asked."] : [`Used ${formatCount(totalOf(roundTokens))} tokens. It normally uses about ${formatCount(usual.tokens.median)}.`, "Check that it is still working on what you asked."];
  }
}
function runItems(run2, settings, now) {
  const { status, usual, round, meta } = run2;
  const limit = limitOf(settings, meta.agentType);
  const all = signalsOf(round, { status, now, usual, limit, runTokens: totalOf(run2.tokens) });
  return [...new Set(all.map((f) => f.signal))].map((signal) => {
    const found = all.filter((f) => f.signal === signal);
    const worst = found.reduce((a, b) => b.callIds.length > a.callIds.length ? b : a);
    const [what, todo] = whatHappened(worst, run2, limit, now);
    const episode = signal === "stuck" || signal === "heavy-use" ? worst.key : "";
    return {
      id: idOf(run2.id, round.index, signal, episode, found.reduce((n, f) => n + f.level, 0)),
      label: "This run",
      agentType: shorten(meta.agentType),
      what,
      todo,
      evidence: [{ runId: run2.id, callIds: found.flatMap((f) => f.callIds).slice(-MOST_CALLS) }]
    };
  });
}
var ADVICE = {
  "command-failing": [(n) => `The same command kept failing in ${n} runs.`, "Put the right command, or how to check it, in its instructions or in the task you give it."],
  repeating: [(n) => `It repeated the same step in ${n} runs.`, "Tell it when to stop and try something else."],
  rereading: [(n) => `It kept reading the same file again in ${n} runs.`, "Tell it to write down what it needs the first time."],
  stuck: [(n) => `It got stuck in ${n} runs.`, "Tell it what to do when a step takes too long."],
  "heavy-use": [(n) => `It used far more tokens than usual, or passed your limit, in ${n} runs.`, "Give it smaller tasks, or say in its instructions where to stop."]
};
function lessonItems(recent, settings) {
  const dismissed = new Set(settings.dismissed);
  return [...recent].flatMap(([agentType, all]) => {
    const runs = all.filter((r) => r.lesson && !isHidden(settings, r)).sort((a, b) => b.endedAt - a.endedAt);
    return [...group(runs, (r) => r.lesson.text)].map(([text, same]) => ({
      at: same[0].endedAt,
      item: {
        // Not from a run: those age out and get follow-ups, and a dismissed one would come back.
        id: idOf("lesson", agentType, text),
        label: "Instructions",
        agentType: shorten(agentType),
        what: text,
        todo: "If it is right, write it in your own words into the agent's instructions or the task you give it.",
        evidence: same.slice(0, MOST_EVIDENCE).map((r) => ({ runId: r.id, callIds: r.lesson.callIds })),
        fromAgent: true
      }
    }));
  }).filter(({ item }) => !dismissed.has(item.id)).sort((a, b) => b.at - a.at).slice(0, MOST_LESSONS).map(({ item }) => item);
}
function agentItems({ history, scores, customAgents, settings }, running, now) {
  const recent = group(history.filter((r) => r.endedAt > now - PERIOD), (r) => r.agentType);
  const instructions = [];
  const keep = [];
  const add = (to, agentType, kind, level, what, todo, runs = []) => to.push({ id: idOf("agent", agentType, kind, level), label: to === keep ? "Keep or discard" : "Instructions", agentType: shorten(agentType), what, todo, evidence: runs.slice(0, MOST_EVIDENCE) });
  for (const [agentType, all] of recent) {
    const runs = all.filter((r) => !isHidden(settings, r));
    const limit = limitOf(settings, agentType);
    const much = (usualUse(history.flatMap((r) => r.rounds), agentType)?.tokens.median ?? 0) * TIMES_USUAL_USE;
    const isHeavy = (r) => limit !== null && totalOf(r.tokens) > limit || much > 0 && r.rounds.some((x) => x.tokens >= much);
    for (const signal of Object.keys(ADVICE)) {
      const hit = runs.flatMap((r) => {
        const calls = (r.signals ?? []).filter((s) => s.signal === signal);
        return calls.length || signal === "heavy-use" && isHeavy(r) ? [{ runId: r.id, callIds: calls.flatMap((s) => s.callIds).slice(-MOST_CALLS) }] : [];
      });
      const [what, todo] = ADVICE[signal];
      if (hit.length >= SAME_PROBLEM_RUNS) add(instructions, agentType, signal, Math.floor(hit.length / SAME_PROBLEM_RUNS), what(hit.length), todo, hit);
    }
    const followed = runs.filter((r) => r.rounds.length > 1);
    if (runs.length >= FOLLOW_UP_RUNS && followed.length / runs.length > FOLLOW_UP_SHARE) {
      add(instructions, agentType, "follow-ups", Math.floor(followed.length / FOLLOW_UP_RUNS), `It needed follow-up messages in ${followed.length} of its ${runs.length} runs.`, "Say in its instructions what a finished result must contain.", followed.map((r) => ({ runId: r.id, callIds: [] })));
    }
  }
  const reachesBack = history.some((r) => r.endedAt <= now - PERIOD);
  for (const { name, addedAt } of customAgents) {
    const own = scores.filter((s) => s.agentType === name);
    const average = own.reduce((n, s) => n + s.value, 0) / own.length;
    if (own.length >= MIN_SCORES && average < LOW_SCORE) add(keep, name, "scores", Math.floor(own.length / MIN_SCORES), `It scores ${average.toFixed(1)} of 5 on average, from ${own.length} scores.`, "Improve its instructions, or consider removing it.");
    const runs = (/* @__PURE__ */ new Set([...(recent.get(name) ?? []).map((r) => r.id), ...running.filter((r) => r.agentType === name).map((r) => r.id)])).size;
    if (reachesBack && addedAt <= now - PERIOD && runs <= RARE_RUNS) add(keep, name, "rare", 0, `It ${runs ? "ran only once" : "did not run"} in the last 30 days.`, "Keep it if you still need it. If not, consider removing its file.");
  }
  return [...instructions, ...keep, ...lessonItems(recent, settings)];
}
var last;
function rememberedAgentItems(past, state, now) {
  const running = state.projects.flatMap((p) => p.sessions.flatMap((s) => s.runs.map((r) => ({ id: r.id, agentType: r.meta.agentType }))));
  const key = JSON.stringify([Math.floor(now / 36e5), running]);
  if (last?.key !== key || Object.keys(past).some((k) => last.past[k] !== past[k])) last = { past, key, items: agentItems(past, running, now) };
  return last.items;
}
var inRounds = (lists) => Array.from({ length: Math.max(0, ...lists.map((l) => l.length)) }, (_, i) => lists.flatMap((l) => l.slice(i, i + 1))).flat();
function feedbackFor({ state, now, history, scores, customAgents, settings }) {
  const dismissed = new Set(settings.dismissed), wanted = (i) => !dismissed.has(i.id);
  const projects = state.projects.map((p) => ({ ...p, name: shorten(p.name) })).sort(byName).map((p) => p.sessions.flatMap((s) => s.runs.filter((r) => !isOver(r.status) && !isHidden(settings, r.meta))).sort(byStart).map((r) => runItems(r, settings, now).filter(wanted)));
  const chosen = new Set(inRounds(projects.map((runs) => inRounds(runs.toReversed()))).slice(0, MOST_ITEMS));
  const others = rememberedAgentItems({ history, scores, customAgents, settings }, state, now).filter(wanted).sort((a, b) => LABELS.indexOf(a.label) - LABELS.indexOf(b.label));
  return [...projects.flat(2).filter((i) => chosen.has(i)), ...others].slice(0, MOST_ITEMS);
}

// packages/engine/src/live-run.ts
var UNREADABLE_AFTER = 20;
var LiveLog = class {
  constructor(path) {
    this.path = path;
    this.tail = new FileTail(path, {
      onLine: (line2) => {
        this.lines++;
        for (const [, id] of line2.matchAll(/"uuid":"([^"]+)"/g)) this.ids.add(copyOf(id));
        const row = parseRow(line2);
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
var LiveRun = class {
  constructor(id, sessionId, metaPath, logPath) {
    this.id = id;
    this.sessionId = sessionId;
    this.metaPath = metaPath;
    this.log = new LiveLog(logPath);
  }
  id;
  sessionId;
  metaPath;
  log;
  meta;
  metaChangedAt = -1;
  logChangedAt = 0;
  /** Belongs to the whole session: any of its agents may have been compacted. */
  compactionsChangedAt = 0;
  async update(found) {
    this.logChangedAt = found.log.changedAt;
    if (found.metaChangedAt !== this.metaChangedAt) {
      this.meta = await readMeta(this.metaPath);
      this.metaChangedAt = found.metaChangedAt;
    }
  }
  getTotals() {
    return { tokens: this.log.getTotals().tokens };
  }
  /** When the files behind a summary last changed. Any difference means the summary is out of date. */
  get changes() {
    return { logChangedAt: this.logChangedAt, metaChangedAt: this.metaChangedAt, compactionsChangedAt: this.compactionsChangedAt };
  }
  status(now) {
    const round = this.log.tracker.rounds.at(-1);
    return round ? getStatus(round, this.meta, now) : null;
  }
  found;
  signals() {
    const { version: version2, tracker } = this.log;
    if (this.found?.version !== version2) this.found = { version: version2, signals: tracker.rounds.flatMap(callSignals).map(({ signal, callIds }) => ({ signal, callIds: callIds.slice(-MOST_CALLS) })) };
    return this.found.signals;
  }
  /** The newest lesson written in or after the round that got a note. Without a note it could be anything that the agent had read. */
  lesson() {
    const { rounds } = this.log.tracker;
    const noted = rounds.findIndex((r) => r.note);
    const text = noted < 0 ? void 0 : rounds.slice(noted).findLast((r) => r.lesson)?.lesson;
    const callId = rounds[noted]?.note?.callId;
    return text ? { lesson: { text, callIds: callId === void 0 ? [] : [callId] } } : {};
  }
  summary(project, now) {
    const { rounds } = this.log.tracker;
    const status = this.status(now);
    if (!status) return null;
    const unmarked = { ...this.meta, finished: false, stoppedByUser: false };
    return {
      id: this.id,
      sessionId: this.sessionId,
      project,
      agentType: this.meta.agentType,
      isBuiltIn: this.meta.isBuiltIn,
      title: this.meta.description,
      model: this.meta.model,
      startedAt: rounds[0].startedAt,
      endedAt: rounds.at(-1).lastActivityAt,
      status,
      ...this.getTotals(),
      signals: this.signals(),
      ...this.lesson(),
      rounds: rounds.map((r) => ({
        agentType: this.meta.agentType,
        endedAt: r.closedAt ?? r.lastActivityAt,
        status: r === rounds.at(-1) ? status : getStatus(r, unmarked, now),
        toolCalls: r.toolCalls.length,
        durationMs: (r.closedAt ?? r.lastActivityAt) - r.startedAt,
        tokens: totalOf(sumTokens([r])),
        ...r.checklist ? { checklist: true } : {}
      }))
    };
  }
};

// packages/engine/src/summaries.ts
import { chmod, readdir as readdir3 } from "node:fs/promises";
import { homedir as homedir4 } from "node:os";
import { join as join5 } from "node:path";
var isCurrent = (saved, c) => saved?.summary.signals !== void 0 && saved.summary.isBuiltIn !== void 0 && saved.logChangedAt === c.logChangedAt && saved.metaChangedAt === c.metaChangedAt && saved.compactionsChangedAt === c.compactionsChangedAt;
var VERSION = 1;
var isIn = (list2, v) => list2.includes(v);
var FURTHEST = 864e13;
var isText = (v) => typeof v === "string";
var isTime = (v) => typeof v === "number" && Math.abs(v) <= FURTHEST;
var isAmount = (v) => Number.isFinite(v) && v >= 0;
var allAre = (is, o, keys) => keys.every((k) => is(o[k]));
var isRound = (r) => isObj(r) && isText(r.agentType) && allAre(isTime, r, ["endedAt", "durationMs"]) && allAre(isAmount, r, ["toolCalls", "tokens"]) && isIn(STATUSES, r.status);
var areCalls = (ids) => Array.isArray(ids) && ids.every((c) => typeof c === "string");
var isSignal = (s) => isObj(s) && isIn(SIGNALS, s.signal) && areCalls(s.callIds);
var isLesson = (l) => isObj(l) && typeof l.text === "string" && l.text.length > 0 && l.text.length <= 301 && areCalls(l.callIds);
var isSummary = (s) => isObj(s) && allAre(isText, s, ["id", "sessionId", "project", "agentType", "title"]) && (s.model === void 0 || typeof s.model === "string") && (s.isBuiltIn === void 0 || typeof s.isBuiltIn === "boolean") && allAre(isTime, s, ["startedAt", "endedAt"]) && isIn(STATUSES, s.status) && isObj(s.tokens) && allAre(isAmount, s.tokens, ["input", "output", "cacheRead", "cacheWrite5m", "cacheWrite1h"]) && Array.isArray(s.rounds) && s.rounds.length > 0 && s.rounds.every(isRound) && (s.signals === void 0 || Array.isArray(s.signals) && s.signals.every(isSignal)) && (s.lesson === void 0 || isLesson(s.lesson));
var defaultDataDir = () => process.env[HOME_VARIABLE] || join5(homedir4(), `.${APP_ID}`);
var SummaryStore = class {
  dir;
  constructor(dataDir) {
    this.dir = join5(dataDir, "summaries");
  }
  async load() {
    await chmod(this.dir, 448).catch(() => {
    });
    const sessions = await readdir3(this.dir).catch(() => []);
    const files = (await Promise.all(sessions.map(async (s) => (await readdir3(join5(this.dir, s)).catch(() => [])).filter((f) => f.endsWith(".json")).map((f) => join5(this.dir, s, f))))).flat();
    const saved = await Promise.all(files.map(async (f) => {
      try {
        const { version: version2, ...saved2 } = JSON.parse((await readOrdinary(f)).toString());
        if (version2 !== VERSION || !isSummary(saved2.summary)) return null;
        const { cost: _, ...summary } = saved2.summary;
        return { ...saved2, summary };
      } catch {
        return null;
      }
    }));
    return new Map(saved.filter((s) => s !== null).map((s) => [s.summary.id, s]));
  }
  async save(saved) {
    const { summary } = saved;
    if (!isId(summary.sessionId) || !isId(summary.id)) throw new Error("These IDs can not be names of files");
    await writePrivately(join5(this.dir, summary.sessionId, `${summary.id}.json`), JSON.stringify({ version: VERSION, ...saved }));
  }
};

// packages/engine/src/engine.ts
var HOUR = 36e5;
var LIVE_FOR = 24 * HOUR;
var ACTIVE_FOR = HOUR;
var LOOK_EVERY = 500;
var LOOKS_PER_FULL_LOOK = 4;
var CHECK_TIME_EVERY = 1e3;
var RESCAN_EVERY = 5e3;
var RESCAN_AFTER_EVENT = 50;
var RESCAN_AFTER_WATCHING = 250;
var UPDATE_EVERY = 250;
var Tally = class {
  total = new RunningTotal();
  seen = /* @__PURE__ */ new Set();
  /** How far each log has been added. */
  counted = /* @__PURE__ */ new Map();
  update(logs, since = -Infinity) {
    if (logs.some((l) => (this.counted.get(l)?.tracker ?? l.tracker) !== l.tracker)) {
      this.total = new RunningTotal();
      this.seen.clear();
      this.counted.clear();
    }
    for (const log of logs) {
      const { uses } = log.tracker;
      for (const use of uses.slice(this.counted.get(log)?.uses ?? 0)) {
        if (use.at < since || use.messageId && this.seen.has(use.messageId)) continue;
        this.seen.add(use.messageId);
        this.total.add(use);
      }
      this.counted.set(log, { tracker: log.tracker, uses: uses.length });
    }
    return this.total;
  }
};
var LiveSession = class {
  constructor(id, projectDir) {
    this.id = id;
    this.projectDir = projectDir;
  }
  id;
  projectDir;
  main;
  mainChangedAt = 0;
  compactions;
  compactionsChangedAt = 0;
  runs = /* @__PURE__ */ new Map();
  all = new Tally();
  today = { since: 0, tally: new Tally() };
  get runLogs() {
    return [...this.runs.values()].map((r) => r.log);
  }
  get logs() {
    return this.main ? [this.main, ...this.runLogs] : this.runLogs;
  }
  get path() {
    return this.logs.map((l) => l.tracker.cwd).find(Boolean) ?? this.projectDir;
  }
  getTotals() {
    return { own: this.main?.getTotals().tokens ?? NO_TOKENS, total: this.all.update(this.logs).tokens };
  }
  getToday(since) {
    if (this.today.since !== since) this.today = { since, tally: new Tally() };
    return this.today.tally.update(this.runLogs, since);
  }
};
var LiveEngine = class {
  constructor(claudeDir, dataDir, now) {
    this.claudeDir = claudeDir;
    this.dataDir = dataDir;
    this.now = now;
    this.store = new SummaryStore(dataDir);
  }
  claudeDir;
  dataDir;
  now;
  sessions = /* @__PURE__ */ new Map();
  listeners = /* @__PURE__ */ new Set();
  store;
  saved = /* @__PURE__ */ new Map();
  savedVersion = 0;
  usualCache = /* @__PURE__ */ new Map();
  timers = [];
  watcher;
  rescanSoon;
  rescanOnce;
  updateSoon;
  lastUpdate = 0;
  scanning;
  work = /* @__PURE__ */ new Set();
  statuses = "";
  running = false;
  starting = Promise.resolve();
  startNumber = 0;
  scanAgain = false;
  /** What the system reported since the last look. Kept when the engine stops, so that a new start still reads it. */
  reported = /* @__PURE__ */ new Set();
  looks = 0;
  async start() {
    if (!this.running) {
      const why = whyRefused(this.dataDir, [this.claudeDir, ...claudeFolders()]);
      if (why !== void 0) throw new Error(why);
      this.running = true;
      this.starting = this.begin(++this.startNumber);
    }
    return this.starting;
  }
  /** Gives up after any wait during which the engine was stopped, even if it was started again since. */
  async begin(number) {
    const saved = await this.store.load();
    if (number !== this.startNumber) return;
    this.saved = saved;
    this.savedVersion++;
    await this.scan();
    if (number !== this.startNumber) return;
    this.statuses = this.statusKey();
    this.watchFiles();
    this.track(this.scan());
    this.timers = [
      setInterval(() => this.track(this.look()), LOOK_EVERY),
      setInterval(() => this.track(this.scan()), RESCAN_EVERY),
      setInterval(() => this.checkTime(), CHECK_TIME_EVERY)
    ];
  }
  async stop() {
    this.running = false;
    this.startNumber++;
    this.timers.forEach(clearInterval);
    this.timers = [];
    clearTimeout(this.rescanSoon);
    clearTimeout(this.rescanOnce);
    clearTimeout(this.updateSoon);
    this.rescanSoon = this.updateSoon = void 0;
    this.watcher?.close();
    this.watcher = void 0;
    await Promise.allSettled([this.starting, ...this.work]);
  }
  onChange(listener) {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
  getRounds(runId) {
    for (const s of this.sessions.values()) {
      const run2 = s.runs.get(runId);
      if (run2) return run2.log.tracker.rounds;
    }
    return [];
  }
  getState() {
    const projects = /* @__PURE__ */ new Map();
    const problems = [];
    for (const session of this.sessions.values()) {
      for (const log of session.logs) if (log.unreadable) problems.push(`Session ${session.id}: can't read this log format`);
      for (const log of session.logs) if (log.usageUnknown) problems.push(`Session ${session.id}: can't read some token counts, so totals are too low`);
      const state = this.sessionState(session);
      if (!state) continue;
      const { path } = session;
      const project = projects.get(path) ?? { path, name: path.split(/[\\/]/).filter(Boolean).at(-1) ?? path, sessions: [] };
      project.sessions.push(state);
      projects.set(path, project);
    }
    const newest = (p) => p.sessions[0].lastActivityAt;
    for (const p of projects.values()) p.sessions.sort((a, b) => b.lastActivityAt - a.lastActivityAt);
    return { projects: [...projects.values()].sort((a, b) => newest(b) - newest(a)), problems: [...new Set(problems)], today: this.today(), checklistSeen: this.sawChecklist() };
  }
  checklistSeen = false;
  checkedVersion = -1;
  sawChecklist() {
    if (this.checklistSeen) return true;
    const live = [...this.sessions.values()].some((s) => s.runLogs.some((l) => l.tracker.rounds.some((r) => r.checklist)));
    const saved = this.checkedVersion !== this.savedVersion && [...this.saved.values()].some((s) => s.summary.rounds.some((r) => r.checklist));
    this.checkedVersion = this.savedVersion;
    return this.checklistSeen = live || saved;
  }
  today() {
    const midnight = new Date(this.now()).setHours(0, 0, 0, 0);
    let tokens = NO_TOKENS;
    for (const s of this.sessions.values()) tokens = addTokens(tokens, s.getToday(midnight).tokens);
    return { tokens };
  }
  summaries = { version: -1, list: [] };
  getSummaries() {
    if (this.summaries.version !== this.savedVersion) {
      const all = [...this.saved.values()].map((s) => s.summary), builtIn = new Set(all.filter((s) => s.isBuiltIn).map((s) => s.agentType));
      this.summaries = { version: this.savedVersion, list: all.map((s) => s.isBuiltIn === void 0 && builtIn.has(s.agentType) ? { ...s, isBuiltIn: true } : s) };
    }
    return this.summaries.list;
  }
  async getDetails(runId, find) {
    const now = this.now();
    for (const s of this.sessions.values()) {
      const run2 = s.runs.get(runId);
      if (!run2) continue;
      return detailsOf(run2, s.path, nestedIn([...s.runs.values()], runId, now), now, find);
    }
    return await this.readDetails(runId, find) ?? (this.saved.has(runId) ? detailsFromSummary(this.saved.get(runId).summary) : null);
  }
  async readDetails(runId, find) {
    const found = await this.readRun(runId);
    if (!found) return null;
    const now = this.now();
    return detailsOf(found.run, found.project, nestedIn(found.children, runId, now), now, find);
  }
  /** Reads a run that isn't in the live view. */
  async readRun(runId) {
    const session = (await discover(this.claudeDir)).find((s) => s.runs.some((r) => r.id === runId));
    if (!session) return null;
    const runs = await Promise.all(session.runs.map(async (found) => {
      const run3 = new LiveRun(found.id, session.id, found.metaPath, found.log.path);
      await run3.update(found);
      return run3;
    }));
    const run2 = runs.find((r) => r.id === runId);
    const children = runs.filter((r) => r.meta.parentAgentId === runId);
    await Promise.all([run2, ...children].map((r) => r.log.read()));
    const compactions = new CompactionLog(session.compactions.path);
    await compactions.read();
    compactions.assign([run2.log]);
    const project = (session.mainLog && await readCwd(session.mainLog.path)) ?? run2.log.tracker.cwd ?? session.projectDir;
    return { run: run2, children, project };
  }
  async loadHistory() {
    const task = this.readHistory();
    this.track(task);
    return task;
  }
  async readHistory() {
    for (const session of await discover(this.claudeDir)) {
      if (this.sessions.has(keyOf(session))) continue;
      const compactions = new CompactionLog(session.compactions.path);
      await compactions.read();
      let project;
      for (const found of session.runs) {
        if (!this.running) break;
        const changes2 = { logChangedAt: found.log.changedAt, metaChangedAt: found.metaChangedAt, compactionsChangedAt: session.compactions.changedAt };
        if (isCurrent(this.saved.get(found.id), changes2)) continue;
        const run2 = new LiveRun(found.id, session.id, found.metaPath, found.log.path);
        await run2.update(found);
        run2.compactionsChangedAt = session.compactions.changedAt;
        await run2.log.read();
        compactions.assign([run2.log]);
        project ??= session.mainLog && await readCwd(session.mainLog.path);
        await this.save(run2, project ?? run2.log.tracker.cwd ?? session.projectDir);
      }
    }
    const live = [...this.sessions.values()].flatMap((s) => [...s.runs.values()].map((r) => r.summary(s.path, this.now())));
    const all = new Map([...this.saved.values()].map((s) => [s.summary.id, s.summary]));
    for (const s of live) if (s) all.set(s.id, s);
    return [...all.values()].sort((a, b) => b.endedAt - a.endedAt);
  }
  sessionState(session) {
    const now = this.now();
    const runs = [...session.runs.values()].flatMap((run2) => {
      const { rounds } = run2.log.tracker;
      const round = rounds.at(-1);
      const status = run2.status(now);
      if (!round || !status) return [];
      const { tokens } = run2.getTotals();
      return [{
        id: run2.id,
        sessionId: session.id,
        parentRunId: run2.meta.parentAgentId,
        meta: run2.meta,
        status,
        progress: getProgress(round, status),
        round,
        roundCount: rounds.length,
        openCall: openCall(round),
        tokens,
        roundTokens: rounds.length === 1 ? tokens : sumTokens([round]),
        usual: this.usual(run2.meta.agentType)
      }];
    });
    const lastActivityAt = Math.max(0, ...session.logs.map((l) => l.tracker.rounds.at(-1)?.lastActivityAt ?? 0));
    if (!lastActivityAt) return null;
    const { own, total } = session.getTotals();
    return { id: session.id, lastActivityAt, ownTokens: own, totalTokens: total, runs };
  }
  usual(agentType) {
    const cached = this.usualCache.get(agentType);
    if (cached?.version === this.savedVersion) return cached.usual;
    const usual = usualUse([...this.saved.values()].flatMap((s) => s.summary.rounds), agentType);
    this.usualCache.set(agentType, { version: this.savedVersion, usual });
    return usual;
  }
  scan() {
    if (this.scanning) this.scanAgain = true;
    else this.scanning = this.scanUntilCurrent().finally(() => {
      this.scanning = void 0;
    });
    return this.scanning;
  }
  async scanUntilCurrent() {
    do {
      this.scanAgain = false;
      await this.scanNow();
    } while (this.scanAgain && this.running);
  }
  async scanNow() {
    const oldest = this.now() - LIVE_FOR;
    const found = (await discover(this.claudeDir)).filter((s) => s.changedAt >= oldest);
    const keys = new Set(found.map(keyOf));
    let changed = false;
    for (const key of this.sessions.keys()) if (!keys.has(key)) {
      this.sessions.delete(key);
      changed = true;
    }
    for (const f of found) changed = await this.updateSession(f) || changed;
    if (changed) this.changed();
  }
  async updateSession(found) {
    const key = keyOf(found);
    const session = this.sessions.get(key) ?? new LiveSession(found.id, found.projectDir);
    const reads = [];
    let metaChanged = false;
    if (found.mainLog && found.mainLog.changedAt !== session.mainChangedAt) {
      session.main ??= new LiveLog(found.mainLog.path);
      session.mainChangedAt = found.mainLog.changedAt;
      reads.push(session.main.read());
    }
    for (const f of found.runs) {
      const run2 = session.runs.get(f.id) ?? new LiveRun(f.id, found.id, f.metaPath, f.log.path);
      const logIsNew = run2.logChangedAt !== f.log.changedAt;
      metaChanged ||= run2.metaChangedAt !== f.metaChangedAt;
      await run2.update(f);
      run2.compactionsChangedAt = found.compactions.changedAt;
      session.runs.set(f.id, run2);
      if (logIsNew) reads.push(run2.log.read());
    }
    if (found.compactions.changedAt !== session.compactionsChangedAt) {
      session.compactions ??= new CompactionLog(found.compactions.path);
      session.compactionsChangedAt = found.compactions.changedAt;
      reads.push(session.compactions.read());
    }
    await Promise.all(reads);
    session.compactions?.assign(session.logs);
    this.sessions.set(key, session);
    if (reads.length || metaChanged) await this.saveOver(session);
    return reads.length > 0 || metaChanged;
  }
  /**
   * Reads what the system reported, all at once, because opening files costs more than reading them. Its reports can be late or
   * missing, so now and then, and always while it isn't watching, this covers every agent still at work. Scans notice the rest.
   */
  async look() {
    const isFull = this.looks++ % LOOKS_PER_FULL_LOOK === 0 || !this.watcher;
    const failed = [...this.sessions.values()].flatMap((s) => s.logs).filter((l) => l.failed);
    const logs = /* @__PURE__ */ new Set([...this.reported, ...failed, ...isFull ? this.activeLogs() : []]);
    this.reported.clear();
    await this.readLogs([...logs]);
  }
  activeLogs() {
    const now = this.now();
    return [...this.sessions.values()].flatMap((s) => [...s.main ? [s.main] : [], ...[...s.runs.values()].filter((r) => !isOver(r.status(now))).map((r) => r.log)]).filter((l) => (l.tracker.rounds.at(-1)?.lastActivityAt ?? 0) >= now - ACTIVE_FOR);
  }
  async readLogs(logs) {
    const before = logs.map((l) => l.version);
    await Promise.all(logs.map((l) => l.read()));
    if (logs.some((l, i) => l.version !== before[i])) this.changed();
  }
  watchFiles() {
    const root = join6(this.claudeDir, "projects");
    try {
      this.watcher = watch(root, { recursive: true }, (_event, name) => {
        const path = name ? join6(root, name.toString()) : "";
        const log = path.endsWith(".jsonl") && [...this.sessions.values()].flatMap((s) => s.logs).find((l) => l.path === path);
        if (log && !log.tracker.rounds.length) this.track(this.readLogs([log]));
        else if (log) this.reported.add(log);
        else this.rescanSoon ??= setTimeout(() => {
          this.rescanSoon = void 0;
          this.track(this.scan());
        }, RESCAN_AFTER_EVENT);
      });
      this.watcher.on("error", () => {
        clearTimeout(this.rescanOnce);
        this.watcher?.close();
        this.watcher = void 0;
      });
      this.rescanOnce = setTimeout(() => this.track(this.scan()), RESCAN_AFTER_WATCHING);
    } catch {
    }
  }
  checkTime() {
    if (!this.watcher) {
      this.watchFiles();
      if (this.watcher) this.track(this.scan());
    }
    if (this.statusKey() !== this.statuses) {
      this.changed();
      this.track(Promise.all([...this.sessions.values()].map((s) => this.saveOver(s))));
    }
  }
  statusKey() {
    const now = this.now();
    return [...this.sessions.values()].flatMap((s) => [...s.runs.values()].map((r) => `${r.id}:${r.status(now)}`)).join();
  }
  changed() {
    if (!this.running || this.updateSoon) return;
    this.updateSoon = setTimeout(() => {
      this.updateSoon = void 0;
      this.lastUpdate = Date.now();
      this.statuses = this.statusKey();
      if (!this.listeners.size) return;
      const state = this.getState();
      for (const listener of this.listeners) listener(state);
    }, Math.max(0, this.lastUpdate + UPDATE_EVERY - Date.now()));
  }
  async saveOver(session) {
    for (const run2 of session.runs.values()) {
      const old = this.saved.get(run2.id);
      const status = run2.status(this.now());
      if (isOver(status) && (!isCurrent(old, run2.changes) || old?.summary.status !== status)) await this.save(run2, session.path);
    }
  }
  async save(run2, project) {
    const summary = run2.summary(project, this.now());
    if (!summary) return;
    const saved = { ...run2.changes, summary };
    this.saved.set(run2.id, saved);
    this.savedVersion++;
    await this.store.save(saved).catch(() => {
    });
  }
  track(task) {
    const settled = task.catch(() => {
    }).finally(() => this.work.delete(settled));
    this.work.add(settled);
  }
};
function nestedIn(runs, parentId, now) {
  return runs.filter((r) => r.meta.parentAgentId === parentId).flatMap((r) => {
    const status = r.status(now);
    return status ? [{ id: r.id, agentType: r.meta.agentType, title: r.meta.description, status }] : [];
  });
}
var keyOf = (s) => join6(s.projectDir, s.id);
function createEngine(o = {}) {
  return new LiveEngine(o.claudeDir ?? defaultClaudeDir(), o.dataDir ?? defaultDataDir(), o.now ?? Date.now);
}

// packages/engine/src/lessons.ts
import { join as join7 } from "node:path";
var LONGEST_LESSON2 = 600;
var values = (v) => isObj(v) ? Object.values(v) : [];
async function readLessons(claudeDir) {
  let raw;
  try {
    raw = JSON.parse((await readOrdinary(join7(claudeDir, "improvement", "state.json"))).toString());
  } catch {
  }
  const agents = isObj(raw) ? Object.entries(raw).filter((e) => isObj(e[1])) : [];
  const found = agents.map(([agentType, a]) => ({
    agentType,
    scores: values(a.scores).filter((v) => typeof v === "number" && v >= 1 && v <= 5),
    lessons: values(a.keys).flatMap((l) => isObj(l) && l.status !== "retired" && (l.kind === "strength" || l.kind === "weakness") && typeof l.lesson === "string" ? [{ kind: l.kind, text: firstOf(l.lesson, LONGEST_LESSON2) }] : [])
  }));
  return {
    scores: found.flatMap(({ agentType, scores }) => scores.map((value) => ({ agentType, value, from: "lesson" }))),
    lessons: found.filter((f) => f.lessons.length || f.scores.length).map(({ agentType, scores, lessons }) => ({
      agentType: shorten(agentType),
      lessons,
      ...scores.length ? { score: { average: scores.reduce((a, b) => a + b, 0) / scores.length, count: scores.length } } : {}
    }))
  };
}

// packages/engine/src/ratings.ts
import { readdir as readdir4, rm as rm2 } from "node:fs/promises";
import { join as join8 } from "node:path";

// packages/engine/src/retries.ts
var WAITS = [1e3, 2e3, 4e3, 8e3, 3e4];
var EARLY = 100;
var Retries = class {
  constructor(now) {
    this.now = now;
  }
  now;
  files;
  failures = 0;
  failedAt;
  /** How many waits are over. */
  over = 0;
  /** Another text when the files have changed, whose stamp this is, and once at the end of each wait. */
  stamp(files) {
    if (files !== this.files) {
      this.files = files;
      this.start();
    }
    return `${files} ${this.over + Number(this.isDue())}`;
  }
  /** Something could not be read. During a wait this changes nothing. */
  failed() {
    if (this.failedAt !== void 0 && !this.isDue()) return;
    this.endWait();
    this.failures++;
    this.failedAt = this.now();
  }
  worked() {
    this.endWait();
    this.start();
  }
  start() {
    this.failures = 0;
    this.failedAt = void 0;
  }
  endWait() {
    if (this.isDue()) this.over++;
  }
  /** Also when the clock was set back since, or that could take hours. */
  isDue() {
    return this.failedAt !== void 0 && Math.abs(this.now() - this.failedAt) >= WAITS[Math.min(this.failures, WAITS.length) - 1] - EARLY;
  }
};

// packages/engine/src/ratings.ts
var RatingStore = class {
  dir;
  /** What each file held when it was last read or written. */
  known = /* @__PURE__ */ new Map();
  retries;
  constructor(dataDir, now = Date.now) {
    this.retries = new Retries(now);
    this.dir = join8(dataDir, "ratings");
  }
  /** Another text when there may be something new to read, or when it is time to try again. Every rating is a new file, so the folder tells. */
  async stamp() {
    return this.retries.stamp(await stampOf(this.dir));
  }
  /** What can't be read at the moment stays as it was. */
  async load() {
    let failed = false;
    const names = await whenFree(() => readdir4(this.dir)).catch((error) => {
      if (isMissing(error)) return [];
      failed = true;
      return [...this.known.keys()];
    });
    const all = await Promise.all(names.filter((f) => f.endsWith(".json")).map(async (f) => {
      const rated = await this.read(f).catch(() => {
        failed = true;
        return this.known.get(f);
      });
      return rated ? [[f, rated]] : [];
    }));
    if (failed) this.retries.failed();
    else this.retries.worked();
    this.known = new Map(all.flat());
    return new Map(this.known.values());
  }
  /** Null when it holds no rating. Throws when it can't be read. */
  async read(name) {
    let text;
    try {
      text = (await whenFree(() => readOrdinary(join8(this.dir, name)))).toString();
    } catch (error) {
      if (isMissing(error)) return null;
      throw error;
    }
    try {
      const raw = JSON.parse(text);
      if (!isObj(raw) || typeof raw.runId !== "string" || typeof raw.agentType !== "string" || raw.rating !== "up" && raw.rating !== "down") return null;
      return [raw.runId, { agentType: raw.agentType, rating: raw.rating }];
    } catch {
      return null;
    }
  }
  /** Null takes the rating back. */
  async rate(runId, agentType, rating) {
    const name = `${encodeURIComponent(runId)}.json`, path = join8(this.dir, name);
    if (rating) {
      await writePrivately(path, JSON.stringify({ runId, agentType, rating, ratedAt: Date.now() }));
      this.known.set(name, [runId, { agentType, rating }]);
    } else {
      await rm2(path, { force: true });
      this.known.delete(name);
    }
  }
};

// packages/engine/src/settings.ts
import { join as join9 } from "node:path";

// packages/engine/src/lock.ts
import { mkdir as mkdir2, open as open3, rm as rm3, stat as stat5 } from "node:fs/promises";
import { dirname as dirname3 } from "node:path";
import { setTimeout as wait2 } from "node:timers/promises";
var LOCK_WAIT = 1e3;
var LOCK_RETRY = 20;
var LOCK_STALE = 1e4;
var idFrom = ({ ino, mtimeMs }) => ({ ino, mtimeMs });
var idOf2 = (path) => whenFree(() => stat5(path)).then(idFrom, () => null);
var isSame2 = (a, b) => a?.ino === b.ino && a.mtimeMs === b.mtimeMs;
var isStale = ({ mtimeMs }) => Math.abs(Date.now() - mtimeMs) > LOCK_STALE;
var isTaken = (error) => error.code === "EEXIST" || isInUse(error);
var LockTaken = class extends Error {
};
async function createLock(path) {
  const file = await open3(path, "wx", 384);
  try {
    return idFrom(await file.stat());
  } finally {
    await file.close();
  }
}
async function removeLock(lock, seen2) {
  const takeover = `${lock}.takeover`;
  for (const end = Date.now() + LOCK_WAIT; ; ) {
    if (!isSame2(await idOf2(lock), seen2)) return false;
    try {
      await createLock(takeover);
      break;
    } catch (error) {
      if (!isTaken(error)) throw error;
      if (Date.now() > end) return false;
    }
    const other = await idOf2(takeover);
    if (other && isStale(other)) await whenFree(() => rm3(takeover, { force: true }));
    else await wait2(LOCK_RETRY);
  }
  try {
    if (!isSame2(await idOf2(lock), seen2)) return false;
    await whenFree(() => rm3(lock));
    return true;
  } finally {
    await whenFree(() => rm3(takeover, { force: true }));
  }
}
async function takeLock(lock) {
  await mkdir2(dirname3(lock), { recursive: true, mode: 448 });
  for (const end = Date.now() + LOCK_WAIT; ; ) {
    try {
      return await createLock(lock);
    } catch (error) {
      if (!isTaken(error)) throw error;
      if (Date.now() > end) throw error.code === "EEXIST" ? new LockTaken("Another copy has the lock") : error;
    }
    const seen2 = await idOf2(lock);
    if (seen2 && isStale(seen2)) await removeLock(lock, seen2);
    else await wait2(LOCK_RETRY);
  }
}
async function withLock(lock, work) {
  const mine = await takeLock(lock);
  const stillMine = async () => {
    if (!isSame2(await idOf2(lock), mine)) throw new LockTaken("Another copy took over");
  };
  try {
    const result = await work(stillMine);
    await stillMine();
    return result;
  } finally {
    await removeLock(lock, mine).catch(() => false);
  }
}

// packages/engine/src/settings.ts
var SettingsStore = class {
  constructor(dataDir, now = Date.now) {
    this.dataDir = dataDir;
    this.retries = new Retries(now);
    this.file = join9(dataDir, "settings.json");
    this.lock = join9(dataDir, "settings.lock");
  }
  dataDir;
  file;
  lock;
  /** What the file held when it was last in order. Empty when there was no file. */
  good = {};
  retries;
  /** Another text when there may be something new to read, or when it is time to try again. */
  async stamp() {
    return this.retries.stamp(await stampOf(this.file));
  }
  /** The settings to start with: the defaults without notes when the file can't be read. It stays where it is, because other copies follow it. */
  async load() {
    return await this.reload() ?? withoutNotes(readSettings({}));
  }
  /** The settings in the file now, or null when it can't be read. Someone may be halfway through editing it, so it stays where it is. */
  async reload() {
    try {
      const mistake = await this.look();
      this.retries.worked();
      return mistake ? null : readSettings(this.good);
    } catch {
      return null;
    }
  }
  /** Changes only the fields given, on top of what is in the file now, so another copy's changes survive. A file with a mistake is saved elsewhere and replaced by the last good settings, without notes. One that can't be read can't be saved either, so then nothing changes. */
  change(patch) {
    return withLock(this.lock, async (stillMine) => {
      const mistake = await this.look();
      if (mistake) await writePrivately(join9(this.dataDir, "settings.damaged.json"), mistake);
      const raw = this.good;
      const old = readSettings(raw);
      const settings = applyPatch(mistake ? withoutNotes(old) : old, patch);
      const changed = { ...raw, ...settings };
      await stillMine();
      await writePrivately(this.file, JSON.stringify(changed, null, 2));
      this.good = changed;
      this.retries.worked();
      return settings;
    });
  }
  /** Remembers what is in the file. When it has a mistake, gives its bytes instead. Throws when it can't be read. */
  async look() {
    let bytes;
    try {
      bytes = await whenFree(() => readOrdinary(this.file));
    } catch (error) {
      if (!isMissing(error)) {
        this.retries.failed();
        throw error;
      }
      this.good = {};
      return null;
    }
    try {
      const raw = JSON.parse(bytes.toString());
      if (!isObj(raw)) return bytes;
      this.good = raw;
      return null;
    } catch {
      return bytes;
    }
  }
};

// packages/engine/src/dashboard.ts
var READ_SOURCES_EVERY = 6e4;
var FOLLOW_EVERY = 1e3;
var FINISHING_FOR = 2e3;
var runsOf = (state) => state.projects.flatMap((p) => p.sessions.flatMap((s) => s.runs));
var Dashboard = class {
  engine;
  claudeDir;
  pluginsDir;
  settingsStore;
  ratingStore;
  now;
  dataDir;
  settings = DEFAULT_SETTINGS;
  ratings = /* @__PURE__ */ new Map();
  /** A time, so that it is also another one after the engine has started again. */
  detailsAt = Date.now();
  lessons = { scores: [], lessons: [] };
  customAgents = [];
  scores = [];
  boardListener = () => {
  };
  settingsListener = () => {
  };
  /** Whether the add-on is installed. Nothing as long as nobody could tell. */
  hasAddon;
  /** While the record gives no answer, it is looked at again without waiting for a change. */
  addonRetries;
  stopped = false;
  queue = Promise.resolve();
  /** What settings, ratings and the record of the add-on looked like just before they were last read. */
  seen = [];
  timer;
  followTimer;
  /** The runs that were not over when the board was last sent. */
  atWork = /* @__PURE__ */ new Set();
  finishing = /* @__PURE__ */ new Map();
  constructor({ claudeDir: given, dataDir = defaultDataDir(), now = Date.now } = {}) {
    const claudeDir = given ?? defaultClaudeDir();
    this.engine = createEngine({ claudeDir, dataDir, now });
    this.claudeDir = claudeDir;
    this.pluginsDir = given === void 0 ? pluginsDirOf(claudeDir) : join10(claudeDir, "plugins");
    this.settingsStore = new SettingsStore(dataDir, now);
    this.ratingStore = new RatingStore(dataDir, now);
    this.now = now;
    this.dataDir = dataDir;
    this.addonRetries = new Retries(now);
  }
  onBoard(listener) {
    this.boardListener = listener;
  }
  onSettings(listener) {
    this.settingsListener = listener;
  }
  /** Fails before it reads or writes anything when the data folder can't be used. The error is a sentence for the user. */
  async start() {
    const why = whyRefused(this.dataDir, [this.claudeDir, ...claudeFolders()]);
    if (why !== void 0) throw new Error(why);
    await this.inTurn(async () => {
      this.seen = await this.stamps();
      [this.settings, this.ratings] = await Promise.all([this.settingsStore.load(), this.ratingStore.load(), this.loadAddon()]);
    });
    if (this.stopped) return;
    this.settingsListener(this.settings);
    this.engine.onChange((state) => this.send(state));
    await this.engine.start();
    await this.readSources();
    if (this.stopped) return;
    this.send();
    this.followSoon();
    this.timer = setInterval(() => {
      void this.readSources().then(() => this.send());
    }, READ_SOURCES_EVERY);
    void this.engine.loadHistory().then(() => this.send(), () => {
    });
  }
  async stop() {
    this.stopped = true;
    clearInterval(this.timer);
    clearTimeout(this.followTimer);
    for (const timer of this.finishing.values()) clearTimeout(timer);
    this.boardListener = this.settingsListener = () => {
    };
    await Promise.all([this.engine.stop(), this.queue]);
  }
  async getDetails(runId, find) {
    const run2 = await this.engine.getDetails(runId, find);
    const rating = this.ratings.get(runId)?.rating;
    return run2 && { ...run2, ...rating ? { rating } : {} };
  }
  getHistory() {
    return this.engine.loadHistory();
  }
  /** Lessons only have the name of an agent. One the user wrote counts as that, also when a built-in one has the same name. */
  async getLessons() {
    if (!this.settings.hideBuiltIn) return this.lessons.lessons;
    const runs = [...this.liveRuns().map((r) => r.meta), ...this.engine.getSummaries()];
    const own = new Set([...this.customAgents.map((a) => a.name), ...runs.filter((r) => r.isBuiltIn === false).map((r) => r.agentType)].map(shorten));
    const builtIn = new Set(runs.filter((r) => r.isBuiltIn).map((r) => shorten(r.agentType)));
    return this.lessons.lessons.filter(({ agentType }) => own.has(agentType) || !builtIn.has(agentType));
  }
  changeSettings(patch) {
    return this.inTurn(async () => {
      this.settings = await this.settingsStore.change(patch);
      this.settingsListener(this.settings);
      this.send();
    });
  }
  /** Hides an item until its problem gets worse, or shows it again. */
  dismiss(itemId, dismissed) {
    return this.changeSettings({ dismissed: { [itemId]: dismissed || null } });
  }
  async rate(runId, rating) {
    const agentType = this.agentTypeOf(runId);
    if (agentType === void 0) throw new Error("Unknown run");
    await this.inTurn(async () => {
      await this.ratingStore.rate(runId, agentType, rating);
      if (rating) this.ratings.set(runId, { agentType, rating });
      else this.ratings.delete(runId);
      this.ratingsChanged();
      this.send();
    });
  }
  /** Changes and reads go one at a time, so something read earlier never replaces something newer. */
  inTurn(task) {
    const turn = this.queue.then(task);
    this.queue = turn.catch(() => {
    });
    return turn;
  }
  stamps() {
    return Promise.all([this.settingsStore.stamp(), this.ratingStore.stamp(), addonStamp(this.pluginsDir).then((stamp) => this.addonRetries.stamp(stamp))]);
  }
  /** The next look starts a second after the last one ended, so slow ones never pile up. */
  followSoon() {
    if (!this.stopped) this.followTimer = setTimeout(() => {
      void this.inTurn(() => this.follow()).catch(() => {
      }).then(() => this.followSoon());
    }, FOLLOW_EVERY);
  }
  /** Reads again what another copy has changed. This copy's own changes are noticed too, but are no news. */
  async follow() {
    if (this.stopped) return;
    const before = this.seen;
    this.seen = await this.stamps();
    const [settings, ratings, addon2] = this.seen.map((stamp, i) => stamp !== before[i]);
    const news = [settings && await this.reloadSettings(), ratings && await this.reloadRatings(), addon2 && await this.loadAddon(true)];
    if (news.includes(true)) this.send();
  }
  /** While the file can't be read, everything stays as it was, but there are no notes. */
  async reloadSettings() {
    const settings = await this.settingsStore.reload() ?? withoutNotes(this.settings);
    if (isDeepStrictEqual(settings, this.settings)) return false;
    this.settings = settings;
    this.settingsListener(settings);
    return true;
  }
  /** True when it was installed or removed since. While nobody can tell, it stays as it was. `once` is for the repeated looks: what the user does waits for them. */
  async loadAddon(once = false) {
    const before = this.hasAddon, scopes = await addonScopes(this.pluginsDir, once);
    if (scopes) {
      this.addonRetries.worked();
      this.hasAddon = scopes.length > 0;
    } else this.addonRetries.failed();
    return this.hasAddon !== before;
  }
  async reloadRatings() {
    const ratings = await this.ratingStore.load();
    if (isDeepStrictEqual(ratings, this.ratings)) return false;
    this.ratings = ratings;
    this.ratingsChanged();
    return true;
  }
  ratingsChanged() {
    this.detailsAt = Math.max(Date.now(), this.detailsAt + 1);
    this.updateScores();
  }
  liveRuns() {
    return runsOf(this.engine.getState());
  }
  agentTypeOf(runId) {
    return (this.liveRuns().find((r) => r.id === runId)?.meta ?? this.engine.getSummaries().find((s) => s.id === runId))?.agentType;
  }
  readSources() {
    return this.inTurn(async () => {
      if (this.stopped) return;
      const projects = this.engine.getState().projects.map((p) => p.path);
      [this.customAgents, this.lessons] = await Promise.all([readCustomAgents(this.claudeDir, projects), readLessons(this.claudeDir)]);
      this.updateScores();
    });
  }
  updateScores() {
    this.scores = [
      ...[...this.ratings.values()].map(({ agentType, rating }) => ({ agentType, value: rating === "up" ? 5 : 1, from: "rating" })),
      ...this.lessons.scores
    ];
  }
  /** Only a run that this app has seen at work, so that nothing of this shows at the start. */
  noteFinished(runs) {
    for (const run2 of runs) {
      const { id } = run2;
      if (!endsInView(run2) || !this.atWork.has(id)) continue;
      clearTimeout(this.finishing.get(id));
      this.finishing.set(id, setTimeout(() => {
        this.finishing.delete(id);
        this.send();
      }, FINISHING_FOR));
    }
    this.atWork = new Set(runs.filter((r) => !isOver(r.status)).map((r) => r.id));
  }
  send(state = this.engine.getState()) {
    if (this.stopped) return;
    this.noteFinished(runsOf(state));
    const { settings, ratings, detailsAt, scores, customAgents, hasAddon = true } = this;
    const now = this.now();
    this.boardListener(toBoard(state, now, { settings, ratings, detailsAt, hasAddon, finishing: this.finishing, feedback: feedbackFor({ state, history: this.engine.getSummaries(), scores, customAgents, settings, now }) }));
  }
};

// packages/host/src/addon.ts
import { readdir as readdir5, readFile as readFile3, rm as rm4, stat as stat6 } from "node:fs/promises";
import { dirname as dirname4, join as join11, relative, resolve as resolve2 } from "node:path";

// packages/host/src/shell-words.ts
var forSh = (text) => `'${text.replaceAll("'", "'\\''")}'`;

// packages/host/src/addon.ts
var PARTS = [".claude-plugin", "app", "hooks", "open.mjs", "skills"];
var MANIFEST = join11(".claude-plugin", "plugin.json");
var placeIn = (dataDir) => join11(dataDir, "addon");
async function versionIn(folder) {
  const { version: version2 } = JSON.parse((await whenFree(() => readOrdinary(join11(folder, MANIFEST)))).toString());
  return typeof version2 === "string" && /^\d+\.\d+\.\d+/.test(version2) ? version2 : void 0;
}
var UnknownVersion = class extends Error {
};
async function placedVersion(folder) {
  try {
    return await versionIn(folder);
  } catch (error) {
    const { code: code2 } = error;
    if (code2 === void 0 || ["ENOENT", "ENOTDIR", "EISDIR"].includes(code2)) return void 0;
    throw new UnknownVersion(`The version can't be read: ${code2}`);
  }
}
function isOlder(a, b) {
  const compare2 = (x, y) => x.localeCompare(y, "en", { numeric: true });
  const numbers = (v) => /^[\d.]*/.exec(v)[0], suffix = (v) => v.slice(numbers(v).length);
  return (compare2(numbers(a), numbers(b)) || Number(!suffix(a)) - Number(!suffix(b)) || compare2(suffix(a), suffix(b))) < 0;
}
async function entriesOf(folder, part) {
  if ((await stat6(join11(folder, part))).isFile()) return [{ path: part, isFile: true }];
  const entries = await readdir5(join11(folder, part), { recursive: true, withFileTypes: true });
  return entries.map((e) => ({ path: relative(folder, join11(e.parentPath, e.name)), isFile: e.isFile() }));
}
async function isSame3(source, folder) {
  try {
    const files = (await Promise.all(PARTS.map((part) => entriesOf(source, part)))).flat().filter((e) => e.isFile);
    const same = await Promise.all(files.map(async ({ path }) => {
      const wanted = await whenFree(() => readFile3(join11(source, path)));
      return whenFree(() => readOrdinary(join11(folder, path), Infinity)).then((there) => wanted.equals(there), (error) => {
        if (["ENOENT", "ENOTDIR", "EISDIR"].includes(error.code ?? "")) return false;
        throw error;
      });
    }));
    return !same.includes(false);
  } catch {
    return true;
  }
}
var noneIfMissing = (error) => {
  if (error.code === "ENOENT") return [];
  throw error;
};
async function placeAddon(source, dataDir) {
  const folder = placeIn(dataDir);
  const version2 = await versionIn(source);
  if (version2 === void 0) throw new Error("The add-on has no version");
  const isThere = async () => {
    const there = await placedVersion(folder);
    return there !== void 0 && !isOlder(there, version2) && (isOlder(version2, there) || await isSame3(source, folder));
  };
  if (await isThere()) return folder;
  await withLock(join11(dataDir, "addon.lock"), async (stillMine) => {
    if (await isThere()) return;
    const wanted = (await Promise.all(PARTS.map((part) => entriesOf(source, part)))).flat();
    const files = await Promise.all(wanted.filter((e) => e.isFile && e.path !== MANIFEST).map(async ({ path }) => ({ path, bytes: await readFile3(join11(source, path)) })));
    const manifest = await readFile3(join11(source, MANIFEST));
    const old = (await Promise.all(PARTS.map((part) => entriesOf(folder, part).catch(noneIfMissing)))).flat();
    const remove = async (path) => {
      await stillMine();
      await rm4(join11(folder, path), { recursive: true, force: true, maxRetries: 5 });
    };
    const write2 = async (path, bytes) => {
      await stillMine();
      await writePrivately(join11(folder, path), bytes);
    };
    await remove(MANIFEST);
    const names = /* @__PURE__ */ new Set([...PARTS, ...wanted.map((e) => e.path)]);
    for (const { path } of old) if (!names.has(path) && names.has(dirname4(path))) await remove(path);
    for (const { path, bytes } of files) await write2(path, bytes);
    await write2(MANIFEST, manifest);
  }).catch(async (error) => {
    if (!await isThere().catch(() => false)) throw error;
  });
  return folder;
}
function whyNotPlaced(error, dataDir) {
  if (error instanceof LockTaken) return "Another copy of the app is preparing it.";
  if (error instanceof UnknownVersion) return "The one that is there is in use, or can't be read.";
  const code2 = error.code ?? "";
  if (["ENOSPC", "EDQUOT"].includes(code2)) return "The disk is full.";
  if (["EACCES", "EPERM", "EROFS"].includes(code2)) return `The folder ${dataDir} can't be written to.`;
  return "Copying it failed.";
}
var forWindows = (text) => /[$`“”„]/.test(text) ? `'${text.replace(/['‘’‚‛]/g, "$&$&")}'` : `"${text}"`;
function installCommand(folder, platform) {
  const quoted = platform === "win32" ? forWindows(folder) : forSh(folder);
  return [`claude plugin marketplace add ${quoted}`, `claude plugin install ${APP_ID}@${APP_ID}`].join(platform === "win32" ? "\n" : " && ");
}
var removeCommand = (platform) => [`claude plugin uninstall ${APP_ID}@${APP_ID}`, `claude plugin marketplace remove ${APP_ID}`].join(platform === "win32" ? "\n" : "; ");
var removeFromProject = (scope) => `claude plugin uninstall ${APP_ID}@${APP_ID} --scope ${scope}`;
var UPDATE_COMMAND = `claude plugin update ${APP_ID}@${APP_ID}`;
var ENABLE_COMMAND = `claude plugin enable ${APP_ID}@${APP_ID}`;
var addonCommands = (dataDir, platform) => ({
  addonCommand: installCommand(placeIn(resolve2(dataDir)), platform),
  removeCommand: removeCommand(platform),
  typeIn: platform === "win32" ? "PowerShell" : "a terminal"
});

// packages/host/src/addon-offer.ts
async function offerAddon({ source, dataDir, platform }) {
  const { addonCommand: command } = addonCommands(dataDir, platform);
  const refused = whyRefused(dataDir);
  if (refused !== void 0) return { command, problem: refused };
  try {
    await placeAddon(source, dataDir);
  } catch (error) {
    return { command, problem: `The add-on could not be prepared. ${whyNotPlaced(error, dataDir)}` };
  }
  return { command };
}

// packages/terminal/package.json
var version = "1.0.0-beta.3";

// packages/terminal/src/app.ts
import { emitKeypressEvents } from "node:readline";

// packages/ui/src/card-text.ts
var MOST_LETTERS = 100;
var cut2 = (text) => text.length > MOST_LETTERS ? `${firstOf(text, MOST_LETTERS)}\u2026` : text;
var COMMANDS = /(?:\x1b\[|\x9b)[0-?]*[ -/]*[@-~]|(?:\x1b[\]PX^_]|[\x90\x98\x9d-\x9f])[^\x07\x1b\x80-\x9f]*(?:\x07|\x1b\\|\x9c)|\x1b[ -/]*[0-~]/g;
var clean2 = (text) => text.replace(COMMANDS, "").replace(/[\u061C\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, "").replace(/[\p{Cc}\u2028\u2029]+/gu, " ").trim();
function minutes2(ms) {
  const m = Math.max(0, Math.floor(ms / 6e4));
  return m < 60 ? `${m} min` : `${Math.floor(m / 60)} h ${m % 60} min`;
}
function runningText(board, { hideBuiltIn }) {
  const running = board?.projects.flatMap((p) => p.running).filter((c) => !c.over) ?? [];
  const hidden = hideBuiltIn ? running.filter((c) => c.isBuiltIn).length : 0;
  return { running: `Running ${running.length - hidden}`, hidden: hidden ? `, ${hidden} hidden` : "" };
}
var progressText = (progress, step) => progress === null ? "" : progress === 0 && step ? `Step ${step.number} of ${step.of}` : `${progress}%`;
function cardText(card, now, narrow = false) {
  const { status, openCall: openCall2, rounds, planChanged, overLimit, stoppedAtLimit } = card;
  const name = cut2(clean2(card.agentType)) || "unknown agent";
  const long = status === "long-step" && openCall2;
  const activity = long ? `${cut2(clean2(openCall2.name))}, ${minutes2(now - openCall2.startedAt)}` : cut2(clean2(card.activity));
  const doing = long ? "" : card.facts ?? cut2(clean2(card.action ?? ""));
  const notes = [
    ...long ? [{ text: narrow ? "maybe waiting or stuck" : "may be waiting for you or stuck" }] : [],
    ...stoppedAtLimit ? [{ text: "Stopped at your limit", warning: true }] : overLimit !== null ? [{ text: `Over your ${formatCount(overLimit)} limit`, warning: true }] : [],
    ...rounds > 1 ? [{ text: `Round ${rounds}` }] : [],
    ...planChanged ? [{ text: "Plan changed" }] : [],
    ...doing ? [{ text: doing }] : []
  ];
  const progress = progressText(card.progress, card.step), step = card.progress && card.step ? `Step ${card.step.number} of ${card.step.of}` : "";
  const tokens = formatTokens(card.roundTokens);
  const time = formatDuration((card.endedAt ?? now) - card.startedAt);
  const label = [name, STATUS_WORD[status].toLowerCase(), progress ? progress.replace("%", " percent").toLowerCase() : "no percentage", ...step ? [step.toLowerCase()] : [], activity, ...notes.map((n) => n.text), `${tokens} tokens`, time].join(", ");
  return { name, activity, notes, progress, step, tokens, time, label };
}
var isBusy = (work) => work.some((w) => w.kind === "did" && w.endedAt === void 0);
var linesOf2 = ({ lines, failed }) => !lines || failed ? "" : lines.removed ? `+${lines.added} \u2212${lines.removed} lines` : `${lines.added} line${lines.added === 1 ? "" : "s"}`;
var techOf = (w) => [w.tool, w.target, linesOf2(w)].filter(Boolean).join(" \xB7 ");

// packages/ui/src/mascots/activities.ts
var SIDE = 3;
var CENTRE = 14;
var FLOOR = 33;
var WHITE = "#FFFFFF";
var PAPER = "#F4F1E4";
var INK = "#4A4F5A";
var STEEL = "#AEB6C4";
var IRON = "#6B7383";
var WOOD = "#9A7B4F";
var LIGHT_WOOD = "#D2B77C";
var YELLOW = "#FFD84D";
var GREEN = "#3CD070";
var BLUE = "#4AA3FF";
var DEEP_BLUE = "#1F5FBF";
var PINK = "#FF6FAE";
var TEAL = "#35CFC6";
var BROWN = "#5E3B22";
var VIOLET = "#8F7BFF";
var wave = (frame, period = 16) => Math.sin(frame / period * Math.PI * 2);
var hammer = {
  x: SIDE,
  draw(p, f, arm) {
    const t = f % 8;
    const hit = t === 4 || t === 5;
    const gap = hit ? 0 : t < 4 ? 1 : 0;
    p.rect(36, 27, 11, 7, YELLOW);
    p.rect(38, 29, 2, 2, WHITE);
    p.rect(36, 20 - gap, 11, 7, TEAL);
    p.rect(38, 22 - gap, 2, 2, WHITE);
    const [x, y] = hit ? [37, 16] : t === 3 || t === 6 ? [35, 11] : [31, 7];
    arm(29, hit ? 21 : 18);
    p.line(29, hit ? 20 : 18, x + 1, y + 2, LIGHT_WOOD, 2);
    if (hit) p.rect(x, y, 8, 4, STEEL);
    else p.rect(x - 2, y - 2, 6, 5, STEEL);
    if (t === 4) for (const [i, j] of [[33, 17], [48, 16], [49, 21]]) p.rect(i, j, 2, 1, YELLOW);
  }
};
var clipboard = {
  x: SIDE,
  draw(p, f, arm) {
    const done = Math.floor(f / 4);
    p.rect(33, 9, 17, 23, WOOD);
    p.rect(35, 12, 13, 18, PAPER);
    p.rect(38, 7, 7, 4, STEEL);
    for (let i = 0; i < 3; i++) {
      const y2 = 14 + i * 5;
      p.rect(41, y2 + 1, 6, 1, STEEL);
      if (i < done || i === done && f % 4 > 1) {
        p.set(36, y2 + 1, GREEN);
        p.set(37, y2 + 2, GREEN);
        p.set(38, y2 + 1, GREEN);
        p.set(39, y2, GREEN);
        p.set(37, y2 + 1, GREEN);
        p.set(38, y2, GREEN);
      }
    }
    const y = Math.min(14 + done * 5, 24) + f % 2;
    arm(30, y + 5);
    p.line(31, y + 5, 36, y + 1, YELLOW);
  }
};
var net = {
  x: SIDE,
  draw(p, f, arm) {
    const bugX = 41 + Math.round(wave(f) * 6), bugY = 12 + Math.round(wave(f, 8) * 4);
    const x = 39 + Math.round(wave(f + 14) * 4), y = 15 + Math.round(wave(f + 6, 8) * 3);
    arm(29, 21);
    p.line(29, 21, x - 4, y + 4, LIGHT_WOOD);
    for (let a = 0; a < 24; a++) p.set(x + Math.cos(a * Math.PI / 12) * 5, y + Math.sin(a * Math.PI / 12) * 4, STEEL);
    for (let j = 1; j < 8; j++) for (let i = -4 + Math.ceil(j / 2); i <= 4 - Math.ceil(j / 2); i++) if ((i + j) % 2 === 0) p.set(x + i, y + 4 + j, STEEL);
    p.rect(bugX, bugY, 3, 2, GREEN);
    p.set(bugX + 3, bugY, INK);
    p.rect(bugX + f % 2, bugY - 1 - f % 2, 2, 1, WHITE);
  }
};
var megaphone = {
  x: SIDE,
  draw(p, f, arm) {
    const shake = f % 4 === 1 ? 1 : 0;
    arm(29, 23);
    p.rect(26, 18 + shake, 3, 4, STEEL);
    for (let i = 0; i < 9; i++) p.rect(29 + i, 17 - Math.floor(i / 2) + shake, 1, 6 + 2 * Math.floor(i / 2), i > 6 ? WHITE : PINK);
    p.rect(30, 23 + shake, 2, 3, STEEL);
    const loud = Math.floor(f / 2) % 4;
    for (let i = 0; i < loud; i++) {
      const x = 40 + i * 4, h = 3 + i * 3;
      p.rect(x, 20 - h, 1, h * 2, YELLOW);
      p.set(x - 1, 19 - h, YELLOW);
      p.set(x - 1, 20 + h, YELLOW);
    }
  }
};
var torch = {
  x: SIDE,
  draw(p, f, arm) {
    const sweep = wave(f) * 7;
    for (let x = 36; x < 52; x++) {
      const half = 2 + (x - 36) * 0.45, y = 20 + sweep * (x - 34) / 17;
      for (let j = Math.ceil(y - half); j <= y + half; j++) if (j < FLOOR && (x + j) % 2 === 0) p.set(x, j, "#FFF0A0");
    }
    arm(29, 21);
    p.rect(28, 19, 5, 3, IRON);
    p.rect(33, 18, 2, 5, STEEL);
    p.rect(35, 18, 1, 5, YELLOW);
    if (f > 5 && f < 11) p.rect(48, 27 + f % 2, 2, 1, WHITE);
  }
};
var easel = {
  x: SIDE,
  draw(p, f, arm) {
    p.line(36, 24, 33, FLOOR, WOOD);
    p.line(46, 24, 49, FLOOR, WOOD);
    p.rect(41, 5, 1, 25, WOOD);
    p.rect(33, 8, 17, 16, PAPER);
    const strokes = [
      [35, 19, 13, 3, GREEN],
      [35, 10, 6, 1, BLUE],
      [37, 14, 4, 5, PINK],
      [44, 10, 3, 3, YELLOW],
      [42, 16, 5, 3, VIOLET],
      [35, 11, 3, 1, BLUE],
      [38, 12, 2, 2, PINK]
    ];
    const n = Math.min(strokes.length, Math.floor(f / 2) + 1);
    for (const [x2, y2, w, h, c2] of strokes.slice(0, n)) p.rect(x2, y2, w, h, c2);
    const [x, y, , , c] = strokes[n - 1];
    arm(29, 21);
    p.line(30, 20, x, y + f % 2, LIGHT_WOOD);
    p.rect(x, y + f % 2, 2, 1, c);
  }
};
var weights = {
  x: CENTRE,
  draw(p, f, arm) {
    const y = [24, 24, 23, 20, 15, 10, 7, 6, 6, 7, 6, 7, 10, 15, 20, 23][f];
    arm(39, y + 1);
    arm(12, y + 1, true);
    p.rect(3, y + 1, 46, 1, STEEL);
    for (const x of [4, 45]) p.rect(x, y - 4, 3, 11, IRON);
    for (const x of [8, 42]) p.rect(x, y - 2, 2, 7, YELLOW);
  }
};
function toss(f, i) {
  const t = (f + i * (16 / 3)) % 16 / 16;
  return t < 0.75 ? [5 + t / 0.75 * 40, 20 - Math.sin(t / 0.75 * Math.PI) * 11] : [45 - (t - 0.75) / 0.25 * 40, 25];
}
var servers = {
  x: CENTRE,
  draw(p, f, arm) {
    arm(43, 23 + (f % 4 > 1 ? 1 : 0));
    arm(8, 23 + (f % 4 > 1 ? 0 : 1), true);
    for (let i = 0; i < 3; i++) {
      const [cx, cy] = toss(f, i).map(Math.round);
      if (cy === 25 && cx > 13 && cx < 38) continue;
      p.rect(cx - 4, cy - 2, 9, 5, IRON);
      p.rect(cx - 3, cy, 5, 1, STEEL);
      p.set(cx + 3, cy, (f + i) % 4 < 2 ? GREEN : YELLOW);
    }
  }
};
var chocolate = {
  x: SIDE,
  draw(p, f, arm) {
    p.rect(30, 26, 21, 2, WOOD);
    p.rect(32, 28, 2, 6, WOOD);
    p.rect(47, 28, 2, 6, WOOD);
    p.rect(37, 24, 14, 2, DEEP_BLUE);
    p.rect(39, 24, 4, 1, WHITE);
    p.rect(45, 25, 4, 1, WHITE);
    p.rect(40, 13, 10, 9, DEEP_BLUE);
    p.rect(42, 15, 6, 1, WHITE);
    p.rect(42, 15, 1, 5, WHITE);
    p.rect(47, 15, 1, 5, WHITE);
    p.rect(42, 19, 6, 1, WHITE);
    p.rect(45, 17, 1, 3, WHITE);
    const sip = f >= 9 && f <= 13;
    const [x, y] = sip ? [19, 20] : f === 8 || f === 14 ? [24, 19] : [30, 20];
    arm(x + 2, y + 3);
    p.rect(x, y, 6, 6, PINK);
    p.rect(x + 6, y + 1, 2, 1, PINK);
    p.rect(x + 7, y + 2, 1, 2, PINK);
    p.rect(x + 6, y + 4, 2, 1, PINK);
    p.rect(x, y, 6, 1, BROWN);
    p.rect(x + 1, y, 2, 1, WHITE);
    if (!sip) for (const i of [0, 1]) p.rect(x + 1 + i * 3 + Math.floor(f / 2) % 2, y - 3 - (f + i) % 3, 1, 2, STEEL);
  }
};
var fishing = {
  x: SIDE,
  draw(p, f, arm) {
    const bite = f >= 11;
    p.rect(32, 30, 19, 4, DEEP_BLUE);
    p.rect(34, 29, 15, 1, BLUE);
    for (let i = 0; i < 3; i++) p.rect(34 + (i * 6 + Math.floor(f / 2)) % 14, 31 + i % 2, 3, 1, BLUE);
    const tipY = bite ? 10 : 6;
    arm(29, 22);
    p.line(27, 23, 36, 14, WOOD);
    p.line(36, 14, 43, tipY, WOOD);
    const jump = bite ? [0, 5, 9, 9, 5][f - 11] : 0;
    const y = bite ? 28 - jump : 27 + Math.floor(f / 3) % 2;
    p.line(43, tipY, 43, y, STEEL);
    if (bite && jump) {
      p.rect(41, y, 5, 3, TEAL);
      p.set(40, y + 1, TEAL);
      p.set(46, y, TEAL);
      p.set(46, y + 2, TEAL);
      p.set(42, y + 1, INK);
      p.set(38, 28, BLUE);
      p.set(48, 27, BLUE);
      p.set(37, 26, BLUE);
    } else {
      p.rect(42, y, 3, 1, "#FF3B5C");
      p.rect(42, y + 1, 3, 1, WHITE);
    }
  }
};
var laptop = {
  x: CENTRE,
  draw(p, f, arm) {
    const left = f % 4 < 2;
    p.rect(14, 23, 24, 10, STEEL);
    p.rect(15, 24, 22, 8, IRON);
    p.rect(25, 27, 2, 2, WHITE);
    p.rect(11, 32, 30, 2, STEEL);
    arm(39, left ? 29 : 30);
    arm(12, left ? 30 : 29, true);
    const rise = Math.floor(f / 2);
    p.sprite([".w.w", "w.w.", ".w.w"], 42, 20 - rise, { w: GREEN });
    p.sprite(["w.w.", ".w.w", "w.w."], 6, 24 - (rise + 4) % 8, { w: BLUE });
  }
};
var book = {
  x: CENTRE,
  draw(p, f, arm) {
    p.rect(12, 23, 28, 9, VIOLET);
    p.rect(13, 22, 12, 9, PAPER);
    p.rect(27, 22, 12, 9, PAPER);
    p.rect(25, 23, 2, 9, STEEL);
    for (const x of [15, 29]) for (let i = 0; i < 3; i++) p.rect(x, 24 + i * 2, i === 2 ? 5 : 8, 1, STEEL);
    const turn = f - 10;
    if (turn >= 0) {
      const x = [37, 33, 29, 25, 20, 15][turn], lift = [0, 2, 4, 4, 2, 0][turn];
      p.rect(Math.min(x, 26), 21 - lift, Math.abs(x - 26) + 1, 9, WHITE);
    }
    arm(40, 27);
    arm(11, 27, true);
  }
};
var magnifier = {
  x: SIDE,
  draw(p, f, arm) {
    const x = 40 + Math.round(wave(f) * 5);
    for (let i = 0; i < 4; i++) p.rect(32 + i * 5, i % 2 ? 31 : 29, 3, 2, IRON);
    for (let j = -5; j <= 5; j++) for (let i = -5; i <= 5; i++) {
      const d = Math.hypot(i, j);
      if (d < 5.6) p.set(x + i, 23 + j, d > 4.3 ? YELLOW : "#CFE8FF");
    }
    p.rect(x - 1, 22, 3, 3, IRON);
    p.rect(x - 3, 20, 2, 1, WHITE);
    arm(30, 18);
    p.line(30, 18, x - 5, 20, WOOD, 2);
  }
};
var watering = {
  x: SIDE,
  draw(p, f, arm) {
    p.rect(40, 29, 9, 5, VIOLET);
    p.rect(39, 28, 11, 2, VIOLET);
    const tall = 4 + Math.floor(f / 3);
    p.rect(44, 28 - tall, 1, tall, GREEN);
    p.rect(41, 26 - Math.floor(tall / 2), 3, 2, GREEN);
    p.rect(45, 25 - Math.floor(tall / 2), 3, 2, GREEN);
    if (f > 9) {
      p.rect(43, 25 - tall, 3, 3, PINK);
      p.set(44, 26 - tall, YELLOW);
    }
    arm(28, 18);
    p.rect(29, 13, 7, 6, BLUE);
    p.rect(30, 10, 5, 1, BLUE);
    p.rect(29, 11, 1, 2, BLUE);
    p.rect(35, 11, 1, 2, BLUE);
    p.line(36, 16, 39, 13, BLUE);
    p.rect(39, 12, 1, 3, STEEL);
    for (let i = 0; i < 4; i++) p.set(40 + i, 14 + (f * 2 + i * 5) % 12, "#9AD0FF");
  }
};
var broom = {
  x: SIDE,
  draw(p, f, arm) {
    const x = 37 + Math.round(wave(f, 8) * 4);
    arm(29, 20);
    p.line(29, 14, x, 27, WOOD);
    p.rect(x - 2, 27, 6, 2, STEEL);
    for (let i = -3; i < 5; i++) p.rect(x + i, 29, 1, 5, i % 2 ? YELLOW : LIGHT_WOOD);
    if (f % 8 < 5) {
      const d = f % 8;
      p.rect(44 + d, 31 - d, 2, 2, STEEL);
      p.rect(46 + d, 32 - Math.floor(d / 2), 1, 1, STEEL);
      p.rect(45 + d, 28 - d, 1, 1, STEEL);
    }
  }
};
var potion = {
  x: SIDE,
  draw(p, f, arm) {
    p.rect(38, 12, 5, 9, "#CFE8FF");
    p.rect(37, 11, 7, 2, STEEL);
    for (let j = 0; j < 13; j++) {
      const half = Math.min(8, 3 + j);
      p.rect(40 - half, 20 + j, half * 2 + 1, 1, "#CFE8FF");
      if (j > 3) p.rect(41 - half, 20 + j, half * 2 - 1, 1, j === 4 ? "#A9F7C4" : GREEN);
    }
    p.rect(35, 27, 2, 4, "#A9F7C4");
    for (let i = 0; i < 4; i++) {
      const y = 30 - (f + i * 4) % 16 * 2;
      p.rect(38 + (i * 3 + Math.floor(f / 3)) % 5, y, i % 2 ? 1 : 2, i % 2 ? 1 : 2, y > 23 ? WHITE : GREEN);
    }
    arm(30, 21);
    p.line(30, 20, 34, 16 + (f % 4 > 1 ? 1 : 0), STEEL);
    p.rect(33, 13 + (f % 4 > 1 ? 1 : 0), 3, 4, PINK);
  }
};
var juggling = {
  x: CENTRE,
  draw(p, f, arm) {
    arm(43, 23 + (f % 4 > 1 ? 1 : 0));
    arm(8, 23 + (f % 4 > 1 ? 0 : 1), true);
    for (let i = 0; i < 3; i++) {
      const [x, y] = toss(f, i).map(Math.round);
      if (y === 25 && x > 13 && x < 38) continue;
      p.sprite([".cc.", "cwcc", "cccc", ".cc."], x - 1, y - 2, { c: [PINK, YELLOW, BLUE][i], w: WHITE });
    }
  }
};
var drum = {
  x: SIDE,
  draw(p, f, arm) {
    const beat = f % 4 < 2;
    p.rect(32, 23, 17, 11, BLUE);
    p.rect(31, 21, 19, 3, WHITE);
    for (let i = 0; i < 4; i++) p.line(33 + i * 4, 24, 35 + i * 4, 31, YELLOW);
    p.rect(32, 32, 17, 2, WHITE);
    arm(28, 19);
    p.line(29, 18, 38, beat ? 20 : 13, LIGHT_WOOD);
    p.rect(38, beat ? 19 : 12, 2, 2, WOOD);
    p.line(30, 20, 44, beat ? 13 : 20, LIGHT_WOOD);
    p.rect(44, beat ? 12 : 19, 2, 2, WOOD);
    const rise = Math.floor(f / 2);
    p.sprite([".cc", ".c.", "cc.", "cc."], 42 + rise % 2, 10 - rise, { c: PINK });
    p.sprite([".cc", ".c.", "cc.", "cc."], 33 - rise % 2, 8 - (rise + 4) % 8, { c: TEAL });
  }
};
var ACTIVITIES = {
  hammer,
  clipboard,
  net,
  megaphone,
  torch,
  easel,
  weights,
  servers,
  chocolate,
  fishing,
  laptop,
  book,
  magnifier,
  watering,
  broom,
  potion,
  juggling,
  drum
};

// packages/ui/src/mascots/bodies.ts
var beaver = {
  eye: [6, 6],
  neck: 16,
  tail: { x: -3, y: 11, rows: [".dddd..", "dbdbdd.", "ddbdbd.", "dbdbdd.", "ddbdbd.", "dbdbdd.", "ddbdbdd", "dbdbddd", ".ddddbd", "...dddd"] },
  half: [
    "............",
    "............",
    "..ddd..bbbbb",
    "..dbdbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbkk",
    ".bbbbbbllkkk",
    ".bbbllllllkk",
    ".bblllllllll",
    ".bblldlllttt",
    ".bbbllllkttk",
    "..bbbbbbkttk",
    "...bbbbbbttk",
    ".bbbbbbbbbbb",
    "bbbbwwwwwwww",
    "bdbbwwwwwwww",
    "bdbbwwwwwwww",
    ".dbbbwwwwwww",
    "..bbbbbbbbbb",
    ".dddddd....."
  ]
};
var owl = {
  eye: [6, 6],
  neck: 12,
  half: [
    ".bb.........",
    ".bbbb.......",
    ".bbbbbbbbbbb",
    "..bbbbbbbbbb",
    ".bbbwwwwbbbb",
    ".bbwwwwwwbbb",
    "bbwwwwwwwwbb",
    "bbwwwwwwwwbn",
    "bbwwwwwwwwnn",
    "bbwwwwwwwwnn",
    "bbbwwwwwwbbn",
    ".bbbwwwwbbbb",
    ".bbbbbbbbbbb",
    ".bbbbbllllll",
    "bbbbllllllll",
    "bddbllblllbl",
    "bdddllllllll",
    "bdddlblllbll",
    "bdddllllllll",
    ".dddllblllbl",
    ".dddblllllll",
    "..ddbbllllll",
    "....bbbbbbbb",
    ".....nnnn..."
  ]
};
var frog = {
  eye: [4, 3],
  neck: 14,
  half: [
    "............",
    "...bbbb.....",
    "..bbwwbb....",
    "..bwwwwb....",
    "..bwwwwb....",
    "..bwwwwbbbbb",
    "..bbwwbbbbbb",
    ".bbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbdbbbbbbbbb",
    "bbbddbbbbbbb",
    "bbbbbddddddd",
    ".bbbbbbbbbbb",
    "..bbbbbbbbbb",
    "...bbbwwwwww",
    "..bbbwwwwwww",
    ".bbbbwwwwwww",
    "bbbbbwwwwwww",
    "bbbbbwwwwwww",
    "bdbbbbwwwwww",
    "bddbbbbbbbbb",
    "bbddbbbbbbbb",
    "ddddddd....."
  ]
};
var parrot = {
  eye: [6, 8],
  neck: 15,
  tail: { x: -2, y: 17, rows: ["...aab", "..aabb", ".aabb.", "aabb..", "aab...", "ab...."] },
  half: [
    "........a...",
    "........aa.a",
    ".........aba",
    ".......bbbbb",
    ".....bbbbbbb",
    "....bbbbbbbb",
    "...bbbbbbbbb",
    "...bbwwwwbbb",
    "...bwwwwwwkk",
    "...bwwwwwkkk",
    "...bwwwwwkkk",
    "...bbwwwwkkk",
    "...bbbbbbbkk",
    "...bbbbbbbbk",
    "....bbbbbbbk",
    "...bbbbbbbbb",
    ".dbbbbllllll",
    "ddbbblllllll",
    "dabbblllllll",
    "daabblllllll",
    "daabblllllll",
    "aadbbbllllll",
    "aad.bbbbbbbb",
    ".....kkkk..."
  ]
};
var armadillo = {
  eye: [6, 11],
  neck: 17,
  tail: { x: -3, y: 18, rows: ["l....", "dd...", ".dl..", ".ddd.", "..ddl", "...dd"] },
  half: [
    "............",
    ".......ddldd",
    ".....dlddldd",
    "....ddlddldd",
    "...lddlddldd",
    "..dlddlddldd",
    "..dlbblddldd",
    ".ddlbpblddld",
    ".ddlbppbbbbb",
    "dddlbbbbbbbb",
    "lllbbbbbbbbb",
    "dddbbbbbbbbb",
    "dddbbbbbbbbb",
    "lllbbbbbbbbb",
    "dddbbbbbblll",
    "dddbbbbbllll",
    "llldbbbbllkk",
    "ddddbbbbllkk",
    "dddddbbbblll",
    ".llldbbbbbbb",
    ".dddbbwwwwww",
    "..ddbbwwwwww",
    "...dbbbbbbbb",
    "....bbbb...."
  ]
};
var chameleon = {
  eye: [3, 7],
  neck: 15,
  tail: { x: -2, y: 14, rows: [".bbbb..", "bb..bb.", "b.bb.b.", "b.b..b.", "bb..bb.", ".bbbb..", "...bbb.", "....bbb"] },
  half: [
    "...........l",
    ".........bbl",
    ".......bbbbl",
    ".....bbbbbbl",
    "...bbbbbbbbl",
    ".bbbbbbbbbbb",
    "bbdddbbbbbbb",
    "bdwwwdbbbbbb",
    "bdwwwdbbbbbb",
    "bdwwwdbbbbbb",
    "bbdddbbbbbbb",
    ".bbbbbbbbbbb",
    "..ddbbbbbbbb",
    "...bdddddddd",
    "....bbbbbbbb",
    ".....bbbbbbb",
    "....bbllllll",
    "...bbbllllll",
    "...bbbllllll",
    "...bdbllllll",
    "...bdbllllll",
    "...bbbblllll",
    "....bbbbbbbb",
    "...dddd....."
  ]
};
var ox = {
  eye: [6, 7],
  neck: 16,
  half: [
    "ww..........",
    "www.........",
    ".wwww.......",
    "..wwwwbbbbbb",
    "....bbbbbbbb",
    ".bbbbbbbbbbb",
    "bbpbbbbbbbbb",
    ".bbbbbbbbbbb",
    "...bbbbbbbbb",
    "...bbbbbbbbb",
    "...bbbllllll",
    "...bblllllll",
    "...bbllkklll",
    "...bblllllll",
    "....blllllll",
    "..bbbbllllll",
    ".bbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbwwwwwww",
    "bdbbbwwwwwww",
    "bdbbbwwwwwww",
    "bddbbbbbbbbb",
    "..bbbbbbbbbb",
    "..kkkkk....."
  ]
};
var octopus = {
  eye: [6, 9],
  neck: 15,
  half: [
    "............",
    "............",
    ".......bbbbb",
    ".....bbbbbbb",
    "....bbblbbbb",
    "...bblllbbbb",
    "...bbllbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbppbbbbbb",
    "...bbbbbbbdd",
    "...bbbbbbbbb",
    "....bbbbbbbb",
    "...bbbbbbbbb",
    "..bbbbbbbbbb",
    ".bbbbbbbbbbb",
    "bbb.bbbb.bbb",
    "bbl.bbbl.bbb",
    "bl..bbl..bbl",
    "bbl.bbbl..bb",
    ".bb..bbb..bb"
  ]
};
var bear = {
  eye: [6, 7],
  neck: 15,
  half: [
    "............",
    "..bbb.......",
    ".bbbbb......",
    ".bpppbbbbbbb",
    ".bpppbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbblllkk",
    "..bbbbllllkk",
    "..bbbbdllllk",
    "...bbbbdllkk",
    "....bbbbdddd",
    "..bbbbbbbbbb",
    ".bbbblllllll",
    "bbbbdlllllll",
    "bdbbllllllll",
    "bdbbllllllll",
    "bdbbllllllll",
    "bddbblllllll",
    ".dbbbbbbbbbb",
    ".dddddd....."
  ]
};
var raccoon = {
  eye: [5, 7],
  brightEyes: true,
  neck: 14,
  tail: { x: -3, y: 12, rows: [".bbb.", "bbbbb", "kkkkk", "bbbbb", "bbbbb", "kkkkk", "bbbbb", "bbbbb", ".kkkk", "..bbb"] },
  half: [
    ".bb.........",
    ".bbbb.......",
    ".bkkbb.bbbbb",
    ".bkkbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbdd",
    ".bbwwwwwwbdd",
    ".bkkkkkkwbbd",
    "bkkkkkkkkwbb",
    ".kkkkkkkkwbb",
    ".wkkkkkkwwww",
    "..wwkkwwwwwk",
    "...wwwwwwwkk",
    "....wwwwwwwk",
    ".....bbbbbbb",
    "...bbbbbbbbb",
    "..bbbbllllll",
    ".bbbblllllll",
    ".bbbblllllll",
    ".bdbbbllllll",
    ".bdbbbllllll",
    ".kkbbbbbbbbb",
    "...bbbbbbbbb",
    "...kkkk....."
  ]
};
var cat = {
  eye: [5, 7],
  neck: 15,
  tail: { x: -2, y: 11, rows: ["bb....", "bbb...", ".bbb..", "..bb..", "..bb..", ".bbb..", ".bbb..", "..bbb.", "...bbb", "....bb"] },
  half: [
    ".b..........",
    ".bb.........",
    ".bpb........",
    ".bppb..bbbbb",
    ".bbbbbbbbbdb",
    ".bbbbbbbbbdb",
    ".bbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bddbbbbbwwpp",
    "bbbbbbbwwwwk",
    "bddbbbbwwwkw",
    ".bbbbbbbwwww",
    "..bbbbbbbbbb",
    "....bbbbbbbb",
    "...bbbwwwwww",
    "...bbwwwwwww",
    "..bbbwwwwwww",
    "..bdbwwwwwww",
    "..bdbbwwwwww",
    "..bdbbbbbbbb",
    "...bbbbbbbbb",
    "...wwww....."
  ]
};
var rabbit = {
  eye: [6, 11],
  neck: 18,
  half: [
    "....bbb.....",
    "...bbbbb....",
    "...bbppb....",
    "...bbppb....",
    "...bbppb....",
    "...bbppb....",
    "...bbppbb...",
    "....bbbbbbbb",
    "...bbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bppbbbwwpp",
    "..bppbbwwwwp",
    "..bbbbbbwwtt",
    "...bbbbbbbtt",
    "....bbbbbbbb",
    "...bbbwwwwww",
    "..bbbwwwwwww",
    "..bdbwwwwwww",
    "..bdbwwwwwww",
    "..bdbbwwwwww",
    "...bbbbbbbbb",
    "..wwwww....."
  ]
};
var penguin = {
  eye: [6, 5],
  neck: 10,
  half: [
    ".......bbbbb",
    ".....bbbbbbb",
    "....bbbbbbbb",
    "...bbbbbbbbb",
    "...bbwwwwbbb",
    "...bwwwwwwbb",
    "...bwwwwwwwb",
    "...bwwwwwwnn",
    "...bbwwwwnnn",
    "...bbbwwwwnn",
    "....bbbwwwww",
    "...bbwwwwwww",
    "..bbwwwwwwww",
    ".bbbwwwwwwww",
    ".bbbwwwwwwww",
    "bbbbwwwwwwww",
    "bbdbwwwwwwww",
    "bddbwwwwwwww",
    "bd.bbwwwwwww",
    "bd.bbwwwwwww",
    "...bbbwwwwww",
    "....bbbbbbbb",
    ".....bbbbbbb",
    "...nnnnnn..."
  ]
};
var hedgehog = {
  eye: [6, 8],
  neck: 15,
  half: [
    ".....d..d..d",
    "..d..dd.dd.d",
    "..dd.ddddddd",
    "...dddbddbdd",
    "d.dbdddddddd",
    "dddddlllldll",
    ".dbdllllllll",
    "..ddllllllll",
    "ddddllllllll",
    ".dbdllllllll",
    "..ddllllllll",
    "ddddlpplllkk",
    ".dbdllllllkk",
    "..dddlllllll",
    "dddbddlllldd",
    ".ddddlllllll",
    "..ddlllwwwww",
    "dbdllwwwwwww",
    ".ddllwwwwwww",
    "..dllwwwwwww",
    ".dddllwwwwww",
    "..ddllllllll",
    "....llllllll",
    "....bbbb...."
  ]
};
var turtle = {
  eye: [7, 4],
  neck: 10,
  half: [
    ".......bbbbb",
    "......bbbbbb",
    ".....bbbbbbb",
    ".....bbbbbbb",
    ".....bbbbbbb",
    ".....bbbbbbb",
    ".....bbbbbbb",
    ".....bbppbbb",
    "......bbbbdd",
    "......bbbbbb",
    "....dddbbbbb",
    "..ddddddbbbb",
    ".dddlldddddd",
    ".ddllllddlll",
    "dddllllddlll",
    "ddddlldddlll",
    "dddddddddddd",
    "bbddlldddlll",
    "bbdllllddlll",
    "bbdllllddlll",
    "bbdddlldddll",
    "..dddddddddd",
    "...ddddddddd",
    "..bbbbb....."
  ]
};
var elephant = {
  eye: [6, 6],
  neck: 17,
  half: [
    "............",
    ".....bbbbbbb",
    ".bbb.bbbbbbb",
    "bbbbbbbbbbbb",
    "bbppbbbbbbbb",
    "bpppbbbbbbbb",
    "bpppbbbbbbbb",
    "bpppbbbbbbbb",
    "bpppbbbbbbbb",
    "bbppbbbbbbll",
    "bbbpbbbbbbbb",
    ".bbb.bbbbbll",
    "..bb.bbwdbbb",
    "......wwdbll",
    ".....bbwdbbb",
    "....bbbbdbll",
    "...bbbbbdbbb",
    "...bbbbbbddd",
    "...bbbllllll",
    "...bdbllllll",
    "...bdbllllll",
    "...bbbbbbbbb",
    "...bbbbb.bbb",
    "...wdwdw...."
  ]
};
var dragon = {
  eye: [6, 6],
  neck: 14,
  half: [
    "..w.........",
    "..ww.......d",
    "...ww.....dd",
    "...wbbbbbbdd",
    "...bbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "..bbbbbbbbbb",
    "...bbbllllll",
    "d..bblllklll",
    "dd.bblllllll",
    "ddd.bbllllll",
    "dddd.bllllll",
    "dddddbbbbbbb",
    "d.ddbbwwwwww",
    "..d.bbllllll",
    "...bbbwwwwww",
    "...bdbllllll",
    "...bdbwwwwww",
    "...bbbllllll",
    "...bbbbwwwww",
    "...bbbbbbbbb",
    "...dddd....."
  ]
};
var whale = {
  eye: [5, 11],
  neck: 17,
  tail: { x: -3, y: 9, rows: ["bb.bb", "bbbbb", ".bbb.", "..bb.", "..bbb", "...bb", "...bb", "....b"] },
  half: [
    "........aa..",
    ".......a..a.",
    "...........a",
    "...........a",
    "............",
    "......bbbbbb",
    "....bbbbbbbb",
    "...bbbbbbbbb",
    "..bbbbbbbbbb",
    ".bbbbbbbbbbb",
    ".bbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbbbbbbbbbb",
    "bbbppbbbbbbb",
    "bbbbbbbbbddd",
    "bwwbbbbbbbbb",
    "bwwwwwwwwwww",
    "bbwlwwlwwlww",
    "bbwlwwlwwlww",
    "bdwlwwlwwlww",
    "ddwwwwwwwwww",
    "ddd.wwwwwwww",
    "......wwwwww"
  ]
};
var BODIES = { beaver, owl, frog, parrot, armadillo, chameleon, ox, octopus, bear, raccoon, cat, rabbit, penguin, hedgehog, turtle, elephant, dragon, whale };

// packages/ui/src/mascots/looks.ts
var COLOURS = {
  blue: ["#3E8BFF", "#A9CCFF", "#2460C4"],
  green: ["#3CC45E", "#B4EDBF", "#23833C"],
  red: ["#F2364B", "#FFB3C1", "#A51C33"],
  yellow: ["#FFD21F", "#FFF1A8", "#C79A00"],
  steel: ["#8D9BAE", "#C9D2DE", "#5C687A"],
  pink: ["#FF7AB8", "#FFD0E6", "#C4458A"],
  purple: ["#9B6CF0", "#D8C6FF", "#6741B4"],
  teal: ["#22BDB4", "#A6EFE9", "#137F7A"],
  white: ["#EEF1F6", "#FFFFFF", "#AEB6C4"],
  lime: ["#B4DB2E", "#E6F7A3", "#7C9A14"]
};
var DARK = "#1B2030";
var WHITE2 = "#FFFFFF";
function paletteOf(colour) {
  const [b, l, d] = COLOURS[colour];
  return { b, l, d, w: colour === "white" ? "#DCE1EA" : "#F7F8FB", k: DARK, n: "#FFB21F", p: "#FF9DB8", t: WHITE2, a: "#35B8E8" };
}
var ACCESSORIES = ["none", "cap", "glasses", "scarf", "bow", "headphones", "flower"];
var NAMED = {
  "fullstack-engineer": ["beaver", "blue", "hammer"],
  "task-checker": ["owl", "green", "clipboard"],
  "qa-bug-hunter": ["frog", "red", "net"],
  "sales-marketing-master": ["parrot", "yellow", "megaphone"],
  "security-auditor": ["armadillo", "steel", "torch"],
  "ux-ui-designer": ["chameleon", "pink", "easel"],
  "improvement-master": ["ox", "purple", "weights"],
  "devops-engineer": ["octopus", "teal", "servers"],
  "solution-architect": ["bear", "white", "chocolate"],
  "general-purpose": ["raccoon", "lime", "fishing"]
};
var GENERATED_BODIES = ["cat", "rabbit", "penguin", "hedgehog", "turtle", "elephant", "dragon", "whale"];
var GENERATED_ACTIVITIES = ["laptop", "book", "magnifier", "watering", "broom", "potion", "juggling", "drum"];
var COLOUR_NAMES = Object.keys(COLOURS);
var WORN = ACCESSORIES.slice(1);
function hash(text) {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}
var pick = (list2, seed) => list2[hash(seed) % list2.length];
var isKey = (map, key) => key !== void 0 && Object.hasOwn(map, key);
function lookOf(agentType, chosen = {}) {
  const named = Object.hasOwn(NAMED, agentType) ? NAMED[agentType] : void 0;
  const look = named ? { body: named[0], colour: named[1], accessory: "none", activity: named[2] } : {
    body: pick(GENERATED_BODIES, `body ${agentType}`),
    colour: pick(COLOUR_NAMES, `colour ${agentType}`),
    accessory: pick(WORN, `accessory ${agentType}`),
    activity: pick(GENERATED_ACTIVITIES, `activity ${agentType}`)
  };
  if (isKey(BODIES, chosen.body)) look.body = chosen.body;
  if (isKey(COLOURS, chosen.colour)) look.colour = chosen.colour;
  look.accessory = ACCESSORIES.find((a) => a === chosen.accessory) ?? look.accessory;
  if (isKey(ACTIVITIES, chosen.activity)) look.activity = chosen.activity;
  return look;
}
function looksFor(agentTypes, chosen) {
  const looks = /* @__PURE__ */ new Map();
  const used = /* @__PURE__ */ new Set();
  const keyOf2 = (l) => `${l.body} ${l.colour}`;
  const isChosen = (type) => Object.hasOwn(chosen, type);
  for (const type of [...agentTypes.filter(isChosen), ...agentTypes]) {
    if (looks.has(type)) continue;
    let look = lookOf(type, isChosen(type) ? chosen[type] : void 0);
    if (!isChosen(type) && used.has(keyOf2(look))) {
      const from = COLOUR_NAMES.indexOf(look.colour);
      const bodies2 = [look.body, ...GENERATED_BODIES];
      const others = bodies2.flatMap((body) => COLOUR_NAMES.map((_, i) => ({ ...look, body, colour: COLOUR_NAMES[(from + i) % COLOUR_NAMES.length] })));
      look = others.find((l) => !used.has(keyOf2(l))) ?? look;
    }
    used.add(keyOf2(look));
    looks.set(type, look);
  }
  return looks;
}
function poseOf(status) {
  if (status === "working" || status === "long-step") return "working";
  return status === "ended" ? "quiet" : status;
}

// packages/terminal/src/mascots.ts
var SIZE = 12;
var WEIGHT = { n: 2.1, p: 1.4, k: 1.3, t: 1.2, ".": 1.1 };
var EYES = {
  working: [[0, 0], [0, 1]],
  stopped: [[0, 0], [0, 1]],
  quiet: [[0, 1]],
  finished: [[0, 0]],
  failed: [[0, 0], [-1, 1]]
};
function strongest(letters2) {
  const weights2 = /* @__PURE__ */ new Map();
  for (const letter of letters2) weights2.set(letter, (weights2.get(letter) ?? 0) + (WEIGHT[letter] ?? 1));
  return [...weights2].reduce((best, next) => next[1] > best[1] ? next : best)[0];
}
function smallMascot(look, pose, frame) {
  const body = BODIES[look.body];
  const palette = paletteOf(look.colour);
  const above = body.half.length - 2 * SIZE;
  const letter = (x, y) => body.half[above + y]?.[x] ?? ".";
  const picture = Array.from({ length: SIZE }, (_, y) => {
    const left = Array.from({ length: SIZE / 2 }, (_2, x) => palette[strongest([letter(2 * x, 2 * y), letter(2 * x + 1, 2 * y), letter(2 * x, 2 * y + 1), letter(2 * x + 1, 2 * y + 1)])]);
    return [...left, ...[...left].reverse()];
  });
  const eyeX = Math.round(body.eye[0] / 2), eyeY = Math.floor((body.eye[1] - above) / 2);
  for (const [x, y] of EYES[pose]) for (const at of [eyeX + x, SIZE - 1 - eyeX - x]) picture[eyeY + y][at] = body.brightEyes ? WHITE2 : DARK;
  if (pose === "stopped" || frame === 1) {
    picture.splice(Math.floor((body.neck - above) / 2) + 1, 1);
    picture.unshift(new Array(SIZE).fill(void 0));
  }
  return picture;
}
function drawMascot(g, x, y, look, pose, frame) {
  smallMascot(look, pose, frame).forEach((row, j) => row.forEach((colour, i) => {
    if (colour) g.pixel(x + i, 2 * y + j, colour);
  }));
}

// packages/terminal/src/cards.ts
var CARD = { width: 38, height: 8 };
var BLUE2 = "#0A84FF";
var LINE = "#6C6C70";
var AMBER = "#FF9F0A";
var GREEN2 = "#30D158";
var RED = "#FF453A";
var GREY = "#8E8E93";
var COLOUR = { working: BLUE2, "long-step": AMBER, quiet: GREY, ended: GREY, failed: RED, stopped: GREY, finished: GREEN2 };
var SYMBOL = { working: "\u25BA", "long-step": "\u25B2", quiet: "\u25CB", ended: "\u2013", failed: "\xD7", stopped: "\u25A0", finished: "\u2713" };
var TEXT_X = 1 + SIZE + 1;
var TEXT_WIDTH = CARD.width - TEXT_X - 2;
var GAUGE = 17;
var EIGHTHS = ["", "\u258F", "\u258E", "\u258D", "\u258C", "\u258B", "\u258A", "\u2589"];
function drawBorder(g, x, y, selected) {
  const [topLeft, topRight, bottomLeft, bottomRight, across, down] = selected ? "\u2554\u2557\u255A\u255D\u2550\u2551" : "\u256D\u256E\u2570\u256F\u2500\u2502";
  const style = selected ? { fg: BLUE2, bold: true } : { fg: LINE };
  const right = x + CARD.width - 1, bottom = y + CARD.height - 1;
  const put = (atX, atY, sign) => {
    if (atX < g.width) g.text(atX, atY, sign, style);
  };
  for (let i = x + 1; i < right; i++) {
    put(i, y, across);
    put(i, bottom, across);
  }
  for (let i = y + 1; i < bottom; i++) {
    put(x, i, down);
    put(right, i, down);
  }
  put(x, y, topLeft);
  put(right, y, topRight);
  put(x, bottom, bottomLeft);
  put(right, bottom, bottomRight);
}
function litEighths(progress, columns) {
  const all = columns * 8;
  return progress === null || progress <= 0 ? 0 : progress >= 100 ? all : Math.min(all - 1, Math.max(1, Math.round(progress / 100 * all)));
}
function drawGauge(g, x, y, card) {
  const { progress, step } = card, text = progressText(progress, step);
  const columns = progress !== null && step ? TEXT_WIDTH - 1 - `Step ${step.of} of ${step.of}`.length : GAUGE, eighths = litEighths(progress, columns);
  g.text(x, y, "\u2500".repeat(columns), { fg: LINE });
  g.text(x, y, "\u2588".repeat(Math.floor(eighths / 8)) + EIGHTHS[eighths % 8], { fg: COLOUR[card.status] });
  if (text) g.text(x + columns, y, ` ${text}${progress && step ? `, ${step.number} of ${step.of}` : ""}`);
}
function drawStatus(g, x, y, status, max) {
  g.text(x, y, SYMBOL[status], { fg: COLOUR[status], bold: true }, max);
  g.text(x + 2, y, STATUS_WORD[status], {}, max && max - 2);
}
function drawCard(g, x, y, { card, look, now, beat, selected, still }) {
  const { name, activity, notes, tokens, time } = cardText(card, now, true);
  drawBorder(g, x, y, selected);
  drawMascot(g, x + 1, y + 1, look, poseOf(card.status), !still && beat % 2 ? 1 : 0);
  const left = x + TEXT_X;
  const [note] = notes;
  g.text(left, y + 1, name, { bold: true }, TEXT_WIDTH);
  g.text(left, y + 2, activity, {}, TEXT_WIDTH);
  if (note) g.text(left, y + 3, note.text, note.warning ? { bold: true } : { dim: true }, TEXT_WIDTH);
  drawGauge(g, left, y + 4, card);
  drawStatus(g, left, y + 5, card.status);
  g.text(left, y + 6, `${tokens}  ${time}`, { dim: true }, TEXT_WIDTH);
}
var COLUMN = { marker: 2, status: 11, percent: 4, tokens: 6, time: 7 };
var GAP = 2;
var LEAST_ACTIVITY = 12;
function drawRow(g, x, y, width, { card, now, selected, longest }) {
  const { name, activity, progress, tokens, time } = cardText(card, now);
  const withTokens = width >= 52, withActivity = width >= 70;
  const others = COLUMN.marker + COLUMN.status + COLUMN.percent + COLUMN.time + 3 * GAP + (withTokens ? COLUMN.tokens + GAP : 0) + (withActivity ? GAP : 0);
  const free = Math.max(0, width - others);
  const nameWidth = withActivity ? Math.min(longest, free - LEAST_ACTIVITY) : free;
  const end = x + width;
  let at = x;
  const room = (most) => Math.max(0, Math.min(most, end - at));
  const put = (text, columns, style, right = false) => {
    g.text(right ? at + Math.max(0, columns - text.length) : at, y, text, style, room(columns));
    at += columns + GAP;
  };
  g.text(at, y, selected ? ">" : " ", { fg: BLUE2, bold: true }, room(1));
  at += COLUMN.marker;
  put(name, nameWidth, { bold: true });
  drawStatus(g, at, y, card.status, room(COLUMN.status));
  at += COLUMN.status + GAP;
  const inWords = withActivity && !progress.endsWith("%") ? progress : "";
  put(card.progress === null || inWords ? "" : `${card.progress}%`, COLUMN.percent, {}, true);
  if (withActivity) put(inWords ? `${inWords}: ${activity}` : activity, free - nameWidth, {});
  if (withTokens) put(tokens, COLUMN.tokens, { dim: true }, true);
  put(time, COLUMN.time, { dim: true }, true);
}

// node_modules/strip-ansi/node_modules/ansi-regex/index.js
var ST = String.raw`(?:\u001B\u005C|\u009C)`;
var stringControls = String.raw`\u0018\u001A\u001B\u0080-\u009F`;
var osc = String.raw`(?:\u001B\]|\u009D)[^\u0007${stringControls}]*(?:\u0007|${ST})`;
var controlString = String.raw`(?:\u001B[PX^_k]|[\u0090\u0098\u009E\u009F])[^${stringControls}]*${ST}`;
var linuxPalette = String.raw`\u001B\](?:P[\dA-Fa-f]{7}|R)(?:\u0007|${ST})?`;
var csi = String.raw`(?:\u001B\[|\u009B)[\u0030-\u003F]*[\u0020-\u002F]*[\u0040-\u007E]`;
var escape = String.raw`\u001B(?:[\u0020-\u002F]+[\u0030-\u007E]|[\dA-PR-TZcf-oq-uy=><~|}])`;
var pattern = `${linuxPalette}|${osc}|${controlString}|${csi}|${escape}`;
function ansiRegex({ onlyFirst = false } = {}) {
  return new RegExp(pattern, onlyFirst ? void 0 : "g");
}

// node_modules/strip-ansi/index.js
var regex = ansiRegex();
function stripAnsi(string) {
  if (typeof string !== "string") {
    throw new TypeError(`Expected a \`string\`, got \`${typeof string}\``);
  }
  if (!string.includes("\x1B") && !string.includes("\x9B")) {
    return string;
  }
  return string.replace(regex, "");
}

// node_modules/get-east-asian-width/lookup-data.js
var ambiguousMinimalCodePoint = 161;
var ambiguousMaximumCodePoint = 1114109;
var ambiguousRanges = [161, 161, 164, 164, 167, 168, 170, 170, 173, 174, 176, 180, 182, 186, 188, 191, 198, 198, 208, 208, 215, 216, 222, 225, 230, 230, 232, 234, 236, 237, 240, 240, 242, 243, 247, 250, 252, 252, 254, 254, 257, 257, 273, 273, 275, 275, 283, 283, 294, 295, 299, 299, 305, 307, 312, 312, 319, 322, 324, 324, 328, 331, 333, 333, 338, 339, 358, 359, 363, 363, 462, 462, 464, 464, 466, 466, 468, 468, 470, 470, 472, 472, 474, 474, 476, 476, 593, 593, 609, 609, 708, 708, 711, 711, 713, 715, 717, 717, 720, 720, 728, 731, 733, 733, 735, 735, 768, 879, 913, 929, 931, 937, 945, 961, 963, 969, 1025, 1025, 1040, 1103, 1105, 1105, 8208, 8208, 8211, 8214, 8216, 8217, 8220, 8221, 8224, 8226, 8228, 8231, 8240, 8240, 8242, 8243, 8245, 8245, 8251, 8251, 8254, 8254, 8308, 8308, 8319, 8319, 8321, 8324, 8364, 8364, 8451, 8451, 8453, 8453, 8457, 8457, 8467, 8467, 8470, 8470, 8481, 8482, 8486, 8486, 8491, 8491, 8531, 8532, 8539, 8542, 8544, 8555, 8560, 8569, 8585, 8585, 8592, 8601, 8632, 8633, 8658, 8658, 8660, 8660, 8679, 8679, 8704, 8704, 8706, 8707, 8711, 8712, 8715, 8715, 8719, 8719, 8721, 8721, 8725, 8725, 8730, 8730, 8733, 8736, 8739, 8739, 8741, 8741, 8743, 8748, 8750, 8750, 8756, 8759, 8764, 8765, 8776, 8776, 8780, 8780, 8786, 8786, 8800, 8801, 8804, 8807, 8810, 8811, 8814, 8815, 8834, 8835, 8838, 8839, 8853, 8853, 8857, 8857, 8869, 8869, 8895, 8895, 8978, 8978, 9312, 9449, 9451, 9547, 9552, 9587, 9600, 9615, 9618, 9621, 9632, 9633, 9635, 9641, 9650, 9651, 9654, 9655, 9660, 9661, 9664, 9665, 9670, 9672, 9675, 9675, 9678, 9681, 9698, 9701, 9711, 9711, 9733, 9734, 9737, 9737, 9742, 9743, 9756, 9756, 9758, 9758, 9792, 9792, 9794, 9794, 9824, 9825, 9827, 9829, 9831, 9834, 9836, 9837, 9839, 9839, 9886, 9887, 9919, 9919, 9926, 9933, 9935, 9939, 9941, 9953, 9955, 9955, 9960, 9961, 9963, 9969, 9972, 9972, 9974, 9977, 9979, 9980, 9982, 9983, 10045, 10045, 10102, 10111, 11094, 11097, 12872, 12879, 57344, 63743, 65024, 65039, 65533, 65533, 127232, 127242, 127248, 127277, 127280, 127337, 127344, 127373, 127375, 127376, 127387, 127404, 917760, 917999, 983040, 1048573, 1048576, 1114109];
var fullwidthMinimalCodePoint = 12288;
var fullwidthMaximumCodePoint = 65510;
var fullwidthRanges = [12288, 12288, 65281, 65376, 65504, 65510];
var wideMinimalCodePoint = 4352;
var wideMaximumCodePoint = 262141;
var wideRanges = [4352, 4447, 8986, 8987, 9001, 9002, 9193, 9196, 9200, 9200, 9203, 9203, 9725, 9726, 9748, 9749, 9776, 9783, 9800, 9811, 9855, 9855, 9866, 9871, 9875, 9875, 9889, 9889, 9898, 9899, 9917, 9918, 9924, 9925, 9934, 9934, 9940, 9940, 9962, 9962, 9970, 9971, 9973, 9973, 9978, 9978, 9981, 9981, 9989, 9989, 9994, 9995, 10024, 10024, 10060, 10060, 10062, 10062, 10067, 10069, 10071, 10071, 10133, 10135, 10160, 10160, 10175, 10175, 11035, 11036, 11088, 11088, 11093, 11093, 11904, 11929, 11931, 12019, 12032, 12245, 12272, 12287, 12289, 12350, 12353, 12438, 12441, 12543, 12549, 12591, 12593, 12686, 12688, 12773, 12783, 12830, 12832, 12871, 12880, 42124, 42128, 42182, 43360, 43388, 44032, 55203, 63744, 64255, 65040, 65049, 65072, 65106, 65108, 65126, 65128, 65131, 94176, 94180, 94192, 94198, 94208, 101594, 101631, 101664, 101760, 101874, 101888, 102801, 102816, 102866, 110576, 110579, 110581, 110587, 110589, 110590, 110592, 110888, 110898, 110898, 110928, 110930, 110933, 110933, 110948, 110952, 110960, 111355, 119552, 119638, 119648, 119670, 126980, 126980, 127183, 127183, 127374, 127374, 127377, 127386, 127406, 127406, 127488, 127490, 127504, 127547, 127552, 127560, 127568, 127569, 127584, 127589, 127744, 127776, 127789, 127797, 127799, 127868, 127870, 127891, 127904, 127946, 127951, 127955, 127968, 127984, 127988, 127988, 127992, 128062, 128064, 128064, 128066, 128252, 128255, 128317, 128331, 128334, 128336, 128359, 128378, 128378, 128405, 128406, 128420, 128420, 128507, 128591, 128640, 128709, 128716, 128716, 128720, 128722, 128725, 128729, 128732, 128735, 128747, 128748, 128756, 128764, 128986, 128986, 128992, 129003, 129008, 129008, 129292, 129338, 129340, 129349, 129351, 129535, 129648, 129660, 129664, 129734, 129736, 129736, 129740, 129757, 129759, 129771, 129775, 129786, 131072, 196605, 196608, 262141];

// node_modules/get-east-asian-width/utilities.js
var isInRange = (ranges, codePoint) => {
  let low = 0;
  let high = Math.floor(ranges.length / 2) - 1;
  while (low <= high) {
    const mid = Math.floor((low + high) / 2);
    const i = mid * 2;
    if (codePoint < ranges[i]) {
      high = mid - 1;
    } else if (codePoint > ranges[i + 1]) {
      low = mid + 1;
    } else {
      return true;
    }
  }
  return false;
};

// node_modules/get-east-asian-width/lookup.js
var commonCjkCodePoint = 19968;
var [wideFastPathStart, wideFastPathEnd] = /* @__PURE__ */ findWideFastPathRange(wideRanges);
function findWideFastPathRange(ranges) {
  let fastPathStart = ranges[0];
  let fastPathEnd = ranges[1];
  for (let index = 0; index < ranges.length; index += 2) {
    const start = ranges[index];
    const end = ranges[index + 1];
    if (commonCjkCodePoint >= start && commonCjkCodePoint <= end) {
      return [start, end];
    }
    if (end - start > fastPathEnd - fastPathStart) {
      fastPathStart = start;
      fastPathEnd = end;
    }
  }
  return [fastPathStart, fastPathEnd];
}
var isAmbiguous = (codePoint) => {
  if (codePoint < ambiguousMinimalCodePoint || codePoint > ambiguousMaximumCodePoint) {
    return false;
  }
  return isInRange(ambiguousRanges, codePoint);
};
var isFullwidth = (codePoint) => {
  if (codePoint < fullwidthMinimalCodePoint || codePoint > fullwidthMaximumCodePoint) {
    return false;
  }
  return isInRange(fullwidthRanges, codePoint);
};
var isWide = (codePoint) => {
  if (codePoint >= wideFastPathStart && codePoint <= wideFastPathEnd) {
    return true;
  }
  if (codePoint < wideMinimalCodePoint || codePoint > wideMaximumCodePoint) {
    return false;
  }
  return isInRange(wideRanges, codePoint);
};

// node_modules/get-east-asian-width/index.js
function validate(codePoint) {
  if (!Number.isSafeInteger(codePoint)) {
    throw new TypeError(`Expected a code point, got \`${typeof codePoint}\`.`);
  }
}
function eastAsianWidth(codePoint, { ambiguousAsWide = false } = {}) {
  validate(codePoint);
  if (isFullwidth(codePoint) || isWide(codePoint) || ambiguousAsWide && isAmbiguous(codePoint)) {
    return 2;
  }
  return 1;
}

// node_modules/string-width/index.js
var segmenter = new Intl.Segmenter();
var nonAsciiOrControlRegex = new RegExp("[^\\u{20}-\\u{7E}]", "v");
var prependedConcatenationMarks = String.raw`\u{600}-\u{605}\u{6DD}\u{890}\u{891}\u{8E2}\u{110BD}\u{110CD}`;
var prependedConcatenationMarksRegex = new RegExp(`^[${prependedConcatenationMarks}]+`, "v");
var visibleCharacterRegex = new RegExp(String.raw`[^\p{Default_Ignorable_Code_Point}\p{Control}\p{Enclosing_Mark}\p{Nonspacing_Mark}[\p{Format}--[${prependedConcatenationMarks}]]]`, "v");
var emojiPrefixRegex = new RegExp("^(?:\\p{RGI_Emoji}|\\p{Regional_Indicator}{1,2}|[\\d#*]\\u{FE0F})", "v");
var textPresentationEmojiRegex = new RegExp("^[\\p{Emoji_Presentation}--[\\u{10000}-\\u{10FFFF}]]\\u{FE0E}", "v");
function strayEmojiModifierCount(string, fromIndex) {
  if (fromIndex >= string.length) {
    return 0;
  }
  const modifierRegex = new RegExp("(?<![\\p{Emoji_Modifier_Base}\\u{200D}])\\p{Emoji_Modifier}", "gv");
  modifierRegex.lastIndex = fromIndex;
  let count2 = 0;
  while (modifierRegex.test(string)) {
    count2++;
  }
  return count2;
}
var emojiZwjSequenceRegex = new RegExp("\\u{200D}\\p{Extended_Pictographic}", "v");
function baseVisible(segment) {
  const index = segment.search(visibleCharacterRegex);
  return index === -1 ? void 0 : segment.slice(index);
}
function isHangul(codePoint) {
  return codePoint >= 4352 && codePoint <= 4607 || codePoint >= 43360 && codePoint <= 43388 || codePoint >= 44032 && codePoint <= 55203 || codePoint >= 55216 && codePoint <= 55238 || codePoint >= 55243 && codePoint <= 55291;
}
function visibleCodePointsWidth(visibleSegment, eastAsianWidthOptions) {
  let width = 0;
  for (const character of visibleSegment) {
    if (character === "\u200D") {
      break;
    }
    if (visibleCharacterRegex.test(character)) {
      width += eastAsianWidth(character.codePointAt(0), eastAsianWidthOptions);
    }
  }
  return width;
}
function clusterWidth(segment, eastAsianWidthOptions) {
  const firstCodePoint = segment.codePointAt(0);
  const marks = firstCodePoint === 69821 || firstCodePoint === 69837 || firstCodePoint >= 1536 && firstCodePoint <= 2303 ? prependedConcatenationMarksRegex.exec(segment) : void 0;
  if (marks) {
    const rest = segment.slice(marks[0].length);
    const restWidth = clusterWidth(rest, eastAsianWidthOptions);
    const visibleRest = baseVisible(rest);
    const isWideGlyph = restWidth >= 2 && (eastAsianWidth(visibleRest.codePointAt(0), eastAsianWidthOptions) === 2 || emojiPrefixRegex.test(visibleRest) || emojiZwjSequenceRegex.test(visibleRest));
    return isWideGlyph ? restWidth : [...marks[0]].length + restWidth;
  }
  const visibleSegment = baseVisible(segment);
  if (visibleSegment === void 0) {
    return 0;
  }
  if (isHangul(firstCodePoint)) {
    return eastAsianWidth(firstCodePoint, eastAsianWidthOptions) + strayEmojiModifierCount(segment, 1) * 2;
  }
  if (textPresentationEmojiRegex.test(visibleSegment)) {
    return 1;
  }
  const emoji = emojiPrefixRegex.exec(visibleSegment);
  if (emoji) {
    return 2 + strayEmojiModifierCount(visibleSegment, emoji[0].length) * 2;
  }
  const zwjSequence = emojiZwjSequenceRegex.exec(visibleSegment);
  return zwjSequence ? 2 + strayEmojiModifierCount(visibleSegment, zwjSequence.index + zwjSequence[0].length) * 2 : visibleCodePointsWidth(visibleSegment, eastAsianWidthOptions);
}
function unicodeWidth(string, ambiguousIsNarrow) {
  let width = 0;
  const firstNonAsciiIndex = string.search(nonAsciiOrControlRegex);
  if (firstNonAsciiIndex > 1) {
    width = firstNonAsciiIndex - 1;
    string = string.slice(width);
  }
  let suffixStart = string.length;
  while (suffixStart > 0) {
    const codePoint = string.codePointAt(suffixStart - 1);
    if (codePoint < 32 || codePoint > 126) {
      break;
    }
    suffixStart--;
  }
  if (suffixStart + 1 < string.length) {
    width += string.length - suffixStart - 1;
    string = string.slice(0, suffixStart + 1);
  }
  if (!new RegExp("[^\\u{20}-\\u{7E}\\u{4E00}-\\u{9FFF}\\u{AC00}-\\u{D7A3}]", "v").test(string)) {
    return width + string.length + string.replaceAll(new RegExp("[\\u{20}-\\u{7E}]", "gv"), "").length;
  }
  string = string.toWellFormed();
  string = string.replaceAll(new RegExp("(?<=[\\u{16D63}-\\u{16D6A}])[\\u{16D63}-\\u{16D6A}]+", "gv"), "");
  const eastAsianWidthOptions = { ambiguousAsWide: !ambiguousIsNarrow };
  for (const { segment } of segmenter.segment(string)) {
    if (segment.length === 1) {
      if (visibleCharacterRegex.test(segment)) {
        width += eastAsianWidth(segment.codePointAt(0), eastAsianWidthOptions);
      }
      continue;
    }
    width += clusterWidth(segment, eastAsianWidthOptions);
  }
  return width;
}
function stringWidth(input, options = {}) {
  if (typeof input !== "string" || input.length === 0) {
    return 0;
  }
  const {
    ambiguousIsNarrow = true,
    countAnsiEscapeCodes = false
  } = options;
  let string = input;
  if (!countAnsiEscapeCodes && (string.includes("\x1B") || string.includes("\x9B"))) {
    string = stripAnsi(string);
  }
  return nonAsciiOrControlRegex.test(string) ? unicodeWidth(string, ambiguousIsNarrow) : string.length;
}

// packages/terminal/src/colour.ts
var rgbOf = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
var STEPS = [0, 95, 135, 175, 215, 255];
var OF_256 = [
  ...STEPS.flatMap((r) => STEPS.flatMap((g) => STEPS.map((b) => [r, g, b]))),
  ...Array.from({ length: 24 }, (_, i) => [8 + i * 10, 8 + i * 10, 8 + i * 10])
];
var OF_16 = [
  [0, 0, 0],
  [205, 49, 49],
  [13, 188, 121],
  [229, 229, 16],
  [36, 114, 200],
  [188, 63, 188],
  [17, 168, 205],
  [229, 229, 229],
  [102, 102, 102],
  [241, 76, 76],
  [35, 209, 139],
  [245, 245, 67],
  [59, 142, 234],
  [214, 112, 214],
  [41, 184, 219],
  [255, 255, 255]
];
function seen(rgb) {
  const [r, g, b] = rgb.map((v) => v > 10 ? ((v / 255 + 0.055) / 1.055) ** 2.4 : v / 255 / 12.92);
  const f = (t) => t > 8856e-6 ? Math.cbrt(t) : 7.787 * t + 16 / 116;
  const x = f((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047), y = f(0.2126 * r + 0.7152 * g + 0.0722 * b), z = f((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
function finder(colours, found = /* @__PURE__ */ new Map()) {
  const list2 = colours.map(seen);
  return (hex) => {
    let best = found.get(hex);
    if (best === void 0) {
      const [l, a, b] = seen(rgbOf(hex));
      const far = list2.map((c) => Math.hypot(c[0] - l, c[1] - a, c[2] - b));
      found.set(hex, best = far.indexOf(Math.min(...far)));
    }
    return best;
  };
}
var nearestOf256 = finder(OF_256, /* @__PURE__ */ new Map([["#9B6CF0", 141 - 16]]));
var nearestOf16 = finder(OF_16);
function sgr(hex, where, depth) {
  if (depth === 1) return "";
  const back = where === "bg" ? 10 : 0;
  if (depth === 24) return `${38 + back};2;${rgbOf(hex).join(";")}`;
  if (depth === 8) return `${38 + back};5;${16 + nearestOf256(hex)}`;
  const n = nearestOf16(hex);
  return String((n < 8 ? 30 + n : 82 + n) + back);
}

// packages/terminal/src/grid.ts
var BLANK = { kind: "text", text: " ", style: {} };
var MOST_MARKS = 3;
var BREAKS = /[\t-\r\x85\u2028\u2029]+/g;
var LINE_BREAK = /\r\n|[\n-\r\x85\u2028\u2029]/;
var OWN_SIGNS = "\u2500\u2502\u256D\u256E\u2570\u256F\u2550\u2551\u2554\u2557\u255A\u255D\u2588\u2580\u2584\u258F\u258E\u258D\u258C\u258B\u258A\u2589\u25BA\u25B2\u25CB\u2013\xD7\u25A0\u2713\u2026";
var SIMPLE = new RegExp(`^[ -~${OWN_SIGNS}]*$`);
var FLAG_LETTERS = new RegExp("\\p{Regional_Indicator}", "gu");
var JOINED_EMOJI = new RegExp("(\\p{Extended_Pictographic})[\\p{Emoji_Modifier}\\ufe0f]*(?:\\u200d\\p{Extended_Pictographic}[\\p{Emoji_Modifier}\\ufe0f]*)+", "gu");
var HALF_KANA = /[\uff61-\uff9f]+/g;
var UNSEEN = /[\p{C}\p{Default_Ignorable_Code_Point}\p{Me}\p{Mc}\p{Emoji_Modifier}\u1160-\u11ff\ud7b0-\ud7ff]/gu;
var NEW_MARKS = new RegExp("(?=\\p{Mn})[\\u0897-\\u089f\\u08ca-\\u08d2\\u0b55\\u0c3c\\u0d81\\u0ece\\u1abf-\\u1ace\\u1dfa\\ua82c\\u{10000}-\\u{1ffff}]", "gu");
var NEW_WIDE = /[\u2630-\u2637\u268a-\u268f\u2ffc-\u2fff\u31bb-\u31bf\u31e4-\u31ef\u4dc0-\u4dff\u{18af3}-\u{18dff}\u{1aff0}-\u{1afff}\u{1b11f}-\u{1b155}\u{1d300}-\u{1d376}\u{1f6d6}-\u{1f6df}\u{1f6fb}-\u{1f6ff}\u{1f7f0}\u{1f90c}\u{1f93b}\u{1f946}\u{1f972}\u{1f977}-\u{1f979}\u{1f9a3}\u{1f9a4}\u{1f9ab}-\u{1f9ad}\u{1f9cb}\u{1f9cc}\u{1fa74}-\u{1faff}]/gu;
function clean3(text) {
  return withoutCommands(text).replace(BREAKS, " ").normalize("NFC").replace(HALF_KANA, (kana) => kana.normalize("NFKC")).replaceAll("\u0E33", "\u0E4D\u0E32").replaceAll("\u0EB3", "\u0ECD\u0EB2").replace(FLAG_LETTERS, (letter) => String.fromCharCode(letter.codePointAt(0) - 127462 + 65)).replace(JOINED_EMOJI, "$1").replace(UNSEEN, "").replace(NEW_MARKS, "").replace(NEW_WIDE, "\u25A1");
}
function* letters(text) {
  if (SIMPLE.test(text)) {
    for (const letter of text) yield { text: letter, width: 1 };
    return;
  }
  for (const [, letter, marks] of clean3(text).matchAll(new RegExp("(\\P{Mn})(\\p{Mn}*)", "gu"))) {
    const width = stringWidth(letter);
    if (width > 0) yield { text: letter + [...marks].slice(0, MOST_MARKS).join(""), width };
  }
}
function columnsOf(text) {
  let columns = 0;
  for (const { width } of letters(text)) columns += width;
  return columns;
}
function wrap(text, width) {
  return withoutCommands(text).split(LINE_BREAK).flatMap((part) => {
    const lines = [];
    let line2 = "", used = 0;
    let words = 0;
    for (const letter of letters(part)) {
      if (used + letter.width > width && line2) {
        const space = letter.text === " " ? -1 : line2.lastIndexOf(" ");
        const breaks = space > 0 && line2.slice(0, space).trim() !== "";
        lines.push(breaks ? line2.slice(0, space) : line2);
        line2 = breaks ? line2.slice(space + 1) : "";
        used = breaks ? used - words : 0;
        words = 0;
        if (letter.text === " ") continue;
      }
      line2 += letter.text;
      used += letter.width;
      if (letter.text === " ") words = used;
    }
    return [...lines, line2];
  });
}
function codes({ fg, bold, dim, inverse }, bg, depth) {
  return [bold && "1", dim && "2", inverse && "7", fg && sgr(fg, "fg", depth), bg && sgr(bg, "bg", depth)].filter(Boolean).join(";");
}
var Grid = class {
  constructor(width, height) {
    this.width = width;
    this.height = height;
    this.rows = Array.from({ length: height }, () => new Array(width).fill(BLANK));
  }
  width;
  height;
  rows;
  marks = [];
  /** The only way for text to get on the screen. Cuts at `max` columns with "…" and returns the columns used. */
  text(x, y, text, style = {}, max = Infinity) {
    const room = Math.min(max, this.width - x);
    const fitting = [];
    let used = 0;
    for (const letter of letters(text)) {
      if (used + letter.width > room) {
        while (fitting.length && used + 1 > room) used -= fitting.pop().width;
        if (room >= 1) {
          fitting.push({ text: "\u2026", width: 1 });
          used++;
        }
        break;
      }
      fitting.push(letter);
      used += letter.width;
    }
    for (const { text: text2, width } of fitting) {
      if (x >= 0) this.put(x, y, { kind: "text", text: text2, style });
      else if (x + width > 0) this.put(0, y, BLANK);
      if (x >= 0 && width === 2) this.put(x + 1, y, { kind: "rest" });
      x += width;
    }
    return used;
  }
  /** Says what a click in this area hits, or that it hits nothing, whatever was said about it before. */
  mark(x, y, width, height, target) {
    this.marks.push({ x, y, width, height, target });
  }
  targetAt(x, y) {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return void 0;
    return this.marks.findLast((m) => x >= m.x && x < m.x + m.width && y >= m.y && y < m.y + m.height)?.target;
  }
  /** One pixel is half a cell high. */
  pixel(x, y, colour) {
    const row = Math.floor(y / 2);
    const old = this.rows[row]?.[x];
    if (old) this.put(x, row, { ...old.kind === "pixels" ? old : { kind: "pixels" }, [y % 2 ? "bottom" : "top"]: colour });
  }
  put(x, y, cell) {
    const row = this.rows[y];
    const old = row?.[x];
    if (!row || !old) return;
    if (old.kind === "rest" && cell.kind !== "rest") row[x - 1] = BLANK;
    if (row[x + 1]?.kind === "rest") row[x + 1] = BLANK;
    row[x] = cell;
  }
  /** The lines for a terminal. The only commands in them are for colour, and each line ends without any. */
  lines(depth) {
    return this.rows.map((row) => {
      let line2 = "", last2 = "";
      for (const cell of row) {
        if (cell.kind === "rest") continue;
        const [text, now] = this.look(cell, depth);
        if (now !== last2) line2 += `\x1B[0${now && `;${now}`}m`;
        line2 += text;
        last2 = now;
      }
      return last2 ? `${line2}\x1B[0m` : line2;
    });
  }
  look(cell, depth) {
    if (cell.kind === "text") return [cell.text, codes(cell.style, void 0, depth)];
    if (depth === 1) return [" ", ""];
    const { top, bottom } = cell;
    return [shape(cell), codes({ fg: top ?? bottom }, top && bottom !== top ? bottom : void 0, depth)];
  }
  /** The lines without colours, with the shapes of pictures. */
  plain() {
    return this.rows.map((row) => row.map((cell) => cell.kind === "text" ? cell.text : cell.kind === "pixels" ? shape(cell) : "").join(""));
  }
};
function shape({ top, bottom }) {
  return top === bottom ? "\u2588" : top ? "\u2580" : "\u2584";
}

// packages/terminal/src/lines.ts
var BOLD = { bold: true };
var DIM = { dim: true };
var MARK = [0, ">", { fg: BLUE2, bold: true }];
var paragraph = (x, end, text, style) => wrap(text, Math.max(1, end - x)).map((part) => [[x, part, style]]);
function drawLines(g, y, lines, x = 0) {
  lines.forEach((line2, i) => {
    for (const [at, text, style, max] of line2) g.text(x + at, y + i, text, style, max);
  });
}

// packages/terminal/src/feedback.ts
var LABELS2 = ["This run", "Instructions", "Keep or discard"];
function feedbackLines(items, width, selected) {
  if (!items.length) return { lines: paragraph(0, width, "Nothing to improve right now."), at: [] };
  const lines = [], at = [];
  for (const label of LABELS2) {
    const found = items.filter((i) => i.label === label);
    let top = lines.length;
    if (found.length) lines.push([[0, label, BOLD]]);
    for (const { id, agentType, what, todo, fromAgent } of found) {
      const y = lines.length;
      lines.push([...id === selected ? [MARK] : [], [2, agentType, BOLD, width - 2]], ...paragraph(2, width, fromAgent ? `${AGENT_WROTE} ${what}` : what), ...fromAgent ? paragraph(2, width, CHECK_IT, DIM) : [], ...paragraph(2, width, todo, DIM));
      lines.push([]);
      at.push({ id, x: 0, y, width, top, end: lines.length });
      top = lines.length;
    }
  }
  return { lines, at };
}

// packages/terminal/src/details.ts
var MOST_LETTERS2 = 5e3;
var MOST_OF_REQUEST = 400;
var WIDEST = 100;
var GAP2 = 2;
var LATEST = 5;
var NOTE = { fg: AMBER };
var NOTHING = [];
var times = new Intl.DateTimeFormat([], { hour: "2-digit", minute: "2-digit" });
var clock = (at) => times.format(at);
var CLOCK = columnsOf(clock(0));
var statusOf = (x, status) => [[x, SYMBOL[status], { fg: COLOUR[status], bold: true }], [x + 2, STATUS_WORD[status]]];
function beside(x, texts, style) {
  return texts.map((text) => {
    const span = [x, text, style];
    x += columnsOf(text) + GAP2;
    return span;
  });
}
function table(rows, width) {
  const widest = Math.min(Math.floor(width / 2), Math.max(...rows.map(([name]) => columnsOf(name))));
  return rows.map(([name, value]) => [[GAP2, name, void 0, widest], [GAP2 + widest + GAP2, value]]);
}
var percentOf = (round) => progressText(round.progress, stepOf(round.checklist, round.status));
function factsOf2(round, now) {
  const time = (isOver(round.status) ? round.endedAt : Math.max(now, round.endedAt)) - round.startedAt;
  return [formatDuration(time), `${round.toolCalls} tool call${round.toolCalls === 1 ? "" : "s"}`];
}
function headOf(run2, width, now, rating) {
  const x = SIZE + GAP2, round = run2.rounds.at(-1);
  const status = round?.status ?? run2.status;
  return [
    [],
    [[x, run2.agentType, BOLD, width - x]],
    [[x, run2.title, void 0, width - x]],
    [...statusOf(x, status), ...round && round.progress !== null ? [[x + 2 + columnsOf(STATUS_WORD[status]) + GAP2, percentOf(round), BOLD]] : []],
    round ? beside(x, [...factsOf2(round, now), ...run2.model ? [run2.model] : []], DIM) : [],
    isOver(run2.status) && rating ? [[x, rating === "up" ? "Rated good" : "Rated poor"]] : []
  ];
}
var tookOf = (w, over) => w.kind === "said" ? "" : w.kind === "note" ? "  note" : `  ${w.failed ? "failed, " : ""}${w.endedAt !== void 0 ? formatDuration(w.endedAt - w.at) : over ? "no answer" : "now"}`;
function walkOf(round, step, x, width) {
  const work = round.work.filter((w) => w.step === step);
  const lines = work.slice(-LATEST).flatMap((w) => [...paragraph(x, width, w.text + tookOf(w, false), w.kind === "note" ? NOTE : void 0), ...w.kind === "did" ? paragraph(x + GAP2, width, techOf(w), DIM) : []]);
  if (round.status === "working" && !isBusy(work)) lines.push([[x, work.length ? "Working out what to do next" : "Starting this step", DIM]]);
  return lines;
}
function workOf2(round, width, find) {
  if (!round.work.length) return { lines: [[[GAP2, "Nothing yet.", DIM]]] };
  const over = isOver(round.status), x = GAP2 + CLOCK + GAP2;
  const lines = [];
  let found;
  for (const w of round.work.toReversed()) {
    const marked = w.kind === "did" && find.includes(w.callId);
    if (marked) found ??= lines.length;
    const [first, ...rest] = paragraph(x, width, w.text + tookOf(w, over), marked ? BOLD : w.kind === "did" ? DIM : w.kind === "note" ? NOTE : void 0);
    lines.push([...marked ? [MARK] : [], [GAP2, clock(w.at), DIM], ...first], ...rest);
  }
  if (round.earlier > 0) lines.push([], ...paragraph(GAP2, width, `${round.earlier.toLocaleString("en")} earlier entries are not shown`, DIM));
  return { lines, found };
}
function bodyOf(run2, width, find) {
  const lines = [];
  let found;
  const part = (title, content) => {
    lines.push([[0, title, BOLD]], ...content, []);
  };
  const text = (t, style) => paragraph(GAP2, width, t, style);
  if (!run2.fromLog) lines.push(...paragraph(0, width, "Claude Code has removed this log. These are the saved numbers."), []);
  run2.rounds.toReversed().forEach((round, i) => {
    const { checklist: list2, request, result, errors, tools, files, status } = round;
    if (run2.rounds.length > 1) {
      const title = `Round ${round.index + 1}`, x = title.length + GAP2;
      const facts = i === 0 ? [] : [...statusOf(x, status), ...beside(x + 2 + STATUS_WORD[status].length + GAP2, [...round.progress === null ? [] : [percentOf(round)], ...factsOf2(round, round.endedAt)], DIM)];
      lines.push([[0, title, BOLD], ...facts], []);
    }
    if (!isOver(status) && list2?.current) lines.push(...paragraph(0, width, `Step ${list2.current} of ${list2.steps.length}: ${list2.steps[list2.current - 1]}`), []);
    if (list2) {
      part("Steps", list2.steps.flatMap((step, n) => {
        const word = status === "finished" || n + 1 < list2.current ? "done" : n + 1 === list2.current ? "now" : "to do";
        const [first, ...rest] = paragraph(GAP2 + 7, width, step, word === "now" ? BOLD : void 0);
        return [[[GAP2, word, word === "now" ? BOLD : DIM], ...first], ...rest, ...word === "now" && run2.fromLog && !isOver(status) ? walkOf(round, n + 1, GAP2 + 7 + GAP2, width) : []];
      }));
    }
    if (request) part("Task", text(request.length > MOST_OF_REQUEST ? `${request.slice(0, MOST_OF_REQUEST)}\u2026` : request));
    if (result) part("Result", [...text(result.slice(0, MOST_LETTERS2)), ...result.length > MOST_LETTERS2 ? [[], ...text("The rest is in the desktop app or VS Code.", DIM)] : []]);
    if (i === 0) {
      const { tokens: t, nested, lesson } = run2;
      if (lesson) part("What would have helped", [...text(`${AGENT_WROTE} ${lesson}`), ...text(CHECK_IT, DIM)]);
      part("Tokens, whole run", [
        ...table([["Input", formatCount(t.input)], ["Output", formatCount(t.output)], ["Cache read", formatCount(t.cacheRead)], ["Cache write", formatCount(t.cacheWrite5m + t.cacheWrite1h)]], width),
        ...text("At least: Claude Code does not log every request.", DIM)
      ]);
      if (nested.length) part("Agents it started", nested.flatMap((n) => [[[GAP2, n.agentType, BOLD, width - GAP2 - 13], ...statusOf(width - 11, n.status)], ...n.title ? [[[GAP2, n.title, DIM, width - GAP2]]] : []]));
    }
    if (errors.length) part("Errors", errors.flatMap((e) => {
      const [first, ...rest] = paragraph(GAP2 + CLOCK + GAP2, width, e.text);
      return [[[GAP2, clock(e.at), DIM], ...first], ...rest];
    }));
    if (tools.length) part("Tools", table(tools.map((t) => [t.name, `${t.count}${t.failed ? `, ${t.failed} failed` : ""}`]), width));
    if (files.length) part("Files changed", files.flatMap((f) => text(f)));
    if (run2.fromLog) {
      const work = workOf2(round, width, find);
      if (work.found !== void 0) found ??= lines.length + 1 + work.found;
      part("Work", work.lines);
    }
  });
  return { lines, found };
}
var bodies = /* @__PURE__ */ new WeakMap();
function detailsLines(run2, room, now, rating = run2.rating ?? null, find = NOTHING) {
  const width = Math.min(room, WIDEST);
  let known = bodies.get(run2);
  if (known?.width !== width || known.find !== find) bodies.set(run2, known = { width, find, body: bodyOf(run2, width, find) });
  const head = [...headOf(run2, width, now, rating), []];
  const { lines, found } = known.body;
  return { lines: [...head, ...lines], found: found === void 0 ? void 0 : head.length + found };
}

// packages/terminal/src/layout.ts
var LEAST = { width: 40, height: 12 };
var TOP = 2;
var KEYS_IN_ONE = 80;
var PANE = { least: 40, most: 60, gap: 3 };
var RATED = 6;
var ROOM_FOR_RATED = 60;
var CELL = CARD.width + 1;
var OFFER = "For real percentages, about 250 more tokens per call to Claude:";
var CLOSE_OFFER = "o hides this";
var isTooSmall = ({ size }) => size.width < LEAST.width || size.height < LEAST.height;
function projectsOf(board, { hideBuiltIn }) {
  const projects = board?.projects ?? [];
  if (!hideBuiltIn) return projects;
  return projects.map((p) => {
    const finished = p.finished.filter((c) => !c.isBuiltIn);
    return { ...p, running: p.running.filter((c) => !c.isBuiltIn), finished, finishedCount: p.finishedCount - (p.finished.length - finished.length) };
  }).filter((p) => p.running.length || p.finished.length);
}
function areasOf(model) {
  const { size, place, board, settings } = model;
  const beside3 = Math.floor((size.width - PANE.least - PANE.gap + 1) / CELL);
  const isWide2 = beside3 >= 2;
  const columns = isWide2 ? beside3 : Math.max(1, Math.floor((size.width + 1) / CELL));
  const paneWidth = Math.min(PANE.most, size.width - columns * CELL + 1 - PANE.gap);
  const showsCards = place === "cards" || place === "feedback" && isWide2;
  const offer = showsCards && board && board.offersAddon && !settings.addonOfferClosed ? wrap(`${OFFER} ${model.command ?? APP_ID} addon`, size.width) : [];
  if (offer.length) {
    const command = `${model.command ?? APP_ID} addon`;
    if (!offer.at(-1).endsWith(command)) offer.splice(0, offer.length, ...wrap(OFFER, size.width), command);
    const last2 = offer.at(-1);
    if (last2.length + 2 + CLOSE_OFFER.length <= size.width) offer[offer.length - 1] = `${last2}  ${CLOSE_OFFER}`;
    else offer.push(CLOSE_OFFER);
  }
  const keyLines = size.width < KEYS_IN_ONE ? 2 : 1;
  return {
    height: Math.max(1, size.height - TOP - offer.length - keyLines),
    columns,
    offer,
    keyLines,
    width: isWide2 ? size.width - paneWidth - PANE.gap : size.width,
    ...isWide2 ? { pane: { x: size.width - paneWidth, width: paneWidth } } : {}
  };
}
var FOLD = "finished:";
function thingsAs(kind, { board, settings, openProjects }, { width, columns }) {
  const things = [];
  let y = 0, top = 0;
  const put = (what, height = 1, x = 0, columnsTaken = width, id) => {
    things.push({ id, x, y, width: columnsTaken, height, top: id === void 0 ? y : top, end: y + height, what });
  };
  const next = (height = 1) => {
    y += height;
    top = y;
  };
  if (!board) {
    put({ kind: "note", text: "Reading your logs" });
    return things;
  }
  for (const text of board.problems) {
    put({ kind: "note", text });
    y++;
  }
  const projects = projectsOf(board, settings);
  if (!projects.some((p) => p.running.length)) {
    put({ kind: "mascot" }, SIZE / 2, Math.floor((width - SIZE) / 2), SIZE);
    y += SIZE / 2 + 1;
    const isHidden2 = board.projects.some((p) => p.running.some((c) => !c.over));
    for (const text of wrap(isHidden2 ? "Only hidden built-in agents are running." : "No subagents running. Start one in Claude Code and it appears here.", width)) {
      put({ kind: "centred", text });
      y++;
    }
    y++;
  }
  projects.forEach(({ path, name, running, finished, finishedCount }, n) => {
    if (n > 0 && kind === "row") y++;
    put({ kind: "heading", text: name });
    y++;
    if (kind === "row") for (const card of running) {
      put({ kind, card }, 1, 0, width, card.id);
      next();
    }
    else {
      for (let i = 0; i < running.length; i += columns) {
        running.slice(i, i + columns).forEach((card, column) => put({ kind, card }, CARD.height, column * CELL, CARD.width, card.id));
        next(CARD.height);
      }
    }
    if (!finishedCount) return;
    const open5 = openProjects.includes(path);
    put({ kind: "fold", path, text: `Finished (${finishedCount})` }, 1, 0, width, FOLD + path);
    next();
    if (!open5) return;
    for (const card of finished) {
      put({ kind: "row", card }, 1, 0, width, card.id);
      next();
    }
    if (finishedCount > finished.length) {
      put({ kind: "note", text: `  ${finishedCount - finished.length} more in the desktop app or VS Code` });
      y++;
    }
  });
  const last2 = things.findLast((t) => t.id !== void 0);
  if (last2) {
    for (const t of things) if (t.y === last2.y) t.end = y;
  }
  return things;
}
var heightOf = (things) => Math.max(0, ...things.map((t) => t.y + t.height));
function thingsOf(model, areas) {
  const fits = heightOf(thingsAs("card", { ...model, openProjects: [] }, areas)) <= areas.height;
  return thingsAs(fits ? "card" : "row", model, areas);
}
function contentOf(model, areas) {
  if (model.place === "cards") {
    const things = thingsOf(model, areas);
    return { at: things.filter((t) => t.id !== void 0), total: heightOf(things) };
  }
  if (model.place !== "feedback") return { at: [], total: 0 };
  const { lines, at } = feedbackLines(model.board?.feedback ?? [], areas.pane?.width ?? areas.width);
  return { at, total: lines.length };
}
var spotsOf = (model, areas) => contentOf(model, areas).at;
var within = (scroll, total, height) => Math.max(0, Math.min(scroll, total - height));
function scrollTo(scroll, { at, total }, selected, height) {
  const spot = at.find((s) => s.id === selected);
  if (!spot) return 0;
  let first = Math.max(within(scroll, total, height), spot.end - height);
  const top = spot.end - spot.top <= height ? spot.top : spot.y;
  if (top < first) first = top;
  return first;
}
function ratingOf({ saving }, { id, rating }) {
  const saved = rating ?? null, next = saving?.get(id);
  return next === void 0 ? saved : next;
}
var linesOfDetails = (model, now = 0) => model.details ? detailsLines(model.details, model.size.width, now, ratingOf(model, model.details), model.find) : { lines: [] };
var isLeaving = ({ board }, { id, over }) => over && (board?.projects.some((p) => p.running.some((c) => c.id === id)) ?? false);
function rateable(model, areas) {
  const { place, details } = model;
  if (place === "details") return details && isOver(details.status) ? { runId: details.id, rating: ratingOf(model, details) } : void 0;
  const card = cardAt(model, areas);
  return card?.over && !isLeaving(model, card) ? { runId: card.id, rating: ratingOf(model, card) } : void 0;
}
function selectedThing(model, areas) {
  return model.place === "cards" ? thingsOf(model, areas).find((t) => t.id !== void 0 && t.id === model.selected) : void 0;
}
function cardAt(model, areas) {
  const what = selectedThing(model, areas)?.what;
  return what?.kind === "card" || what?.kind === "row" ? what.card : void 0;
}

// packages/terminal/src/model.ts
var START = { place: "cards", selected: void 0, scroll: 0, back: void 0 };
var startModel = (size, command) => ({ ...START, settings: DEFAULT_SETTINGS, size, openProjects: [], command });
function nearest(before, after, selected) {
  if (selected !== void 0 && after.includes(selected)) return selected;
  const at = selected === void 0 ? -1 : before.indexOf(selected);
  if (at < 0) return after[0];
  for (let far = 1; far < before.length; far++) for (const id of [before[at + far], before[at - far]]) if (id !== void 0 && after.includes(id)) return id;
  return after[Math.min(at, after.length - 1)];
}
function inView(model) {
  if (model.place === "details") return model;
  const areas = areasOf(model);
  return { ...model, scroll: scrollTo(model.scroll, contentOf(model, areas), model.selected, areas.height) };
}
function update(model, news) {
  const next = { ...model, ...news };
  const follow2 = (where) => {
    const back2 = where.back && follow2(where.back);
    if (where.place === "details") return { ...where, back: back2 };
    const [before, after] = [model, next].map((m) => {
      const there = { ...m, ...where };
      return spotsOf(there, areasOf(there)).map((s) => s.id);
    });
    const { selected: selected2, scroll: scroll2 } = inView({ ...next, ...where, selected: nearest(before, after, where.selected) });
    return { place: where.place, selected: selected2, scroll: scroll2, back: back2 };
  };
  const { place, selected, scroll, back } = model;
  return { ...next, ...follow2({ place, selected, scroll, back }) };
}
function placeOf2(old, now, top, height) {
  for (let skip = 0; skip < height && top + skip < old.length; skip++) {
    if (old[top + skip] === "[]") continue;
    let best = -1, most = 0;
    now.forEach((line2, i) => {
      if (line2 !== old[top + skip]) return;
      let same = 1;
      while (same < height && old[top + skip + same] !== void 0 && old[top + skip + same] === now[i + same]) same++;
      if (same > most || same === most && Math.abs(i - skip - top) < Math.abs(best - skip - top)) {
        best = i;
        most = same;
      }
    });
    if (most) return Math.max(0, best - skip);
  }
  return top;
}
function withDetails(model, details) {
  const next = { ...model, details };
  const { height } = areasOf(next), { lines, found } = linesOfDetails(next);
  if (!model.details) return found === void 0 ? next : { ...next, scroll: within(found - Math.floor(height / 2), lines.length, height) };
  const old = linesOfDetails(model).lines, scroll = within(model.scroll, old.length, height);
  return { ...next, scroll: within(scroll && placeOf2(old.map((l) => JSON.stringify(l)), lines.map((l) => JSON.stringify(l)), scroll, height), lines.length, height) };
}
function moved(spots, here, key, page) {
  const nearestTo = (all, y) => {
    const row2 = Math.min(...all.map((s) => Math.abs(s.y - y)));
    return all.filter((s) => Math.abs(s.y - y) === row2).sort((a, b) => Math.abs(a.x - here.x) - Math.abs(b.x - here.x))[0];
  };
  const above = spots.filter((s) => s.y < here.y), below = spots.filter((s) => s.y > here.y), row = spots.filter((s) => s.y === here.y);
  switch (key) {
    case "up":
      return nearestTo(above, here.y);
    case "down":
      return nearestTo(below, here.y);
    case "left":
      return row[row.indexOf(here) - 1];
    case "right":
      return row[row.indexOf(here) + 1];
    case "home":
      return spots[0];
    case "end":
      return spots.at(-1);
    case "pageup":
      return nearestTo(above, here.y - page);
    case "pagedown":
      return nearestTo(below, here.y + page);
    default:
      return void 0;
  }
}
function scrolled(model, key, { height }) {
  const total = linesOfDetails(model).lines.length;
  const by = { up: -1, down: 1, pageup: 1 - height, pagedown: height - 1, home: -Infinity, end: Infinity };
  return within(within(model.scroll, total, height) + (by[key] ?? 0), total, height);
}
var MOVES = ["up", "down", "left", "right", "home", "end", "pageup", "pagedown"];
function open4(model, runId, find) {
  const { place, selected, scroll, back } = model;
  return { model: { ...model, place: "details", selected: runId, scroll: 0, back: { place, selected, scroll, back }, details: void 0, find }, action: { do: "details", runId, find } };
}
function press(before, key) {
  if (key === "q") return { model: before, action: { do: "quit" } };
  if (isTooSmall(before)) return { model: before };
  const { message, ...rest } = before;
  const model = message === void 0 ? before : rest;
  const { place, selected, scroll, back, board } = model;
  const areas = areasOf(model);
  const here = { place, selected, scroll, back };
  const leave = () => inView({ ...model, ...START, ...back, details: void 0, find: void 0 });
  if (MOVES.includes(key)) {
    if (place === "details") return { model: { ...model, scroll: scrolled(model, key, areas) } };
    const spots = spotsOf(model, areas), at = spots.find((s) => s.id === selected);
    const to = at && moved(spots, at, key, areas.height);
    return { model: to ? inView({ ...model, selected: to.id }) : model };
  }
  if (key === "escape") return { model: place === "cards" ? model : leave() };
  if (key === "o") return areas.offer.length ? { model, action: { do: "close-offer" } } : { model };
  if (key === "u" || key === "d") {
    const run2 = rateable(model, areas), chosen = key === "u" ? "up" : "down";
    if (!run2) return { model };
    const rating = run2.rating === chosen ? null : chosen;
    return { model: { ...model, saving: new Map(model.saving).set(run2.runId, rating) }, action: { do: "rate", runId: run2.runId, rating } };
  }
  if (place === "cards") {
    if (key === "f" && board) return { model: update({ ...model, place: "feedback", selected: void 0, scroll: 0, back: here }, {}) };
    const what = key === "enter" ? selectedThing(model, areas)?.what : void 0;
    if (what?.kind === "card" || what?.kind === "row") return open4(model, what.card.id, []);
    if (what?.kind === "fold") {
      const { openProjects } = model;
      return { model: inView({ ...model, openProjects: openProjects.includes(what.path) ? openProjects.filter((p) => p !== what.path) : [...openProjects, what.path] }) };
    }
  }
  if (place === "feedback") {
    const item = selectedItem(model);
    if (key === "f") return { model: leave() };
    if (key === "enter" && item?.evidence[0]) return open4(model, item.evidence[0].runId, item.evidence[0].callIds);
    if (key === "x" && item) return { model: { ...model, dismissed: item.id, message: `${item.fromAgent ? `Dismissed. ${AGENT_WROTE}` : "Dismissed:"} ${item.what}` }, action: { do: "dismiss", itemId: item.id, dismissed: true } };
    if (key === "z" && model.dismissed !== void 0) return { model: { ...model, dismissed: void 0 }, action: { do: "dismiss", itemId: model.dismissed, dismissed: false } };
  }
  return { model };
}
function click(before, target) {
  if (target.kind === "hint") {
    const isSame4 = target.place === before.place && target.selected === before.selected;
    return isSame4 || target.key === "q" ? press(before, target.key) : { model: before };
  }
  if (isTooSmall(before)) return { model: before };
  let model = { ...before, message: void 0 };
  while (model.place !== target.place && model.back) model = press(model, "escape").model;
  if (model.place !== target.place) model = press(model, "f").model;
  const isThere = spotsOf(model, areasOf(model)).some((s) => s.id === target.id);
  if (isThere) model = inView({ ...model, selected: target.id });
  if (target.opens) return open4(model, target.opens.runId, target.opens.callIds);
  return isThere ? press(model, "enter") : { model: before };
}
var selectedItem = ({ place, board, selected }) => place === "feedback" ? board?.feedback.find((i) => i.id === selected) : void 0;

// packages/terminal/src/draw.ts
var GAP3 = 2;
function headerOf({ board, settings }, width) {
  const { running, hidden } = runningText(board, settings);
  const start = [[running, BOLD], [hidden, DIM]], parts = [running + hidden];
  if (board) parts.push(`Today at least ${formatTokens(board.today.tokens)} tokens`);
  for (; parts.length > 1; parts.pop()) for (const gap of [3, 2, 1]) if (parts.join(" ".repeat(gap)).length <= width) return [...start, ...parts.slice(1).map((p) => [" ".repeat(gap) + p])];
  return start;
}
function hintsOf(model, areas, withClick) {
  const { place, board, dismissed, openProjects } = model;
  const hints = [], add = (text, key) => {
    hints.push([[text, key]]);
  };
  if (place === "details") {
    if (linesOfDetails(model).lines.length > areas.height) {
      add("Arrows scroll");
      hints.push([["PgUp", "pageup"], [" "], ["PgDn", "pagedown"], [" page"]]);
    }
  } else if (spotsOf(model, areas).length > 1) add("Arrows move");
  const what = selectedThing(model, areas)?.what;
  if (what) add(`Enter ${what.kind !== "fold" ? "details" : openProjects.includes(what.path) ? "close" : "open"}${withClick ? ", or click" : ""}`, "enter");
  if (place === "cards" && board) add(board.feedback.length ? `f feedback (${board.feedback.length})` : "f feedback", "f");
  if (place === "feedback") {
    const item = selectedItem(model);
    if (item?.evidence.length) add("Enter evidence", "enter");
    if (item) add("x dismiss", "x");
    if (dismissed !== void 0) add("z undo", "z");
  }
  const run2 = rateable(model, areas);
  if (run2) {
    add(run2.rating === "up" ? "u take back" : "u good", "u");
    add(run2.rating === "down" ? "d take back" : "d poor", "d");
  }
  if (place !== "cards") add("Esc back", "escape");
  add("q quit", "q");
  return hints;
}
function placesOf(hints, width, most) {
  const ends = new Array(most).fill(0);
  return hints.flatMap((hint) => {
    const long = hint.map(([text]) => text).join("").length;
    const line2 = ends.findIndex((end) => !end || end + GAP3 + long <= width);
    if (line2 < 0) return [];
    const x = ends[line2] ? ends[line2] + GAP3 : 0;
    ends[line2] = x + long;
    return [{ hint, x, line: line2 }];
  });
}
function drawHints(g, y, model, areas, mouse) {
  const { place, selected } = model;
  const placed = (withClick) => {
    const hints = hintsOf(model, areas, withClick), places = placesOf(hints, g.width, areas.keyLines);
    return { places, areAll: places.length === hints.length };
  };
  const longer = mouse ? placed(true) : void 0;
  for (const { hint, x, line: line2 } of (longer?.areAll ? longer : placed(false)).places) {
    let at = x;
    for (const [text, key] of hint) {
      const width = g.text(at, y + line2, text, DIM);
      if (key) g.mark(at, y + line2, width, 1, { kind: "hint", key, place, selected });
      at += width;
    }
  }
}
function drawCards(g, model, areas, now, beat, still) {
  const there = model.place === "cards" ? model : { ...model, ...model.back ?? { place: "cards", selected: void 0, scroll: 0 } };
  const things = thingsOf(there, areas);
  const scroll = scrollTo(there.scroll, contentOf(there, areas), there.selected, areas.height);
  const projects = projectsOf(model.board, model.settings);
  const looks = looksFor([...projects.flatMap((p) => p.running), ...projects.flatMap((p) => p.finished)].map((c) => c.agentType), model.settings.mascots);
  const inRows = things.flatMap(({ what }) => what.kind === "row" ? [what.card] : []);
  const longest = Math.max(0, ...inRows.map((c) => columnsOf(c.agentType)));
  const rowWidth = areas.width - (areas.width >= ROOM_FOR_RATED && inRows.some((c) => c.over && !isLeaving(model, c) || ratingOf(model, c)) ? RATED : 0);
  for (const { id, x, y: from, width, height, what } of things) {
    const y = TOP + from - scroll;
    if (y + height <= TOP || y >= TOP + areas.height) continue;
    const selected = model.place === "cards" && id !== void 0 && id === model.selected;
    if (id !== void 0) g.mark(x, y, width, height, { kind: "thing", place: "cards", id, opens: "card" in what ? { runId: what.card.id, callIds: [] } : void 0 });
    switch (what.kind) {
      case "card":
        drawCard(g, x, y, { card: what.card, look: looks.get(what.card.agentType), now, beat, selected, still });
        break;
      case "row": {
        drawRow(g, x, y, rowWidth, { card: what.card, now, selected, longest });
        const rating = ratingOf(model, what.card);
        if (rating && rowWidth < areas.width) g.text(rowWidth + GAP3, y, rating === "up" ? "Good" : "Poor");
        break;
      }
      case "fold":
        if (selected) g.text(0, y, ">", { fg: BLUE2, bold: true });
        g.text(GAP3, y, what.text, selected ? BOLD : DIM, areas.width - GAP3);
        break;
      case "heading":
        g.text(0, y, what.text, BOLD, areas.width);
        break;
      case "note":
        g.text(0, y, what.text, DIM, areas.width);
        break;
      case "centred":
        g.text(Math.floor((areas.width - columnsOf(what.text)) / 2), y, what.text, {}, areas.width);
        break;
      case "mascot":
        drawMascot(g, x, y, lookOf("general-purpose"), "quiet", 0);
    }
  }
}
function drawFeedback(g, model, areas) {
  const { x, width } = areas.pane ?? { x: 0, width: areas.width };
  const selected = model.place === "feedback" ? model.selected : void 0;
  const items = model.board?.feedback ?? [];
  const { lines, at } = feedbackLines(items, width, selected);
  const scroll = selected === void 0 ? 0 : scrollTo(model.scroll, { at, total: lines.length }, selected, areas.height);
  drawLines(g, TOP, lines.slice(scroll, scroll + areas.height), x);
  for (const { id, x: left, y, width: columns, end } of at) g.mark(x + left, TOP + y - scroll, columns, end - 1 - y, { kind: "thing", place: "feedback", id, opens: items.find((i) => i.id === id)?.evidence[0] });
}
function drawDetails(g, model, areas, now, beat, still) {
  const { details: run2, settings, message } = model;
  if (!run2) {
    g.text(0, TOP, run2 === null ? "This run can no longer be found." : message ? "" : "Reading the log");
    return;
  }
  const { lines } = linesOfDetails(model, now);
  const scroll = within(model.scroll, lines.length, areas.height);
  const chosen = Object.hasOwn(settings.mascots, run2.agentType) ? settings.mascots[run2.agentType] : void 0;
  const pose = poseOf(run2.status);
  drawMascot(g, 0, TOP - scroll, lookOf(run2.agentType, chosen), pose, !still && pose === "working" && beat % 2 ? 1 : 0);
  drawLines(g, TOP, lines.slice(scroll, scroll + areas.height));
}
function draw(model, now, beat, still, mouse = false) {
  const { size: { width, height }, place, message } = model;
  const g = new Grid(width, height);
  if (isTooSmall(model)) {
    g.text(0, 0, "Make this window larger.");
    return g;
  }
  const areas = areasOf(model);
  if (place === "details") drawDetails(g, model, areas, now, beat, still);
  else {
    if (place === "cards" || areas.pane) drawCards(g, model, areas, now, beat, still);
    if (areas.pane) for (let y = TOP; y < TOP + areas.height; y++) g.text(areas.pane.x - GAP3, y, "\u2502", { fg: LINE });
    if (place === "feedback" || areas.pane) drawFeedback(g, model, areas);
  }
  const bottom = TOP + areas.height;
  for (let y = 0; y < height; y++) if (y < TOP || y >= bottom) {
    g.text(0, y, " ".repeat(width));
    g.mark(0, y, width, 1);
  }
  let x = 0;
  for (const [text, style] of headerOf(model, width)) x += g.text(x, 0, text, style);
  if (message) g.text(0, 1, message, BOLD, areas.width);
  if (areas.pane && place !== "details") g.text(areas.pane.x, 1, "Feedback", BOLD);
  areas.offer.forEach((line2, i) => {
    const end = g.text(0, bottom + i, line2);
    if (line2.endsWith(CLOSE_OFFER)) g.mark(end - CLOSE_OFFER.length, bottom + i, CLOSE_OFFER.length, 1, { kind: "hint", key: "o", place, selected: model.selected });
  });
  drawHints(g, bottom + areas.offer.length, model, areas, mouse);
  return g;
}

// packages/terminal/src/mouse.ts
var MOUSE_ON = "\x1B[?1000h\x1B[?1006h";
var MOUSE_OFF = "\x1B[?1006l\x1B[?1000l";
var START2 = "\x1B[<";
var OLD_START = "\x1B[M";
var LONGEST = 30;
var MEANING = { "0M": "click", "0m": "release", "64M": "up", "65M": "down" };
function meaningOf(report) {
  const [, button, x, y, end] = /^(\d+);(\d+);(\d+)([Mm])$/.exec(report) ?? [];
  const does = button === void 0 ? void 0 : MEANING[`${button}${end}`];
  return does && { does, x: Number(x) - 1, y: Number(y) - 1 };
}
function reportReader() {
  let report;
  let oldSigns = 0;
  return (sequence) => {
    if (sequence === START2) {
      report = "";
      oldSigns = 0;
      return "part";
    }
    if (sequence === OLD_START) {
      report = void 0;
      oldSigns = 3;
      return "part";
    }
    if (oldSigns > 0) {
      oldSigns = sequence.length === 1 && sequence >= " " ? oldSigns - 1 : -1;
      if (oldSigns >= 0) return "part";
    }
    if (report === void 0) return void 0;
    const before = report;
    report = void 0;
    if (/^[Mm]$/.test(sequence)) return meaningOf(before + sequence) ?? "part";
    if (!/^[\d;]$/.test(sequence) || before.length >= LONGEST) return void 0;
    report = before + sequence;
    return "part";
  };
}

// packages/terminal/src/screen.ts
function redraw(lines) {
  const last2 = lines.length - 1;
  return `\x1B[H${lines.map((line2, i) => `${i < last2 ? "\x1B[K" : "\x1B[J"}${line2}`).join("\r\n") || "\x1B[J"}`;
}
function changes(before, lines) {
  return lines.map((line2, i) => line2 === before[i] ? "" : `\x1B[${i + 1};1H\x1B[K${line2}`).join("");
}

// packages/terminal/src/app.ts
var EVERY = 1e3;
var ESCAPE_AFTER = 50;
var DOUBLE_CLICK = 400;
var OLD_REPORT = 100;
var RELEASE = 250;
var NOT_SAVED = "Could not save that change.";
var NOT_READ = "Could not read this run.";
var KEYS = {
  up: "up",
  down: "down",
  left: "left",
  right: "right",
  home: "home",
  end: "end",
  pageup: "pageup",
  pagedown: "pagedown",
  return: "enter",
  enter: "enter",
  escape: "escape",
  f: "f",
  u: "u",
  d: "d",
  x: "x",
  z: "z",
  o: "o",
  q: "q"
};
var PASTE_ON = "\x1B[?2004h";
var PASTE_OFF = "\x1B[?2004l";
var sizeOf = ({ columns, rows }) => ({ width: columns || 80, height: rows || 24 });
async function runTerminal({ stdin, stdout, dashboard, still, mouse, command }) {
  let model = startModel(sizeOf(stdout), command);
  let beat = 0;
  let shown;
  let reading;
  const ratings = /* @__PURE__ */ new Map();
  let paste;
  let readReport = reportReader();
  let oldReportAt;
  let clicked;
  let timer, waiting, retry;
  let over = false;
  let free = false;
  let resolve3, reject;
  const ended = new Promise((yes, no) => {
    resolve3 = yes;
    reject = no;
  });
  function leaveScreen() {
    if (over) return;
    over = true;
    clearInterval(timer);
    clearTimeout(retry);
    stdout.write(`${mouse ? MOUSE_OFF : ""}${PASTE_OFF}\x1B[?25h\x1B[?1049l`);
    stdout.off("resize", onResize).off("drain", show);
  }
  function restore() {
    leaveScreen();
    if (free) return;
    free = true;
    clearTimeout(waiting);
    try {
      stdin.setRawMode(false);
    } catch {
    }
    stdin.off("keypress", onKey).off("keypress", onRelease).off("end", quit).off("error", quit).pause();
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.off(signal, quit);
  }
  function quit() {
    restore();
    resolve3();
  }
  function fail(error) {
    restore();
    reject(error);
  }
  function quitByClick() {
    leaveScreen();
    waiting = setTimeout(quit, RELEASE);
    stdin.on("keypress", onRelease);
  }
  function onRelease(_text, { sequence = "" }) {
    const report = readReport(sequence);
    if (typeof report === "object" && report.does === "release") quit();
  }
  const guarded = (action) => (...args) => {
    if (over) return;
    try {
      action(...args);
    } catch (error) {
      fail(error);
    }
  };
  const show = guarded(() => {
    if (stdout.writableNeedDrain) return;
    const picture = draw(model, Date.now(), beat, still, mouse), lines = picture.lines(stdout.getColorDepth());
    const output = shown ? changes(shown.lines, lines) : redraw(lines);
    shown = { picture, lines };
    if (output) stdout.write(`\x1B[?2026h${output}\x1B[?2026l`);
  });
  function save(saving, { saved = (m) => m, failed = (m) => m } = {}) {
    saving.then(() => {
      model = saved(model);
      if (model.place === "details") read2(true);
    }, () => {
      model = { ...failed(model), message: NOT_SAVED };
    }).then(show);
  }
  function rate(runId, rating) {
    const own = /* @__PURE__ */ Symbol();
    ratings.set(runId, own);
    const settled = (m) => {
      if (ratings.get(runId) !== own) return m;
      ratings.delete(runId);
      const saving = new Map(m.saving);
      saving.delete(runId);
      return { ...m, saving };
    };
    save(dashboard.rate(runId, rating), { saved: (m) => settled(m.details?.id === runId ? { ...m, details: { ...m.details, rating: rating ?? void 0 } } : m), failed: settled });
  }
  function read2(again = false, isRetry = false) {
    if (reading && !again) return;
    const { place, selected: runId, find } = model;
    if (place !== "details" || runId === void 0) return;
    clearTimeout(retry);
    const own = reading = /* @__PURE__ */ Symbol();
    const done = (change, isMissed = false) => guarded(() => {
      if (reading !== own) return;
      reading = void 0;
      if (isMissed && !isRetry) retry = setTimeout(guarded(() => read2(true, true)), EVERY);
      if (model.place === "details") {
        model = change();
        show();
      }
    });
    dashboard.getDetails(runId, find ?? []).then((details) => done(() => withDetails(model.message === NOT_READ ? { ...model, message: void 0 } : model, details))(), done(() => model.details ? model : { ...model, message: NOT_READ }, true));
  }
  function act(action, before) {
    switch (action.do) {
      case "quit":
        quit();
        break;
      case "details":
        read2(true);
        break;
      case "rate":
        rate(action.runId, action.rating);
        break;
      case "dismiss":
        save(dashboard.dismiss(action.itemId, action.dismissed), { failed: (m) => ({ ...m, dismissed: before.dismissed }) });
        break;
      case "close-offer":
        save(dashboard.changeSettings({ addonOfferClosed: true }));
    }
  }
  function take({ model: next, action }) {
    const before = model;
    model = next;
    if (action) act(action, before);
    show();
  }
  function onMouse({ does, x, y }) {
    if (does === "release") return;
    if (does !== "click") {
      clicked = void 0;
      take(press(model, does));
      return;
    }
    const target = shown?.picture.targetAt(x, y), at = performance.now();
    const isPage = target?.kind === "hint" && (target.key === "pageup" || target.key === "pagedown");
    const isSecond = clicked && at - clicked.at < DOUBLE_CLICK && y === clicked.y && Math.abs(x - clicked.x) <= 1;
    if (isSecond && !(isPage && clicked?.isPage)) return;
    clicked = target && { at, x, y, isPage };
    if (!target) return;
    const result = click(model, target);
    if (result.action?.do === "quit") quitByClick();
    else take(result);
  }
  const onKey = guarded((_text, { name = "", sequence = "", ctrl, meta }) => {
    if (mouse && !paste) {
      const isBoth = sequence.startsWith("\x1B\x1B["), sign = isBoth ? sequence.slice(1) : sequence, now = performance.now();
      if (oldReportAt !== void 0 && now - oldReportAt > OLD_REPORT) {
        readReport = reportReader();
        oldReportAt = void 0;
      }
      if (sign === OLD_START) oldReportAt = now;
      const report = readReport(sign);
      if (report && isBoth) {
        clicked = void 0;
        take(press(model, "escape"));
      }
      if (typeof report === "object") onMouse(report);
      if (report) return;
    }
    clicked = void 0;
    const isInterrupt = ctrl && name === "c";
    if (name === "paste-start") {
      paste = { at: Date.now(), interrupted: false };
      return;
    }
    if (paste && name !== "paste-end") {
      if (!isInterrupt) paste.at = Date.now();
      else if (paste.interrupted) quit();
      else paste.interrupted = true;
      return;
    }
    paste = void 0;
    if (isInterrupt) {
      quit();
      return;
    }
    const key = Object.hasOwn(KEYS, name) ? KEYS[name] : void 0;
    if (!key || ctrl || meta && key !== "escape") return;
    take(press(model, key));
  });
  const onResize = guarded(() => {
    model = update(model, { size: sizeOf(stdout) });
    shown = void 0;
    show();
  });
  const isLive2 = (run2) => run2 === void 0 || run2 !== null && (!isOver(run2.status) || model.board?.projects.some((p) => p.running.some((c) => c.id === run2.id && !c.over)));
  const onSecond = guarded(() => {
    beat++;
    if (paste && Date.now() - paste.at >= EVERY) paste = void 0;
    if (isLive2(model.details)) read2();
    show();
  });
  stdout.on("error", quit);
  process.on("uncaughtException", fail);
  try {
    for (const signal of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(signal, quit);
    stdout.on("resize", onResize).on("drain", show);
    emitKeypressEvents(stdin, { escapeCodeTimeout: ESCAPE_AFTER });
    stdin.on("keypress", onKey).on("end", quit).on("error", quit);
    stdout.write(`\x1B[?1049h\x1B[?25l${PASTE_ON}${mouse ? MOUSE_ON : ""}`);
    stdin.setRawMode(true);
    stdin.resume();
    show();
    if (!over) {
      timer = setInterval(onSecond, EVERY);
      dashboard.onSettings(guarded((settings) => {
        model = update(model, { settings });
        show();
      }));
      dashboard.onBoard(guarded((board) => {
        const isNews = model.board !== void 0 && board.detailsAt !== model.board.detailsAt;
        model = update(model, { board });
        if (isNews) read2(true);
        show();
      }));
      dashboard.start().catch(fail);
    }
  } catch (error) {
    fail(error);
  }
  try {
    await ended;
    await dashboard.stop();
  } catch (error) {
    dashboard.stop().catch(() => {
    });
    throw error;
  } finally {
    process.off("uncaughtException", fail);
  }
}

// packages/terminal/src/cli.ts
var helpFor = (command) => `Shows what your Claude Code subagents are doing.

Usage: ${command} [options]
       ${command} addon           Say how to install the add-on that gives real percentages
       ${command} addon --remove  Say how to remove it
       ${command} notes           Say whether agents get a note when a call keeps failing
       ${command} notes on        Give them notes. This needs the add-on
       ${command} notes off       Give them none

  --still     Mascots don't move
  --no-mouse  Leave clicks and the wheel to the terminal, to mark text as usual
  --plain     Print the list once and end, also for screen readers
  --version   Show the version
  --help      Show this help

Keys
  Arrows              Move between agents, or scroll
  Page Up, Page Down  Move by a page
  Home, End           Go to the first or the last
  Enter               Open an agent, a list of finished runs, or evidence
  Esc                 Go back
  f                   Go to the feedback and back
  u, d                Rate a finished run as good or poor; the same key again takes it back
  x, z                Dismiss feedback, and undo it
  o                   Hide the offer to show percentages
  q, Ctrl+C           Quit

Mouse, on Mac and Linux
  Click               Open an agent, a list or evidence, or use a key named in the last line
  Wheel               Move up and down
  To mark text, hold Fn in Apple's Terminal or Shift in many others.
  In VS Code on a Mac, start with --no-mouse for that.
`;
var OPTIONS = ["--still", "--no-mouse", "--plain", "--version", "--help"];
var write = (stream, text) => new Promise((done) => {
  stream.write(text, () => done());
});
async function printList(stdout) {
  const engine = createEngine();
  await engine.start();
  const { hideBuiltIn } = await new SettingsStore(defaultDataDir()).load();
  const state = engine.getState();
  const projects = state.projects.map((p) => ({ ...p, sessions: p.sessions.map((s) => ({ ...s, runs: s.runs.filter((r) => !hideBuiltIn || !r.meta.isBuiltIn) })) }));
  const none = state.projects.some((p) => p.sessions.some((s) => s.runs.length)) ? "Only hidden built-in agents in the last 24 hours." : void 0;
  await write(stdout, `${renderList({ ...state, projects }, Date.now(), void 0, none).join("\n")}
`);
  await engine.stop();
}
var RUN_ONCE = [
  [/[\\/]dlx(-\d+|([\\/][^\\/]+){1,2})[\\/]node_modules[\\/]\.pnpm[\\/]/, "pnpm dlx"],
  [/[\\/]dlx-\d+[\\/]/, "yarn dlx"],
  [/[\\/]bunx-\d+-[^\\/]+[\\/]/, "bunx"]
];
function commandFor(env, place) {
  const runner = RUN_ONCE.find(([folder]) => folder.test(place))?.[1] ?? (env.npm_lifecycle_event === "npx" && new RegExp(`^"?${APP_ID}"?( |$)`).test(env.npm_lifecycle_script ?? "") ? "npx" : void 0);
  return runner ? `${runner} ${APP_ID}` : APP_ID;
}
async function printAddon(removes, source, { stdout, stderr, env, platform }) {
  const dataDir = defaultDataDir(), claudeDir = defaultClaudeDir(), { removeCommand: removeCommand2, typeIn } = addonCommands(dataDir, platform);
  const scopes = await addonScopes(pluginsDirOf(claudeDir)) ?? [], inProjects = scopes.filter((s) => s === "project" || s === "local"), isManaged = scopes.includes("managed");
  const fromProjects = inProjects.length ? `To remove the add-on from one project, type this in ${typeIn}, in the folder of that project:

${inProjects.map(removeFromProject).join("\n")}

` : "";
  if (removes) {
    if (isManaged && scopes.length === 1) {
      await write(stdout, "Your organisation installed the add-on, so only your organisation can remove it.\n");
      return 0;
    }
    const which = inProjects.length ? "the add-on that is installed for all projects, and where it came from" : "the add-on";
    await write(stdout, `${fromProjects}To remove ${which}, type this in ${typeIn}:

${removeCommand2}

${isManaged ? "Your organisation installed the add-on too, and only your organisation can remove that one.\n\n" : ""}Claude Code sessions that are already open keep it until they restart.
`);
    return 0;
  }
  const toRemove = `To see how to remove it: ${commandFor(env, source)} addon --remove
`;
  if (scopes.length > inProjects.length) {
    const { problem: problem2 } = await offerAddon({ source, dataDir, platform });
    const enable = await isSwitchedOff(claudeDir) ? `To switch it on, type this in ${typeIn}:

${ENABLE_COMMAND}

` : "";
    await write(stdout, `The add-on is installed already${enable && ", but switched off"}.

${enable}To get its newest version, type this in ${typeIn}:

${UPDATE_COMMAND}

${toRemove}`);
    if (problem2 !== void 0) await write(stderr, `${problem2}
`);
    return problem2 === void 0 ? 0 : 1;
  }
  const { command, problem } = await offerAddon({ source, dataDir, platform });
  if (problem !== void 0) {
    await write(stderr, `${problem}
`);
    return 1;
  }
  await write(stdout, `${inProjects.length ? "The add-on is installed for some projects only.\n\n" : ""}A small add-on for Claude Code asks every subagent to write down its steps, so the dashboard can show a percentage.
It also gives an agent a short note when a call keeps failing. To switch that off: ${commandFor(env, source)} notes off
It costs tokens in every project: about 250 more each time a subagent calls Claude, which is about
once per tool call. Most are read from the cache. The steps that it writes come on top. With 50
calls that makes about 12,500 to 17,500 tokens. This is calculated, not measured.
To add it${inProjects.length ? " for all projects" : ""}, type this in ${typeIn}:

${command}

${fromProjects}${toRemove}`);
  return 0;
}
async function printNotes(change, { stdout, stderr }) {
  const store = new SettingsStore(defaultDataDir());
  try {
    const { agentNotes } = await (change === void 0 ? store.load() : store.change({ agentNotes: change === "on" }));
    await write(stdout, `Notes for agents are ${agentNotes ? "on" : "off"}.
`);
    return 0;
  } catch {
    await write(stderr, "The setting could not be saved. Its file is in use, or can't be written.\n");
    return 1;
  }
}
async function run(args, outside, addon2) {
  const { stdin, stdout, stderr, env, platform } = outside;
  for (const stream of [stdout, stderr]) stream.on("error", () => {
  });
  const [first, option, ...more] = args, refused = whyRefused(defaultDataDir()), command = commandFor(env, addon2), help = helpFor(command);
  if (first === "addon" && !more.length) {
    if (option === void 0 && refused !== void 0) {
      await write(stderr, `${refused}
`);
      return 1;
    }
    if (option === void 0 || option === "--remove") return printAddon(option === "--remove", addon2, outside);
    if (option === "--help") {
      await write(stdout, help);
      return 0;
    }
  }
  if (first === "notes" && !more.length && (option === void 0 || option === "on" || option === "off")) {
    if (refused !== void 0) {
      await write(stderr, `${refused}
`);
      return 1;
    }
    return printNotes(option, outside);
  }
  if (args.some((a) => !OPTIONS.includes(a))) {
    const wrong = args.find((a) => ![...OPTIONS, "addon", "--remove", "notes", "on", "off"].includes(a)) ?? args.join(" ");
    await write(stderr, `Unknown option: ${wrong}

${help}`);
    return 1;
  }
  if (args.includes("--help")) {
    await write(stdout, help);
    return 0;
  }
  if (args.includes("--version")) {
    await write(stdout, `${version}
`);
    return 0;
  }
  if (refused !== void 0) {
    await write(stderr, `${refused}
`);
    return 1;
  }
  let crash;
  const crashed = new Promise((_, reject) => {
    crash = reject;
  });
  process.on("uncaughtException", crash);
  try {
    const plain2 = args.includes("--plain") || !stdout.isTTY || !stdin.isTTY || env.TERM === "dumb";
    const mouse = platform !== "win32" && !args.includes("--no-mouse");
    await Promise.race([crashed, plain2 ? printList(stdout) : runTerminal({ stdin, stdout, dashboard: new Dashboard(), still: args.includes("--still"), mouse, command })]);
    return 0;
  } catch {
    await write(stdout, "");
    await write(stderr, "Something went wrong, so the dashboard had to stop.\n");
    return 1;
  } finally {
    process.off("uncaughtException", crash);
  }
}

// packages/terminal/src/start.ts
var beside2 = join12(import.meta.dirname, "addon");
var addon = existsSync(beside2) ? beside2 : join12(import.meta.dirname, "..");
var code = await run(process.argv.slice(2), process, addon);
if (code) process.exit(code);
