/* THE LINK PLATFORM A SUITE RUNS UNDER
   Purpose: run-tests.js and engine.tests.js check links, and which links the
   statusline prints depends on the machine: "windows", "unix" (macOS / Linux
   with the click handler) or "other" (without it). This file lets one run on
   any machine cover all three, with paths that look like that platform's.

   Used as:
     LINK          the platform this process tests: $CLAUDECTL_PLATFORM when
                   set, else what the statusline picks here by itself (the
                   repo holds no installed-handler marker)
     localPath(p)  a fixture path, always written the Windows way, as this platform
                   spells it: C:\Users\you\x -> /home/you/x
     fullPayload() fixtures/full.json with every path in it converted so
     pathLink(p)   the link that opens it, or null: written out here and not
                   taken from the engine, so the engine is checked against it
     finish(file, failures)  the end of a suite. With $CLAUDECTL_PLATFORM unset,
                   runs the suite again for each platform not covered yet;
                   exits 1 if anything failed anywhere.
     RERUN         true in those repeats: checks that touch no link (git,
                   caches, text splitting) ran already and are left out */
"use strict";
const fs = require("fs");
const path = require("path");
const { spawnSync } = require("child_process");

const PLATFORMS = ["windows", "unix", "other"];
const FORCED = PLATFORMS.includes(process.env.CLAUDECTL_PLATFORM);
const LINK = FORCED ? process.env.CLAUDECTL_PLATFORM : process.platform === "win32" ? "windows" : "other";
const RERUN = FORCED && process.env.SUITE_RERUN === "1";

function localPath(windowsPath) {
  if (LINK === "windows") return windowsPath;
  return windowsPath.replace(/^C:\\Users\\/, "/home/").replace(/^[A-Z]:\\/, "/").replace(/\\/g, "/");
}

function convertPaths(value) {
  if (typeof value === "string") return /^[A-Z]:\\/.test(value) ? localPath(value) : value;
  if (Array.isArray(value)) return value.map(convertPaths);
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, convertPaths(inner)]));
  return value;
}
const fullPayload = () => convertPaths(JSON.parse(fs.readFileSync(path.join(__dirname, "full.json"), "utf8")));

/* only spaces need encoding in the fixtures' paths */
function pathLink(p, verb) {
  const encoded = p.replace(/\\/g, "/").replace(/ /g, "%20");
  if (LINK === "windows") return "claudectl://" + (verb || "open") + "/" + encoded;
  if (LINK === "unix") return "claudectl://" + (verb || "open") + encoded;
  return verb && verb !== "open" ? null : "file://" + encoded;
}

function finish(file, failures) {
  let failed = failures > 0;
  if (!FORCED)
    for (const platform of PLATFORMS.filter(name => name !== LINK)) {
      const run = spawnSync(process.execPath, [file], { stdio: "inherit", env: { ...process.env, CLAUDECTL_PLATFORM: platform, SUITE_RERUN: "1" } });
      if (run.status !== 0) failed = true;
    }
  process.exit(failed ? 1 : 0);
}

module.exports = { PLATFORMS, LINK, RERUN, localPath, fullPayload, pathLink, finish };
