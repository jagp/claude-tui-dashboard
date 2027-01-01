#!/usr/bin/env node
// Installs, removes or checks the claudectl:// protocol on macOS and Linux
// (idempotent; user-level, no admin). The Windows twins are
// claudectl-register.ps1 and claudectl-unregister.ps1.
//
//   node claudectl-setup.js install   [--dest <folder>]
//   node claudectl-setup.js uninstall [--dest <folder>]
//   node claudectl-setup.js status    [--dest <folder>]
//
// <folder> is where the statusline lives: ~/.claude unless given.
//
// install:
//   1. Caches the currently-live statusline (once) so uninstall can restore
//      it, unless it is the dashboard's own (isDashboardStatusline). This runs
//      even where the handler then declines: the statusline is still replaced
//      there, so it still needs a restore point.
//   2. Checks the machine: WSL, no desktop or a missing tool stops here
//   3. Copies claudectl-handler.js and this file into <folder>
//   4. Registers the scheme:
//        macOS  a small app, ~/Applications/claudectl.app (with --dest: in
//               that folder), because macOS hands links to apps only
//        Linux  ~/.local/share/applications/claudectl.desktop, made the
//               default for x-scheme-handler/claudectl
//      and asks the system whether it took
//   5. Writes the marker claudectl-installed.json LAST. statusline.js prints
//      claudectl:// links only while the marker is beside it, so a half-done
//      install never leaves links that nothing answers.
// uninstall takes the marker away FIRST for the same reason, then reverses the
// rest; the dashboard.json you designed is never touched.
//
// Exit codes: 0 done (status: healthy) · 1 failed (status: not healthy) ·
// 2 wrong usage · 3 declined: this machine cannot use the handler, the
// dashboard works without it (folder links are plain file:// links).

"use strict";

const fs = require("fs");
const os = require("os");
const path = require("path");
const H = require("./claudectl-handler.js");

const FILES = ["claudectl-handler.js", "claudectl-setup.js"];
const DESKTOP_NAME = "claudectl.desktop";
const MIME = "x-scheme-handler/claudectl";
const BUNDLE_ID = "local.claude-tui-dashboard.claudectl";
const LSREGISTER = "/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister";

class SetupError extends Error {
  constructor(message, code) { super(message); this.code = code || 1; }
}
const say = text => process.stdout.write(text + "\n");
const exists = file => { try { fs.lstatSync(file); return true; } catch { return false; } };
const removeFile = file => { if (exists(file)) fs.unlinkSync(file); };
const removeIfEmpty = dir => { try { fs.rmdirSync(dir); } catch { /* not there, or in use */ } };
const readText = file => { try { return fs.readFileSync(file, "utf8"); } catch { return null; } };
const sameFile = (a, b) => { try { return fs.realpathSync(a) === fs.realpathSync(b); } catch { return false; } };

// --- the statusline that was there before -------------------------------------

// Is this statusline file the dashboard's own deployed copy? The same rule as
// Test-DashboardStatusline in claudectl-register.ps1: the marker line, or, for
// copies older than the marker, any claudectl:// link text. A copy of the
// dashboard must never become the "previous statusline", or deactivate would
// "restore" the dashboard itself.
function isDashboardStatusline(file) {
  const text = readText(file);
  return text !== null && (text.includes("claude-tui-dashboard:deployed-statusline") || text.includes("claudectl://"));
}

const statuslineIn = dest => path.join(dest, "statusline.js");
const backupIn = dest => path.join(dest, "statusline.js.pre-claudectl.bak");

// Save-PreviousStatusline of the .ps1: written only once, so the restore point
// stays the genuine earlier statusline. -> did it write the cache
function savePreviousStatusline(dest) {
  const live = statuslineIn(dest), backup = backupIn(dest);
  if (!fs.existsSync(live) || exists(backup) || isDashboardStatusline(live)) return false;
  fs.copyFileSync(live, backup, fs.constants.COPYFILE_EXCL);
  return true;
}

// Restore-PreviousStatusline of the .ps1. -> which case ran:
//   discarded+…  the cache was itself the dashboard: deleted, not a restore point
//   …restored    moved back; the dashboard's rules file and default bar go too
//   …none        no cache: everything stays, because settings.json may still
//                run statusline.js; the deactivate skill removes both together
function restorePreviousStatusline(dest) {
  const backup = backupIn(dest), outcome = [];
  if (exists(backup) && isDashboardStatusline(backup)) { fs.unlinkSync(backup); outcome.push("discarded"); }
  if (exists(backup)) {
    fs.renameSync(backup, statuslineIn(dest));
    for (const name of ["statusline-contract.js", "dashboard.default.json"]) removeFile(path.join(dest, name));
    outcome.push("restored");
  } else outcome.push("none");
  return outcome.join("+");
}

// --- this machine ---------------------------------------------------------------

// In WSL the terminal is a Windows program, so a click goes to Windows and a
// handler registered inside Linux never hears of it.
const isWsl = () => Boolean(process.env.WSL_DISTRO_NAME) || /microsoft/i.test(os.release());

// Throws a SetupError that says what is missing.
function checkMachine() {
  if (process.platform === "win32")
    throw new SetupError("On Windows run claudectl-register.ps1 instead.", 3);
  if (process.platform === "darwin") {
    const missing = ["/usr/bin/osacompile", "/usr/bin/osascript", "/usr/bin/plutil", "/usr/bin/codesign", LSREGISTER]
      .filter(file => !H.isProgram(file));
    if (missing.length) throw new SetupError("Missing from this Mac: " + missing.join(", "), 1);
    return;
  }
  if (process.platform !== "linux") throw new SetupError("There is no click handler for " + process.platform + ".", 3);
  if (isWsl())
    throw new SetupError("This is WSL. Your terminal runs on Windows, so clicks go to Windows and a handler installed here would never run.\n" +
      "The dashboard works without it. To get clicks, install the plugin in Claude Code on Windows.", 3);
  if (!process.env.DISPLAY && !process.env.WAYLAND_DISPLAY)
    throw new SetupError("No desktop session here (neither DISPLAY nor WAYLAND_DISPLAY is set), so there is nothing to click with.\n" +
      "Over SSH, clicks happen on the computer you sit at, not on this one. The dashboard works without the handler.", 3);
  if (!H.onPath("xdg-mime") && !H.onPath("gio"))
    throw new SetupError("Neither xdg-mime nor gio was found, so the link type cannot be registered.\n" +
      "Install the package xdg-utils, then run this again.", 1);
}

// The node a click will run. process.execPath can be a versioned folder that
// the next upgrade deletes, so an unversioned name for the same program wins.
function stableNode() {
  return ["/opt/homebrew/bin/node", "/usr/local/bin/node", "/usr/bin/node"].find(file => sameFile(file, process.execPath)) || process.execPath;
}

// --- Linux ------------------------------------------------------------------------

const xdgFolder = (name, fallback) => {
  const value = process.env[name];
  return value && path.isAbsolute(value) ? value : path.join(os.homedir(), fallback);
};
const dataHome = () => xdgFolder("XDG_DATA_HOME", ".local/share");
const configHome = () => xdgFolder("XDG_CONFIG_HOME", ".config");
const desktopFile = () => path.join(dataHome(), "applications", DESKTOP_NAME);

// One word of an Exec line (desktop entry specification, "The Exec key").
// Quoted only when it must be: xdg-open on a desktop it does not know splits
// this line at spaces and does not understand quotes at all.
function execWord(word) {
  let text = word;
  if (/[\s"'\\><~|&;$*?#()`]/.test(word))
    text = ('"' + word.replace(/["`$\\]/g, "\\$&") + '"').replace(/\\/g, "\\\\");   // the word, then the file format's own escape
  return text.replace(/%/g, "%%");
}

const desktopEntry = (node, handler) => ["[Desktop Entry]", "Type=Application", "Name=Claude Control (claudectl)",
  "Comment=Answers clicks on claude-tui-dashboard links", "Exec=" + execWord(node) + " " + execWord(handler) + " %u",
  "NoDisplay=true", "Terminal=false", "StartupNotify=false", "MimeType=" + MIME + ";", ""].join("\n");

function refreshDesktopDatabase() {
  const tool = H.onPath("update-desktop-database");
  if (tool) H.run([tool, path.dirname(desktopFile())], { timeout: 15000 });
}

// Which .desktop file the desktop says answers claudectl:// links ("" = none).
function linuxDefault() {
  const xdgMime = H.onPath("xdg-mime"), gio = H.onPath("gio");
  const answer = xdgMime ? H.run([xdgMime, "query", "default", MIME], { timeout: 15000 })
    : gio ? H.run([gio, "mime", MIME], { timeout: 15000 }) : { stdout: "" };
  const found = /[^\s:;]+\.desktop/.exec(answer.stdout);
  return found ? found[0] : "";
}

function registerLinux(node, handler) {
  fs.mkdirSync(path.dirname(desktopFile()), { recursive: true });
  fs.mkdirSync(configHome(), { recursive: true });
  fs.writeFileSync(desktopFile(), desktopEntry(node, handler));
  refreshDesktopDatabase();
  const xdgMime = H.onPath("xdg-mime");
  H.run(xdgMime ? [xdgMime, "default", DESKTOP_NAME, MIME] : [H.onPath("gio"), "mime", MIME, DESKTOP_NAME], { timeout: 15000 });
  if (linuxDefault() !== DESKTOP_NAME)
    throw new SetupError("The desktop did not accept " + DESKTOP_NAME + " as the program for claudectl:// links.");
  return desktopFile();
}

// xdg-mime has no "undo": take our name out of the lists it (or gio, or KDE)
// may have written, and leave every other line as it is.
function forgetMimeDefault() {
  const lists = [];
  for (const dir of [configHome(), path.join(dataHome(), "applications")]) {
    let names = [];
    try { names = fs.readdirSync(dir); } catch { /* no such folder */ }
    names.filter(name => /^(?:.+-)?mimeapps\.list$|^defaults\.list$/.test(name)).forEach(name => lists.push(path.join(dir, name)));
  }
  for (const file of lists) {
    const before = readText(file);
    if (before === null || !before.includes(MIME)) continue;
    const after = before.split("\n").map(line => {
      if (!line.startsWith(MIME + "=")) return line;
      const others = line.slice(MIME.length + 1).split(";").map(name => name.trim()).filter(name => name && name !== DESKTOP_NAME);
      return others.length ? MIME + "=" + others.join(";") + ";" : null;
    }).filter(line => line !== null).join("\n");
    if (after === before) continue;
    // nothing left but section names: the file existed only for this line
    if (/=/.test(after)) fs.writeFileSync(file, after); else fs.unlinkSync(file);
  }
}

// -> did it remove something. Another install's entry (its Exec line names a
// different folder) is left alone.
function unregisterLinux(dest) {
  const entry = readText(desktopFile());
  if (entry !== null && !entry.includes(" " + execWord(path.join(dest, FILES[0])) + " %u")) {
    say("  left as it is: " + desktopFile() + " (it belongs to another folder)");
    return false;
  }
  forgetMimeDefault();
  removeFile(desktopFile());
  const folder = path.dirname(desktopFile());
  if (fs.existsSync(folder)) refreshDesktopDatabase();
  const cache = path.join(folder, "mimeinfo.cache");
  if ((readText(cache) || "=").replace("[MIME Cache]", "").trim() === "") removeFile(cache);
  removeIfEmpty(folder);
  return entry !== null;
}

// --- macOS ------------------------------------------------------------------------

const defaultDest = () => path.join(os.homedir(), ".claude");
// ~/Applications is scanned when macOS rebuilds its list of apps; a hidden
// folder is not. With --dest everything stays in that folder.
const appPath = dest => path.join(dest === defaultDest() ? path.join(os.homedir(), "Applications") : dest, "claudectl.app");
const infoPlist = app => path.join(app, "Contents", "Info.plist");
const isOurApp = app => { const text = readText(infoPlist(app)); return text !== null && text.includes(BUNDLE_ID); };

const appleString = text => '"' + text.replace(/[\\"]/g, "\\$&") + '"';
// The one shell in the chain: `do shell script` always uses /bin/sh, so every
// word goes through `quoted form of`. `try`: a refused link ends with a
// non-zero code, which would otherwise show an error dialog. It waits for the
// handler, so links sent in a loop are answered one at a time, one dialog at
// a time.
const appletSource = (node, handler) => ["on run", "end run", "on open location theLink", "  try",
  "    do shell script (quoted form of " + appleString(node) + ") & \" \" & (quoted form of " + appleString(handler) +
    ") & \" \" & (quoted form of theLink) & \" >/dev/null 2>&1\"",
  "  end try", "end open location", ""].join("\n");

const appInfo = {
  CFBundleIdentifier: BUNDLE_ID,
  CFBundleName: "claudectl",
  CFBundleDisplayName: "Claude Control (claudectl)",
  CFBundleURLTypes: [{ CFBundleURLName: "Claude Control (claudectl)", CFBundleTypeRole: "Viewer", CFBundleURLSchemes: ["claudectl"] }],
  LSUIElement: true,                                       // no Dock icon, no menu bar
  // macOS asks once before the handler may open a Terminal window; this is the reason it shows
  NSAppleEventsUsageDescription: "Opens a Terminal window for a Claude session after you confirm it.",
};

const ASK_LAUNCH_SERVICES = [
  'ObjC.import("AppKit");',
  "function run() {",
  '  const app = $.NSWorkspace.sharedWorkspace.URLForApplicationToOpenURL($.NSURL.URLWithString("claudectl://tip/x"));',
  '  return app.isNil() ? "" : ObjC.unwrap(app.path);',
  "}",
].join("\n");
// The app macOS says answers claudectl:// links: "" = none, null = no answer.
function macDefault() {
  const answer = H.run(["/usr/bin/osascript", "-l", "JavaScript", "-e", ASK_LAUNCH_SERVICES], { timeout: 15000 });
  return answer.ok ? answer.stdout : null;
}

function must(argv, options, what) {
  if (!H.run(argv, Object.assign({ timeout: 60000 }, options)).ok) throw new SetupError(what + " failed: " + argv.join(" "));
}

function registerMac(dest, node, handler) {
  const app = appPath(dest);
  if (exists(app) && !isOurApp(app)) throw new SetupError(app + " exists and is not this plugin's; nothing was changed.");
  fs.mkdirSync(path.dirname(app), { recursive: true });
  fs.rmSync(app, { recursive: true, force: true });
  const work = fs.mkdtempSync(path.join(dest, ".claudectl-build-"));
  try {
    const source = path.join(work, "claudectl.applescript"), json = path.join(work, "info.json");
    fs.writeFileSync(source, appletSource(node, handler));
    must(["/usr/bin/osacompile", "-o", app, source], {}, "Building the app");
    const info = H.run(["/usr/bin/plutil", "-convert", "json", "-o", "-", infoPlist(app)], { timeout: 15000 });
    if (!info.ok) throw new SetupError("Reading the new app's Info.plist failed.");
    fs.writeFileSync(json, JSON.stringify(Object.assign(JSON.parse(info.stdout), appInfo)));
    must(["/usr/bin/plutil", "-convert", "xml1", "-o", infoPlist(app), json], {}, "Writing the app's Info.plist");
    H.run(["/usr/bin/xattr", "-cr", app], { timeout: 15000 });   // codesign refuses files with Finder attributes
    // the edit broke the signature osacompile made; Apple silicon will not start an app with a broken one
    must(["/usr/bin/codesign", "--force", "--sign", "-", app], {}, "Signing the app");
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
  must([LSREGISTER, "-f", app], {}, "Registering the app");
  // the answer can lag behind the registration by a moment
  let answer = "";
  for (let i = 0; i < 20 && !(answer && sameFile(answer, app)); i++) {
    if (i) Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 500);
    answer = macDefault();
    if (answer === null) { say("  note      : macOS did not say which app answers claudectl:// links; click one to check"); return app; }
  }
  if (!sameFile(answer, app))
    throw new SetupError(answer ? "macOS sends claudectl:// links to another app: " + answer : "macOS did not register the app " + app);
  return app;
}

function unregisterMac(dest) {
  const app = appPath(dest);
  if (!exists(app)) return false;
  if (!isOurApp(app)) { say("  left as it is: " + app + " (not this plugin's)"); return false; }
  H.run([LSREGISTER, "-u", app], { timeout: 60000 });
  fs.rmSync(app, { recursive: true, force: true });
  return true;
}

// --- the three commands -------------------------------------------------------------

const unregister = dest => (process.platform === "darwin" ? unregisterMac(dest) : unregisterLinux(dest));

function removeHandlerFiles(dest) {
  FILES.forEach(name => removeFile(path.join(dest, name)));
  removeFile(path.join(dest, "claudectl", "invocations.log"));
  removeIfEmpty(path.join(dest, "claudectl"));
}

function install(dest) {
  const marker = path.join(dest, H.MARKER_NAME);
  if (process.platform !== "win32" && savePreviousStatusline(dest)) say("previous statusline saved: " + backupIn(dest));
  // until this run succeeds there is no working handler to promise
  removeFile(marker);
  checkMachine();
  fs.mkdirSync(dest, { recursive: true });
  const handler = path.join(dest, FILES[0]), node = stableNode();
  let registered;
  try {
    for (const name of FILES)
      if (!sameFile(path.join(__dirname, name), path.join(dest, name))) fs.copyFileSync(path.join(__dirname, name), path.join(dest, name));
    registered = process.platform === "darwin" ? registerMac(dest, node, handler) : registerLinux(node, handler);
  } catch (error) {
    try { unregister(dest); } catch { /* the first error is the one to report */ }
    if (!sameFile(__dirname, dest)) removeHandlerFiles(dest);
    throw error;
  }
  const facts = { version: 1, platform: process.platform, node, claude: H.findClaude(null), code: H.findCode(null),
    installedAt: new Date().toISOString() };
  fs.writeFileSync(marker + ".tmp", JSON.stringify(facts, null, 2) + "\n");
  fs.renameSync(marker + ".tmp", marker);
  say("claudectl:// registered:");
  say("  handler   : " + handler);
  say("  system    : " + registered);
  say("  uninstall : \"" + node + "\" \"" + path.join(dest, FILES[1]) + "\" uninstall" + (dest === defaultDest() ? "" : " --dest \"" + dest + "\""));
  if (exists(backupIn(dest))) say("  statusline cache: " + backupIn(dest));
  if (process.platform === "linux" && execWord(node) + execWord(handler) !== node + handler)
    say("  note      : this folder's name has spaces or symbols. GNOME, KDE and most desktops handle that; on a bare window manager xdg-open does not.");
  toolReport().filter(item => !item.found).forEach(item => say("  missing   : " + item.name + ": " + item.without));
  return 0;
}

function uninstall(dest) {
  removeFile(path.join(dest, H.MARKER_NAME));
  removeFile(path.join(dest, H.MARKER_NAME + ".tmp"));
  const outcome = restorePreviousStatusline(dest);
  say(outcome.endsWith("restored") ? "statusline.js restored from pre-claudectl cache"
    : outcome === "discarded+none" ? "statusline cache was a copy of the dashboard: discarded; statusline.js left as-is"
    : "no statusline cache found; statusline.js left as-is");
  if (["darwin", "linux"].includes(process.platform)) unregister(dest);
  removeHandlerFiles(dest);
  say("claudectl:// unregistered");
  return 0;
}

// What the verbs will use here, and what stops working without it.
function toolReport() {
  if (process.platform === "darwin")
    return [{ name: "VS Code (code)", found: H.findCode(H.readMarker()), without: "links that open in VS Code show a notice instead" },
      { name: "claude", found: H.findClaude(H.readMarker()), without: "new-session links cannot start Claude" }];
  const first = names => names.map(H.onPath).find(Boolean) || null;
  const terminal = H.findTerminal();
  return [
    { name: "dialog (zenity or kdialog)", found: first(["zenity", "kdialog"]), without: "links that must ask first (new session, actions with a tooltip) do nothing" },
    { name: "clipboard (wl-copy, xclip or xsel)", found: first(process.env.WAYLAND_DISPLAY ? ["wl-copy", "xclip", "xsel"] : ["xclip", "xsel"]),
      without: "copy links do nothing" },
    { name: "terminal", found: terminal && terminal.argv[0], without: "new-session links do nothing" },
    { name: "opener (xdg-open or gio)", found: first(["xdg-open", "gio"]), without: "web links in tooltips do nothing" },
    { name: "VS Code (code)", found: H.findCode(H.readMarker()), without: "links that open in VS Code show a notice instead" },
    { name: "claude", found: H.findClaude(H.readMarker()), without: "new-session links cannot start Claude" },
  ];
}

function status(dest) {
  const facts = (() => { try { return JSON.parse(readText(path.join(dest, H.MARKER_NAME))); } catch { return null; } })();
  const checks = [
    ["marker (the bar prints claudectl:// links)", Boolean(facts), path.join(dest, H.MARKER_NAME)],
    ["handler file", exists(path.join(dest, FILES[0])), path.join(dest, FILES[0])],
    ["node", Boolean(facts) && H.isProgram(String(facts.node)), facts ? facts.node : "unknown"],
  ];
  if (process.platform === "darwin") {
    const answer = macDefault();
    checks.push(["macOS sends links to it", Boolean(answer) && sameFile(answer, appPath(dest)), answer || "no app"]);
  } else if (process.platform === "linux") {
    const entry = readText(desktopFile());
    checks.push(["desktop entry", entry !== null && entry.includes(" " + execWord(path.join(dest, FILES[0])) + " %u"), desktopFile()]);
    checks.push(["the desktop sends links to it", linuxDefault() === DESKTOP_NAME, linuxDefault() || "no program"]);
    if (isWsl()) checks.push(["not WSL", false, "clicks go to Windows"]);
  }
  checks.forEach(([name, ok, detail]) => say((ok ? "ok       " : "PROBLEM  ") + name + ": " + detail));
  toolReport().forEach(item => say((item.found ? "ok       " : "missing  ") + item.name + ": " + (item.found || item.without)));
  const log = path.join(dest, "claudectl", "invocations.log");
  const lines = (readText(log) || "").split("\n").filter(Boolean);
  say("last clicks (" + log + "):" + (lines.length ? "" : " none"));
  lines.slice(-3).forEach(line => say("  " + line));
  const healthy = checks.every(([, ok]) => ok);
  say(healthy ? "claudectl:// is installed" : facts ? "claudectl:// is installed but broken: run activate-dashboard again" : "claudectl:// is not installed");
  return healthy ? 0 : 1;
}

const USAGE = "usage: node claudectl-setup.js install|uninstall|status [--dest <folder>]";

function main(args) {
  const command = new Map([["install", install], ["uninstall", uninstall], ["status", status]]).get(args[0]);
  const givenDest = args.length === 3 && args[1] === "--dest" ? args[2] : null;
  if (!command || (args.length !== 1 && !givenDest)) { process.stderr.write(USAGE + "\n"); return 2; }
  const dest = givenDest ? path.resolve(givenDest) : defaultDest();
  try {
    if (/\p{Cc}/u.test(dest + process.execPath)) throw new SetupError("The folder name contains control characters.", 2);
    // uninstall deletes files by name: never in the folder they come from
    if (exists(path.join(dest, "claudectl-register.ps1"))) throw new SetupError("That is the plugin's own folder, not a place to install to: " + dest, 2);
    return command(dest);
  } catch (error) {
    process.stderr.write((error.code === 3 ? "claudectl:// not installed: " : "claudectl:// " + args[0] + " failed: ") + error.message + "\n");
    return typeof error.code === "number" ? error.code : 1;
  }
}

if (require.main === module) process.exitCode = main(process.argv.slice(2));
else module.exports = { isDashboardStatusline, savePreviousStatusline, restorePreviousStatusline, execWord, desktopEntry, appletSource,
  appleString, stableNode, appPath, desktopFile, linuxDefault, macDefault, BUNDLE_ID };
