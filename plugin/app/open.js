// packages/host/src/open-dashboard.ts
import { createHash } from "node:crypto";
import { chmod, lstat, mkdir as mkdir2, stat as stat2 } from "node:fs/promises";
import { homedir as homedir4 } from "node:os";
import { join as join3, resolve as resolve2 } from "node:path";

// packages/engine/src/addon-state.ts
import { homedir } from "node:os";
import { join } from "node:path";

// packages/engine/src/brand.ts
var APP_ID = "subherd";
var APP_NAME = "Subherd";
var HOME_VARIABLE = "SUBHERD_HOME";
var BACKGROUND_VARIABLE = "SUBHERD_BACKGROUND";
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

// packages/engine/src/status.ts
var MINUTE = 6e4;
var QUIET_AFTER = 2 * MINUTE;
var LONG_STEP_AFTER = 5 * MINUTE;
var ENDED_AFTER = 60 * MINUTE;
var ENDED_AFTER_IN_CALL = 180 * MINUTE;

// packages/engine/src/board.ts
var FINISHED_FOR = 12 * 36e5;

// packages/engine/src/agents.ts
var LARGEST2 = 256 * 1024;

// packages/engine/src/data-folder.ts
import { readlinkSync, realpathSync, statSync } from "node:fs";
import { homedir as homedir2 } from "node:os";
import { basename, dirname as dirname2, join as join2, resolve } from "node:path";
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
    if (target !== void 0 && links < MOST_LINKS) return placeOf(join2(target, ...missing), links + 1);
    if (dirname2(at) === at) return { real: at, missing };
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
  for (let at = inner.real; ; at = dirname2(at)) {
    if (isSame(at, outer.real)) return true;
    if (dirname2(at) === at) return false;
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

// packages/engine/src/thresholds.ts
var MINUTE2 = 6e4;
var DAY = 24 * 60 * MINUTE2;
var FAILED_TIMES = 3;
var STUCK_AFTER = 10 * MINUTE2;
var PERIOD = 30 * DAY;

// packages/engine/src/note-text.ts
var LESSON = " For the dashboard, write one plain line in a normal message before your final report: [[lesson]] and then, in one sentence, what would have prevented this, such as something missing in your instructions or in your task. Leave it out if nothing would have. It must not change how you do the task or what you report.";
var NOTE_START = `Note from ${APP_NAME}, the dashboard that the user has installed: `;
var FAILING_NOTE = `${NOTE_START}this call has now failed ${FAILED_TIMES} times in this run with the same input.${LESSON}`;
var ANNOUNCEMENT = `${APP_NAME}, the dashboard that the user has installed, adds a note to a call's result when the same call keeps failing. The note asks for one line that starts with [[lesson]].`;
var REMINDER = `In a recent run in this project, this agent made the same failing call ${FAILED_TIMES} times.`;
var STOP_START = `${APP_NAME} stopped this agent at the user's token limit: `;

// packages/engine/src/tail.ts
var CHUNK = 1024 * 1024;
var LONGEST_LINE = 50 * 1024 * 1024;

// packages/engine/src/engine.ts
var HOUR = 36e5;
var LIVE_FOR = 24 * HOUR;

// packages/host/src/open-terminal.ts
import { spawn } from "node:child_process";
import { homedir as homedir3 } from "node:os";

// packages/host/src/shell-words.ts
var forSh = (text) => `'${text.replaceAll("'", "'\\''")}'`;
var escapePercent = (text) => text.replaceAll("%", "%%");
function forPowerShell(text) {
  const parts = text.split(/([$`%\u2018-\u201B\u201C-\u201E])/).map((part, i) => i % 2 ? `[char]${part.charCodeAt(0)}` : part && `'${part.replaceAll("'", "''")}'`);
  return parts.filter(Boolean).join("+");
}
var WAIT = "if [ -t 0 ]; then echo 'Press Enter to close.'; read -r _; fi";
function ofWindows(program) {
  const root = process.env.SystemRoot ?? "";
  return [/^[a-z]:(?:\\[\w.-]+)+$/i.test(root) ? root : "C:\\Windows", "System32", program].join("\\");
}

// packages/host/src/open-terminal.ts
var STILL_RUNNING = 1e3;
function run(program, args, env) {
  return new Promise((resolve3) => {
    const child = spawn(program, args, { detached: true, stdio: "ignore", windowsVerbatimArguments: true, cwd: homedir3(), env: { ...process.env, ...env } });
    const timer = setTimeout(() => resolve3(true), STILL_RUNNING);
    const end = (worked) => {
      clearTimeout(timer);
      resolve3(worked);
    };
    child.on("error", () => end(false));
    child.on("exit", (code) => end(code === 0));
    child.unref();
  });
}
async function openTerminal(script, platform = process.platform, open = run) {
  if (platform === "darwin") return open("/usr/bin/open", [script]);
  if (platform === "win32") return open(ofWindows("cmd.exe"), ["/d", "/s", "/c", `set "OPENED_SCRIPT=%SCRIPT_TO_OPEN%" & start "" ${ofWindows("cmd.exe")} /d /s /k ""%OPENED_SCRIPT%""`], { SCRIPT_TO_OPEN: script, OPENED_SCRIPT: void 0 });
  for (const [program, before] of [["x-terminal-emulator", "-e"], ["gnome-terminal", "--"], ["konsole", "-e"], ["xterm", "-e"]]) {
    if (await open(program, [before, "sh", script])) return true;
  }
  return false;
}

// packages/host/src/open-dashboard.ts
function foldersOf(env, cwd, home) {
  const claudeDir = resolve2(cwd, env.CLAUDE_CONFIG_DIR || join3(home, ".claude"));
  return { CLAUDE_CONFIG_DIR: claudeDir, [HOME_VARIABLE]: resolve2(cwd, env[HOME_VARIABLE] || join3(home, `.${APP_ID}`)), CLAUDE_CODE_PLUGIN_CACHE_DIR: resolve2(cwd, pluginsDirOf(claudeDir, env, home)) };
}
function openScript({ platform, folders, node, main }) {
  const named = Object.entries(folders);
  if (platform === "win32") return [
    "@echo off",
    `${ofWindows("chcp.com")} 65001 >nul`,
    // The window would keep the project's folder from being moved or deleted.
    'cd /d "%USERPROFILE%"',
    // Whoever started this may have said that there is no real terminal. In the new window there is one.
    'set "TERM="',
    ...named.map(([name, path]) => `set "${name}=${escapePercent(path)}"`),
    // All on one line, because `cmd` reads its script again after each line, and it may be another one by then.
    `"${escapePercent(node)}" "${escapePercent(main)}" & exit /b`
  ].map((line) => `${line}\r
`).join("");
  return `${["#!/bin/sh", "cd", ...named.map(([name, path]) => `export ${name}=${forSh(path)}`), `${forSh(node)} ${forSh(main)} || { ${WAIT}; exit 1; }`].join("\n")}
`;
}
function typedCommand({ platform, folders, node, main }) {
  const named = Object.entries(folders);
  if (platform === "win32") return `${ofWindows("WindowsPowerShell\\v1.0\\powershell.exe")} -NoProfile -Command "${[...named.map(([name, path]) => `Set-Item -LiteralPath Env:${name} -Value (${forPowerShell(path)})`), `& (${forPowerShell(node)}) (${forPowerShell(main)})`].join("; ")}"`;
  return [...named.length ? ["env", ...named.map(([name, path]) => `${name}=${forSh(path)}`)] : [], forSh(node), forSh(main)].join(" ");
}
var cannotPass = (path, platform) => /[\p{Cc}\u2028\u2029]/u.test(path) || platform === "win32" && path.includes('"');
var hasNoScreen = (env, platform) => Boolean(env.SSH_CONNECTION || env.SSH_CLIENT || env.SSH_TTY || env[BACKGROUND_VARIABLE] || platform === "linux" && !env.DISPLAY && !env.WAYLAND_DISPLAY);
async function openDashboard({ env = process.env, platform = process.platform, cwd = process.cwd(), home = homedir4(), uid = process.getuid?.(), node = process.execPath, main = join3(import.meta.dirname, "main.js"), open = openTerminal } = {}) {
  const start = { platform, node, main, folders: foldersOf(env, cwd, home) };
  const wrong = Object.keys(start.folders).find((name) => cannotPass(start.folders[name], platform));
  if (wrong !== void 0 || cannotPass(node, platform) || cannotPass(main, platform)) return `${APP_NAME} can't open, because the path ${wrong !== void 0 ? `in ${wrong}` : "of its own files or of Node"} has a sign in it that no command can pass on safely.`;
  const refused = whyRefused(start.folders[HOME_VARIABLE], [start.folders.CLAUDE_CONFIG_DIR, start.folders.CLAUDE_CODE_PLUGIN_CACHE_DIR, ...claudeFolders({}, home)]);
  if (refused !== void 0) return refused;
  const opened = hasNoScreen(env, platform) ? false : await openWith(start, uid, open).catch(() => false);
  if (opened === true) return `${APP_NAME} opened in a new terminal window.`;
  return `${APP_NAME} can't open a window here, ${opened === false ? "" : `because ${opened}, `}so type this in ${platform === "win32" ? "PowerShell" : "a terminal"} on this computer:
${typedCommand(start)}`;
}
async function whyNotSafe(dataDir, folder, uid) {
  if (uid === void 0) return void 0;
  const places = [{ path: dataDir, ...await about(stat2(dataDir)) }, { path: folder, ...await about(lstat(folder)) }];
  for (const { path, isFolder, owner, mode } of places) {
    if (!isFolder) return `${path} is a link and not a folder`;
    if (owner !== uid) return `the folder ${path} belongs to another user`;
    if (mode & 18) return `others can write to the folder ${path}`;
  }
}
var about = async (looking) => {
  const s = await looking;
  return { isFolder: s.isDirectory(), owner: s.uid, mode: s.mode };
};
async function openWith(start, uid, open) {
  const text = openScript(start), ending = { win32: "cmd", darwin: "command" }[start.platform] ?? "sh";
  const dataDir = start.folders[HOME_VARIABLE], folder = join3(dataDir, "open");
  await mkdir2(folder, { recursive: true, mode: 448 });
  const unsafe = await whyNotSafe(dataDir, folder, uid);
  if (unsafe !== void 0) return unsafe;
  const script = join3(folder, `${APP_ID}-${createHash("sha256").update(text).digest("hex").slice(0, 12)}.${ending}`);
  await writePrivately(script, text);
  await chmod(script, 448);
  return open(script);
}
export {
  openDashboard,
  openScript,
  typedCommand
};
