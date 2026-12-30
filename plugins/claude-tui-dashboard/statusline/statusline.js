#!/usr/bin/env node
// Claude Code status line — reads live session JSON from stdin and prints the
// bar an atom manifest describes (widget engine v2: an engine plus sensors).
// Docs: https://code.claude.com/docs/en/statusline
// Plain CommonJS, no deps. Must always print (and never throw), or the bar hides.
//
// How a tick works (spec: docs/superpowers/specs/2026-11-22-widget-engine-lean.md):
//   1. load the manifest: ~/.claude/dashboard.json if it is a valid
//      version-2 file, else dashboard.default.json beside this file
//   2. run each sensor a widget needs (SENSORS: plain readings, no colors;
//      sensorsOf(widget) names them)
//   3. layoutBar (the contract's one row walk) resolves every row item at
//      exactly its declared width; this file only paints its result with
//      colors and links (D20: the engine makes no layout decisions, so what
//      prints equals what the webapp previews, cell for cell)
//   4. print the rows that have items, joined by newlines
// The shipped default (dashboard.default.json) is a manifest like any other.
//
// claude-tui-dashboard:deployed-statusline
//   (the line above is a marker: activate finds it in ~/.claude/statusline.js
//   and so never backs the dashboard up as "your previous statusline";
//   claudectl-register.ps1 Test-DashboardStatusline)
//
// Model = a medal ladder (haiku 🥉 · sonnet 🥈 · opus 🥇 · fable 🏆) in the
// catalog's "medal" glyph set. Σ is the exact token count (raw digits, no
// abbreviation). Branches show as f/first-three-words.
//
// Tooltips: most widgets are OSC 8 links whose URI is designed prose —
// claudectl://tip/<plus-separated-words>. Hovering a link shows the raw URI,
// so the URI *is* the tooltip. Physics: VS Code collapses the hover to the
// word "Link" if the URI carries ANY whitespace, Windows Terminal shows only
// the first 1024 chars, and only bytes 32-126 survive — so tips join words
// with + (never spaces) and '%' travels as %25. The handler treats "tip" as a
// no-op; a "/do/<encoded action>" suffix (session chip → copy id) confirms
// then dispatches through the normal allowlist. A widget's tooltip and action
// fields compose that URI (August spec §5.6).
//
// T0 boundary (sacred): everything here is payload fields plus cheap local
// reads — state files under ~/.claude/dashboard-state/, the transcript tail,
// .git metadata, one cached `git status` (detached once it proves slow), and a
// detached `gh` refresh for CI.
// Every click is a handler verb (tip / open / vsexplorer / copy / spawn) or https.
// Render cost stays well under CC's 300ms debounce; every sensor swallows
// its own errors — telemetry must never cost the statusline.
//
// Links: a widget with a tooltip or action is an OSC 8 hyperlink
// (Ctrl/Alt+click); with dress "link" it also looks like one. A widget with
// nothing to show stays blank at its width: nothing reflows.
//
// Local paths: where a click handler is installed they use the custom
// claudectl:// scheme. VS Code's terminal hijacks file:// links into Quick
// Open, but it must hand an unknown scheme to the OS, where the registered
// handler shows folders and reveals files: claudectl-handler.ps1 on Windows
// (installed by claudectl-register.ps1), claudectl-handler.js on macOS and
// Linux (installed by claudectl-setup.js). On macOS/Linux without it, plain
// file:// links are printed and the OS file manager handles them
// (LINK_PLATFORM, "local-path links" below).
//
// Env switches: CLAUDE_TUI_DASHBOARD_NO_SPAWN=1 disables the detached CI and git
// refresh children; CLAUDE_TUI_DASHBOARD_NO_PET=1 hides the session buddy;
// CLAUDECTL_PLATFORM=windows|unix|other forces the link platform (tests).

const fs = require("fs");
const os = require("os");
const path = require("path");
const cp = require("child_process");

// Windows looks for a program in the current folder before PATH, and a tick's
// current folder can be a repo someone else made, with a git.exe in it. Two
// guards, since either can be missed: this variable switches that lookup off (for
// what we start too), but older Node versions ignore it, so git and gh are also
// started by the full path findProgram gives.
process.env.NoDefaultCurrentDirectoryInExePath = "1";

// findProgram("git") -> what to start, or null when it is not installed.
//   Windows: the first <name>.exe in an absolute folder on PATH
//   macOS / Linux: the bare name (the OS looks on PATH only)
function findProgram(name, system = process.platform, list = process.env.PATH || "") {
  if (system !== "win32") return name;
  for (const entry of list.split(";")) {
    const folder = entry.replace(/^"(.*)"$/, "$1");
    if (!path.isAbsolute(folder)) continue;                        // ".", "", "C:tools": relative to the current folder
    const file = path.join(folder, name + ".exe");
    try {
      if (fs.statSync(file).isFile()) return file;
    } catch {}
  }
  return null;
}

// Run as a program (Claude Code pipes session JSON in) vs. required by the
// engine tests, which only want the functions exported at the end of the file.
const RUN_AS_PROGRAM = require.main === module;
// `node statusline.js --layout`: the bar as one line of JSON for a mod, not as
// text for a terminal (the layout mode section, near the end of this file).
const LAYOUT_MODE = RUN_AS_PROGRAM && process.argv[2] === "--layout";

// --- shared contract (widget engine v2) -------------------------------------
//
// The rules the statusline and the webapp must agree on (cell width, exact-
// width fitting, row layout, templates, manifest validation) live in ONE file,
// statusline-contract.js, beside this one. The webapp loads the same file, so
// its preview cannot drift from what prints here. activate-dashboard deploys
// it to ~/.claude beside this file (and dashboard.default.json too).
// Loaded defensively: if the file is missing, CONTRACT stays null and the
// bar is one line naming the missing file and the fix (CONTRACT_MISSING;
// the widgets can't render without it, and the engine must never throw).
let CONTRACT = null;
const CONTRACT_MISSING = "⚠ statusline-contract.js missing beside statusline.js: run /claude-tui-dashboard:activate-dashboard";
try {
  CONTRACT = require(path.join(__dirname, "statusline-contract.js"));
} catch {}

// --- CI refresh mode ---------------------------------------------------------

// `node statusline.js --ci-refresh <cwd> <pr ref> <cacheFile> <lockFile>` is
// the stale-while-revalidate worker: the render path never waits on `gh` — it
// spawns this detached copy and returns stale data immediately (ccstatusline's
// caching playbook). Writes {at, state, checks|null}; null checks cache "gh
// unavailable or failed" so renders don't respawn a doomed child every tick.
// <pr ref> is the PR URL when Claude Code gave one (the session's PR can live
// in a different repo than cwd), else its number.
//   1. `gh pr view --json state` → OPEN / MERGED / CLOSED, or null on failure
//   2. `gh pr checks --json bucket` → the pass/fail/pending rollup
if (RUN_AS_PROGRAM && process.argv[2] === "--ci-refresh") {
  const [, , , ciCwd, prRef, cacheFile, lockFile] = process.argv;
  const ghJson = (args) => {                                     // run gh, parse its JSON, null on any failure
    const gh = findProgram("gh");
    if (!gh) return null;
    const r = cp.spawnSync(gh, args, {
      cwd: ciCwd || undefined,
      encoding: "utf8",
      timeout: 20000,
      windowsHide: true,
    });
    if (r.error || r.status !== 0 || !r.stdout) return null;
    try {
      return JSON.parse(r.stdout);
    } catch {
      return null;
    }
  };
  try {
    const state = ghJson(["pr", "view", String(prRef), "--json", "state"])?.state || null;
    let checks = null;
    const arr = ghJson(["pr", "checks", String(prRef), "--json", "bucket"]);
    if (Array.isArray(arr)) {
      const c = { pass: 0, fail: 0, pending: 0, total: 0 };
      for (const it of arr) {
        const b = String(it?.bucket || "").toLowerCase();
        if (b === "pass" || b === "skipping") c.pass++;
        else if (b === "fail" || b === "cancel") c.fail++;
        else c.pending++;
        c.total++;
      }
      checks = c;
    }
    try {
      fs.writeFileSync(cacheFile, JSON.stringify({ at: Date.now(), state, checks }));
    } catch {}
  } catch {
  } finally {
    try {
      fs.unlinkSync(lockFile);
    } catch {}
  }
  process.exit(0);
}

// --- git refresh mode ----------------------------------------------------------

// `node statusline.js --git-refresh <repo root> <gitdir> <cacheFile> <lockFile>`
// is the same kind of worker for a repository whose `git status` is too slow to
// wait for (gitCounts below decides). A failure keeps the counts already cached.
if (RUN_AS_PROGRAM && process.argv[2] === "--git-refresh") {
  const [, , , root, gitdir, cacheFile, lockFile] = process.argv;
  try {
    const stamps = gitStamps(gitdir);
    const run = runGitStatus(root, 60000);
    let known = null;
    try {
      known = JSON.parse(fs.readFileSync(cacheFile, "utf8")).data;
    } catch {}
    fs.writeFileSync(cacheFile, JSON.stringify({ at: Date.now(), ...stamps, data: run.data || known, took: run.took }));
  } catch {
  } finally {
    try {
      fs.unlinkSync(lockFile);
    } catch {}
  }
  process.exit(0);
}

// Render mode: read the session JSON from stdin, print the bar. Skipped when
// required by the tests (RUN_AS_PROGRAM false), so they don't wait on stdin.
// Layout mode reads the same stdin and prints layoutLine's JSON instead.
if (RUN_AS_PROGRAM) {
  let raw = "";
  process.stdin.setEncoding("utf8");
  process.stdin.on("data", (chunk) => (raw += chunk));
  process.stdin.on("end", () => {
    if (LAYOUT_MODE) {
      process.stdout.write(layoutLine(raw) + "\n", pruneState);
      return;
    }
    let line = CONTRACT ? "status" : CONTRACT_MISSING;   // unparseable stdin still names a missing contract
    try {
      line = render(JSON.parse(raw), raw);
    } catch {
      // Leave the fallback; never throw out of the status command.
    }
    process.stdout.write(line + "\n", pruneState);       // the bar is out before any housekeeping
  });
}

// --- glyph scales (swap any of these in one place) --------------------------

// The medal ladder (model tier), the effort circles and the context gauge
// blocks live as glyph sets in the contract's CATALOG; the sensors below only
// report the readings they key on.

// Session buddy, a growth ladder over cumulative session activity (#45596
// "Bring Back Buddy", the glyph state-machine version). These are the score
// ceilings of levels 1-5 over lines-touched + minutes-alive + ktokens-fed;
// the catalog's "stage" and "face" glyph sets turn the level into 🥚 🐣 🐥 🦕 🐉
// and the mood into an ASCII kaomoji for the tooltip (the URI channel only carries bytes
// 32-126 — the emoji holds the emotion, the tooltip holds the vitals).
const PET_STAGE_CEILINGS = [5, 25, 75, 200, Infinity];

// --- identity sensor (August §7) -----------------------------------------------
//
// Which model family is running: the first of fable/opus/sonnet/haiku found
// in the id or display name (checked most capable first, so "opus" inside a
// longer name can't be shadowed by a lesser one), else "unknown".
function modelTier(model) {
  const s = `${model?.id || ""} ${model?.display_name || ""}`.toLowerCase();
  return ["fable", "opus", "sonnet", "haiku"].find((key) => s.includes(key)) || "unknown";
}

// Readings: model.tier, model.name, effort.level (one of EFFORT_LEVELS, else
// "default"), version. Never absent: there is always a model to name.
const EFFORT_LEVELS = ["low", "medium", "high", "xhigh", "max"];   // xhigh = ultracode

function identitySensor(d) {
  return {
    model: { tier: modelTier(d?.model), name: d?.model?.display_name || d?.model?.id || "unknown" },
    effort: { level: EFFORT_LEVELS.includes(d?.effort?.level) ? d.effort.level : "default" },
    version: d?.version || null,
  };
}

// --- SGR color helpers -------------------------------------------------------

// The named colors an atom's `color` may be (sgrPair, in the paint section
// near the end of this file; "dim" and "256:N" are handled there). Threshold
// coloring lives in the contract's catalog color sets, so color is never
// decorative: every hue is a reading.
const C = { red: "31", green: "32", yellow: "33", magenta: "35", cyan: "36" };

// --- clickable links (OSC 8) ------------------------------------------------

// Ctrl/Cmd/Alt+click opens the URL in a hyperlink-aware terminal (Windows
// Terminal, VS Code, iTerm2, WezTerm). ST ("\x1b\\") terminators parse more
// reliably through ConPTY than BEL.
const ST = "\x1b\\";

// Bare envelope: the text keeps whatever styling it already carries, so a
// tooltip-only (plain dress) widget never repaints as "clickable".
function linkWrap(url, text) {
  return `\x1b]8;;${url}${ST}${text}\x1b]8;;${ST}`;
}

// --- state files (~/.claude/dashboard-state/) --------------------------------

// The statusline's only scratch surface: tiny JSON files for burn history,
// git/CI/account caches and the staleness meta. Reads return null on any
// problem, writes are fire-and-forget — a broken state dir degrades features,
// never the bar.
const stateDir = () => path.join(os.homedir(), ".claude", "dashboard-state");
const safeFile = (s) => String(s).replace(/[^\w.-]/g, "_");

function readState(name) {
  try {
    return JSON.parse(fs.readFileSync(path.join(stateDir(), name), "utf8"));
  } catch {
    return null;
  }
}

function writeState(name, obj) {
  try {
    fs.mkdirSync(stateDir(), { recursive: true });
    fs.writeFileSync(path.join(stateDir(), name), JSON.stringify(obj));
  } catch {}
}

// Per-session, per-repo and per-PR files outlive what they describe, so once a
// day (the age of prune.json says when) the ones untouched for 7 days go.
//   1. prune.json is younger than a day -> done: one stat on every other tick
//   2. stamp it first, so a sweep that gets killed is not retried every tick
//   3. delete only regular files named the way this program names them:
//        <session uuid>.json   meta-<session>.json
//        git-<hash>.json       ci-<number>-<hash>.json   and their .lock files
//      anything else in the folder is not ours to delete.
const PRUNE_EVERY = 86400000;
const PRUNE_AGE = 7 * 86400000;
const PRUNABLE = /^(?:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}|meta-[\w.-]+|git-[0-9a-z]{7}|ci-\d+-[0-9a-z]{7})\.json(?:\.lock)?$/i;

function pruneState() {
  try {
    const dir = stateDir();
    const now = Date.now();
    try {
      if (Math.abs(now - fs.statSync(path.join(dir, "prune.json")).mtimeMs) < PRUNE_EVERY) return;
    } catch {}                                                       // never swept
    if (!fs.existsSync(dir)) return;                                 // no state, nothing to sweep
    writeState("prune.json", { at: now });
    for (const name of fs.readdirSync(dir)) {
      if (!PRUNABLE.test(name)) continue;
      try {
        const file = path.join(dir, name);
        const st = fs.lstatSync(file);
        if (st.isFile() && now - st.mtimeMs > PRUNE_AGE) fs.unlinkSync(file);
      } catch {}                                                     // another tick got there first
    }
  } catch {}
}

// Start a detached copy of this script that rewrites one state file, unless one
// is already at it. The lock file prevents a spawn stampede; a crashed child's
// lock is stolen after 3 minutes. The child gets `args`, then the cache file and
// the lock file, and removes the lock when done.
function spawnRefresh(key, args) {
  const lock = path.join(stateDir(), key + ".lock");
  let locked = false;
  try {
    fs.mkdirSync(stateDir(), { recursive: true });
    fs.writeFileSync(lock, "", { flag: "wx" });
    locked = true;
  } catch {
    try {
      if (Date.now() - fs.statSync(lock).mtimeMs > 180000) {
        fs.writeFileSync(lock, "");
        locked = true;
      }
    } catch {}
  }
  if (!locked) return;
  try {
    cp.spawn(
      process.execPath,
      [__filename, ...args, path.join(stateDir(), key), lock],
      { detached: true, stdio: "ignore", windowsHide: true },
    ).unref();
  } catch {
    try {
      fs.unlinkSync(lock);
    } catch {}
  }
}

// djb2-xor over a string → 7 base36 chars. Cache keys only, not cryptography.
function hash8(s) {
  let h = 5381;
  for (let i = 0; i < s.length; i++) h = ((h * 33) ^ s.charCodeAt(i)) >>> 0;
  return h.toString(36).padStart(7, "0").slice(0, 7);
}

// --- rate-limit windows -----------------------------------------------------

const pad2 = (n) => String(n).padStart(2, "0");
const hm = (dt) => `${dt.getHours()}:${pad2(dt.getMinutes())}`;          // 15:20
const mdhm = (dt) => `${dt.getMonth() + 1}/${dt.getDate()} ${hm(dt)}`;   // 7/11 4:37

// --- windows sensor (rate-limit windows) ----------------------------------------
//
// With args.key ("five_hour", "seven_day", or any future key), one window:
//   key, short (5h · 7d · the key itself), used (the exact consumed %),
//   remaining (100 − rounded used, floored at 0), resetStamp (15:20 for the
//   5-hour window, 7/11 4:37 otherwise; null without a reset time), count.
//   Absent when that window is missing or has no used_percentage.
// Without a key, the aggregate: { count } = how many windows report a usage
// figure. Never absent, so a manifest can show "usage n/a" when count is 0.
const WINDOW_SHORT = { five_hour: "5h", seven_day: "7d" };

function windowsSensor(d, args) {
  const rl = d?.rate_limits && typeof d.rate_limits === "object" ? d.rate_limits : {};
  const count = Object.keys(rl).filter((key) => rl[key] && rl[key].used_percentage != null).length;
  if (!args.key) return { count };
  const win = rl[args.key];
  if (!win || win.used_percentage == null) return null;
  const fmt = args.key === "five_hour" ? hm : mdhm;
  return {
    count,
    key: args.key,
    short: WINDOW_SHORT[args.key] || args.key,
    used: win.used_percentage,
    remaining: Math.max(0, 100 - Math.round(win.used_percentage)),
    resetStamp: win.resets_at != null ? fmt(new Date(win.resets_at * 1000)) : null,
  };
}

// --- tokens sensor (session token total) ----------------------------------------
//
// total = all input + output tokens this session (shown as exact digits).
// in / out / cacheRead / cacheWrite = the current turn by stream (zeros
// print: they are real counts). cacheHit = cache reads over all inflow, as
// "95.6%", or null when there were no cache reads; cache_creation is where
// cost inflation hides (#46917). Absent when the total is not positive.
function tokensSensor(d) {
  const cw = d?.context_window;
  const total = (cw?.total_input_tokens || 0) + (cw?.total_output_tokens || 0);
  if (total <= 0) return null;
  const u = cw?.current_usage || {};
  const inflow = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
  const hit = inflow > 0 && (u.cache_read_input_tokens || 0) > 0;
  return {
    total,
    in: u.input_tokens || 0,
    out: u.output_tokens || 0,
    cacheRead: u.cache_read_input_tokens || 0,
    cacheWrite: u.cache_creation_input_tokens || 0,
    cacheHit: hit ? `${((u.cache_read_input_tokens / inflow) * 100).toFixed(1)}%` : null,
  };
}

// --- context sensor (context gauge + 1M-context trap) ---------------------------
//
// used = the payload's own % (matches CC's /context); percent = it rounded
// (the whole number a value atom prints). usable = used tokens over (window − 33k autocompact reserve),
// one decimal, so a color ramp can go yellow/red before autocompact looms;
// usablePct = the same as text ("50.7%"). size/usedTok/usableSize/remaining
// feed the hover. trap = a [1m] model or a session past 200k tokens, which
// burns usage credits far faster than the standard window.
// Absent only when there is neither a usage figure nor a trap; with a trap
// but no figure, the usage readings are null (a value atom over one prints
// blank, and a tooltip word filled from one drops).
const AUTOCOMPACT_RESERVE = 33000;

function contextSensor(d) {
  const cw = d?.context_window;
  const trap = String(d?.model?.id || "").toLowerCase().includes("[1m]") || !!d?.exceeds_200k_tokens;
  const pct = Number(cw?.used_percentage);
  if (!pct || pct < 0) {
    if (!trap) return null;
    return { used: null, percent: null, size: null, usedTok: null, usableSize: null, usable: null, usablePct: null, remaining: null, trap };
  }
  const size = Number(cw?.context_window_size) || 0;
  const usedTok = size > 0 ? Math.round((size * pct) / 100) : 0;
  const usableSize = size > AUTOCOMPACT_RESERVE ? size - AUTOCOMPACT_RESERVE : 0;
  const usable = Number((usableSize ? Math.min(100, (usedTok / usableSize) * 100) : pct).toFixed(1));
  return {
    used: pct,
    percent: Math.round(pct),
    size: size || null,
    usedTok: size > 0 ? usedTok : null,
    usableSize: usableSize || null,
    usable,
    usablePct: usableSize ? `${usable.toFixed(1)}%` : null,
    remaining: cw?.remaining_percentage != null ? cw.remaining_percentage : Math.max(0, 100 - pct),
    trap,
  };
}

// --- session cost ------------------------------------------------------------

function fmtDur(ms) {
  const s = Math.round((Number(ms) || 0) / 1000);
  if (s <= 0) return "0s";
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  if (h) return `${h}h${m}m`;
  if (m) return `${m}m${s % 60}s`;
  return `${s % 60}s`;
}

// --- cost sensor (cost estimate, spend rate, session clock) ---------------------
//
// usd = "$3.42" (an estimate; already text, so the catalog adds no ornament), null at zero.
// wallMs / wall = session wall time ("1h30m"); apiMs / api = time inside
// the API; apiShare = api over wall, a whole percent (the "thinking ratio").
// rate = dollars per hour projected linearly (2 decimals); rateText =
// "$2.28/h" ("$12/h" from $10 up), null until the session is 10 minutes old,
// since earlier rates are noise. Absent when the payload has no cost object.
function costSensor(d) {
  const cost = d?.cost;
  if (!cost || typeof cost !== "object") return null;
  const usd = Number(cost.total_cost_usd) || 0;
  const wallMs = Number(cost.total_duration_ms) || 0;
  const apiMs = Number(cost.total_api_duration_ms) || 0;
  const rate = usd > 0 && wallMs > 0 ? Number((usd / (wallMs / 3600000)).toFixed(2)) : null;
  return {
    usd: usd > 0 ? `$${usd.toFixed(2)}` : null,
    wallMs,
    wall: fmtDur(wallMs),
    apiMs,
    api: fmtDur(apiMs),
    apiShare: wallMs > 0 ? Math.round((apiMs / wallMs) * 100) : null,
    rate,
    rateText: rate !== null && wallMs >= 600000 ? (rate >= 10 ? `$${rate.toFixed(0)}/h` : `$${rate.toFixed(2)}/h`) : null,
  };
}

// --- cache warmth (🔥/🧊) ----------------------------------------------------

// Prompt-cache countdown, sensed from the transcript tail (claude-powerline's
// method): the last usage block names the TTL tier (ephemeral_1h vs 5m) and
// its timestamp anchors the countdown. Reads only the last 64KB.
// Readings: state ("warm" | "cold": cold = the next message pays a fresh
// cache write), ttl ("1h" | "5m"), left ("4:12") and leftMs while warm,
// expiredAt ("15:20") once cold; the others are null.
// Absent: no transcript, no usage line yet, or a day cold (dead session).
function cacheSensor(d) {
  try {
    const tp = d?.transcript_path;
    if (!tp) return null;
    const st = fs.statSync(tp);
    const want = Math.min(st.size, 65536);
    if (want <= 0) return null;
    const buf = Buffer.alloc(want);
    const fd = fs.openSync(tp, "r");
    try {
      fs.readSync(fd, buf, 0, want, st.size - want);
    } finally {
      fs.closeSync(fd);
    }
    const lines = buf.toString("utf8").split("\n");
    let lastTs = null;
    let ttlMs = 5 * 60000;
    for (let i = lines.length - 1; i >= 0; i--) {
      if (!lines[i].includes('"usage"')) continue;
      try {
        const e = JSON.parse(lines[i]);
        const u = e?.message?.usage || e?.usage;
        if (!u || !e?.timestamp) continue;
        const ts = Date.parse(e.timestamp);
        if (!ts) continue;
        lastTs = ts;
        const cc = u.cache_creation || {};
        if ((cc.ephemeral_1h_input_tokens || 0) > 0) ttlMs = 3600000;
        break;
      } catch {
        // Torn/partial line mid-write — keep scanning backwards.
      }
    }
    if (lastTs == null) return null;
    const age = Date.now() - lastTs;
    if (age > 86400000) return null;
    const ttl = ttlMs === 3600000 ? "1h" : "5m";
    const left = ttlMs - age;
    if (left <= 0) return { state: "cold", left: null, leftMs: null, ttl, expiredAt: hm(new Date(lastTs + ttlMs)) };
    const text = `${Math.floor(left / 60000)}:${pad2(Math.floor((left % 60000) / 1000))}`;
    return { state: "warm", left: text, leftMs: left, ttl, expiredAt: null };
  } catch {
    return null;
  }
}

// --- session chip ------------------------------------------------------------

// The session's name (else the id's first 8 chars), tinted by a stable hash of
// the id so the same session always wears the same color across renders and
// panes. (The widget's hover carries the full id; a click offers to copy it.)
// Readings: id, name, hue (an ANSI-256 index), copyHint ("click copies id", the
// tooltip's words for that click; null where no handler can receive it, so the
// bar never promises it). Absent without a session_id.
function sessionSensor(d) {
  const sid = d?.session_id;
  if (!sid) return null;
  const s = String(sid);
  let h = 0;
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
  // Map into the 6×6×6 ANSI-256 cube, reflecting away from the near-black
  // corner so every hue stays readable on a dark background.
  let r = h % 6, g = ((h / 6) | 0) % 6, b = ((h / 36) | 0) % 6;
  if (r + g + b < 4) { r = 5 - r; g = 5 - g; b = 5 - b; }
  return {
    id: s,
    name: d?.session_name || s.slice(0, 8),
    hue: 16 + 36 * r + 6 * g + b,
    copyHint: LINK_PLATFORM === "other" ? null : "click copies id",
  };
}

// --- churn badge (±lines) ----------------------------------------------------

// Lines added/removed this session. Readings: added, removed, net (signed
// text, "+90" / "-5"; a tooltip writes it as one "net={churn.net}" word, as
// a bare "+90" would collide with the tooltip's own + separators).
// Absent when both are zero, so a read-only session stays quiet.
function churnSensor(d) {
  const added = Number(d?.cost?.total_lines_added) || 0;
  const removed = Number(d?.cost?.total_lines_removed) || 0;
  if (!added && !removed) return null;
  const net = added - removed;
  return { added, removed, net: `${net >= 0 ? "+" : ""}${net}` };
}

// --- small mode chips ---------------------------------------------------------

// Tiny presence indicators; each mode-chip widget renders blank when its
// reading is off, so the quiet path stays quiet. Readings: vim (the mode,
// upper-cased, e.g. "NORMAL"), thinking, fast (bools), agentName and
// agentShort (first 12 chars), style (null when "default"), addedDirs (the
// list), addedCount (null at 0) and addedList (the dirs space-joined, for
// the hover: the tooltip turns each space into a word break). Never absent.
function modesSensor(d) {
  const dirs = Array.isArray(d?.workspace?.added_dirs) ? d.workspace.added_dirs.map(String) : [];
  const style = d?.output_style?.name;
  return {
    vim: d?.vim?.mode ? String(d.vim.mode).toUpperCase() : null,
    thinking: !!d?.thinking?.enabled,
    fast: !!d?.fast_mode,
    agentName: d?.agent?.name ? String(d.agent.name) : null,
    agentShort: d?.agent?.name ? String(d.agent.name).slice(0, 12) : null,
    style: style && style !== "default" ? String(style) : null,
    addedDirs: dirs,
    addedCount: dirs.length || null,
    addedList: dirs.length ? dirs.join(" ") : null,
  };
}

// --- account chip (👤) -------------------------------------------------------

// Which account is this terminal burning quota on (#20131)? Best-effort read
// of CC's own config (~/.claude.json — version-fragile by nature), cached six
// hours in the state dir because that file can be megabytes (an unknown
// answer is cached too). Readings: email, org (null when not set).
// Absent when the email is unknown.
function accountSensor() {
  try {
    let acct = readState("account.json");
    if (!acct || Date.now() - (acct.at || 0) > 21600000) {
      let email = null;
      let org = null;
      try {
        const cfg = JSON.parse(fs.readFileSync(path.join(os.homedir(), ".claude.json"), "utf8"));
        email = cfg?.oauthAccount?.emailAddress || null;
        org = cfg?.oauthAccount?.organizationName || null;
      } catch {}
      acct = { at: Date.now(), email, org };
      writeState("account.json", acct);
    }
    if (!acct.email) return null;
    return { email: acct.email, org: acct.org || null };
  } catch {
    return null;
  }
}

// --- session buddy (🥚→🐉) ---------------------------------------------------

// The affective companion (#45596, ~2,056 reactions): a creature that grows
// with real session activity — lines touched + minutes alive + ktokens fed —
// and whose *mood* reads the same vitals the meters show (context pressure,
// rate-limit runway). Pure glyph state-machine, zero cost, and honest: a
// frazzled dragon means your context and quota really are under pressure.
// CLAUDE_TUI_DASHBOARD_NO_PET=1 for minimalists.
// Readings: score (lines + minutes + ktokens, 2 decimals), level (1-5, by
// PET_STAGE_CEILINGS; the manifest maps it to 🥚…🐉), mood (cozy · busy ·
// worried · frazzled; the manifest maps it to a kaomoji), fedK (ktokens,
// rounded), alive ("1h30m"), lines. Absent when score ≤ 0 or switched off.
function petSensor(d) {
  try {
    if (process.env.CLAUDE_TUI_DASHBOARD_NO_PET) return null;
    const cost = d?.cost || {};
    const cw = d?.context_window || {};
    const lines = (Number(cost.total_lines_added) || 0) + (Number(cost.total_lines_removed) || 0);
    const mins = (Number(cost.total_duration_ms) || 0) / 60000;
    const ktok = ((cw.total_input_tokens || 0) + (cw.total_output_tokens || 0)) / 1000;
    const score = lines + mins + ktok;
    if (score <= 0) return null;
    const level = PET_STAGE_CEILINGS.findIndex((ceiling) => score < ceiling) + 1;
    const pct = Number(cw.used_percentage) || 0;
    const rl5 = d?.rate_limits?.five_hour?.used_percentage;
    const rem5 = rl5 != null ? 100 - rl5 : null;
    let mood = "cozy";
    if (pct >= 80 || (rem5 != null && rem5 <= 15)) mood = "frazzled";
    else if (pct >= 60 || (rem5 != null && rem5 <= 35)) mood = "worried";
    else if (lines > 0) mood = "busy";
    return {
      score: Number(score.toFixed(2)),
      level,
      mood,
      fedK: Math.round(ktok),
      alive: fmtDur(cost.total_duration_ms),
      lines,
    };
  } catch {
    return null;
  }
}

// --- staleness clock ---------------------------------------------------------

// "When is this data from?" (#77484) — the render time, which the shipped
// default prints dim as hh:mm at the end of the bar (stale.hm). Doubles as a
// stall detector: the payload hash is remembered per session, and once the
// same payload has been re-rendering for >2.5 minutes (a long turn — CC
// freezes the payload mid-turn) `frozen` turns true: the catalog's `mark`
// color set paints the stamp yellow on it, and the tooltip says for how long.
// Readings: stamp ("12:05:09", with seconds, for the tooltip), hm ("12:05",
// the stamp without its seconds: what the showcase prints), frozen (bool),
// frozenFor ("3m20s", null unless frozen). Never absent. Reads the raw
// payload from tick.raw. Layout mode keeps a record of its own (tick.layout):
// a mod writes its payload text itself, and two texts for one session would
// each restart the other's clock.
function staleSensor(d, args, tick) {
  const rawJson = tick && tick.raw;
  try {
    const now = Date.now();
    let frozenMs = 0;
    const sid = d?.session_id;
    if (sid) {
      const key = `meta-${safeFile(sid)}${tick && tick.layout ? ".layout" : ""}.json`;
      const h = hash8(String(rawJson));
      const prev = readState(key);
      if (prev && prev.h === h && prev.first) {
        frozenMs = now - prev.first;
      } else {
        writeState(key, { h, first: now });
      }
    }
    const t = new Date(now);
    const stamp = `${pad2(t.getHours())}:${pad2(t.getMinutes())}:${pad2(t.getSeconds())}`;
    const frozen = frozenMs > 150000;
    return { stamp, hm: stamp.slice(0, 5), frozen, frozenFor: frozen ? fmtDur(frozenMs) : null };
  } catch {
    return null;
  }
}

// --- burn rate (🔋/🪫) --------------------------------------------------------

// Each render appends {t, five_hour_used, seven_day_used} to a per-session
// history file under ~/.claude/dashboard-state/, then projects the 5h window
// linearly from the oldest sample at least a minute back. Rendered only when
// the trend is real: ≥2 samples, ≥60s apart, and rising (a window reset makes
// the delta negative, which hides it until the trend re-establishes). The
// glyph itself carries severity: 🔋 while the window outlasts the projection,
// 🪫 red when the tank runs dry BEFORE the reset stamp — the one state that
// deserves alarm (#16157's exact anxiety). Every fs error is swallowed —
// telemetry must never cost the statusline.
// Readings: rate (% per hour, unrounded: color thresholds read it), rateText ("4.2", whole from 10 up), emptyAt
// ("18:40", the projected empty time), dryBeforeReset (bool), resetAt
// ("15:20", null without a reset time), sevenDayUsed, samples (history size).
// The sample is kept even when the result is absent (August §6.1).
//
// History: at most 50 samples, and at most one per 5 seconds, so it always
// reaches back past the 60 seconds a trend needs (about 4 minutes when ticks
// come every second; 50 samples a second apart would span only 49 seconds):
//   the newest kept sample is less than 5 s after the one before it
//              -> it is still "the current one": the new sample replaces it
//   otherwise  -> the new sample is appended
const BURN_SAMPLES = 50;
const BURN_SPACING = 5000;

function burnSensor(d) {
  const rl = d?.rate_limits;
  const sid = d?.session_id;
  if (!rl || !sid) return null;
  try {
    const file = safeFile(sid) + ".json";
    let hist = readState(file);
    const cur = {
      t: Date.now(),
      five_hour_used: rl.five_hour?.used_percentage ?? null,
      seven_day_used: rl.seven_day?.used_percentage ?? null,
    };
    hist = (Array.isArray(hist) ? hist : []).filter((s) => s && s.t <= cur.t);   // a clock set back leaves none in the future
    const [before, newest] = hist.slice(-2);
    if (newest && newest.t - before.t < BURN_SPACING) hist.pop();
    hist = hist.concat(cur).slice(-BURN_SAMPLES);
    writeState(file, hist);
    if (cur.five_hour_used == null) return null;
    // Oldest usable sample ≥60s back anchors the projection.
    let base = null;
    for (const s of hist) {
      if (s.five_hour_used != null && cur.t - s.t >= 60000) { base = s; break; }
    }
    if (!base) return null;
    const delta = cur.five_hour_used - base.five_hour_used;
    if (delta <= 0) return null;
    const rate = delta / ((cur.t - base.t) / 3600000); // % per hour
    const empty = new Date(cur.t + ((100 - cur.five_hour_used) / rate) * 3600000);
    const resetsAt = rl.five_hour?.resets_at != null ? new Date(rl.five_hour.resets_at * 1000) : null;
    return {
      rate,
      rateText: rate >= 10 ? String(Math.round(rate)) : rate.toFixed(1),
      emptyAt: hm(empty),
      dryBeforeReset: !!(resetsAt && empty < resetsAt),
      resetAt: resetsAt ? hm(resetsAt) : null,
      sevenDayUsed: cur.seven_day_used,
      samples: hist.length,
    };
  } catch {
    return null;
  }
}

// --- git intel (the "git" sensor below) ----------------------------------------

// The enriched ⑂: ahead/behind, staged/modified/untracked/conflicts, stash
// depth, and in-progress operations (MERGE/REBASE/CHERRY-PICK/BISECT — the
// state nobody else surfaces and the one a glance most wants to catch).
// Cost discipline: one `git --no-optional-locks status --porcelain=v2`, cached
// in the state dir (gitCounts). Operation flags and stash depth are raw fs
// peeks — free every render.
//
// findRepo(cwd) -> { root, gitdir, commondir } or null, the way git itself looks:
//   1. from cwd up to the filesystem root, the first folder holding a `.git`
//      that is a git dir (it has a HEAD). The walk starts from the real path: a
//      folder reached through a symlink belongs to the repo it is in, and one
//      repo has one name however it was reached (gitCounts caches by it).
//   2. `.git` is a file in a linked worktree or a submodule: "gitdir: <path>",
//      relative to the folder that holds it. When that leads nowhere (a
//      worktree since removed) there is no repo here, whatever is further up.
//   3. commondir = the main repo's git dir for a worktree (the stash is there),
//      else the same dir
// Only stat calls, two per level, so it can run on every tick.
//
// A repo can come from anyone (an unpacked archive), so what is read straight
// from its .git goes through readSmall(file) -> its text, which throws for
// anything but an ordinary file of at most 1 MB: a named pipe would hang the
// tick, and a link to /dev/zero never ends.
function readSmall(file) {
  const st = fs.statSync(file);
  if (!st.isFile() || st.size > 1048576) throw new Error("not a small file: " + file);
  const buf = Buffer.alloc(st.size);
  const fd = fs.openSync(file, "r");
  try {
    return buf.toString("utf8", 0, fs.readSync(fd, buf, 0, st.size, 0));
  } finally {
    fs.closeSync(fd);
  }
}

function gitDirIn(folder) {
  const dotgit = path.join(folder, ".git");
  let isFile;
  try {
    isFile = fs.statSync(dotgit).isFile();
  } catch {
    return null;                                                   // no .git here: look in the parent
  }
  try {
    const target = isFile ? readSmall(dotgit).match(/^gitdir:(.*)$/m)[1].trim() : dotgit;
    if (!target) return "";
    const gitdir = path.resolve(folder, target);
    fs.statSync(path.join(gitdir, "HEAD"));
    return gitdir;
  } catch {
    return isFile ? "" : null;                                     // a dead pointer ends the search; an empty .git folder doesn't
  }
}

function findRepo(cwd) {
  if (!cwd || !path.isAbsolute(cwd)) return null;
  let root = fs.realpathSync(cwd);                                 // throws when the folder is gone: gitIntel says null
  let gitdir;
  while ((gitdir = gitDirIn(root)) === null) {
    const parent = path.dirname(root);
    if (parent === root) return null;
    root = parent;
  }
  if (!gitdir) return null;
  let commondir = gitdir;
  try {
    const c = readSmall(path.join(gitdir, "commondir")).trim();
    if (c) commondir = path.resolve(gitdir, c);
  } catch {}
  return { root, gitdir, commondir };
}

function parsePorcelainV2(out) {
  const d = { ahead: 0, behind: 0, staged: 0, modified: 0, untracked: 0, conflicts: 0 };
  for (const ln of String(out).split("\n")) {
    if (ln.startsWith("# branch.ab ")) {
      const m = ln.match(/\+(\d+) -(\d+)/);
      if (m) {
        d.ahead = +m[1];
        d.behind = +m[2];
      }
    } else if (ln.startsWith("1 ") || ln.startsWith("2 ")) {
      const xy = ln.slice(2, 4);
      if (xy[0] !== "." && xy[0] !== " ") d.staged++;
      if (xy[1] !== "." && xy[1] !== " ") d.modified++;
    } else if (ln.startsWith("u ")) {
      d.conflicts++;
    } else if (ln.startsWith("? ")) {
      d.untracked++;
    }
  }
  return d;
}

// runGitStatus(root, wait) -> { data, took }: the parsed counts (null when git
// failed or was killed after `wait` ms) and how long it ran. 64 MB of output is
// about 400,000 changed files; Node's own limit of 1 MB is reached at 7,000.
//
// Nobody asked for this run: it happens because a session is in the folder. The
// repo's own .git/config can name programs for git to start, so those are off:
//   core.fsmonitor=false        the file-watcher command (submodules' too)
//   GIT_ALLOW_PROTOCOL=none     no remote may be contacted: a partial clone
//                               fetches missing objects, and an ext:: or ssh
//                               remote is a command
// What stays: "clean" filters (filter.<name>.clean / .process, as Git LFS uses).
// git runs one for a file whose date changed, and has no general switch for them.
function runGitStatus(root, wait) {
  const git = findProgram("git");
  if (!git) return { data: null, took: 0 };
  const began = Date.now();
  const r = cp.spawnSync(
    git,
    ["--no-optional-locks", "-c", "core.fsmonitor=false", "status", "--porcelain=v2", "--branch"],
    {
      cwd: root,
      encoding: "utf8",
      timeout: wait,
      maxBuffer: 64 * 1024 * 1024,
      windowsHide: true,
      env: { ...process.env, GIT_ALLOW_PROTOCOL: "none" },
    },
  );
  return { data: !r.error && r.status === 0 ? parsePorcelainV2(r.stdout) : null, took: Date.now() - began };
}

// The two files every commit, checkout and `git add` rewrites, as mtimes.
function gitStamps(gitdir) {
  const mt = (name) => {
    try {
      return fs.statSync(path.join(gitdir, name)).mtimeMs;
    } catch {
      return 0;
    }
  };
  return { headM: mt("HEAD"), indexM: mt("index") };
}

// gitCounts(repo) -> the counts to show now, or null when none are known yet.
// The cache record: { at, headM, indexM, data, took, trying? }. A failed run is
// recorded like a good one, with the counts known before it, so it is not
// repeated on every tick.
//   1. fresh: under 15 s old with HEAD and index untouched -> the cached counts
//      (worktree edits touch neither file, hence the 15 s)
//   2. the last run was slow (took 1 s or more, or was killed at 1.5 s) -> no
//      tick waits for this repo again: a detached worker (--git-refresh) runs
//      git, and ticks show the counts of the last run until it is done. The
//      next run waits 10 times as long as the last one took; a changed HEAD or
//      index shortens that to 1 time, so git is idle at least half the time.
//      Workers switched off (NO_SPAWN) -> wait for git, but once a minute only.
//   3. else run git and wait for it, 1.5 s at most; killed there -> start the
//      worker right away
// Claude Code can kill a tick that takes too long, before it records anything,
// so step 3 first leaves a `trying` record. One older than the wait means that
// tick died waiting: slow, step 2.
const GIT_FRESH = 15000;
const GIT_WAIT = 1500;
const GIT_SLOW = 1000;

function gitCounts(repo) {
  const key = `git-${hash8(repo.gitdir)}.json`;
  const stamps = gitStamps(repo.gitdir);
  const cached = readState(key);
  const known = cached ? cached.data : null;
  const refresh = () => {
    if (!process.env.CLAUDE_TUI_DASHBOARD_NO_SPAWN) spawnRefresh(key, ["--git-refresh", repo.root, repo.gitdir]);
  };
  if (cached) {
    const age = Math.abs(Date.now() - cached.at);
    const changed = cached.headM !== stamps.headM || cached.indexM !== stamps.indexM;
    if (cached.trying && age < GIT_WAIT + 500) return known;       // another pane is asking git right now
    const took = cached.trying ? GIT_WAIT : cached.took || 0;
    if (took < GIT_SLOW) {
      if (!changed && age < GIT_FRESH) return known;
    } else if (process.env.CLAUDE_TUI_DASHBOARD_NO_SPAWN) {
      if (age < 60000) return known;
    } else {
      if (cached.trying || age >= Math.max(GIT_FRESH, 10 * took) || (changed && age >= took)) refresh();
      return known;
    }
  }
  writeState(key, { at: Date.now(), ...stamps, data: known, trying: true });
  const run = runGitStatus(repo.root, GIT_WAIT);
  writeState(key, { at: Date.now(), ...stamps, data: run.data || known, took: run.took });
  if (!run.data && run.took >= GIT_WAIT) refresh();
  return run.data || known;
}

function gitIntel(cwd) {
  try {
    const g = findRepo(cwd);
    if (!g) return null;
    const data = gitCounts(g);
    if (!data) return null;
    // Operation state + stash depth: free fs peeks, always live.
    const exists = (p) => {
      try {
        fs.statSync(p);
        return true;
      } catch {
        return false;
      }
    };
    const op = exists(path.join(g.gitdir, "MERGE_HEAD"))
      ? "MERGE"
      : exists(path.join(g.gitdir, "rebase-merge")) || exists(path.join(g.gitdir, "rebase-apply"))
        ? "REBASE"
        : exists(path.join(g.gitdir, "CHERRY_PICK_HEAD"))
          ? "CHERRY-PICK"
          : exists(path.join(g.gitdir, "BISECT_LOG"))
            ? "BISECT"
            : null;
    let stash = 0;
    try {
      stash = readSmall(path.join(g.commondir, "logs", "refs", "stash"))
        .split("\n")
        .filter(Boolean).length;
    } catch {}
    return { ...data, op, stash };
  } catch {
    return null;
  }
}

// --- git sensor ------------------------------------------------------------------
//
// Readings: ahead, behind, staged, modified, untracked, conflicts, stash
// (each null at zero, so a value atom over it prints blank and a tooltip word
// filled from it drops), op ("MERGE" · "REBASE" · "CHERRY-PICK" · "BISECT" ·
// null), clean (nothing to report at all; the catalog's `state` set shows a
// green ✔ on it, so "nothing to report" is itself a report).
// Read for the repo holding the session's current dir (else the worktree).
// Absent when that is in no repo, or `git status` failed with nothing cached.
function gitSensor(d) {
  const cwd = d?.workspace?.current_dir || d?.worktree?.path;
  const gi = gitIntel(cwd);
  if (!gi) return null;
  const counts = ["ahead", "behind", "staged", "modified", "untracked", "conflicts", "stash"];
  const readings = {};
  for (const name of counts) readings[name] = gi[name] || null;
  readings.op = gi.op || null;
  readings.clean = !readings.op && counts.every((name) => !gi[name]);
  return readings;
}

// --- PR status + CI (🔗 / 🚦) -------------------------------------------------

// PR state + check rollup, stale-while-revalidate: the render only ever reads
// the cache; when it's past TTL a detached `--ci-refresh` child (top of this
// file) re-runs `gh pr view` + `gh pr checks` and rewrites it (spawnRefresh).
// Returns the cached {at, state, checks} record, or null.
//   TTLs: 1h once MERGED/CLOSED (final, barring a reopen), 90s while checks
//   are pending, 5m once settled, 15m after a gh failure.
function prStatus(d, cwd) {
  try {
    const pr = d?.pr;
    if (pr?.number == null) return null;
    const key = `ci-${pr.number}-${hash8(String(cwd || ""))}.json`;
    const cached = readState(key);
    const ttl = !cached
      ? 0
      : prIsDone(cached)
        ? 3600000
        : cached.checks
          ? (cached.checks.pending > 0 ? 90000 : 300000)
          : 900000;
    const fresh = cached && Date.now() - (cached.at || 0) < ttl;
    if (!fresh && !process.env.CLAUDE_TUI_DASHBOARD_NO_SPAWN)
      spawnRefresh(key, ["--ci-refresh", String(cwd || ""), String(pr.url || pr.number)]);
    return cached;
  } catch {
    return null;
  }
}

// prIsDone: the PR is merged or closed, so the session's 🔗/🚦 are history.
function prIsDone(status) {
  return status?.state === "MERGED" || status?.state === "CLOSED";
}

// The prStatus record, read (and its refresh maybe spawned) once per tick
// even though both the pr and ci sensors need it.
function prStatusOnce(d, tick) {
  const memo = tick && tick.memo;
  if (memo && memo.has("prStatus")) return memo.get("prStatus");
  const status = prStatus(d, d?.workspace?.current_dir || d?.worktree?.path);
  if (memo) memo.set("prStatus", status);
  return status;
}

const checksUrlOf = (url) => (url ? String(url).replace(/\/+$/, "") + "/checks" : null);

// --- pr sensor --------------------------------------------------------------------
//
// Readings: number, url, reviewState (approved · changes_requested · draft ·
// pending · whatever the payload says), checksUrl. Absent with no number or
// no url, and once the cache says MERGED or CLOSED: Claude Code can keep a
// long-merged PR in `pr` for the rest of a session (anthropics/claude-code
// #100360). Until the first refresh lands the state is unknown: shown.
function prSensor(d, args, tick) {
  const pr = d?.pr;
  if (pr?.number == null || !pr?.url) return null;
  if (prIsDone(prStatusOnce(d, tick))) return null;
  return { number: pr.number, url: String(pr.url), reviewState: pr.review_state || null, checksUrl: checksUrlOf(pr.url) };
}

// --- ci sensor --------------------------------------------------------------------
//
// The check rollup from the prStatus cache. Readings: tally ("5/5", pass over
// total as one text), pass, total, fail and
// pending (null at zero), checksUrl (the PR's checks page; null without a
// PR url). Absent with no PR number, no cached checks, total 0, or a merged
// or closed PR.
function ciSensor(d, args, tick) {
  if (d?.pr?.number == null) return null;
  const status = prStatusOnce(d, tick);
  const checks = status?.checks;
  if (prIsDone(status) || !checks || !checks.total) return null;
  return {
    pass: checks.pass || 0,
    fail: checks.fail || null,
    pending: checks.pending || null,
    total: checks.total,
    tally: `${checks.pass || 0}/${checks.total}`,   // "5/5": one reading, so a wider atom leaves no gap inside it
    checksUrl: checksUrlOf(d.pr.url),
  };
}

// --- local-path links ---------------------------------------------------------

// "C:\a b\c" → "C:/a%20b/c". Every segment percent-encoded (spaces, #, etc.
// silently kill clickability in Windows Terminal) but the drive colon kept —
// encoding it also breaks linkification.
// encodeURIComponent throws URIError on unpaired UTF-16 surrogates, which NTFS
// permits in names; without the fallback one such directory anywhere in a path
// would collapse the whole statusline to the "status" fallback. Replacing the
// lone surrogate with U+FFFD yields a dead link for that exotic segment but
// keeps every other segment — and the rest of the bar — intact.
function encodeSegment(seg) {
  try {
    return encodeURIComponent(seg);
  } catch {
    return encodeURIComponent(
      seg.replace(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/g, "�"),
    );
  }
}

// Which links this terminal's machine can follow (statusline-contract.js
// isAllowedAction has the table), decided once:
//   1. $CLAUDECTL_PLATFORM, when it is one of the three (tests)
//   2. Windows -> "windows"
//   3. layout mode on macOS / Linux -> "unix", installed handler or not: a
//      mod starts the handler program itself, so every verb can run
//   4. macOS / Linux with our click handler -> "unix": its installer
//      (claudectl-setup.js) writes claudectl-installed.json beside this file
//   5. else "other": nothing receives claudectl:// links
function linkPlatform() {
  const forced = process.env.CLAUDECTL_PLATFORM;
  if (["windows", "unix", "other"].includes(forced)) return forced;
  if (process.platform === "win32") return "windows";
  if (LAYOUT_MODE) return "unix";
  return fs.existsSync(path.join(__dirname, "claudectl-installed.json")) ? "unix" : "other";
}
const LINK_PLATFORM = linkPlatform();

// The path rules follow the link platform. Only Windows reads "\" as a
// separator; elsewhere it is an ordinary character in a name.
const WINDOWS_PATHS = LINK_PLATFORM === "windows";
const dirname = (p) => String(p).replace(WINDOWS_PATHS ? /[\\/][^\\/]*$/ : /\/[^/]*$/, "");
const basename = (p) =>
  WINDOWS_PATHS ? p.replace(/[\\/]+$/, "").split(/[\\/]/).pop() : p.replace(/\/+$/, "").split("/").pop();

function encodePath(p) {
  const s = WINDOWS_PATHS ? String(p).replace(/\\/g, "/") : String(p);
  const m = WINDOWS_PATHS && s.match(/^([A-Za-z]:)(.*)$/);
  const drive = m ? m[1] : "";
  const rest = m ? m[2] : s;
  return drive + rest.split("/").map(encodeSegment).join("/");
}

// handlerUrl(verb, path) -> a link the click handler receives, or null where
// there is no handler:
//   windows  claudectl://open/C:/Users/you/My%20Dir
//   unix     claudectl://open/home/you/My%20Dir   (the handler puts the leading
//            "/" back; the root folder itself is claudectl://open//)
// A Unix path must be absolute: with the slash put back, a relative one would
// name some other folder.
function handlerUrl(verb, p) {
  if (LINK_PLATFORM === "windows") return `claudectl://${verb}/` + encodePath(p);
  if (LINK_PLATFORM !== "unix" || !String(p).startsWith("/")) return null;
  return `claudectl://${verb}/` + (encodePath(p).replace(/^\/+/, "") || "/");
}

// localUrl(path) -> the link that shows a local path, or null when it can't have one.
// With a handler: claudectl://open, which shows a folder and reveals a file. VS
// Code's integrated terminal cannot handle that scheme itself, so it hands the
// click to the OS instead of hijacking it into Quick Open, as it does file://.
// Without one: plain file://, which the OS opens in its file manager.
function localUrl(p) {
  if (LINK_PLATFORM !== "other") return handlerUrl("open", p);
  return String(p).startsWith("/") ? "file:///" + encodePath(p).replace(/^\/+/, "") : null;
}

// newSessionUrl(folder) -> the link that starts a Claude session there (the
// handler asks first), or null. claudectl://spawn/<folder>/prompt/<text> is the
// form with a first message, so a folder directly inside one named "prompt"
// would be read as its parent plus a message: it gets no link.
function newSessionUrl(folder) {
  const url = handlerUrl("spawn", folder);
  return url && /\/prompt\/[^/]*$/.test(url) ? null : url;
}

// Compact a gitflow branch for display: collapse the "type/" prefix to its
// initial (feature/ → f/, hotfix/ → h/, release/ → r/, …) and keep only the
// first three hyphen/underscore-separated words of the rest.
//   feature/statusline-fidelity-emoji-links → f/statusline-fidelity-emoji
//   develop                                  → develop
function shortBranch(b) {
  if (!b) return b;
  const slash = b.indexOf("/");
  let prefix = "";
  let rest = b;
  if (slash !== -1) {
    prefix = b.slice(0, slash).charAt(0) + "/"; // feature → "f/"
    rest = b.slice(slash + 1);
  }
  const words = rest.split(/[-_]/).filter(Boolean).slice(0, 3).join("-");
  return prefix + words;
}

// --- workspace sensor ----------------------------------------------------------
//
// Where the session is. Readings (any may be null; never absent):
//   path / pathUrl   the worktree path, else the current dir, and its
//                    clickable form (localUrl: claudectl://open with a click
//                    handler, else file://)
//   vscodeUrl / newSessionUrl  the same path as two other clicks: add it to
//                    the current VS Code window, start a Claude session in it.
//                    Both need the click handler: null without one.
//   branch / branchShort  the worktree branch (f/first-three-words), only
//                    with a path to open
//   basename         the path's last folder
//   folder           the basename when there is no branch (a bar can show it
//                    where the branch is absent: exactly one of the two is set)
//   wtName / wtChip  the worktree's name; wtChip = it is named differently
//                    from its branch (the catalog's `chip` set is gone; a
//                    manifest reads wtChip with its own inline set)
//   repoOwner / repoName / repoUrl  from workspace.repo (github.com unless
//                    a host is given)
//   baseBranch / baseTarget  the branch this worktree came from, and the
//                    link to it (the catalog's open-base action opens it, the
//                    `workspace-open` set marks it): its GitHub tree
//                    (<repoUrl>/tree/<branch>), else the trunk folder
function workspaceSensor(d) {
  const ws = d?.workspace;
  const wt = d?.worktree;
  const wtPath = wt?.path || ws?.current_dir || null;
  const rawBranch = wt?.branch || ws?.git_worktree || null;
  const branch = wtPath ? rawBranch : null;
  const wtName = wt?.name || ws?.git_worktree || null;
  const repo = ws?.repo;
  const repoUrl = repo?.owner && repo?.name ? `https://${repo.host || "github.com"}/${repo.owner}/${repo.name}` : null;
  const folderName = wtPath ? basename(wtPath) : null;
  const baseBranch = wt?.original_branch || rawBranch;
  const basePath = wt?.original_cwd || ws?.project_dir || wtPath;
  const baseTarget = !baseBranch
    ? null
    : repoUrl
      ? `${repoUrl}/tree/${baseBranch.split("/").map(encodeURIComponent).join("/")}`
      : basePath
        ? localUrl(basePath)
        : null;
  return {
    branch,
    branchShort: branch ? shortBranch(branch) : null,
    path: wtPath,
    pathUrl: wtPath ? localUrl(wtPath) : null,
    vscodeUrl: wtPath ? handlerUrl("vsexplorer", wtPath) : null,
    newSessionUrl: wtPath ? newSessionUrl(wtPath) : null,
    basename: folderName,
    folder: wtPath && !branch ? folderName : null,
    wtName,
    wtChip: !!(wt && wtName && rawBranch && wtName !== rawBranch && wtPath),
    repoOwner: repoUrl ? String(repo.owner) : null,
    repoName: repoUrl ? String(repo.name) : null,
    repoUrl,
    baseBranch: baseBranch || null,
    baseTarget,
  };
}

// --- transcript sensor ---------------------------------------------------------
//
// Readings: path / pathUrl (the transcript file: the default's [📜] link opens
// it in the OS default app), logsDir / logsUrl (its folder: its [📒] link opens
// it; null when the path has no folder part, rather than duplicating the
// transcript link).
// Absent without a transcript_path.
function transcriptSensor(d) {
  const tp = d?.transcript_path;
  if (!tp) return null;
  const logsDir = dirname(tp);
  const hasDir = !!logsDir && logsDir !== tp;
  return { path: String(tp), pathUrl: localUrl(tp), logsDir: hasDir ? logsDir : null, logsUrl: hasDir ? localUrl(logsDir) : null };
}

// --- render -----------------------------------------------------------------
//
// The whole bar is the manifest (lean D2/D11): the user's dashboard.json if
// valid, else dashboard.default.json (with the ⚠ mark when the user's file
// exists but was passed over). No manifest at all -> "status".
function render(d, rawJson) {
  if (!CONTRACT) return CONTRACT_MISSING;
  const { manifest, ignored } = loadManifest();
  return renderBar(manifest, d, rawJson, Date.now(), ignored) || "status";
}

// --- widget paint (engine v2) ------------------------------------------------
//
// The contract (statusline-contract.js resolveWidget) does everything that
// is plain text: readings -> catalog sets and templates -> fit each atom to
// exactly its width, split into colored segments plus trailing padding. This
// section only adds the escape codes, per August §5.5:
//
//   color      plain dress          link dress
//   none       as-is                \e[4;36m … \e[24;39m   (the classic link look)
//   red etc.   \e[3Xm … \e[39m      \e[4;3Xm … \e[24;39m
//   dim        \e[2m … \e[22m       \e[2;4m … \e[22;24m
//   256:N      \e[38;5;Nm … \e[39m  \e[4;38;5;Nm … \e[24;39m
//
//   1. wrap each segment in its color (link look when dress is link)
//   2. a URI wraps the widget in an OSC 8 envelope (linkWrap); on a plain
//      widget that envelope is the hover tooltip, unstyled
//   3. the envelope and the link style (underline, colour) run from the
//      first non-blank cell to the last non-blank cell of the widget,
//      continuous across blank gaps between atoms; blank cells before the
//      first and after the last (a blank leading atom, trailing blank atoms,
//      the padding) are bare: no envelope, no underline, no colour
// No bracket dress: brackets, where wanted, are glyph text inside an atom (D21).
function sgrPair(color, linked) {
  const c256 = /^256:(\d{1,3})$/.exec(color);
  if (color === "dim") return linked ? ["2;4", "22;24"] : ["2", "22"];
  const named = Object.prototype.hasOwnProperty.call(C, color) ? C[color] : undefined; // not "toString" & co.
  const code = c256 ? "38;5;" + c256[1] : named;
  if (!code) return linked ? ["4;36", "24;39"] : null;             // none, or a name we don't know
  return linked ? ["4;" + code, "24;39"] : [code, "39"];
}

function paint(text, color, linked) {
  const pair = sgrPair(color, linked);
  return pair ? `\x1b[${pair[0]}m${text}\x1b[${pair[1]}m` : text;
}

// paintWidget(widget): a resolved widget (the contract's resolveWidget result)
// -> its escape-coded string. Never throws: a malformed result prints nothing.
function paintWidget(widget) {
  try {
    const linked = widget.dress !== "plain";
    const padding = " ".repeat(widget.padding);
    if (!widget.uri) return widget.segments.map(segment => paint(segment.text, segment.color, linked)).join("") + padding;
    const text = widget.segments.map(segment => segment.text).join("");
    const first = text.search(/\S/);
    if (first < 0) return text + padding;
    const end = text.trimEnd().length;                                  // one past the last non-blank cell
    let offset = 0, inner = "";
    for (const segment of widget.segments) {
      const from = Math.max(first - offset, 0), to = Math.min(end - offset, segment.text.length);
      if (to > from) inner += paint(segment.text.slice(from, to), segment.color, linked);
      offset += segment.text.length;
    }
    return text.slice(0, first) + linkWrap(widget.uri, inner) + text.slice(end) + padding;
  } catch {
    return "";
  }
}

// renderWidget(def, manifest, readings, now): resolve one widget, then paint it.
// Never throws: a def the contract can't survive (say, a width too big to
// build as a string) prints nothing rather than taking the bar down.
function renderWidget(def, manifest, readings, now) {
  try {
    return paintWidget(CONTRACT.resolveWidget(def, manifest, readings, now, LINK_PLATFORM));
  } catch {
    return "";
  }
}

// --- manifest (engine v2, lean D2/D11) ------------------------------------------
//
// Where the bar's layout comes from; the first that works wins:
//   1. the user's file: $DASHBOARD_JSON, else ~/.claude/dashboard.json,
//      only if it parses AND passes validateManifest (version 2, widths…)
//   2. the shipped default: $DASHBOARD_DEFAULT_JSON, else
//      dashboard.default.json beside this file (activate deploys it)
//   3. null: no manifest at all, and render() prints "status"
// A v1 file, bad JSON, or a missing file all just fall through. Never throws.
//
// readManifest(file) -> { doc, ignored }:
//   valid v2           -> { doc, ignored: "" }
//   no file            -> { doc: null, ignored: "" }           (nothing to warn about)
//   older shape        -> { doc: null, ignored: "old shape" }  (v1, or widgets[])
//   anything else bad  -> { doc: null, ignored: "invalid" }    (bad JSON, a bad widget…)
// The reason is one of two fixed words on purpose: validateManifest's own text
// quotes widget ids from the file, and the reason ends up in a tooltip URI.
function readManifest(file) {
  let text;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return { doc: null, ignored: "" };                                 // missing or unreadable: not "ignored"
  }
  try {
    const doc = JSON.parse(text.replace(/^\uFEFF/, ""));             // Windows editors may add a BOM
    const check = CONTRACT.validateManifest(doc);
    if (check.ok) return { doc, ignored: "" };
    const old = /^version must be 2$|predates atoms/.test(check.reason);  // statusline-contract.js validateManifest's two "older shape" reasons
    return { doc: null, ignored: old ? "old shape" : "invalid" };
  } catch {
    return { doc: null, ignored: "invalid" };                          // not JSON
  }
}

// loadManifest() -> { manifest, ignored }: the manifest to draw (or null), and
// why the user's own file was passed over ("" when it was used or is absent).
// renderBar turns a non-empty `ignored` into the ⚠ mark (ignoredMark below).
function loadManifest() {
  if (!CONTRACT) return { manifest: null, ignored: "" };
  const user = readManifest(process.env.DASHBOARD_JSON || path.join(os.homedir(), ".claude", "dashboard.json"));
  if (user.doc) return { manifest: user.doc, ignored: "" };
  const fallback = readManifest(process.env.DASHBOARD_DEFAULT_JSON || path.join(__dirname, "dashboard.default.json"));
  return { manifest: fallback.doc, ignored: user.ignored };
}

// --- the ignored-manifest mark (grill 2026-12-16, Q3) ---------------------------
//
// When the user's dashboard.json exists but is passed over, the default bar
// alone gives no sign of it: their edits just seem to do nothing (and Claude
// Code never shows this script's stderr). So the first line starts with one
// yellow cell, ⚠ (U+26A0 with no emoji selector, so it measures 1 cell),
// whose hover tooltip names the reason and the skill that explains it.
// This is the one piece of text the engine adds outside the manifest: the
// lean spec's named exception to D20 (the engine otherwise makes no layout
// decisions). It goes through resolveWidget like any widget, so its link is
// built and cleaned the same way.
function ignoredMark(reason, manifest) {
  const def = {
    id: "ignored-manifest",
    atoms: [{ label: "\u26A0", width: 1, color: "yellow" }],
    tooltip: "your+dashboard.json+is+ignored+(" + reason.replace(/ /g, "+") + "):+run+/claude-tui-dashboard:diagnose",
  };
  return renderWidget(def, manifest, {}, 0);
}

// --- sensors and the tick (August §6.1) -----------------------------------------
//
// SENSORS: sensor id -> (payload, args, tick) => readings object | null.
// A sensor returns plain readings, never escape codes (the engine colors).
//
// One tick = one render. Each sensor runs at most once per tick for each
// distinct `args` (two widgets on the same window share one run), and a
// sensor that throws counts as absent (null).
const SENSORS = {
  identity: identitySensor,
  context: contextSensor,
  windows: windowsSensor,
  tokens: tokensSensor,
  cost: costSensor,
  burn: burnSensor,
  cache: cacheSensor,
  stale: staleSensor,
  pet: petSensor,
  account: accountSensor,
  session: sessionSensor,
  churn: churnSensor,
  modes: modesSensor,
  workspace: workspaceSensor,
  git: gitSensor,
  pr: prSensor,
  ci: ciSensor,
  transcript: transcriptSensor,
};

// widgetReadings(def, payload, tick) -> { sensorId: readings | null }
//   for each sensor the widget needs (sensorsOf: its atoms, then its tooltip
//   and action templates):
//     unknown sensor id -> skipped (the contract reads a missing id as absent)
//     args = def.args[id] (per-sensor args, e.g. { windows: { key: "five_hour" } })
//     run once per tick per (id, args) (tick.memo); a throw or a non-object = null
function widgetReadings(def, payload, tick) {
  const readings = {};
  for (const id of CONTRACT.sensorsOf(def)) {
    if (!Object.prototype.hasOwnProperty.call(SENSORS, id)) continue;   // unknown sensor -> absent
    const given = def.args && typeof def.args === "object" ? def.args[id] : null;
    const args = given && typeof given === "object" ? given : {};
    const key = id + " " + JSON.stringify(args);
    if (!tick.memo.has(key)) {
      let reading = null;
      try { reading = SENSORS[id](payload, args, tick); } catch {}
      if (!reading || typeof reading !== "object") reading = null;    // readings are objects; anything else = absent
      tick.memo.set(key, reading);
    }
    readings[id] = tick.memo.get(key);
  }
  return readings;
}

// renderBar(manifest, payload, raw, now, ignored) -> the bar's rows joined by "\n" (lean §4, D20):
//   layoutBar walks every row's items in order and resolves each widget
//   (the contract owns the walk and every width); here each resolved widget
//   is painted and each separator printed as its text.
//   A row with no items prints no line (the same filter as previewRows).
//   ignored (optional): loadManifest's reason the user's file was passed
//   over; when set, the first printed line starts with the ⚠ mark.
// Any throw -> "", and the caller (render) then prints "status", so the bar
// never vanishes.
function renderBar(manifest, payload, raw, now, ignored) {
  if (!CONTRACT || !manifest) return "";
  try {
    const tick = { now, raw, memo: new Map() };
    const lines = CONTRACT.layoutBar(manifest, def => widgetReadings(def, payload, tick), now, LINK_PLATFORM)
      .filter(row => row.items.length > 0)
      .map(row => row.items.map(item => (item.kind === "widget" ? paintWidget(item.widget) : item.text)).join(""));
    if (ignored && lines.length) lines[0] = ignoredMark(ignored, manifest) + lines[0];
    return lines.join("\n");
  } catch {
    return "";
  }
}

// --- layout mode (`node statusline.js --layout`) ---------------------------------
//
// The same bar as data, for a mod: plugin code inside Claude Code that draws
// the bar itself and can run what no terminal link can (the contract's session
// verbs: switch model, change effort, compact). Same stdin as a tick, same
// manifest (loadManifest); stdout is ONE line of JSON, and the exit code 0:
//   { v: 1, platform, ignored, choices, rows: [{ items: [
//       { kind: "widget", id, state, tooltip, parts: [{ text, color, action }] },
//       { kind: "sep", text } ] }] }
//   platform  this run's link platform (linkPlatform: by itself never "other")
//   ignored   loadManifest's reason the user's file was passed over, "" for
//             none: a field here, where the status line prints its ⚠ mark
//   choices   the contract's SESSION_CHOICES, so a mod keeps no copy
//   rows      the rows that have items, as renderBar prints them. A widget's
//             parts are the contract's resolveParts: one per atom, each with
//             the action a press on it runs ("" for none)
// A failure is { v: 1, error: "<short reason>" }, still one line and exit 0.
//
// The line is at most LAYOUT_MAX characters, else the error "bar too large".
// A manifest within every limit of validateManifest can still ask for far
// more: 1000 one-cell atoms in a row, each a part carrying its widget's
// 8192-character action, are 8 MB a row (the status line prints that action
// once per widget, so it never had this). A mod would take and parse all of
// it on every tick; a real bar's line is a few thousand characters.
const LAYOUT_MAX = 1000000;
const TOO_LARGE = "bar too large";

// layoutJson(manifest, payload, raw, now, ignored) -> that object. Never throws.
// A bar too large is refused by counting, before any line is built.
function layoutJson(manifest, payload, raw, now, ignored) {
  if (!CONTRACT) return { v: 1, error: "statusline-contract.js missing" };
  if (!manifest) return { v: 1, error: "no manifest" };
  try {
    const tick = { now, raw, memo: new Map(), layout: true };
    const rows = CONTRACT.layoutBar(manifest, def => widgetReadings(def, payload, tick), now, LINK_PLATFORM, "mod")
      .filter(row => row.items.length > 0)
      .map(row => ({ items: row.items.map(item => (item.kind === "widget"
        ? { kind: "widget", id: typeof item.def.id === "string" ? item.def.id : "", state: item.widget.state, tooltip: item.widget.tooltip, parts: item.parts }
        : { kind: "sep", text: item.text })) }));
    // The least the line can be: every string as it stands (JSON only ever
    // lengthens one), and for each part the 34 characters of its keys and
    // quotes. The parts of a widget share one action string, so this costs a
    // number per part where writing the line would cost its whole length.
    let least = 0;
    for (const row of rows)
      for (const item of row.items) {
        if (item.kind === "sep") { least += item.text.length; continue; }
        least += item.id.length + item.tooltip.length;
        for (const part of item.parts) least += 34 + part.text.length + part.color.length + part.action.length;
      }
    if (least > LAYOUT_MAX) return { v: 1, error: TOO_LARGE };
    return { v: 1, platform: LINK_PLATFORM, ignored: ignored || "", choices: CONTRACT.SESSION_CHOICES, rows };
  } catch {
    return { v: 1, error: "layout failed" };
  }
}

// layoutLine(raw) -> what layout mode prints for this stdin. Text that is not
// a JSON object (nothing, half a payload, a number) is an empty payload: the
// widgets that need none still show. The limit is on the line itself, so it
// is measured once more here: quotes and backslashes are longer written out.
function layoutLine(raw) {
  try {
    let payload = null;
    try {
      payload = JSON.parse(raw);
    } catch {}
    if (!payload || typeof payload !== "object" || Array.isArray(payload)) payload = {};
    const { manifest, ignored } = loadManifest();
    const line = JSON.stringify(layoutJson(manifest, payload, raw, Date.now(), ignored));
    return line.length > LAYOUT_MAX ? JSON.stringify({ v: 1, error: TOO_LARGE }) : line;
  } catch {
    return JSON.stringify({ v: 1, error: "layout failed" });
  }
}

// For tests/engine.tests.js and tests/layout.tests.js: when required (not run
// as a program), hand over the contract functions this engine runs on, plus
// the engine's own.
if (!RUN_AS_PROGRAM)
  module.exports = CONTRACT ? Object.assign({}, CONTRACT, { renderWidget, renderBar, layoutJson, loadManifest, SENSORS, LINK_PLATFORM, pruneState, findProgram }) : {};
