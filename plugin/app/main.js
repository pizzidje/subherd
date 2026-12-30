#!/usr/bin/env node

// packages/engine/src/brand.ts
var APP_NAME = "Subherd";
var REPOSITORY = "https://github.com/pizzidje/subherd";
var RELEASES = `${REPOSITORY}/releases`;

// packages/terminal/src/node-version.ts
function tooOld(version) {
  const [major, minor] = version.split(".").map(Number);
  if (major > 22 || major === 22 && minor >= 12) return void 0;
  return `${APP_NAME} needs Node 22.12 or later. You have ${version}.`;
}

// packages/terminal/src/main.ts
var problem = tooOld(process.versions.node);
if (problem) {
  process.stderr.write(`${problem}
`);
  process.exitCode = 1;
} else void import("./start.js");
