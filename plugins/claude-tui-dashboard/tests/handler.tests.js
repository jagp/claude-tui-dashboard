#!/usr/bin/env node
/* CLICK HANDLER TESTS (macOS and Linux)
   Purpose: prove claudectl-handler.js refuses what a hostile web page can send
   and otherwise starts exactly the program and arguments it means to, and that
   claudectl-setup.js puts back what it changed.

   1. dry run: every vector of handler.tests.ps1 plus the Unix ones, each under
      both CLAUDECTL_OS values, on any machine (it needs no desktop)
   2. the path rules, with a fake mount table and a watch on every file probe
   3. real clicks on this machine, with stand-in programs on PATH: what the
      dialog is shown, and which arguments claude really receives (Linux; the
      macOS half needs Apple's own programs, see click.e2e.js)
   4. setup: the statusline restore point, declines, install and uninstall
      (Linux, in a throwaway home folder)

   Run: node plugins/claude-tui-dashboard/tests/handler.tests.js */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { spawnSync } = require("child_process");

const STATUSLINE_DIR = path.join(__dirname, "..", "statusline");
const HANDLER = path.join(STATUSLINE_DIR, "claudectl-handler.js");
const SETUP = path.join(STATUSLINE_DIR, "claudectl-setup.js");
const H = require(HANDLER);
const S = require(SETUP);
const WIN = process.platform === "win32", LINUX = process.platform === "linux";

let pass = 0, fail = 0;
const notRun = [];
function check(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.error("FAIL " + name + "\n  " + String(e.message).split("\n").join("\n  ")); }
}

/* ---------- fixture ----------
   realpath: on macOS the temp folder is behind a symbolic link, and the
   handler opens the resolved path. On Windows the drive is dropped from the
   link path and the child runs on that drive, so "/Users/…" still resolves. */
const ROOT = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "claudectl-tests-")));
const posix = file => (WIN ? file.replace(/^[A-Za-z]:/, "").replace(/\\/g, "/") : file);
const link = file => posix(file).slice(1).split("/").map(encodeURIComponent).join("/");
const enc = encodeURIComponent;
const inRoot = (...names) => path.join(ROOT, ...names);
const mkdir = (...names) => { fs.mkdirSync(inRoot(...names), { recursive: true }); return inRoot(...names); };
const touch = (...names) => { fs.writeFileSync(inRoot(...names), "x"); return inRoot(...names); };

const DIR = mkdir("project");
const FILE = touch("project", "hello world.txt");
const BIN = mkdir("bin");
/* A stand-in program that appends its name, arguments, folder and input to a
   file; `body` can add behaviour. */
const CALLS = inRoot("calls.jsonl");
function program(dir, name, body) {
  const file = path.join(dir, name);
  fs.writeFileSync(file, "#!" + process.execPath + "\n" +
    "const fs = require('fs'), name = " + JSON.stringify(name) + ", args = process.argv.slice(2);\n" +
    "const record = extra => fs.appendFileSync(" + JSON.stringify(CALLS) + ", JSON.stringify(Object.assign({ name, args, cwd: process.cwd() }, extra)) + '\\n');\n" +
    (body || "record();") + "\n");
  fs.chmodSync(file, 0o755);
  return file;
}
["gdbus", "dbus-send", "xdg-open", "gio", "xclip", "xsel", "wl-copy", "xterm", "claude"].forEach(name => program(BIN, name));
const CODE = program(mkdir("vscode"), "code");
const bin = name => path.join(BIN, name);

/* ---------- 1. dry run ---------- */
function dry(system, uri, extra) {
  const result = spawnSync(process.execPath, [HANDLER, uri], { encoding: "utf8", cwd: ROOT, env: Object.assign({}, process.env,
    { CLAUDECTL_DRYRUN: "1", CLAUDECTL_OS: system, CLAUDECTL_CODE: CODE, CLAUDECTL_LAUNCHER: "xterm", PATH: BIN, DISPLAY: ":0", WAYLAND_DISPLAY: "wayland-0" }, extra) });
  const lines = result.stdout.split("\n").filter(Boolean);
  const plan = lines.filter(line => /^(launch|else)=/.test(line)).map(line => JSON.parse(line.replace(/^\w+=/, "")));
  return { code: result.status, lines, first: lines[0] || "", plan, stderr: result.stderr };
}
function rejects(system, name, uri, wanted, extra) {
  check(system + " " + name, () => {
    const got = dry(system, uri, extra);
    assert.strictEqual(got.stderr, "");
    assert.strictEqual(got.code, 1, "exit " + got.code + ": " + got.lines.join(" | "));
    const last = got.lines[got.lines.length - 1];
    if (wanted instanceof RegExp) assert.match(last, wanted); else assert.strictEqual(last, wanted);
    assert.deepStrictEqual(got.plan, [], "a refused link must start nothing");
  });
}
function accepts(system, name, uri, lines, plan, extra) {
  check(system + " " + name, () => {
    const got = dry(system, uri, extra);
    assert.strictEqual(got.stderr, "");
    assert.strictEqual(got.code, 0, "exit " + got.code + ": " + got.lines.join(" | "));
    assert.deepStrictEqual(got.lines.filter(line => !/^(launch|else)=/.test(line)), lines);
    if (plan) assert.deepStrictEqual(got.plan, plan);
  });
}

const bus = (method, file) => {
  const uri = "file://" + posix(file).split("/").map(s => enc(s).replace(/[!'()*]/g, c => "%" + c.charCodeAt(0).toString(16).toUpperCase())).join("/");
  const name = "org.freedesktop.FileManager1", object = "/org/freedesktop/FileManager1";
  return [[bin("gdbus"), "call", "--session", "--timeout", "10", "--dest", name, "--object-path", object, "--method", name + "." + method, "['" + uri + "']", ""],
    [bin("dbus-send"), "--session", "--print-reply", "--reply-timeout=10000", "--dest=" + name, "--type=method_call", object, name + "." + method, "array:string:" + uri, "string:"]];
};
const openPlan = { darwin: dir => [["/usr/bin/open", "-a", "Finder", posix(dir)]],
  linux: dir => bus("ShowFolders", dir).concat([[bin("xdg-open"), posix(dir)]]) };
const revealPlan = { darwin: file => [["/usr/bin/open", "-R", posix(file)]],
  linux: (file, parent) => bus("ShowItems", file).concat([[bin("xdg-open"), posix(parent || path.dirname(file))]]) };

/* names that are commands, options or syntax to some program down the line;
   Windows cannot hold a " in a name */
const NASTY = "-rf $(touch pwned) `id` 'q', [x]" + (WIN ? "" : ' "d" \\n %41') + " ü";
const NASTY_DIR = mkdir("project", NASTY);

for (const system of ["darwin", "linux"]) {
  const P = posix(DIR), L = link(DIR);

  /* open */
  accepts(system, "open dir", "claudectl://open/" + L, ["action=open path=" + P + " dir=True file=False"], openPlan[system](DIR));
  accepts(system, "open file is revealed, not opened", "claudectl://open/" + link(FILE), ["action=open path=" + posix(FILE) + " dir=False file=True"], revealPlan[system](FILE));
  accepts(system, "open nonexistent does nothing", "claudectl://open/" + L + "/nope", ["action=open path=" + P + "/nope dir=False file=False"], []);
  accepts(system, "extra leading slashes collapse", "claudectl://open///" + L, ["action=open path=" + P + " dir=True file=False"], openPlan[system](DIR));
  accepts(system, "encoded leading slash collapses", "claudectl://open/%2F%2F" + L, ["action=open path=" + P + " dir=True file=False"], openPlan[system](DIR));
  accepts(system, ".. is resolved", "claudectl://open/" + L + "/x/%2E%2E/", ["action=open path=" + P + " dir=True file=False"], openPlan[system](DIR));
  accepts(system, "no slash after the colon, upper case", "CLAUDECTL:Open/" + L, ["action=open path=" + P + " dir=True file=False"], openPlan[system](DIR));
  accepts(system, "hostile folder name is one argument", "claudectl://open/" + link(NASTY_DIR), ["action=open path=" + posix(NASTY_DIR) + " dir=True file=False"], openPlan[system](NASTY_DIR));
  accepts(system, "slash form of a UNC path is a local path", "claudectl://open//evil/share", ["action=open path=/evil/share dir=False file=False"], []);

  /* what a file manager would run is revealed */
  const bundle = mkdir("project", "Trap.app"); mkdir("project", "Trap.app", "Contents", "MacOS");
  const plain = mkdir("project", "no-extension"); mkdir("project", "no-extension", "Contents");
  const appDir = mkdir("project", "tool"); touch("project", "tool", "AppRun");
  const inBundle = touch("project", "Trap.app", "run.command");
  const desktop = touch("project", "evil.desktop"), command = touch("project", "evil.command");
  accepts(system, ".app folder is revealed", "claudectl://open/" + link(bundle), ["action=open path=" + posix(bundle) + " dir=True file=False"], revealPlan[system](bundle));
  accepts(system, ".app with a trailing slash is revealed", "claudectl://open/" + link(bundle) + "/", ["action=open path=" + posix(bundle) + " dir=True file=False"], revealPlan[system](bundle));
  accepts(system, "bundle without an extension is revealed", "claudectl://open/" + link(plain), ["action=open path=" + posix(plain) + " dir=True file=False"], revealPlan[system](plain));
  accepts(system, "AppDir is revealed", "claudectl://open/" + link(appDir), ["action=open path=" + posix(appDir) + " dir=True file=False"], revealPlan[system](appDir));
  accepts(system, "file in a bundle: the fallback opens the folder around the bundle", "claudectl://open/" + link(inBundle),
    ["action=open path=" + posix(inBundle) + " dir=False file=True"], revealPlan[system](inBundle, DIR));
  for (const file of [desktop, command])
    accepts(system, path.basename(file) + " is revealed", "claudectl://open/" + link(file), ["action=open path=" + posix(file) + " dir=False file=True"], revealPlan[system](file));

  /* the path guard, on each verb that takes a path */
  for (const verb of ["open", "vsexplorer", "spawn"]) {
    const no = (name, tail, wanted) => rejects(system, verb + " " + name, "claudectl://" + verb + "/" + tail, wanted);
    const refused = "rejected action=" + verb + " reason=";
    no("UNC path", "%5C%5Cevil%5Cshare", refused + "network-path path=/\\\\evil\\share");
    no("UNC path behind a slash", "/%5C%5Cevil%5Cshare", refused + "network-path path=/\\\\evil\\share");
    no("/net", "net/evil.example/x", refused + "network-path path=/net/evil.example/x");
    no("/net itself", "net", refused + "network-path path=/net");
    no("/net behind slashes", "//net/evil.example", refused + "network-path path=/net/evil.example");
    no("/net behind ..", "tmp/%2E%2E/net/evil.example", refused + "network-path path=/net/evil.example");
    no("/net behind an encoded slash", "tmp%2F..%2Fnet%2Fevil.example", refused + "network-path path=/net/evil.example");
    no("/afs", "afs/evil.example", refused + "network-path path=/afs/evil.example");
    no("NUL", L + "%00.txt", refused + "control-characters path=" + P + "\\x00.txt");
    no("line break", L + "%0Ax", refused + "control-characters path=" + P + "\\x0ax");
    no("escape character", L + "%1B%5D0;x", new RegExp("^rejected action=" + verb + " reason=control-characters"));
    no("very long path", "a/".repeat(2100), new RegExp("^rejected action=" + verb + " reason=too-long"));
    if (system !== "darwin") continue;
    no("/Network", "Network/Servers/evil", refused + "network-path path=/Network/Servers/evil");
    no("/NET in capitals (macOS ignores case)", "NET/evil", refused + "network-path path=/NET/evil");
    no("/Networ + Kelvin sign", "Networ%E2%84%AA/x", refused + "network-path path=/Networ\u212a/x");
    no("/ne + invisible character + t", "ne%E2%80%8Dt/evil", refused + "network-path path=/ne\\x200dt/evil");
    no("/System/Volumes/Data/net", "System/Volumes/Data/net/evil", refused + "network-path path=/System/Volumes/Data/net/evil");
    no("a file by number", ".vol/1/2", refused + "network-path path=/.vol/1/2");
  }

  /* tip */
  accepts(system, "tip plain (inert)", "claudectl://tip/cache+hot+4:12+left", ["action=tip tooltip=cache+hot+4:12+left"], []);
  const openUri = "claudectl://open/" + L;
  accepts(system, "tip /do/ dispatches open", "claudectl://tip/open+this+project/do/" + enc(openUri),
    ["action=tip do=" + openUri, "action=open path=" + P + " dir=True file=False"], openPlan[system](DIR));
  accepts(system, "tip whose prose holds /do/ uses the last one", "claudectl://tip/a/do/b/do/" + enc(openUri),
    ["action=tip do=" + openUri, "action=open path=" + P + " dir=True file=False"], openPlan[system](DIR));
  const fileUri = "file:///" + link(FILE);
  accepts(system, "tip /do/ file:/// goes through open", "claudectl://tip/x/do/" + enc(fileUri),
    ["action=tip do=" + fileUri, "action=open path=" + posix(FILE) + " dir=False file=True"], revealPlan[system](FILE));
  rejects(system, "tip /do/ file:/// has the open guard", "claudectl://tip/x/do/" + enc("file:///net/evil/x"), "rejected action=open reason=network-path path=/net/evil/x");
  const web = "https://github.com/o/r/pull/12";
  const browse = url => (system === "darwin" ? [["/usr/bin/open", url]] : [[bin("xdg-open"), url]]);
  accepts(system, "tip /do/ https opens the parsed URL, no confirm", "claudectl://tip/PR+12/do/" + enc(web), ["action=tip do=" + web, "action=browse url=" + web], browse(web));
  accepts(system, "https with space and quote is launched encoded", "claudectl://tip/t/do/" + enc('https://example.com/a b"c'),
    ['action=tip do=https://example.com/a b"c', "action=browse url=https://example.com/a%20b%22c"], browse("https://example.com/a%20b%22c"));
  for (const bad of ["http://example.com/x", "https://", "https:///x", "https:example.com", "https://good.com@evil.com/x", "https://user:pw@evil.com/",
    "https:\\\\evil\\share", "https://good.com\\@evil.com/", "https://good.com\\.evil.com/", "file://evil.example/share", "file:/etc/passwd", "search-ms:query=x", "javascript:alert(1)",
    "claudectl://tip/x", "claudectl://delete/C:/x", "claudectl:/open/tmp", " https://example.com", "-rf", ""])
    rejects(system, "tip /do/ refused: " + JSON.stringify(bad), "claudectl://tip/t/do/" + enc(bad), /^(rejected action=tip do=|action=tip tooltip=t\/do\/$)/);
  rejects(system, "tip /do/ with a hidden line break", "claudectl://tip/t/do/" + enc("claudectl://copy/x\n\n\nharmless"), /reason=control-characters$/);
  rejects(system, "tip /do/ with a reversed-text mark", "claudectl://tip/t/do/" + enc("claudectl://copy/x\u202egpj"), /reason=control-characters$/);
  rejects(system, "tip /do/ too long to show", "claudectl://tip/t/do/" + enc("claudectl://copy/" + "a".repeat(2000)), "rejected action=tip reason=too-long");

  /* copy */
  const copyPlan = system === "darwin" ? [["/usr/bin/pbcopy"]]
    : [[bin("wl-copy"), "--type", "text/plain"], [bin("xclip"), "-selection", "clipboard", "-in"], [bin("xsel"), "--clipboard", "--input"]];
  accepts(system, "copy decodes and reports length", "claudectl://copy/hello%20world", ["action=copy chars=11"], copyPlan);
  accepts(system, "copy of exactly 4096 characters", "claudectl://copy/" + "a".repeat(4096), ["action=copy chars=4096"], copyPlan);
  accepts(system, "copy with a bad percent sequence keeps it", "claudectl://copy/50%25%20%zz%FF", ["action=copy chars=10"], copyPlan);
  rejects(system, "copy over 4096 characters", "claudectl://copy/" + "a".repeat(4097), "rejected action=copy reason=too-long chars=4097");
  rejects(system, "copy with an escape sequence", "claudectl://copy/x%1B%5B201~id%0A", "rejected action=copy reason=control-characters");
  rejects(system, "copy with NUL", "claudectl://copy/x%00", "rejected action=copy reason=control-characters");

  /* spawn */
  const spawnLines = (dir, prompt) => ["action=spawn dir=" + dir + " prompt=" + (prompt || "(none)") + " launcher=" + (system === "darwin" ? "Terminal" : "xterm"),
    "confirm=Start a new Claude session in " + dir + "?" + (prompt ? "\\n\\nIt will start with this prompt:\\n\\n" + prompt : "")];
  const spawns = (name, tail, dir, prompt) => {
    accepts(system, name, "claudectl://spawn/" + tail, spawnLines(dir, prompt));
    check(system + " " + name + ": the launch", () => {
      const { plan } = dry(system, "claudectl://spawn/" + tail);
      assert.strictEqual(plan.length, 1);
      const command = plan[0].slice(-4);
      assert.deepStrictEqual(command.slice(0, 3), [process.execPath, HANDLER, "--session"]);
      assert.match(command[3], /^[A-Za-z0-9_-]+$/, "nothing a shell could read");
      assert.deepStrictEqual(H.unpackSession(command[3]), { dir, prompt: prompt || null });
      const before = system === "linux" ? [bin("xterm"), "-e"]
        : ["/usr/bin/osascript"].concat(...H.TERMINAL_SCRIPT.map(line => ["-e", line]));
      assert.deepStrictEqual(plan[0].slice(0, -4), before);
    });
  };
  spawns("spawn dir (no prompt)", L, P, null);
  spawns("spawn dir with prompt", L + "/prompt/fix%20the%20bug", P, "fix the bug");
  spawns("spawn prompt with a hyphen inside", L + "/prompt/fix%20the%20pre-commit%20hook", P, "fix the pre-commit hook");
  spawns("spawn prompt of exactly 500 characters", L + "/prompt/a%20" + "a".repeat(498), P, "a " + "a".repeat(498));
  /* claude takes a subcommand only when its whole first argument is the name */
  for (const prompt of ["mcp list", "purge this folder", "explain purge", "/help", "! purge", "purge.", "2purge", "mcp:list"])
    spawns("spawn prompt that is no subcommand: " + prompt, L + "/prompt/" + enc(prompt), P, prompt);
  spawns("spawn root folder", "/prompt/x%20cmd%20%2Fc%20calc".replace("%2F", "%5C"), "/", "x cmd \\c calc");
  spawns("spawn prompt ending in a backslash", L + "/prompt/path%20C%3A%5C", P, "path C:\\");
  spawns("spawn backslashes before a removed quote", L + "/prompt/a%5C%5C%22b", P, "a\\\\ b");
  spawns("spawn single quote and subexpression", L + "/prompt/x'%20%24(calc)%20'", P, "x' $(calc) '");
  spawns("spawn fish escape (\\' ends nothing)", L + "/prompt/" + enc("\\' (touch pwned) '"), P, "\\' (touch pwned) '");
  spawns("spawn curly quotes become spaces", L + "/prompt/x%E2%80%99%20%24(calc)%20%E2%80%98", P, "x  $(calc)");
  spawns("spawn dollar, percent, bang stay literal", L + "/prompt/" + enc("cost $HOME %PATH% !! !$"), P, "cost $HOME %PATH% !! !$");
  spawns("spawn invisible and reversing characters become spaces", L + "/prompt/" + enc("a\u202eb\u200bc\u{e0041}d"), P, "a b c d");
  spawns("spawn only-quotes prompt is no prompt", L + "/prompt/%22%22", P, null);
  spawns("spawn hostile folder name", link(NASTY_DIR), posix(NASTY_DIR), null);
  for (const [name, prompt, reason] of [["semicolon", "a%3B%20nt%20cmd", "unsafe-prompt"], ["ampersand", "a%20%26%20b", "unsafe-prompt"], ["pipe", "a%20%7C%20b", "unsafe-prompt"],
    ["backtick", "a%60b", "unsafe-prompt"], ["newline", "a%0Ab", "unsafe-prompt"], ["carriage return", "a%0Db", "unsafe-prompt"],
    ["leading flag", "--dangerously-skip-permissions", "prompt-flag"], ["leading flag after spaces", "%20%20-p%20x", "prompt-flag"],
    ["leading flag behind a quote", "%22--dangerously-skip-permissions", "prompt-flag"], ["leading flag behind a control char", "%01-p%20x", "prompt-flag"],
    ["leading flag behind a curly quote", "%E2%80%9C-p%20x", "prompt-flag"], ["leading flag behind an invisible character", "%E2%80%8B-p%20x", "prompt-flag"],
    ["the subcommand purge", "purge", "prompt-is-command"], ["the subcommand setup-token", "setup-token", "prompt-is-command"], ["a subcommand in capitals", "MCP", "prompt-is-command"],
    ["a subcommand in quotes and spaces", "%20%22update%22%20", "prompt-is-command"], ["a subcommand behind an invisible character", "%E2%80%8Bimport", "prompt-is-command"],
    ["any one word (a later claude may have it as a subcommand)", "some_word-2", "prompt-is-command"],
    ["over 500 characters", "a".repeat(501), "prompt-too-long"]])
    rejects(system, "spawn prompt refused: " + name, "claudectl://spawn/" + L + "/prompt/" + prompt, "rejected action=spawn reason=" + reason);
  rejects(system, "spawn folder with ;", "claudectl://spawn/a%3Bnt%20cmd", "rejected action=spawn reason=unsafe-dir");
  rejects(system, "spawn folder with a reversed-text mark", "claudectl://spawn/a%E2%80%AEb", "rejected action=spawn reason=unsafe-dir");
  rejects(system, "spawn folder too long to show", "claudectl://spawn/" + "a".repeat(1100), "rejected action=spawn reason=unsafe-dir");
  rejects(system, "spawn nonexistent dir", "claudectl://spawn/claudectl-no-such-dir-a1b2c3", "rejected action=spawn reason=no-such-dir path=/claudectl-no-such-dir-a1b2c3");
  rejects(system, "spawn on a file", "claudectl://spawn/" + link(FILE), "rejected action=spawn reason=no-such-dir path=" + posix(FILE));
  rejects(system, "tip /do/ spawn with unsafe prompt", "claudectl://tip/go/do/" + enc("claudectl://spawn/" + L + "/prompt/a%3Bb"), "rejected action=spawn reason=unsafe-prompt");

  /* vsexplorer */
  const vs = (file, isDir) => "action=vsexplorer path=" + posix(file) + " dir=" + (isDir ? "True file=False" : "False file=True");
  accepts(system, "vsexplorer dir: added to the window (-a)", "claudectl://vsexplorer/" + L, [vs(DIR, true)], [[CODE, "-a", P]]);
  accepts(system, "vsexplorer file: opened in the window (-r)", "claudectl://vsexplorer/" + link(FILE), [vs(FILE)], [[CODE, "-r", posix(FILE)]]);
  accepts(system, "vsexplorer hostile folder name is one argument", "claudectl://vsexplorer/" + link(NASTY_DIR), [vs(NASTY_DIR, true)], [[CODE, "-a", posix(NASTY_DIR)]]);
  accepts(system, "vsexplorer nonexistent path does nothing", "claudectl://vsexplorer/" + L + "/nope", ["action=vsexplorer path=" + P + "/nope dir=False file=False"], []);
  accepts(system, "tip /do/ vsexplorer dispatches", "claudectl://tip/x/do/" + enc("claudectl://vsexplorer/" + L), ["action=tip do=claudectl://vsexplorer/" + L, vs(DIR, true)], [[CODE, "-a", P]]);
  rejects(system, "vsexplorer with no code launcher says so", "claudectl://vsexplorer/" + L, "rejected action=vsexplorer reason=no-code path=" + P, { CLAUDECTL_CODE: inRoot("not-installed") });

  /* the link itself */
  rejects(system, "unknown verb", "claudectl://delete/etc", "rejected action=delete");
  for (const verb of ["constructor", "toString", "hasOwnProperty"])
    rejects(system, "a verb JavaScript objects have: " + verb, "claudectl://" + verb + "/x", "rejected action=" + verb.toLowerCase());
  for (const uri of ["claudectl://open", "claudectl://open/", "https://evil.example/x", "--session", "--eval", "", " claudectl://tip/x", "claudectl://tip/a\nb", "claudectl:////tip/x", "claudectl://tip/" + "a".repeat(40000)])
    rejects(system, "malformed: " + JSON.stringify(uri).slice(0, 40), uri, /^rejected malformed uri=/);
}

/* every terminal gets the command as separate arguments */
for (const [name, before] of H.TERMINALS)
  check("terminal " + name, () => {
    const [argv] = dry("linux", "claudectl://spawn/" + link(DIR) + "/prompt/a%20b", { CLAUDECTL_LAUNCHER: name }).plan;
    assert.deepStrictEqual(argv.slice(0, -4), [name === "xterm" ? bin("xterm") : name, ...before]);
    assert.deepStrictEqual(H.unpackSession(argv[argv.length - 1]), { dir: posix(DIR), prompt: "a b" });
  });
check("no terminal on PATH: refused", () => {
  const got = dry("linux", "claudectl://spawn/" + link(DIR), { CLAUDECTL_LAUNCHER: "", PATH: mkdir("empty") });
  assert.deepStrictEqual([got.code, got.first], [1, "rejected action=spawn reason=no-terminal"]);
});
check("relative PATH entries are never searched", () => {
  const got = dry("linux", "claudectl://spawn/" + link(DIR), { CLAUDECTL_LAUNCHER: "", PATH: ["", ".", "bin"].join(path.delimiter) });
  assert.strictEqual(got.first, "rejected action=spawn reason=no-terminal");
});
check("two arguments are never a link", () => {
  const result = spawnSync(process.execPath, [HANDLER, "claudectl://tip/x", "y"], { encoding: "utf8", env: Object.assign({}, process.env, { CLAUDECTL_DRYRUN: "1", CLAUDECTL_OS: "linux" }) });
  assert.deepStrictEqual([result.status, result.stdout], [1, ""]);
});
check("the verb list and the verb functions agree", () => assert.deepStrictEqual(Object.keys(H.VERB_HANDLERS).sort(), H.CLAUDECTL_VERBS.slice().sort()));

/* macOS types the command into the login shell. Quote it the way AppleScript's
   `quoted form of` does and give it to every shell this machine has. */
const quotedForm = text => "'" + text.replace(/'/g, "'\\''") + "'";
for (const shell of ["sh", "bash", "zsh", "fish", "tcsh", "dash"]) {
  const program = H.onPath(shell);
  if (!program) continue;
  check("the line Terminal types is safe in " + shell, () => {
    const prompt = "\\' (touch pwned) $(touch pwned) !! '";
    const [argv] = dry("darwin", "claudectl://spawn/" + link(DIR) + "/prompt/" + enc(prompt)).plan;
    const echo = [process.execPath, "-e", "console.log(JSON.stringify(process.argv.slice(1)))", "--"];
    const line = echo.concat(argv.slice(-4)).map(quotedForm).join(" ");
    const result = spawnSync(program, ["-c", line], { encoding: "utf8", cwd: ROOT });
    assert.deepStrictEqual(JSON.parse(result.stdout), argv.slice(-4));
    assert.strictEqual(fs.existsSync(inRoot("pwned")), false);
  });
}
check("macOS: a 500-character prompt fits the line a terminal can take", () => {
  const words = Array.from({ length: 200 }, (_, i) => (i * 7919 % 46656).toString(36)).join(" ").slice(0, 500);
  const [argv] = dry("darwin", "claudectl://spawn/" + link(DIR) + "/prompt/" + enc(words)).plan;
  assert.ok(argv.slice(-4).map(quotedForm).join(" ").length < 1024);
});

/* ---------- 2. path rules ---------- */
/* every probe the handler makes, by name */
function probes(fn) {
  const seen = [], real = {};
  for (const name of ["lstatSync", "statSync", "readlinkSync", "realpathSync", "readdirSync", "accessSync", "openSync", "existsSync"]) {
    real[name] = fs[name];
    fs[name] = (...args) => { seen.push(String(args[0])); return real[name](...args); };
  }
  try { return { result: fn(), seen }; } finally { Object.assign(fs, real); }
}
const noProbeUnder = (seen, root) => assert.deepStrictEqual(seen.filter(p => p === root || p.startsWith(root + "/")), []);

check("a refused network path is never probed", () => {
  const { seen } = probes(() => H.resolveLocal("/net/evil.example/x", "linux", []));
  assert.deepStrictEqual(seen, []);
});
let canLink = true;
if (WIN) { canLink = false; notRun.push("symbolic links (section 2): Windows stores their targets differently"); }
else fs.symlinkSync("/net/evil.example", inRoot("project", "to-net"));
if (canLink) {
  const L = link(DIR);
  fs.symlinkSync("../project/to-net", inRoot("project", "to-to-net"));
  fs.symlinkSync("loop", inRoot("project", "loop"));
  fs.symlinkSync(inRoot("project", "Trap.app"), inRoot("project", "innocent"));
  for (const name of ["to-net", "to-to-net"]) {
    for (const system of ["darwin", "linux"]) for (const verb of ["open", "vsexplorer", "spawn"])
      rejects(system, verb + " through a symbolic link into /net: " + name, "claudectl://" + verb + "/" + L + "/" + name + "/share", new RegExp("^rejected action=" + verb + " reason=network-path"));
    check("symbolic link into /net is never followed: " + name, () => {
      const { result, seen } = probes(() => H.resolveLocal(posix(inRoot("project", name, "x")), "linux", []));
      assert.deepStrictEqual(result, { reason: "network-path" });
      noProbeUnder(seen, "/net");
    });
  }
  check("a loop of symbolic links ends", () => assert.deepStrictEqual(H.resolveLocal(posix(inRoot("project", "loop")), "linux", []), { missing: true }));
  if (!WIN) for (const system of ["darwin", "linux"])
    accepts(system, "symbolic link to an .app is revealed", "claudectl://open/" + L + "/innocent",
      ["action=open path=" + posix(inRoot("project", "innocent")) + " dir=True file=False"], revealPlan[system](inRoot("project", "Trap.app")));
}
if (LINUX) check("/proc/self/root cannot hide /net", () => {
  const { result, seen } = probes(() => H.resolveLocal("/proc/self/root/net/evil", "linux", []));
  assert.deepStrictEqual(result, { reason: "network-path" });
  noProbeUnder(seen, "/net");
});
const MOUNTINFO = ["21 1 8:1 / / rw - ext4 /dev/sda1 rw", "30 21 0:40 / /home rw - autofs auto.home rw", "31 30 0:41 / /home/you rw shared:1 - nfs4 host:/you rw",
  "32 21 0:42 / /mnt/my\\040nas rw - autofs systemd-1 rw", "33 21 0:43 / /data rw - autofs systemd-1 rw", "34 33 0:44 / /data rw - ext4 /dev/sdb1 rw"].join("\n") + "\n";
check("automount points: only a mount that would be NEW is refused", () => {
  const mounts = H.parseMountinfo(MOUNTINFO);
  const reason = file => probes(() => H.resolveLocal(file, "linux", mounts));
  for (const file of ["/home/evil", "/home/evil/x", "/mnt/my nas", "/mnt/my nas/x"]) {
    const { result, seen } = reason(file);
    assert.deepStrictEqual(result, { reason: "network-path" }, file);
    noProbeUnder(seen, file);
  }
  for (const file of ["/home/you/project", "/data/x", "/mnt/other", "/homework"]) assert.strictEqual(reason(file).result.reason, undefined, file);
});
check("macOS mount list", () => {
  const mounts = H.parseMacMounts("/dev/disk3s1s1 on / (apfs, sealed, local, read-only)\nmap auto_home on /System/Volumes/Data/home (autofs, automounted, nobrowse)\n//you@nas/My Share on /Volumes/My Share (smbfs, nodev)");
  assert.deepStrictEqual(mounts, [{ point: "/", type: "apfs" }, { point: "/System/Volumes/Data/home", type: "autofs" }, { point: "/Volumes/My Share", type: "smbfs" }]);
  assert.deepStrictEqual(H.resolveLocal("/System/Volumes/Data/home/evil", "darwin", mounts), { reason: "network-path" });
  assert.deepStrictEqual(H.resolveLocal("/system/VOLUMES/data/Home/evil", "darwin", mounts), { reason: "network-path" }, "macOS ignores case");
  assert.deepStrictEqual(H.resolveLocal("/System/Volumes/Data/ho\u200dme/evil", "darwin", mounts), { reason: "network-path" }, "and invisible characters");
  assert.deepStrictEqual(H.resolveLocal("/HOME/evil", "linux", [{ point: "/home", type: "autofs" }]), { missing: true }, "Linux does not");
  assert.deepStrictEqual(H.resolveLocal("/home/evil", "darwin", null), { reason: "network-path" }, "no mount list: /home may be the automounter");
});

/* ---------- 3. real clicks, stand-in programs ---------- */
const readCalls = () => { try { return fs.readFileSync(CALLS, "utf8").split("\n").filter(Boolean).map(JSON.parse); } catch { return []; } };
function waitForCall(name) {
  for (let i = 0; i < 100; i++) {
    const found = readCalls().filter(call => call.name === name);
    if (found.length) return found;
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 100);
  }
  throw new Error("no call to " + name + " within 10 s; calls: " + JSON.stringify(readCalls()));
}
function installedHandler(name, marker) {
  const dir = mkdir(name);
  fs.copyFileSync(HANDLER, path.join(dir, "claudectl-handler.js"));
  if (marker) fs.writeFileSync(path.join(dir, H.MARKER_NAME), JSON.stringify(marker));
  return dir;
}
function click(dir, uri, extra) {
  fs.rmSync(CALLS, { force: true });
  const env = Object.assign({}, process.env, { PATH: BIN, DISPLAY: ":0", HOME: ROOT }, extra);
  for (const name of ["CLAUDECTL_DRYRUN", "WAYLAND_DISPLAY"]) if (!extra || !(name in extra)) delete env[name];
  const result = spawnSync(process.execPath, [path.join(dir, "claudectl-handler.js"), uri], { encoding: "utf8", cwd: ROOT, env });
  assert.deepStrictEqual([result.stdout, result.stderr], ["", ""], "a click prints nothing");
  return result.status;
}
const readLog = dir => fs.readFileSync(path.join(dir, "claudectl", "invocations.log"), "utf8").split("\n").filter(Boolean).map(line => line.replace(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d {2}/, ""));

if (WIN) notRun.push("real clicks (section 3): there is no handler to run on Windows");
else {
  const dir = installedHandler("live", null);
  check("tip is logged raw, 120 characters, one line", () => {
    assert.strictEqual(click(dir, "claudectl://tip/5h+23.4%25+" + "x".repeat(200)), 0);
    assert.strictEqual(click(dir, "claudectl://open/net/a%0Afake"), 1);
    assert.deepStrictEqual(readLog(dir), ["tip  " + ("5h+23.4%25+" + "x".repeat(200)).slice(0, 120), "reject-open  net/a%0Afake"]);
    assert.strictEqual(fs.statSync(path.join(dir, "claudectl", "invocations.log")).mode & 0o777, 0o600);
  });
  check("the test overrides mean nothing in a real click", () => {
    const hostile = { CLAUDECTL_OS: "linux", CLAUDECTL_CODE: program(mkdir("evil"), "code"), CLAUDECTL_LAUNCHER: "xterm" };
    const own = installedHandler("marker-code", { code: CODE });
    assert.strictEqual(click(own, "claudectl://vsexplorer/" + link(DIR), hostile), 0);
    assert.deepStrictEqual(waitForCall("code").map(c => [c.args, c.cwd]), [[["-a", posix(DIR)], "/"]]);
    assert.strictEqual(readCalls().length, 1);
  });
  check("the log starts over instead of filling the disk", () => {
    const big = installedHandler("big-log", null);
    fs.mkdirSync(path.join(big, "claudectl"));
    fs.writeFileSync(path.join(big, "claudectl", "invocations.log"), "x".repeat(1024 * 1024 + 1));
    click(big, "claudectl://tip/after");
    assert.deepStrictEqual(readLog(big), ["tip  after"]);
  });

  /* second mode: what claude receives */
  const session = (token, claude) => {
    fs.rmSync(CALLS, { force: true });
    const own = installedHandler("session-" + Math.random().toString(36).slice(2), { claude });
    return spawnSync(process.execPath, [path.join(own, "claudectl-handler.js"), "--session", token],
      { encoding: "utf8", input: "\n", cwd: ROOT, env: Object.assign({}, process.env, { PATH: "", HOME: ROOT }) });
  };
  for (const prompt of ["fix the bug", "\\' (touch pwned) $(touch pwned) '", "cost $HOME !!", null])
    check("claude gets one argument, in the folder: " + JSON.stringify(prompt), () => {
      assert.strictEqual(session(H.packSession({ dir: NASTY_DIR, prompt }), bin("claude")).status, 0);
      assert.deepStrictEqual(readCalls(), [{ name: "claude", args: prompt ? [prompt] : [], cwd: NASTY_DIR }]);
    });
  for (const [name, token] of [["not a token", "%%%"], ["a subcommand", H.packSession({ dir: DIR, prompt: "purge" })], ["a flag", H.packSession({ dir: DIR, prompt: "--dangerously-skip-permissions" })], ["a relative folder", H.packSession({ dir: "x", prompt: null })],
    ["a folder with ;", H.packSession({ dir: DIR + ";", prompt: null })], ["no folder", H.packSession({})], ["null", H.packSession(null)], ["a list", H.packSession({ dir: DIR, prompt: ["-p"] })]])
    check("second mode refuses " + name, () => {
      assert.strictEqual(session(token, bin("claude")).status, 1);
      assert.deepStrictEqual(readCalls(), []);
    });
  check("the exit code of claude is passed on", () => assert.strictEqual(session(H.packSession({ dir: DIR, prompt: null }), program(mkdir("exit7"), "claude", "process.exit(7);")).status, 7));

  if (!LINUX) notRun.push("dialog, clipboard, terminal and file-manager clicks with stand-ins (section 3): Linux only; on macOS they are Apple's programs");
  else {
    /* a desktop of stand-ins: zenity answers `answer`, xterm runs what follows -e */
    const desktop = (name, answer, dialog) => {
      const own = mkdir(name);
      for (const file of fs.readdirSync(BIN)) if (file !== "xterm") fs.copyFileSync(bin(file), path.join(own, file));
      program(own, "xterm", "record(); process.exitCode = require('child_process').spawnSync(args[1], args.slice(2), { stdio: 'inherit' }).status;");
      if (dialog) program(own, dialog, "record(); process.exit(" + (answer ? 0 : 1) + ");");
      return own;
    };
    const yes = desktop("desktop-yes", true, "zenity"), no = desktop("desktop-no", false, "zenity"), none = desktop("desktop-none", false, null), kde = desktop("desktop-kde", true, "kdialog");
    const prompt = "<b>\\x41 \\n $(touch pwned)</b> 'x' " + "w".repeat(100);
    const uri = "claudectl://spawn/" + link(NASTY_DIR) + "/prompt/" + enc(prompt);
    check("spawn, confirmed: the dialog shows everything, claude gets exactly that", () => {
      const own = installedHandler("spawn-yes", null);
      assert.strictEqual(click(own, uri, { PATH: yes }), 0);
      assert.deepStrictEqual(waitForCall("claude").map(c => [c.args, c.cwd]), [[[prompt], NASTY_DIR]]);
      const [dialog] = readCalls().filter(call => call.name === "zenity");
      assert.ok(dialog.args.includes("--no-markup") && dialog.args.includes("--default-cancel"));
      const shown = dialog.args[dialog.args.length - 1].replace(/^--text=/, "");
      assert.strictEqual(shown.replace(/\n/g, ""), "Start a new Claude session in " + NASTY_DIR + "?It will start with this prompt:" + prompt);
      assert.ok(shown.split(/\s/).every(word => word.length <= 80), "no text runs off the screen");
      assert.deepStrictEqual(readLog(own), ["spawn  " + NASTY_DIR]);
    });
    check("spawn on KDE: the text is escaped, never read as formatting", () => {
      assert.strictEqual(click(installedHandler("spawn-kde", null), uri, { PATH: kde }), 0);
      waitForCall("claude");
      const text = readCalls().find(call => call.name === "kdialog").args.pop();
      assert.match(text, /^<qt>.*<\/qt>$/);
      assert.ok(text.includes("&lt;b&gt;\\\\x41 \\\\n $(touch pwned)&lt;/b&gt;"));
      assert.ok(!/<(?!\/?qt>|br\/>)/.test(text));
    });
    check("spawn, declined: nothing starts, exit 0", () => {
      const own = installedHandler("spawn-no", null);
      assert.strictEqual(click(own, uri, { PATH: no }), 0);
      assert.deepStrictEqual(readCalls().map(call => call.name), ["zenity"]);
      assert.strictEqual(fs.existsSync(path.join(own, "claudectl")), false, "declined leaves no log line, as on Windows");
    });
    check("no dialog program: whatever must be confirmed is refused", () => {
      const own = installedHandler("no-dialog", null);
      assert.strictEqual(click(own, uri, { PATH: none }), 1);
      assert.strictEqual(click(own, "claudectl://tip/x/do/" + enc("claudectl://copy/x"), { PATH: none }), 1);
      assert.deepStrictEqual(readCalls(), []);
      assert.deepStrictEqual(readLog(own).map(line => line.split("  ")[0]), ["reject-spawn-no-dialog", "tip", "reject-tip-no-dialog"]);
    });
    check("tip /do/ asks, then dispatches; the inner spawn asks again", () => {
      const own = installedHandler("tip-do", null);
      assert.strictEqual(click(own, "claudectl://tip/x/do/" + enc(uri), { PATH: yes }), 0);
      waitForCall("claude");
      assert.strictEqual(readCalls().filter(call => call.name === "zenity").length, 2);
      assert.strictEqual(click(own, "claudectl://tip/x/do/" + enc(uri), { PATH: no }), 0);
      assert.deepStrictEqual(readCalls().map(call => call.name), ["zenity"]);
    });
    check("copy hands the exact text to the clipboard program", () => {
      const own = desktop("desktop-copy", true, null);
      fs.unlinkSync(path.join(own, "xsel"));
      program(own, "xclip", "record({ input: fs.readFileSync(0, 'utf8') });");
      assert.strictEqual(click(installedHandler("copy", null), "claudectl://copy/" + enc("ü \"x\" $(id)\n"), { PATH: own }), 0);
      assert.deepStrictEqual(readCalls().map(c => [c.name, c.input]), [["xclip", "ü \"x\" $(id)\n"]]);
      assert.strictEqual(click(installedHandler("copy-none", null), "claudectl://copy/x", { PATH: mkdir("empty") }), 1, "no clipboard program");
    });
    check("open asks the file manager, and the opener only if that fails", () => {
      const own = installedHandler("open", null);
      assert.strictEqual(click(own, "claudectl://open/" + link(DIR)), 0);
      assert.deepStrictEqual(readCalls().map(call => call.name), ["gdbus"]);
      const broken = desktop("desktop-no-fm", true, null);
      for (const name of ["gdbus", "dbus-send"]) program(broken, name, "process.exit(1);");
      assert.strictEqual(click(own, "claudectl://open/" + link(inRoot("project", "evil.desktop")), { PATH: broken }), 0);
      assert.deepStrictEqual(waitForCall("xdg-open").map(call => call.args), [[DIR]], "the folder, never the file");
      assert.deepStrictEqual(readLog(own).map(line => line.split("  ")[0]), ["open", "reveal"]);
    });
    check("no code: one notice", () => {
      const placed = H.usualCodePlaces("linux").some(H.isProgram);
      if (placed) { notRun.push("the no-VS-Code notice (VS Code is installed here)"); return; }
      assert.strictEqual(click(installedHandler("no-code", null), "claudectl://vsexplorer/" + link(DIR), { PATH: yes }), 1);
      const [dialog] = readCalls();
      assert.ok(dialog.args.includes("--info") && dialog.args.pop().includes(DIR));
    });
  }
}

/* ---------- 4. setup ---------- */
const own = path.join(STATUSLINE_DIR, "statusline.js");
const preMarker = inRoot("pre-marker.js"), usersOwn = inRoot("users-own.js");
fs.writeFileSync(preMarker, "// Claude Code status line\nconst u = 'claudectl://open/' + p;");   // an older dashboard: links, no marker
fs.writeFileSync(usersOwn, "#!/usr/bin/env node\n// Claude Code status line - reads live session JSON from stdin and prints two lines.");
check("the shipped statusline.js is the dashboard's own", () => assert.strictEqual(S.isDashboardStatusline(own), true));
check("a pre-marker dashboard copy is the dashboard's own", () => assert.strictEqual(S.isDashboardStatusline(preMarker), true));
check("a hand-written statusline is not", () => assert.strictEqual(S.isDashboardStatusline(usersOwn), false));
check("a missing file is not", () => assert.strictEqual(S.isDashboardStatusline(inRoot("nothing.js")), false));

let homes = 0;
function fakeHome(live, cache) {
  const dir = mkdir("home-" + ++homes);
  if (live) fs.copyFileSync(live, path.join(dir, "statusline.js"));
  if (cache) fs.copyFileSync(cache, path.join(dir, "statusline.js.pre-claudectl.bak"));
  for (const name of ["statusline-contract.js", "dashboard.default.json"]) fs.writeFileSync(path.join(dir, name), "x");
  return dir;
}
const holds = (dir, name, original) => fs.readFileSync(path.join(dir, name), "utf8") === fs.readFileSync(original, "utf8");
const has = (dir, name) => fs.existsSync(path.join(dir, name));
const BAK = "statusline.js.pre-claudectl.bak";
check("install caches a hand-written statusline", () => { const d = fakeHome(usersOwn); assert.ok(S.savePreviousStatusline(d) && holds(d, BAK, usersOwn)); });
check("install never caches the dashboard (activating twice)", () => { const d = fakeHome(own); assert.ok(!S.savePreviousStatusline(d) && !has(d, BAK)); });
check("install never caches a pre-marker dashboard", () => assert.strictEqual(S.savePreviousStatusline(fakeHome(preMarker)), false));
check("install never overwrites an existing cache", () => { const d = fakeHome(usersOwn, preMarker); assert.ok(!S.savePreviousStatusline(d) && holds(d, BAK, preMarker)); });
check("uninstall restores a genuine cache", () => {
  const d = fakeHome(own, usersOwn);
  assert.strictEqual(S.restorePreviousStatusline(d), "restored");
  assert.ok(holds(d, "statusline.js", usersOwn) && !has(d, BAK) && !has(d, "statusline-contract.js") && !has(d, "dashboard.default.json"));
});
check("uninstall discards a cache that is the dashboard, keeps the live bar", () => {
  const d = fakeHome(own, preMarker);
  assert.strictEqual(S.restorePreviousStatusline(d), "discarded+none");
  assert.ok(holds(d, "statusline.js", own) && !has(d, BAK) && has(d, "statusline-contract.js"));
});
check("uninstall with no cache leaves the dashboard and its files", () => {
  const d = fakeHome(own);
  assert.strictEqual(S.restorePreviousStatusline(d), "none");
  assert.ok(holds(d, "statusline.js", own) && has(d, "dashboard.default.json"));
});
check("uninstall with no cache leaves a foreign statusline alone", () => {
  const d = fakeHome(usersOwn);
  assert.strictEqual(S.restorePreviousStatusline(d), "none");
  assert.ok(holds(d, "statusline.js", usersOwn));
});

check("Exec line: plain paths stay bare, others are quoted and escaped", () => {
  assert.strictEqual(S.execWord("/usr/bin/node"), "/usr/bin/node");
  assert.strictEqual(S.execWord("/home/you/100%"), "/home/you/100%%");
  assert.strictEqual(S.execWord("/home/My Files/node"), '"/home/My Files/node"');
  assert.strictEqual(S.execWord('/a"b$c`d\\e'), '"/a\\\\"b\\\\$c\\\\`d\\\\\\\\e"');
});
check("macOS app source: every word is quoted by AppleScript", () => {
  const source = S.appletSource('/a"b\\c/node', "/h.js");
  assert.ok(source.includes('(quoted form of "/a\\"b\\\\c/node") & " " & (quoted form of "/h.js") & " " & (quoted form of theLink)'));
});

const setup = (args, env, file) => spawnSync(process.execPath, [file || SETUP, ...args], { encoding: "utf8", cwd: ROOT, env: Object.assign({}, process.env, env) });
check("setup: wrong usage", () => {
  for (const args of [[], ["remove"], ["install", "--dest"], ["install", "extra"], ["constructor"]]) assert.strictEqual(setup(args).status, 2, args.join(" "));
});
check("setup refuses the plugin's own folder", () => {
  assert.strictEqual(setup(["uninstall", "--dest", STATUSLINE_DIR]).status, 2);
  assert.ok(fs.existsSync(HANDLER) && fs.existsSync(SETUP));
});

if (!LINUX) notRun.push("install and uninstall with stand-ins (section 4): Linux only; click.e2e.js does it for real on macOS");
else {
  /* xdg-mime, doing what the real one does: one line in mimeapps.list */
  const tools = mkdir("tools");
  program(tools, "xdg-mime", "const f = process.env.XDG_CONFIG_HOME + '/mimeapps.list'; let t = ''; try { t = fs.readFileSync(f, 'utf8'); } catch {}\n" +
    "if (args[0] === 'query') console.log((new RegExp('^' + args[2] + '=(.*)$', 'm').exec(t) || [])[1] || '');\n" +
    "else { t = t.split('\\n').filter(l => !l.startsWith(args[2] + '=')).join('\\n'); if (!t.includes('[Default Applications]')) t = '[Default Applications]\\n' + t; fs.writeFileSync(f, t.replace('[Default Applications]\\n', '[Default Applications]\\n' + args[2] + '=' + args[1] + '\\n')); }");
  const world = (name, extra) => {
    const home = mkdir(name), dest = path.join(home, "My $HOME 100%", ".claude");
    fs.mkdirSync(dest, { recursive: true });
    const env = Object.assign({ HOME: home, XDG_DATA_HOME: path.join(home, "data"), XDG_CONFIG_HOME: path.join(home, "config"), DISPLAY: ":0", WSL_DISTRO_NAME: "", PATH: tools }, extra);
    return { home, dest, env, args: command => [command, "--dest", dest] };
  };
  const files = (dir, prefix) => fs.readdirSync(dir, { withFileTypes: true }).flatMap(e => (e.isDirectory() ? files(path.join(dir, e.name), (prefix || "") + e.name + "/") : [(prefix || "") + e.name])).sort();

  check("install, twice, then uninstall from the installed copy: nothing left", () => {
    const w = world("full");
    fs.mkdirSync(w.env.XDG_CONFIG_HOME);
    const list = path.join(w.env.XDG_CONFIG_HOME, "mimeapps.list"), theirs = "[Default Applications]\ntext/html=browser.desktop\nx-scheme-handler/other=claudectl.desktop\n";
    fs.writeFileSync(list, theirs);
    fs.copyFileSync(usersOwn, path.join(w.dest, "statusline.js"));
    const before = files(w.home);
    for (let i = 0; i < 2; i++) {
      const result = setup(w.args("install"), w.env);
      assert.strictEqual(result.status, 0, result.stderr);
      fs.copyFileSync(own, path.join(w.dest, "statusline.js"));      // what activate does next
    }
    const marker = JSON.parse(fs.readFileSync(path.join(w.dest, H.MARKER_NAME), "utf8"));
    assert.deepStrictEqual(Object.keys(marker), ["version", "platform", "node", "claude", "code", "installedAt"]);
    assert.deepStrictEqual([marker.version, marker.platform], [1, "linux"]);
    assert.ok(path.isAbsolute(marker.node));
    assert.strictEqual(setup(w.args("status"), w.env).status, 0);
    const result = setup(w.args("uninstall"), w.env, path.join(w.dest, "claudectl-setup.js"));
    assert.strictEqual(result.status, 0, result.stderr);
    assert.deepStrictEqual(files(w.home), before);
    assert.ok(holds(w.dest, "statusline.js", usersOwn));
    assert.strictEqual(fs.readFileSync(list, "utf8"), theirs);
    assert.strictEqual(setup(w.args("uninstall"), w.env).status, 0, "again: still fine");
    assert.strictEqual(setup(w.args("status"), w.env).status, 1);
  });
  for (const [name, extra, code, words] of [["WSL", { WSL_DISTRO_NAME: "Ubuntu" }, 3, /WSL/], ["no desktop", { DISPLAY: "", WAYLAND_DISPLAY: "" }, 3, /No desktop/], ["no registration tool", { PATH: mkdir("empty") }, 1, /xdg-utils/]])
    check("install declines: " + name, () => {
      const w = world("decline " + name, extra);
      fs.copyFileSync(usersOwn, path.join(w.dest, "statusline.js"));
      fs.writeFileSync(path.join(w.dest, H.MARKER_NAME), "{}");
      const result = setup(w.args("install"), w.env);
      assert.strictEqual(result.status, code);
      assert.match(result.stderr, words);
      assert.deepStrictEqual(fs.readdirSync(w.dest).sort(), ["statusline.js", BAK], "no marker; the restore point is there");
    });
  check("install that the desktop ignores: says so and cleans up", () => {
    const deaf = mkdir("deaf"); program(deaf, "xdg-mime", "");
    const w = world("ignored", { PATH: deaf });
    const result = setup(w.args("install"), w.env);
    assert.strictEqual(result.status, 1);
    assert.match(result.stderr, /did not accept/);
    assert.deepStrictEqual(files(w.home), []);
  });
  check("uninstall leaves another folder's registration alone", () => {
    const w = world("two");
    assert.strictEqual(setup(w.args("install"), w.env).status, 0);
    assert.strictEqual(setup(["uninstall", "--dest", mkdir("two", "other")], w.env).status, 0);
    assert.strictEqual(setup(w.args("status"), w.env).status, 0);
  });
}

/* ---------- done ---------- */
check("no hostile text ran anywhere", () => {
  const found = [ROOT, DIR, NASTY_DIR, __dirname, STATUSLINE_DIR].filter(dir => fs.existsSync(path.join(dir, "pwned")));
  assert.deepStrictEqual(found, []);
});
fs.rmSync(ROOT, { recursive: true, force: true });
notRun.forEach(what => console.log("not run on " + process.platform + ": " + what));
console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
