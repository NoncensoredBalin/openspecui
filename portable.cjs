const { execFileSync } = require("node:child_process"),
  path = require("node:path"),
  fs = require("node:fs");
let { version, build } = require("./package.json");
let cwd = path.resolve(build.directories.output),
  name = "SpecManager-" + version + "-portable.zip";
let tar = path.join(process.env.SystemRoot, "System32", "tar.exe");
execFileSync(tar, ["-acf", name, "win-unpacked"], { cwd });
let entries = execFileSync(tar, ["-tf", name], {
  cwd,
  encoding: "utf8",
  maxBuffer: 24 * 1024 * 1024,
}).split(/\r?\n/);
for (let item of [
  "SpecManager.exe",
  "resources/app/recovery.js",
  "resources/app/codex.js",
  "resources/app/local.js",
  "resources/app/flow.js",
  "resources/app/checkpoint.js",
  "resources/app/release.js",
  "resources/app/node_modules/node/bin/node.exe",
  "resources/app/node_modules/@fission-ai/openspec/bin/openspec.js",
])
  if (!entries.includes("win-unpacked/" + item)) throw Error(item);
console.log(name, fs.statSync(path.join(cwd, name)).size, entries.length - 1);
