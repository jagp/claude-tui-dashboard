#!/usr/bin/env node
// claudectl:// protocol handler for macOS and Linux: actuator verbs for
// statusline links. The Windows twin is claudectl-handler.ps1; both implement
// the same verbs, refusals, exit codes and dry-run shape.
// Invoked by the OS (registered by claudectl-setup.js) when a claudectl://
// link is clicked:  node claudectl-handler.js <uri>
// Plain CommonJS, no deps.
//
// URI shapes (produced by statusline.js from dashboard.json). A path travels
// without its leading slash; exactly one is put back here:
//   claudectl://open/home/you/Some%20Dir         → file manager on the folder
//   claudectl://open/home/you/Some%20Dir/f.txt   → file manager with the file selected
//   claudectl://vsexplorer/home/you/Some%20Dir   → add the folder to the current VS Code window
//   claudectl://vsexplorer/home/…/f.txt          → open the file in a tab of the current VS Code window
//   claudectl://tip/<prose>                      → informational hover target, no-op
//   claudectl://tip/<prose>/do/<encoded-action>  → confirm, then re-dispatch <encoded-action>
//   claudectl://copy/<encoded-text>              → put decoded text on the clipboard
//   claudectl://spawn/<encoded-dir>              → confirm, then new Claude session in <dir>
//   claudectl://spawn/<encoded-dir>/prompt/<encoded>  → same, with an initial prompt
//
// SECURITY POSTURE (sacred): a registered scheme is invocable by ANY web page,
// so every verb must be safe against a drive-by click:
//   children : every program is started with an argument array and no shell,
//           from the folder "/", and found only through absolute PATH entries.
//   paths : absolute, ".." resolved, no control or invisible characters.
//           Paths that would make the machine contact another host (/net,
//           /Network, /afs, any automount point not mounted yet) are refused
//           BEFORE any filesystem probe: a stat is enough to start the
//           connection. Symbolic links are followed one step at a time, each
//           step through the same check (resolveLocal).
//   open  : shows an existing local path in the file manager; no execution.
//           A file is only ever REVEALED, never opened. A folder that would
//           run when opened (a macOS package such as an .app, a Linux AppDir)
//           is revealed too; on macOS the system itself is asked, and any
//           answer but "plain folder" reveals.
//   vsexplorer : the same path guard, then `code -a <dir>` / `code -r <file>`.
//           No `code` found: the one dialog this handler shows for a failure.
//           (The .ps1 refuses "%" because cmd would expand it; no cmd here.)
//   tip   : inert by design. A "/do/<encoded-action>" tail is one of:
//             - claudectl://(open|vsexplorer|copy|spawn)/ : a dialog naming the
//               EXACT action gates the re-dispatch through this allowlist;
//             - file:///… : the same dialog, then handled as `open`. The
//               statusline may print file links where this handler is
//               installed; they are never handed to an opener, which would RUN
//               some files;
//             - https://<host>… : opened in the default browser with no
//               dialog, only as the parsed URL (https, a host, no
//               user:password), never the raw text.
//           Anything else is refused.
//   copy  : clipboard only, at most 4096 decoded characters. Text with control
//           characters other than tab and line breaks is refused: an escape
//           sequence could break out of a terminal's paste protection.
//   spawn : starts a NEW interactive Claude session, so it is confirm-gated:
//           a dialog names the directory AND the whole prompt, and Cancel is
//           the default button where the dialog tool allows one. Refused
//           outright: a folder with ";", a prompt with ; & | ` or a line
//           break, a prompt starting with "-" (a claude flag), a prompt over
//           SPAWN_PROMPT_MAX characters, and a prompt of one plain word:
//           claude runs its subcommand of that name instead of starting a
//           session (purge deletes a project's data), "--" does not stop it,
//           and later versions may add more names. "mcp list" is one argument
//           with a space in it, which claude takes as a prompt; so is text
//           after "!". A prompt that starts with "/" does run that slash
//           command, on purpose: the dialog shows it (grill Q2 wants it).
//           No dialog tool: refused.
//           The folder and prompt never appear on a command line a shell could
//           read. They travel as one token of [A-Za-z0-9_-] to this program's
//           second mode (--session <token>), which runs inside the new
//           terminal and starts claude with an argument array. That matters on
//           macOS, where Terminal TYPES the line into your login shell: fish
//           reads \' inside single quotes, so quoting alone would not hold.
//           The OS always passes a link as one argument, so no link can reach
//           the two-argument --session mode.
//   The verb list itself (CLAUDECTL_VERBS) is shared with
//   statusline-contract.js, which never prints a link to any other verb.
// Nothing here may ever delete or write files (its own log apart), or execute
// attacker-controlled command lines. Rejects exit nonzero but never surface
// error UI: a stray click must be invisible, not scary.
//
// Every real (non-dryrun) invocation appends one line (timestamp, action,
// first 120 chars of the argument) to claudectl/invocations.log beside this
// file, so ~/.claude/claudectl/invocations.log once installed. It is found
// from this file and not from the environment, because macOS starts the
// handler with a bare one. Logging failures are swallowed.
//
// Set CLAUDECTL_DRYRUN=1 to print the resolved action (including what a
// tip//do/ WOULD dispatch) instead of doing it: no UI, no side effects. A
// launch= line is the exact argument array, as JSON; an else= line is what is
// tried when the one before it fails. Only in a dryrun, for tests:
//   CLAUDECTL_OS=darwin|linux   act as that system on any machine
//   CLAUDECTL_CODE=<file>       stand-in for `code` (a missing file: not installed)
//   CLAUDECTL_LAUNCHER=<name>   force one terminal of TERMINALS

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const zlib = require("zlib");
const cp = require("child_process");

// The verbs this handler implements. statusline-contract.js and
// claudectl-handler.ps1 keep the same list; tests/engine.tests.js reads this
// line and fails if they disagree. Add a verb here, in VERB_HANDLERS below,
// in the .ps1 and in the contract, in one commit.
const CLAUDECTL_VERBS = ["open", "vsexplorer", "copy", "spawn", "tip"];

const MARKER_NAME = "claudectl-installed.json";
const LOG_DIR = path.join(__dirname, "claudectl");
const LOG_MAX_BYTES = 1024 * 1024;

const URI_MAX = 32768;          // about what Windows allows on one command line
const PATH_MAX = 4096;
const COPY_MAX = 4096;
const SPAWN_PROMPT_MAX = 500;   // the dialog must be able to show all of it
const SPAWN_DIR_MAX = 1024;     // same reason
const TIP_TARGET_MAX = 2000;    // same reason
// macOS Terminal types the command before the shell may be reading; the
// kernel then keeps only the first 1024 bytes of the line.
const TYPED_LINE_MAX = 1000;

const DRY_RUN = Boolean(process.env.CLAUDECTL_DRYRUN);
const OS = DRY_RUN && ["darwin", "linux"].includes(process.env.CLAUDECTL_OS)
  ? process.env.CLAUDECTL_OS : process.platform;

// Control characters, and characters that draw nothing or change the reading
// direction: a dialog that contains one does not show what will run.
const UNSEEN = "\\p{Cc}\\p{Cf}\\p{Cs}\\p{Zl}\\p{Zp}\\p{Default_Ignorable_Code_Point}";
const HAS_UNSEEN = new RegExp("[" + UNSEEN + "]", "u");
const HAS_CONTROL = /[\p{Cc}\p{Zl}\p{Zp}]/u;

// --- output, log ------------------------------------------------------------

// Control characters are printed as \xNN: a dryrun must not drive a terminal.
const printable = text => String(text).replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, c =>
  "\\x" + c.codePointAt(0).toString(16).padStart(2, "0"));
const out = text => { if (DRY_RUN) fs.writeSync(1, printable(text) + "\n"); };
// Python and PowerShell spell booleans this way; kept so both handlers print alike.
const bool = value => (value ? "True" : "False");

function writeLog(action, arg) {
  if (DRY_RUN) return;
  try {
    fs.mkdirSync(LOG_DIR, { recursive: true, mode: 0o700 });
    const file = path.join(LOG_DIR, "invocations.log");
    // a page that sends links in a loop must not be able to fill the disk
    let flag = "a";
    try { if (fs.statSync(file).size > LOG_MAX_BYTES) flag = "w"; } catch { /* no log yet */ }
    const now = new Date();
    const local = new Date(now.getTime() - now.getTimezoneOffset() * 60000);
    const stamp = local.toISOString().slice(0, 19).replace("T", " ");
    // one line per click: a line break in the text must not forge an entry
    const snippet = String(arg).slice(0, 120).replace(/[\p{Cc}\p{Zl}\p{Zp}]/gu, " ");
    fs.writeFileSync(file, stamp + "  " + action + "  " + snippet + "\n", { flag, mode: 0o600 });
  } catch { /* a click must never fail because a log write did */ }
}

function reject(verb, detail, rest) {
  out("rejected action=" + verb + detail);
  writeLog("reject-" + verb, rest);
  return 1;
}

// --- finding and starting programs -------------------------------------------

function isProgram(file) {
  try {
    if (!fs.statSync(file).isFile()) return false;
    fs.accessSync(file, fs.constants.X_OK);
    return true;
  } catch { return false; }
}

// First match on PATH. A relative or empty entry would mean "whatever folder
// the click happened in", so those are skipped.
function onPath(name) {
  for (const dir of String(process.env.PATH || "").split(path.delimiter)) {
    if (!path.isAbsolute(dir)) continue;
    const file = path.join(dir, name);
    if (isProgram(file)) return file;
  }
  return null;
}

function readMarker() {
  try { return JSON.parse(fs.readFileSync(path.join(__dirname, MARKER_NAME), "utf8")) || {}; }
  catch { return {}; }
}

// `code` run from inside a remote or WSL window is a stub tied to that one
// window; it is useless later, so setup must not record it.
const isRemoteCode = file => /[\\/](?:remote-cli|\.vscode-server[^\\/]*)[\\/]/.test(file);

function usualCodePlaces(system) {
  const home = os.homedir();
  if (system === "darwin") {
    const inApp = "Applications/Visual Studio Code.app/Contents/Resources/app/bin/code";
    return ["/" + inApp, path.join(home, inApp), "/opt/homebrew/bin/code", "/usr/local/bin/code"];
  }
  return ["/usr/bin/code", "/usr/local/bin/code", "/snap/bin/code", "/usr/share/code/bin/code",
    "/opt/visual-studio-code/bin/code", "/var/lib/flatpak/exports/bin/com.visualstudio.code",
    path.join(home, ".local/share/flatpak/exports/bin/com.visualstudio.code")];
}

function usualClaudePlaces() {
  const home = os.homedir();
  return [path.join(home, ".local/bin/claude"), path.join(home, ".claude/local/claude"),
    "/opt/homebrew/bin/claude", "/usr/local/bin/claude", "/usr/bin/claude"];
}

// The marker first: a click starts with the desktop's PATH, which often lacks
// what your shell has. It may be stale (an upgrade moved the program), so the
// rest is still tried.
function findCode(marker) {
  if (DRY_RUN && process.env.CLAUDECTL_CODE)
    return isProgram(process.env.CLAUDECTL_CODE) ? process.env.CLAUDECTL_CODE : null;
  const found = onPath("code");
  return [marker && marker.code, found && !isRemoteCode(found) ? found : null, ...usualCodePlaces(OS)]
    .find(file => typeof file === "string" && path.isAbsolute(file) && isProgram(file)) || null;
}
function findClaude(marker) {
  return [marker && marker.claude, onPath("claude"), ...usualClaudePlaces()]
    .find(file => typeof file === "string" && path.isAbsolute(file) && isProgram(file)) || null;
}

function childEnv() {
  const env = Object.assign({}, process.env);
  // Set in some of VS Code's and Claude's own children; inherited, they make
  // `code` run as plain Node and `claude` refuse to start.
  for (const name of ["ELECTRON_RUN_AS_NODE", "VSCODE_IPC_HOOK_CLI", "CLAUDECODE"]) delete env[name];
  return env;
}

// Run to the end. -> { ok, stdout }
function run(argv, options) {
  const result = cp.spawnSync(argv[0], argv.slice(1), Object.assign({
    shell: false, cwd: "/", env: childEnv(), encoding: "utf8", stdio: ["ignore", "pipe", "ignore"],
  }, options));
  return { ok: !result.error && result.status === 0, stdout: String(result.stdout || "").trim() };
}

// Start and leave running. -> did it start
function start(argv) {
  const child = cp.spawn(argv[0], argv.slice(1),
    { shell: false, cwd: "/", env: childEnv(), stdio: "ignore", detached: true });
  child.on("error", () => { /* reported by the missing pid */ });
  child.unref();
  return child.pid !== undefined;
}

// A plan is a list of { argv, wait }: the first that works is the one that
// counts. A step with `wait` (milliseconds) reports success by its exit code
// within that time, the others by starting.
function perform(plan) {
  if (DRY_RUN) {
    plan.forEach((step, i) => out((i ? "else=" : "launch=") + JSON.stringify(step.argv)));
    return true;
  }
  return plan.some(step => (step.wait ? run(step.argv, { timeout: step.wait }).ok : start(step.argv)));
}

// --- decoding and paths -------------------------------------------------------

// Percent-decode the way .NET's UnescapeDataString does: a sequence that is
// not valid UTF-8 stays as it is, so odd input is a strange name, not an error.
const decode = text => String(text).replace(/(?:%[0-9A-Fa-f]{2})+/g, run => {
  try { return decodeURIComponent(run); } catch { return run; }
});

// Folders where a mere stat contacts another host. macOS compares names
// without case (full Unicode folding) and HFS+ skips invisible characters, so
// the name is folded the same way before it is compared.
const NETWORK_ROOTS = {
  linux: ["/net", "/afs", "/coda", "/smb", "/.automount"],
  darwin: ["/net", "/Network", "/afs", "/System/Volumes/Data/net", "/System/Volumes/Data/Network", "/.automount",
    // not network, but they name a file by number, past every check on its name
    "/.vol", "/.file"],
};
const foldName = name => name.normalize("NFD").replace(/[\p{Cf}\p{Default_Ignorable_Code_Point}]/gu, "")
  .toUpperCase().toLowerCase().normalize("NFD");
const isAtOrUnder = (file, root) => file === root || file.startsWith(root === "/" ? "/" : root + "/");

function underNetworkRoot(file, system) {
  const fold = system === "darwin" ? foldName : text => text;
  return (NETWORK_ROOTS[system] || []).some(root => isAtOrUnder(fold(file), fold(root)));
}

// The mount table as [{ point, type }], in mount order (a later entry on the
// same folder hides the earlier one), or null when it cannot be read. Reading
// it touches no mounted filesystem.
function readMounts(system) {
  try {
    if (system === "linux")
      return parseMountinfo(fs.readFileSync("/proc/self/mountinfo", "utf8"));
    if (process.platform !== "darwin") return null;       // a dryrun on another machine
    const listed = run(["/sbin/mount"], { timeout: 3000 });
    return listed.ok ? parseMacMounts(listed.stdout) : null;
  } catch { return null; }
}
const unescapeOctal = text => text.replace(/\\([0-7]{3})/g, (_, digits) => String.fromCharCode(parseInt(digits, 8)));
const parseMountinfo = text => text.split("\n").filter(Boolean).map(line => {
  const [left, right] = line.split(" - ");
  return { point: unescapeOctal(left.split(" ")[4]), type: right.split(" ")[0] };
});
const parseMacMounts = text => text.split("\n").map(line => /^.* on (\/.*) \(([^,)]+)/.exec(line))
  .filter(Boolean).map(m => ({ point: m[1], type: m[2] }));

// Would using this path make the automounter fetch something? True when the
// innermost mount that holds it is an automount point. A share that is ALREADY
// mounted passes: someone with the right to mount chose that host, a web page
// cannot name a new one. `asParent`: only the folders above the path count
// (an lstat of the automount point itself starts nothing). On macOS names are
// compared the way its file systems do, as in underNetworkRoot.
function wouldAutomount(file, mounts, asParent, system) {
  const fold = system === "darwin" ? foldName : text => text;
  const name = fold(file);
  let inner = null;
  for (const mount of mounts || []) {
    const point = fold(mount.point);
    if (!isAtOrUnder(name, point) || (asParent && name === point && mount.type === "autofs")) continue;
    if (!inner || point.length >= inner.point.length) inner = { point, type: mount.type };
  }
  return Boolean(inner) && inner.type === "autofs";
}

// One encoded path from a link -> { path } or { reason, path }. Text only: the
// filesystem is not touched here.
function parsePath(raw, system) {
  const text = decode(raw);
  const shown = "/" + text.replace(/^\/+/, "");
  if (HAS_CONTROL.test(text)) return { reason: "control-characters", path: shown };
  if (text.length > PATH_MAX) return { reason: "too-long", path: shown.slice(0, 120) };
  if (/^\/*\\\\/.test(text)) return { reason: "network-path", path: shown };   // \\host\share: no such thing here
  const file = path.posix.normalize(shown).replace(/(.)\/+$/, "$1");
  if (underNetworkRoot(file, system)) return { reason: "network-path", path: file };
  return { path: file };
}

// Follow a path to the file it really names, one component at a time, with the
// network check before every probe. A plain realpath() would walk a symbolic
// link into /net before anyone could object.
// -> { real, isDir, isFile } | { missing: true } | { reason }
function resolveLocal(file, system, mounts) {
  // macOS serves /home from the automounter by default; without the mount
  // table there is no telling whether it is in use.
  const refused = (name, asParent) => underNetworkRoot(name, system) || wouldAutomount(name, mounts, asParent, system) ||
    (system === "darwin" && !mounts && isAtOrUnder(foldName(name), "/home"));
  if (refused(file, false)) return { reason: "network-path" };
  let pending = file.split("/").filter(Boolean), at = "/", links = 0;
  while (pending.length) {
    const name = pending.shift();
    if (name === ".") continue;
    if (name === "..") { at = path.posix.dirname(at); continue; }
    const next = path.posix.join(at, name);
    if (refused(next, true)) return { reason: "network-path" };
    let info;
    try { info = fs.lstatSync(next); } catch { return { missing: true }; }
    if (!info.isSymbolicLink()) { at = next; continue; }
    if (++links > 40) return { missing: true };
    const target = fs.readlinkSync(next);
    if (target.startsWith("/")) at = "/";
    pending = target.split("/").filter(Boolean).concat(pending);
  }
  if (refused(at, false)) return { reason: "network-path" };
  try {
    const info = fs.statSync(at);
    return { real: at, isDir: info.isDirectory(), isFile: info.isFile() };
  } catch { return { missing: true }; }
}

// --- the file manager -----------------------------------------------------------

// Would opening this FOLDER run something? macOS packages (.app and every
// other bundle) launch or open in their own program; ROX-style file managers
// run an AppDir. True means: reveal it instead.
const PACKAGE_NAME = /\.(?:app|appdir|appex|bundle|framework|plugin|kext|prefpane|component|qlgenerator|mdimporter|saver|service|workflow|action|wflow|pkg|mpkg|xpc|scptd|osax|dictionary|xcodeproj|xcworkspace|playground|terminal|command|tool|savedsearch|download|rtfd|webarchive|photoslibrary|musiclibrary|sparsebundle)$/i;
const ASK_FINDER = [
  'ObjC.import("AppKit");',
  'function run(argv) { return $.NSWorkspace.sharedWorkspace.isFilePackageAtPath($(argv[0])) ? "package" : "folder"; }',
];
function wouldRun(dir) {
  if (PACKAGE_NAME.test(dir)) return true;
  for (const inside of ["Contents", "AppRun", "Info.plist"])
    try { fs.lstatSync(path.posix.join(dir, inside)); return true; } catch { /* not there: good */ }
  if (OS !== "darwin" || process.platform !== "darwin") return false;
  // A package can also be marked by an attribute or by the program that owns
  // its extension, which only the system knows. No clear answer: reveal.
  const answer = run(["/usr/bin/osascript", "-l", "JavaScript", "-e", ASK_FINDER.join("\n"), dir], { timeout: 10000 });
  return !(answer.ok && answer.stdout === "folder");
}

// file:// URI in which only letters, digits and /._~- are bare: nothing gdbus
// (GVariant text) or dbus-send (commas separate array items) reads as syntax.
const fileUri = file => "file://" + Array.from(Buffer.from(file, "utf8")).map(byte => {
  const c = String.fromCharCode(byte);
  return /[A-Za-z0-9/._~-]/.test(c) ? c : "%" + byte.toString(16).toUpperCase().padStart(2, "0");
}).join("");

// The desktop's own file manager, over D-Bus: method is ShowFolders or ShowItems.
function fileManagerSteps(method, file) {
  const name = "org.freedesktop.FileManager1", object = "/org/freedesktop/FileManager1";
  const steps = [];
  const gdbus = onPath("gdbus"), dbusSend = onPath("dbus-send");
  if (gdbus) steps.push({ wait: 15000, argv: [gdbus, "call", "--session", "--timeout", "10", "--dest", name,
    "--object-path", object, "--method", name + "." + method, "['" + fileUri(file) + "']", ""] });
  if (dbusSend) steps.push({ wait: 15000, argv: [dbusSend, "--session", "--print-reply", "--reply-timeout=10000",
    "--dest=" + name, "--type=method_call", object, name + "." + method, "array:string:" + fileUri(file), "string:"] });
  return steps;
}

// The desktop's opener, for a FOLDER or an https URL only. It runs whatever is
// registered for the thing it is given, so it must never be given a file.
function openerSteps(target) {
  const xdgOpen = onPath("xdg-open"), gio = onPath("gio");
  if (xdgOpen) return [{ argv: [xdgOpen, target] }];
  return gio ? [{ argv: [gio, "open", target] }] : [];
}

function openFolderPlan(dir) {
  if (OS === "darwin") return [{ argv: ["/usr/bin/open", "-a", "Finder", dir] }];
  return fileManagerSteps("ShowFolders", dir).concat(openerSteps(dir));
}

function revealPlan(file) {
  if (OS === "darwin") return [{ argv: ["/usr/bin/open", "-R", file] }];
  let parent = path.posix.dirname(file);
  while (parent !== "/" && wouldRun(parent)) parent = path.posix.dirname(parent);
  return fileManagerSteps("ShowItems", file).concat(openerSteps(parent));
}

// --- dialogs ----------------------------------------------------------------------

// The text arrives as an argument, never inside the script.
const CONFIRM_SCRIPT = [
  "on run argv",
  "  try",
  "    tell current application to activate",
  "  end try",
  '  set theReply to display dialog (item 1 of argv) with title "claudectl" buttons {"Cancel", "Run"} default button "Cancel" cancel button "Cancel" with icon caution',
  "  return button returned of theReply",
  "end run",
];
const NOTICE_SCRIPT = [
  "on run argv",
  "  try",
  "    tell current application to activate",
  "  end try",
  '  display dialog (item 1 of argv) with title "claudectl" buttons {"OK"} default button "OK" with icon note',
  "end run",
];
const osascript = (lines, args) => ["/usr/bin/osascript"].concat(...lines.map(line => ["-e", line]), args);

// Both tools can format their text, which could hide words. zenity shows it as
// it is with --no-markup (which also turns its backslash escapes off). kdialog
// has no such option: it reads \n and \\, so a backslash is doubled, and it
// guesses whether text is HTML, so it always gets HTML with the text escaped.
// Runs of 80 characters without a space are broken so nothing runs off the
// side of the screen.
const breakLongWords = text => text.replace(/\S{80}(?=\S)/gu, "$&\n");
const zenityText = text => "--text=" + breakLongWords(text);
const kdialogText = text => "<qt>" + breakLongWords(text).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;").replace(/\\/g, "\\\\").replace(/\n/g, "<br/>") + "</qt>";

// kind: "confirm" | "notice" -> argv, or null when this desktop has no dialog tool
function dialogArgv(kind, text) {
  if (OS === "darwin") return osascript(kind === "confirm" ? CONFIRM_SCRIPT : NOTICE_SCRIPT, [breakLongWords(text)]);
  const zenity = onPath("zenity"), kdialog = onPath("kdialog");
  if (zenity) return [zenity, kind === "confirm" ? "--question" : "--info", "--title=claudectl", "--no-markup", "--width=480"]
    .concat(kind === "confirm" ? ["--default-cancel", "--ok-label=Run", "--cancel-label=Cancel"] : [], zenityText(text));
  if (kdialog) return [kdialog, "--title", "claudectl", ...(kind === "confirm" ? ["--yes-label", "Run", "--no-label", "Cancel", "--warningyesno"] : ["--msgbox"]), kdialogText(text)];
  return null;
}

// "yes" only on an explicit yes; "none" when there is no way to ask.
function confirmDialog(text) {
  const argv = dialogArgv("confirm", text);
  if (!argv) return "none";
  const answer = run(argv);
  return answer.ok && (OS !== "darwin" || answer.stdout === "Run") ? "yes" : "no";
}
function noticeDialog(text) {
  const argv = dialogArgv("notice", text);
  if (argv) run(argv);
}

// --- spawn: a new terminal running claude --------------------------------------

// Folder + prompt <-> one token of [A-Za-z0-9_-], see the header. Compressed
// so that a 500-character prompt still fits the typed line on macOS.
const packSession = session => zlib.deflateRawSync(Buffer.from(JSON.stringify(session), "utf8"), { level: 9 })
  .toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
const unpackSession = token => JSON.parse(zlib.inflateRawSync(
  Buffer.from(token.replace(/-/g, "+").replace(/_/g, "/"), "base64"), { maxOutputLength: 65536 }).toString("utf8"));

// Each terminal's own way to take a command as separate arguments (never the
// one-string form some of them also have, which goes through a shell).
// In order of preference: the desktop's own choice first.
const TERMINALS = [
  ["xdg-terminal-exec", []],
  ["x-terminal-emulator", ["-e"]],
  ["gnome-terminal", ["--"]],
  ["ptyxis", ["--"]],
  ["konsole", ["-e"]],
  ["xfce4-terminal", ["-x"]],
  ["kitty", []],
  ["alacritty", ["-e"]],
  ["wezterm", ["start", "--"]],
  ["ghostty", ["-e"]],
  ["foot", []],
  ["xterm", ["-e"]],
];

// -> { name, argv } (argv to put in front of the command) or null
function findTerminal() {
  const forced = DRY_RUN && TERMINALS.find(([name]) => name === process.env.CLAUDECTL_LAUNCHER);
  if (forced) return { name: forced[0], argv: [onPath(forced[0]) || forced[0], ...forced[1]] };
  for (const [name, before] of TERMINALS) {
    const file = onPath(name);
    if (!file) continue;
    if (name === "x-terminal-emulator") {
      // Debian's alias: use the terminal behind it in its own form if known
      let real = file;
      try { real = fs.realpathSync(file); } catch { /* keep the alias */ }
      const known = TERMINALS.find(([other]) => other === path.basename(real));
      if (known) return { name: known[0], argv: [real, ...known[1]] };
    }
    return { name, argv: [file, ...before] };
  }
  return null;
}

// Terminal.app has no argument-list form: it types one line into the login
// shell. Every word of it is `quoted form of`, and only the install paths
// (checked in spawnPlan) and a token of safe characters are ever in it.
const TERMINAL_SCRIPT = [
  "on run argv",
  '  set theLine to ""',
  "  repeat with anArgument in argv",
  '    set theLine to theLine & quoted form of (contents of anArgument) & " "',
  "  end repeat",
  '  tell application "Terminal"',
  "    activate",
  "    do script theLine",
  "  end tell",
  "end run",
];

// -> { launcher, plan } or { reason }
function spawnPlan(session) {
  const command = [process.execPath, __filename, "--session", packSession(session)];
  if (OS === "darwin") {
    if (command.some(word => /['\\!]/.test(word) || HAS_UNSEEN.test(word))) return { reason: "unsafe-install-path" };
    if (Buffer.byteLength(command.join("' '"), "utf8") + 3 > TYPED_LINE_MAX) return { reason: "prompt-too-long" };
    // long enough to answer the question macOS asks the first time (may it control Terminal?)
    return { launcher: "Terminal", plan: [{ argv: osascript(TERMINAL_SCRIPT, command), wait: 120000 }] };
  }
  const terminal = findTerminal();
  if (!terminal) return { reason: "no-terminal" };
  return { launcher: terminal.name, plan: [{ argv: terminal.argv.concat(command) }] };
}

// Second mode, inside the new terminal: start claude with an argument array.
// Checked again: this end trusts nobody either.
function runSession(token) {
  let session;
  try { session = unpackSession(token); } catch { return Promise.resolve(1); }
  const { dir, prompt } = session || {};
  if (typeof dir !== "string" || !path.isAbsolute(dir) || (prompt !== null && typeof prompt !== "string") ||
      spawnRefusal(dir, prompt)) return Promise.resolve(1);
  const claude = findClaude(readMarker());
  const env = childEnv();
  env.PWD = dir;
  // claude may itself be a Node script; the desktop's PATH may have no node
  env.PATH = [env.PATH, path.dirname(process.execPath)].filter(Boolean).join(path.delimiter);
  const failed = why => new Promise(resolve => {
    // the window closes when this program ends: leave time to read
    process.stdout.write(why + "\nPress Enter to close.\n");
    process.stdin.resume();
    process.stdin.once("data", () => resolve(1));
    process.stdin.once("end", () => resolve(1));
  }).then(code => { process.stdin.pause(); return code; });
  if (!claude) return failed("Cannot find the claude command. Run activate-dashboard again after you install Claude Code.");
  return new Promise(resolve => {
    process.on("SIGINT", () => { /* Ctrl+C belongs to claude */ });
    const child = cp.spawn(claude, prompt ? [prompt] : [], { shell: false, cwd: dir, env, stdio: "inherit" });
    child.on("error", error => resolve(failed("Cannot start " + claude + ": " + error.message)));
    child.on("exit", code => resolve(code === null ? 1 : code));
  });
}

// Why a folder + cleaned prompt may not run, or null. Shared by the verb and
// by the second mode, so the two ends cannot disagree.
function spawnRefusal(dir, prompt) {
  if (dir.includes(";") || HAS_UNSEEN.test(dir) || dir.length > SPAWN_DIR_MAX) return "unsafe-dir";
  if (!prompt) return null;
  if (/[;&|`\r\n]/.test(prompt)) return "unsafe-prompt";
  if (prompt.startsWith("-")) return "prompt-flag";
  if (prompt.length > SPAWN_PROMPT_MAX) return "prompt-too-long";
  if (/^[a-z][a-z0-9_-]*$/i.test(prompt)) return "prompt-is-command";
  return null;
}

// --- the verbs -----------------------------------------------------------------------

// The path checks open, vsexplorer and spawn share. -> { path, found } or the
// exit code of a refusal.
function checkedPath(verb, raw, rest) {
  const parsed = parsePath(raw, OS);
  if (parsed.reason) return reject(verb, " reason=" + parsed.reason + " path=" + parsed.path, rest);
  const found = resolveLocal(parsed.path, OS, readMounts(OS));
  if (found.reason) return reject(verb, " reason=" + found.reason + " path=" + parsed.path, rest);
  return { path: parsed.path, found };
}

const VERB_HANDLERS = {
  open(rest) {
    const checked = checkedPath("open", rest, rest);
    if (typeof checked === "number") return checked;
    const { found } = checked;
    out("action=open path=" + checked.path + " dir=" + bool(found.isDir) + " file=" + bool(!found.missing && !found.isDir));
    // Nonexistent path: do nothing (never surface an error UI from a click).
    if (found.missing) { writeLog("open", checked.path); return 0; }
    // What was checked is what is opened: the resolved path, not the link to it.
    const folder = found.isDir && !wouldRun(found.real);
    writeLog(folder ? "open" : "reveal", checked.path);
    perform(folder ? openFolderPlan(found.real) : revealPlan(found.real));
    return 0;
  },

  vsexplorer(rest) {
    const checked = checkedPath("vsexplorer", rest, rest);
    if (typeof checked === "number") return checked;
    const { found } = checked;
    const shape = "action=vsexplorer path=" + checked.path + " dir=" + bool(found.isDir) + " file=" + bool(found.isFile);
    // Neither a folder nor a regular file (a device or a pipe would hang the
    // editor): does nothing, exactly as a path that does not exist.
    if (!found.isDir && !found.isFile) { out(shape); return 0; }
    const code = findCode(readMarker());
    if (!code) {
      out("rejected action=vsexplorer reason=no-code path=" + checked.path);
      writeLog("reject-vsexplorer-no-code", checked.path);
      if (!DRY_RUN) noticeDialog("VS Code's `code` command was not found, so this link cannot open:\n\n" + checked.path +
        "\n\nIn VS Code, run \"Shell Command: Install 'code' command in PATH\" from the Command Palette, then run activate-dashboard again.");
      return 1;
    }
    out(shape);
    writeLog("vsexplorer", checked.path);
    // a folder is added to the window, a file opens in it (Q6)
    perform([{ argv: [code, found.isDir ? "-a" : "-r", checked.path] }]);
    return 0;
  },

  tip(rest, depth) {
    // The encoded action is encodeURIComponent output (contains no raw "/"),
    // so the segment after the LAST "/do/" is exactly the action even when
    // the prose itself contains "/do/".
    const at = rest.lastIndexOf("/do/");
    if (at < 0) {
      out("action=tip tooltip=" + rest);
      writeLog("tip", rest);
      return 0;
    }
    let target = decode(rest.slice(at + 4));
    if (HAS_UNSEEN.test(target)) return reject("tip", " do=" + target + " reason=control-characters", rest);

    if (/^https:/i.test(target)) {
      // Both checks: new URL() alone would also take https:example.com and
      // https:\\host, and the pattern alone would miss what the parser sees.
      let url = null;
      try { url = new URL(target); } catch { /* not a URL */ }
      if (!url || url.protocol !== "https:" || !url.hostname || url.username || url.password ||
          !/^https:\/\/[^/?#\s@\\]+([/?#]|$)/i.test(target))
        return reject("tip", " do=" + target + " reason=bad-https", rest);
      out("action=tip do=" + target);
      out("action=browse url=" + url.href);
      writeLog("browse", url.href);
      perform(OS === "darwin" ? [{ argv: ["/usr/bin/open", url.href] }] : openerSteps(url.href));
      return 0;
    }

    // Anything else must be one of this handler's own verbs, except tip
    // itself (a tip inside a tip would only nest confirms), or a local file.
    const verbs = CLAUDECTL_VERBS.filter(verb => verb !== "tip").join("|");
    if (!new RegExp("^(?:claudectl://(?:" + verbs + ")/|file:///)", "i").test(target))
      return reject("tip", " do=" + target, rest);
    if (target.length > TIP_TARGET_MAX) return reject("tip", " reason=too-long", rest);
    out("action=tip do=" + target);
    writeLog("tip", rest);
    if (!DRY_RUN) {
      const answer = confirmDialog("Run this action?\n\n" + target);
      if (answer === "none") { writeLog("reject-tip-no-dialog", rest); return 1; }
      if (answer !== "yes") return 0;                      // declined is not an error
    }
    target = target.replace(/^file:\/\/\/+/i, "claudectl://open/");
    return dispatch(target, depth + 1);
  },

  copy(rest) {
    const text = decode(rest);
    if (text.length > COPY_MAX) return reject("copy", " reason=too-long chars=" + text.length, rest);
    if (/[^\P{Cc}\t\r\n]/u.test(text)) return reject("copy", " reason=control-characters", rest);
    out("action=copy chars=" + text.length);
    const steps = clipboardPlan();
    if (DRY_RUN) { perform(steps); return 0; }
    writeLog("copy", text);
    // xclip, xsel and wl-copy stay alive to serve the clipboard: their output
    // must not be a pipe, or this program would wait for them.
    const env = Object.assign(childEnv(), OS === "darwin" ? { LC_CTYPE: "UTF-8" } : {});   // pbcopy reads bytes by locale
    return steps.some(step => run(step.argv,
      { input: text, env, stdio: ["pipe", "ignore", "ignore"], timeout: 5000 }).ok) ? 0 : 1;
  },

  spawn(rest) {
    // Optional trailing "/prompt/<encoded-prompt>". The encoded prompt is
    // encodeURIComponent output (no raw "/"), so a slash after the last
    // "/prompt/" means that segment was part of the directory path.
    let encDir = rest, prompt = null;
    const at = rest.lastIndexOf("/prompt/");
    if (at >= 0 && !rest.slice(at + 8).includes("/")) {
      encDir = rest.slice(0, at);
      prompt = decode(rest.slice(at + 8));
    }
    const parsed = parsePath(encDir, OS);
    if (parsed.reason) return reject("spawn", " reason=" + parsed.reason + " path=" + parsed.path, rest);
    // Refusals before the folder is probed, in two passes, because the cleanup
    // changes the text: ; & | ` and line breaks on the decoded prompt (cleanup
    // would hide a line break), the rest on the cleaned one (a leading quote
    // must not hide a "-"). Cleanup: quotes and unseen characters become spaces.
    let refusal = spawnRefusal(parsed.path, null);
    if (!refusal && prompt !== null && /[;&|`\r\n]/.test(prompt)) refusal = "unsafe-prompt";
    if (prompt !== null) prompt = prompt.replace(new RegExp("[\"\\u2018-\\u201F" + UNSEEN + "]", "gu"), " ").trim() || null;
    refusal = refusal || spawnRefusal(parsed.path, prompt);
    if (refusal) return reject("spawn", " reason=" + refusal, rest);
    const found = resolveLocal(parsed.path, OS, readMounts(OS));
    if (found.reason) return reject("spawn", " reason=" + found.reason + " path=" + parsed.path, rest);
    if (!found.isDir) return reject("spawn", " reason=no-such-dir path=" + parsed.path, rest);

    const session = { dir: parsed.path, prompt };
    const launch = spawnPlan(session);
    if (launch.reason) return reject("spawn", " reason=" + launch.reason, rest);
    // The dialog names the folder AND the whole prompt (grill Q2): a click
    // never starts a session with text the person did not see.
    let confirm = "Start a new Claude session in " + session.dir + "?";
    if (prompt) confirm += "\n\nIt will start with this prompt:\n\n" + prompt;
    out("action=spawn dir=" + session.dir + " prompt=" + (prompt || "(none)") + " launcher=" + launch.launcher);
    out("confirm=" + confirm.replace(/\n/g, "\\n"));
    if (DRY_RUN) { perform(launch.plan); return 0; }
    const answer = confirmDialog(confirm);
    if (answer === "none") { writeLog("reject-spawn-no-dialog", rest); return 1; }
    if (answer !== "yes") return 0;                        // declined is not an error
    writeLog("spawn", session.dir);
    return perform(launch.plan) ? 0 : 1;
  },
};

function clipboardPlan() {
  if (OS === "darwin") return [{ argv: ["/usr/bin/pbcopy"] }];
  const steps = [];
  const add = (name, args) => { const file = onPath(name); if (file) steps.push({ argv: [file, ...args] }); };
  if (process.env.WAYLAND_DISPLAY) add("wl-copy", ["--type", "text/plain"]);
  if (process.env.DISPLAY) {
    add("xclip", ["-selection", "clipboard", "-in"]);
    add("xsel", ["--clipboard", "--input"]);
  }
  return steps;
}

// Parse and dispatch one claudectl:// URI. Returns the process exit code.
// tip//do/ comes back through here, so the allowlist and every guard apply to
// the inner action exactly as they would to a directly clicked link.
function dispatch(uri, depth) {
  if (depth > 1) return 1;                                 // tip/do targets cannot themselves recurse
  // Tolerate 0-3 slashes after the colon (URI normalizers vary).
  const m = uri.length <= URI_MAX && /^claudectl:\/{0,3}([A-Za-z]+)\/(.+)$/i.exec(uri);
  if (!m) { out("rejected malformed uri=" + uri.slice(0, 200)); return 1; }
  const verb = m[1].toLowerCase(), rest = m[2];
  if (!CLAUDECTL_VERBS.includes(verb)) return reject(verb, "", rest);
  return VERB_HANDLERS[verb](rest, depth);
}

async function main(args) {
  if (args.length === 2 && args[0] === "--session") return runSession(args[1]);
  if (args.length !== 1 || !["darwin", "linux"].includes(OS)) return 1;
  return dispatch(args[0], 0);
}

// Run as a program, or require()d by claudectl-setup.js and the tests, which
// only want the functions.
if (require.main === module) {
  // Never let an exception surface anything from a stray click.
  main(process.argv.slice(2)).catch(() => 1).then(code => { process.exitCode = code; });
} else {
  module.exports = { CLAUDECTL_VERBS, VERB_HANDLERS, MARKER_NAME, TERMINALS, CONFIRM_SCRIPT, NOTICE_SCRIPT, TERMINAL_SCRIPT, ASK_FINDER,
    onPath, isProgram, run, childEnv, readMarker, findCode, findClaude, findTerminal, isRemoteCode, usualCodePlaces, usualClaudePlaces,
    decode, parsePath, resolveLocal, parseMountinfo, parseMacMounts, packSession, unpackSession, spawnRefusal,
    zenityText, kdialogText };
}
