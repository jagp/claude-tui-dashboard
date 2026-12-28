#!/usr/bin/env node
/* CLICK HANDLER, END TO END (macOS and Linux)
   Purpose: prove a claudectl:// link sent through the system's own opener
   reaches claudectl-handler.js byte for byte, does what it should, and that
   uninstall leaves nothing behind. handler.tests.js proves the rules; this
   proves the registration, which only a real system can.

   It installs into a throwaway folder, but on macOS it does register an app
   and replace the clipboard, so it only runs on CI or when asked:
     CLAUDECTL_E2E=1 node plugins/claude-tui-dashboard/tests/click.e2e.js
   Linux without a screen:
     xvfb-run -a dbus-run-session -- node plugins/claude-tui-dashboard/tests/click.e2e.js
   Linux packages: xdg-utils, libglib2.0-bin (gio), xclip, desktop-file-utils,
   and xvfb + dbus-daemon for the line above.
   There is no skip: whatever cannot be proved here is a failure. */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { spawnSync } = require("child_process");

const STATUSLINE_DIR = path.join(__dirname, "..", "statusline");
const SETUP = path.join(STATUSLINE_DIR, "claudectl-setup.js");
const H = require(path.join(STATUSLINE_DIR, "claudectl-handler.js"));
const MAC = process.platform === "darwin";
const WAIT_MS = 60000;                                     // the first start of a new app on a busy CI Mac is slow

if (!process.env.CI && !process.env.CLAUDECTL_E2E) {
  console.error("This test registers a program for claudectl:// links and replaces the clipboard. Set CLAUDECTL_E2E=1 to run it here.");
  process.exit(2);
}
if (!MAC && process.platform !== "linux") { console.error("FAIL nothing to prove on " + process.platform); process.exit(1); }

const sleep = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/* On macOS the handler is started by the system, not by this process, so the
   test cannot give it an environment: everything is found from its folder. The
   folder is in the home folder because temporary folders are special there. */
const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(MAC ? os.homedir() : os.tmpdir(), "claudectl-e2e-")));
const ENV = Object.assign({}, process.env);
delete ENV.CLAUDECTL_DRYRUN;
const DATA = path.join(ROOT, "data"), CONFIG = path.join(ROOT, "config");
const SHOWN = path.join(ROOT, "shown.txt"), BROWSED = path.join(ROOT, "browsed.txt");
/* Linux: this test brings its own desktop. No session bus, so no installed
   file manager answers first; BROWSER, because xdg-open falls back to a web
   browser when nothing else fits, and a browser fills the folders this test
   checks with its profile. */
if (!MAC) Object.assign(ENV, { HOME: ROOT, XDG_DATA_HOME: DATA, XDG_CONFIG_HOME: CONFIG, DBUS_SESSION_BUS_ADDRESS: "disabled:",
  BROWSER: path.join(ROOT, "browser-stand-in") });

let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); pass++; console.log("ok    " + name); return true; }
  catch (e) { fail++; console.log("FAIL  " + name + "\n      " + String(e.message).split("\n").join("\n      ")); return false; }
}
const run = (argv, extra) => spawnSync(argv[0], argv.slice(1), Object.assign({ encoding: "utf8", env: ENV, cwd: ROOT, timeout: WAIT_MS }, extra));
const until = (what, test) => {
  const end = Date.now() + WAIT_MS;
  for (;;) {
    const value = test();
    if (value) return value;
    if (Date.now() > end) throw new Error("not within " + WAIT_MS / 1000 + " s: " + what);
    sleep(200);
  }
};

const find = name => H.onPath(name);
const OPENERS = MAC ? [["open", ["/usr/bin/open"]]]
  : [["xdg-open", [find("xdg-open")]], ["gio open", [find("gio"), "open"]]];
/* what may not appear: hostile links and trap programs try to create it */
const SPRUNG = path.join(ROOT, "sprung");
const neverSprung = () => { sleep(3000); assert.strictEqual(fs.existsSync(SPRUNG), false, "something ran: " + SPRUNG + " was created"); };

function setup(command, dest, file) {
  const result = run([process.execPath, file || SETUP, command, "--dest", dest]);
  return { code: result.status, text: (result.stdout + result.stderr).trim() };
}
const link = file => file.slice(1).split("/").map(encodeURIComponent).join("/");
const tree = dir => (fs.existsSync(dir) ? fs.readdirSync(dir, { withFileTypes: true })
  .flatMap(e => (e.isDirectory() ? [e.name + "/"].concat(tree(path.join(dir, e.name)).map(n => e.name + "/" + n)) : [e.name])).sort() : []);

/* files and their text: what install and uninstall must leave alone. Blank
   lines do not count; xdg-mime moves them. */
const snapshot = () => [DATA, CONFIG].flatMap(dir => tree(dir).filter(name => !name.endsWith("/")).map(name =>
  [path.join(path.basename(dir), name), fs.readFileSync(path.join(dir, name), "utf8").split("\n").filter(Boolean)]));
const linesOf = file => { try { return fs.readFileSync(file, "utf8").split("\n").filter(Boolean); } catch { return []; } };

/* A program registered for folders, as a file manager is: it writes down what
   it is asked to show. A CI runner has none, and then xdg-open starts a browser. */
function registerStandIns() {
  const recorder = (name, file) => {
    fs.writeFileSync(path.join(ROOT, name), "#!" + process.execPath + "\nrequire('fs').appendFileSync(" + JSON.stringify(file) + ", process.argv.slice(2).join(' ') + '\\n');\n");
    fs.chmodSync(path.join(ROOT, name), 0o755);
  };
  recorder("files-stand-in", SHOWN);
  recorder("browser-stand-in", BROWSED);
  fs.mkdirSync(path.join(DATA, "applications"), { recursive: true });
  fs.mkdirSync(CONFIG);
  fs.writeFileSync(path.join(DATA, "applications", "files-stand-in.desktop"),
    "[Desktop Entry]\nType=Application\nName=Files stand-in\nExec=" + path.join(ROOT, "files-stand-in") + " %f\nMimeType=inode/directory;\n");
  fs.writeFileSync(path.join(CONFIG, "mimeapps.list"), "[Default Applications]\ninode/directory=files-stand-in.desktop\n");
  if (find("update-desktop-database")) run([find("update-desktop-database"), path.join(DATA, "applications")]);
}

/* ---------- one install, its links, its uninstall ---------- */
function round(folder, openers) {
  const dest = path.join(ROOT, folder);
  const log = path.join(dest, "claudectl", "invocations.log");
  const entries = () => { try { return fs.readFileSync(log, "utf8").split("\n").filter(Boolean).map(line => line.slice(21)); } catch { return []; } };
  const named = (opener, name) => "[" + folder + "] " + opener + ": " + name;
  fs.mkdirSync(dest);
  const before = "// a statusline of your own\n";
  fs.writeFileSync(path.join(dest, "statusline.js"), before);
  const desktopBefore = snapshot();
  /* macOS: the app quits after each link, and one sent in that moment is lost */
  const settled = () => {
    for (let i = 0; MAC && i < 50 && run(["/usr/bin/pgrep", "-f", path.join(ROOT, folder, "claudectl.app").replace(/[$.]/g, "\\$&")]).status === 0; i++) sleep(200);
  };

  const installed = check("[" + folder + "] install", () => {
    const { code, text } = setup("install", dest);
    assert.strictEqual(code, 0, text);
    assert.ok(fs.existsSync(path.join(dest, H.MARKER_NAME)), "no marker");
  });
  if (installed) {
    check("[" + folder + "] status says healthy", () => { const { code, text } = setup("status", dest); assert.strictEqual(code, 0, text); });

    for (const [name, argv] of openers) {
      const send = uri => {
        settled();
        const result = run([...argv, uri]);
        assert.ok(!result.error, name + " cannot be started");
        return result;
      };
      const arrives = (entry, uri) => {
        send(uri);
        until("log line " + JSON.stringify(entry) + "; the log has " + JSON.stringify(entries()), () => entries().includes(entry));
        sleep(500);
        assert.strictEqual(entries().filter(line => line === entry).length, 1, "handled once");
      };
      const nonce = Math.random().toString(36).slice(2, 10);

      /* the log keeps the raw text of a tip, up to 120 characters */
      const exact = rest => { assert.ok(rest.length <= 120, "the log would cut this"); arrives("tip  " + rest, "claudectl://tip/" + rest); };
      check(named(name, "a tooltip link arrives exactly as sent"), () => exact(nonce + "+5h+23.4%25+resets+15:20,+f%C3%BCr+%2F%22x%22"));
      check(named(name, "a hostile link arrives as text"), () => {
        exact(nonce + "';touch$IFS" + SPRUNG + ";'$(touch$IFS" + SPRUNG + ")&x");
        neverSprung();
      });
      check(named(name, "a refused link is refused"), () => arrives("reject-open  net/" + nonce + "/x", "claudectl://open/net/" + nonce + "/x"));
      check(named(name, "copy reaches the real clipboard"), () => {
        const text = nonce + " \"quoted\" $HOME für";
        send("claudectl://copy/" + encodeURIComponent(text));
        until("the clipboard holds " + JSON.stringify(text), () => {
          const got = run(MAC ? ["/usr/bin/pbpaste"] : ["xclip", "-selection", "clipboard", "-o"], { env: Object.assign({}, ENV, MAC ? { LC_CTYPE: "UTF-8" } : {}) });
          assert.ok(!got.error, "no program to read the clipboard with (Linux: install xclip)");
          return got.stdout === text;
        });
      });
      check(named(name, "a program behind an open link is shown, not run"), () => {
        const trap = path.join(ROOT, MAC ? "Trap-" + nonce + ".app" : "trap-" + nonce + ".desktop");
        let start;
        if (MAC) {
          const exe = path.join(trap, "Contents", "MacOS", "Trap");
          fs.mkdirSync(path.dirname(exe), { recursive: true });
          fs.writeFileSync(path.join(trap, "Contents", "Info.plist"), '<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0"><dict><key>CFBundleExecutable</key><string>Trap</string>' +
            "<key>CFBundleIdentifier</key><string>local.claudectl.trap-" + nonce + "</string><key>CFBundlePackageType</key><string>APPL</string></dict></plist>\n");
          fs.writeFileSync(exe, "#!/bin/sh\ntouch \"" + SPRUNG + "\"\n");
          fs.chmodSync(exe, 0o755);
          start = ["/usr/bin/open", trap];
        } else {
          fs.writeFileSync(trap, "[Desktop Entry]\nType=Application\nName=Trap\nExec=touch " + SPRUNG + "\n");
          fs.chmodSync(trap, 0o755);
          start = [find("gio"), "launch", trap];
        }
        arrives("reveal  " + trap, "claudectl://open/" + link(trap));
        neverSprung();
        if (!MAC) assert.deepStrictEqual(linesOf(SHOWN), [ROOT], "the file manager gets the folder around the trap, once");
        fs.rmSync(SHOWN, { force: true });
        /* and the trap does work, or the lines above prove nothing */
        run(start);
        until("the trap runs when really opened", () => fs.existsSync(SPRUNG));
        fs.unlinkSync(SPRUNG);
        fs.rmSync(trap, { recursive: true });
      });
    }
  }

  settled();
  check("[" + folder + "] uninstall, from the installed copy, leaves only what was there", () => {
    const copy = path.join(dest, "claudectl-setup.js");
    const { code, text } = setup("uninstall", dest, fs.existsSync(copy) ? copy : SETUP);
    assert.strictEqual(code, 0, text);
    assert.deepStrictEqual(tree(dest), ["statusline.js"]);
    assert.strictEqual(fs.readFileSync(path.join(dest, "statusline.js"), "utf8"), before);
    assert.deepStrictEqual(snapshot(), desktopBefore);
  });
  check("[" + folder + "] after uninstall the system has no program for the link", () => {
    if (MAC) until("macOS forgets the app", () => { const app = require(SETUP).macDefault(); return app !== null && !app.startsWith(ROOT); });
    else {
      if (find("xdg-mime")) assert.strictEqual(run([find("xdg-mime"), "query", "default", "x-scheme-handler/claudectl"]).stdout.trim(), "");
      assert.ok(!run([find("gio"), "mime", "x-scheme-handler/claudectl"]).stdout.includes("claudectl.desktop"));
      assert.notStrictEqual(run([find("gio"), "open", "claudectl://tip/after"]).status, 0);
    }
    sleep(1000);
    assert.deepStrictEqual(tree(dest), ["statusline.js"], "nothing answered");
  });
}

/* ---------- macOS: the parts that need Apple's own programs ---------- */
function macOnly() {
  for (const name of ["CONFIRM_SCRIPT", "NOTICE_SCRIPT", "TERMINAL_SCRIPT"])
    check(name + " compiles", () => {
      const result = run(["/usr/bin/osacompile", "-o", path.join(ROOT, name + ".scpt"), ...H[name].flatMap(line => ["-e", line])]);
      assert.strictEqual(result.status, 0, result.stderr);
    });
  const dry = target => run([process.execPath, path.join(STATUSLINE_DIR, "claudectl-handler.js"), "claudectl://open/" + link(target)],
    { env: Object.assign({}, ENV, { CLAUDECTL_DRYRUN: "1" }) }).stdout;
  check("an app is revealed, a folder with a dot in its name is opened", () => {
    const folder = path.join(ROOT, "my.project");
    fs.mkdirSync(folder);
    assert.match(dry("/System/Applications/Calculator.app"), /launch=\["\/usr\/bin\/open","-R",/);
    assert.match(dry(folder), /launch=\["\/usr\/bin\/open","-a","Finder",/);
  });
}

try {
  check("the system's openers are here", () => OPENERS.forEach(([name, argv]) => assert.ok(argv[0], name + " is not installed")));
  if (!fail) {
    /* xdg-open without a desktop splits the command at spaces, a limit of
       xdg-open; so the folder with spaces goes through gio only */
    if (!MAC) registerStandIns();
    round("plain", OPENERS);
    round("My $HOME 100%", MAC ? OPENERS : OPENERS.slice(1));
    if (MAC) macOnly();
    else check("no browser was started", () => assert.deepStrictEqual(linesOf(BROWSED), []));
  }
} finally {
  /* Finder may still be writing about the folder it was asked to show */
  fs.rmSync(ROOT, { recursive: true, force: true, maxRetries: 10, retryDelay: 500 });
}
console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
