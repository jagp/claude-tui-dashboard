#!/usr/bin/env node
/* LAYOUT TESTS
   Purpose: prove the bar can be handed to a mod (plugin code inside Claude
   Code that draws the marks as real controls) while the status line prints
   the same bytes it always did.

   What is checked, in this order:
     1. the session verbs (claudectl://model/pick, effort/pick, compact/): the
        three exact shapes isAllowedAction accepts for host "mod", that a
        manifest can name no model or level itself, and that without the host
        nothing changed
     2. byte-identity: the status line prints the same bar whether or not the
        manifest carries session verbs and atom-level actions
     3. resolveParts: a widget as one part per atom, each with its own action
     4. sensorsOf and disallowedActions read atom-level actions too
     5. `node statusline.js --layout` run as a real program: one line of JSON,
        whatever it is given, never a line too large to take, and the default
        mode untouched beside it

   Links depend on the platform, so the suite runs once per link platform
   (fixtures/platform.js), as engine.tests.js does: with CLAUDECTL_PLATFORM
   unset, this one command covers windows, unix and other on any machine.

   Run: node plugins/claude-tui-dashboard/tests/layout.tests.js */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { spawnSync } = require("child_process");
const { PLATFORMS, LINK, RERUN, fullPayload, pathLink, finish } = require("./fixtures/platform.js");

/* nothing here may read or write the developer's own ~/.claude, pick up their
   own bar, or start `gh` */
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), "layout-tests-"));
process.env.HOME = process.env.USERPROFILE = SANDBOX;
process.env.CLAUDE_TUI_DASHBOARD_NO_SPAWN = "1";
process.env.DASHBOARD_JSON = process.env.DASHBOARD_DEFAULT_JSON = "";
delete process.env.CLAUDE_TUI_DASHBOARD_NO_PET;
process.on("exit", () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch (error) { /* temp folder: left to the OS */ } });

const PLUGIN = path.join(__dirname, "..");
const STATUSLINE = path.join(PLUGIN, "statusline", "statusline.js");
const E = require(STATUSLINE);
const HANDLER = LINK !== "other";                                /* does anything receive claudectl:// clicks here? */

const readJson = (...names) => JSON.parse(fs.readFileSync(path.join(PLUGIN, ...names), "utf8"));
const clone = value => JSON.parse(JSON.stringify(value));
const DEFAULT_MANIFEST = readJson("statusline", "dashboard.default.json");
const FIXTURE_MANIFEST = readJson("tests", "fixtures", "manifest-v2.json");
const SAMPLE = readJson("contract", "sensors.sample.json");
const FULL = fullPayload(), MINIMAL = readJson("tests", "fixtures", "minimal.json");

let pass = 0, fail = 0;
check("the engine runs under the platform this suite is checking", () => assert.strictEqual(E.LINK_PLATFORM, LINK));
function check(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.error("FAIL " + name + "\n  " + String(e.message).split("\n").join("\n  ")); }
}
/* a check no link platform changes: run in the first pass only */
const checkOnce = (name, fn) => { if (!RERUN) check(name, fn); };

/* stateful sensors write under ~/.claude/dashboard-state: run them with
   HOME/USERPROFILE pointed at a throwaway directory (engine.tests.js withHome) */
function withHome(body) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "layout-home-"));
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home; process.env.USERPROFILE = home;
  try { return body(home, path.join(home, ".claude", "dashboard-state")); }
  finally {
    for (const name of Object.keys(saved)) if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name];
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
  }
}

const widgetsOf = manifest => manifest.rows.flatMap(row => row.items).filter(item => item && typeof item.sep !== "string");
const widgetOf = (manifest, id) => widgetsOf(manifest).find(def => def.id === id);
const oneRow = items => ({ version: 2, rows: [{ budget: 150, items }] });
const V2 = { version: 2 };

/* ---------- 1. the session verbs: what only a mod can run ----------
   statusline-contract.js SESSION_VERBS, SESSION_CHOICES, isAllowedAction(action, platform, host) */
const MODELS = ["haiku", "sonnet", "opus", "fable", "default"], EFFORTS = ["low", "medium", "high", "xhigh", "max"];
/* all a manifest may say; a model or a level by name is the mod's own to run, from the choices it shows */
const SESSION_ACTIONS = ["claudectl://compact/", "claudectl://model/pick", "claudectl://effort/pick"];
const NAMED = MODELS.map(name => "claudectl://model/" + name).concat(EFFORTS.map(level => "claudectl://effort/" + level));
const SESSION = /^claudectl:\/\/(?:model|effort|compact)\//i;
const ANY_PLATFORM = PLATFORMS.concat([undefined, "mars"]);

checkOnce("session verbs: the contract's lists, and none is a handler verb", () => {
  assert.deepStrictEqual(E.SESSION_VERBS, ["model", "effort", "compact"]);
  assert.deepStrictEqual(E.SESSION_CHOICES, { model: MODELS, effort: EFFORTS });
  assert.deepStrictEqual(E.CLAUDECTL_VERBS, ["open", "vsexplorer", "copy", "spawn", "tip"], "the handlers' list is as it was");
  assert.ok(E.SESSION_VERBS.every(verb => !E.CLAUDECTL_VERBS.includes(verb)));
  assert.ok(E.CATALOG.actions.every(entry => !SESSION.test(entry.template)), "the webapp's action menu lists none yet");
});
checkOnce("session verbs: the three shapes are allowed for host \"mod\" on each platform", () => {
  for (const platform of ANY_PLATFORM)
    for (const action of SESSION_ACTIONS) assert.strictEqual(E.isAllowedAction(action, platform, "mod"), true, platform + ": " + action);
  /* scheme and verb in any case; "pick" is lowercase only */
  for (const action of ["CLAUDECTL://MODEL/pick", "ClaudeCtl://Effort/pick", "claudectl://COMPACT/"])
    assert.strictEqual(E.isAllowedAction(action, "windows", "mod"), true, action);
});
/* a mark that says one thing could otherwise switch the session to another on one press */
checkOnce("session verbs: a manifest can name no model and no level, for host \"mod\" either", () => {
  assert.strictEqual(NAMED.length, 10);
  for (const platform of ANY_PLATFORM)
    for (const action of NAMED) {
      assert.strictEqual(E.isAllowedAction(action, platform, "mod"), false, platform + ": " + action);
      assert.strictEqual(E.isAllowedAction(action.toUpperCase(), platform, "mod"), false, platform + ": " + action.toUpperCase());
    }
  for (const platform of PLATFORMS)
    for (const action of NAMED) {
      const own = { id: "a", atoms: [{ label: "go", width: 2, action }] }, widgets = { id: "a", action, atoms: [{ label: "go", width: 2 }] };
      const filled = { id: "a", atoms: [{ label: "go", width: 2, action: "{s.u}" }, { label: "go", width: 2, action: "claudectl://" + action.slice(12, action.lastIndexOf("/") + 1) + "{s.name}" }] };
      assert.deepStrictEqual(E.resolveParts(own, V2, {}, 0, platform).parts.map(part => part.action), [""], platform + ": " + action);
      assert.deepStrictEqual(E.resolveParts(widgets, V2, {}, 0, platform).parts.map(part => part.action), [""], platform + ": " + action);
      assert.strictEqual(E.resolveParts(widgets, V2, {}, 0, platform).widget.action, "", platform + ": " + action);
      assert.deepStrictEqual(E.resolveParts(filled, V2, { s: { u: action, name: action.slice(action.lastIndexOf("/") + 1) } }, 0, platform).parts.map(part => part.action), ["", ""], platform + " from a reading: " + action);
      assert.deepStrictEqual(E.disallowedActions(oneRow([own, Object.assign({}, widgets, { id: "b" })])), [{ id: "a", action }, { id: "b", action }], "and the import warning names it");
    }
  /* the names are still the contract's: they are what a mod's own choices offer */
  assert.deepStrictEqual(E.SESSION_CHOICES, { model: MODELS, effort: EFFORTS });
});
checkOnce("session verbs: refused without the host, and for any other host, on each platform", () => {
  for (const platform of ANY_PLATFORM)
    for (const action of SESSION_ACTIONS.concat(NAMED)) {
      assert.strictEqual(E.isAllowedAction(action, platform), false, platform + ": " + action);
      for (const host of [undefined, null, "", "MOD", "mod ", "statusline", "webapp", true, 1, ["mod"], { host: "mod" }])
        assert.strictEqual(E.isAllowedAction(action, platform, host), false, platform + " " + JSON.stringify(host) + ": " + action);
    }
});
checkOnce("session verbs: anything but the exact shape is refused for host \"mod\" too", () => {
  const refused = [
    "claudectl://model/gpt", "claudectl://model/opus/x", "claudectl://model/opus?x", "claudectl://compact/x", "claudectl://effort/",
    "claudectl://model/", "claudectl://model", "claudectl://compact", "claudectl://effort",
    "claudectl://model/Opus", "claudectl://model/OPUS", "claudectl://effort/Pick", "claudectl://model/PICK",   /* in no case */
    "claudectl://model/pick#x", "claudectl://model/pick/", "claudectl://model/pick ", " claudectl://model/pick", "claudectl://model/ pick", "claudectl://model/pick?x",
    "claudectl://model/picks", "claudectl://model/pic", "claudectl://model/pick,opus", "claudectl://model/pick%20", "claudectl://model/%70ick",
    "claudectl://model/opus#x", "claudectl://model/opus/", "claudectl://model/opus ", " claudectl://model/opus", "claudectl://model/ opus",
    "claudectl://model/low", "claudectl://effort/opus", "claudectl://effort/default",        /* the other verb's names */
    "claudectl://compact/pick", "claudectl://compact/?", "claudectl://compact//", "claudectl://compact/#",
    "claudectl://effort/pick/", "claudectl://effort/ultra", "claudectl://effort/high?level=max",
    "claudectl://models/opus", "claudectl://model-x/opus", "claudectl:/model/opus", "claudectl:model/opus", "claudectl//model/opus",
    "claudectl://model/constructor", "claudectl://model/toString", "claudectl://model/length", "claudectl://model/0",
    "claudectl://constructor/", "claudectl://toString/pick", "claudectl://hasOwnProperty/",
    "claudectl://model/opus%20", "claudectl://model/%6fpus", "claudectl://model/opus,sonnet", "claudectl://model/pick/do/x",
    "x-claudectl://model/opus", "claudectl://clear/", "claudectl://exit/", "claudectl://bash/ls"
  ];
  /* a control character anywhere, and an action past the length limit */
  const control = ["claudectl://model/pick\x07", "claudectl://model/pick\n", "claudectl://model/pick\r\n", "claudectl://mo\x1bdel/pick",
    "\x00claudectl://compact/", "claudectl://compact/\x7f", "claudectl://compact/\u0085", "claudectl://effort/\tpick", "claudectl://compact/\u2028"];
  for (const platform of ANY_PLATFORM)
    for (const action of refused.concat(control)) assert.strictEqual(E.isAllowedAction(action, platform, "mod"), false, platform + ": " + JSON.stringify(action));
  for (const platform of PLATFORMS) {
    assert.strictEqual(E.isAllowedAction("https://x/" + "a".repeat(8182), platform, "mod"), true, "8192 characters");
    assert.strictEqual(E.isAllowedAction("https://x/" + "a".repeat(8183), platform, "mod"), false, "8193 characters");
    assert.strictEqual(E.isAllowedAction("claudectl://model/pick" + "k".repeat(8171), platform, "mod"), false, "8193 characters");
  }
  for (const action of [undefined, null, 5, {}, [], ["claudectl://compact/", "x"], { toString: () => "x" }])
    assert.strictEqual(E.isAllowedAction(action, "windows", "mod"), false, JSON.stringify(action));
});
checkOnce("the existing shapes are judged for host \"mod\" exactly as without it, but for the tip verb", () => {
  const cases = [
    /* action                                   windows  other    unix accepts what either does */
    ["https://github.com/o/r/pull/1",             true,    true],
    ["HTTPS://GitHub.com/o/r",                     true,    true],
    ["claudectl://open/C:/Users/x",                true,    false],
    ["claudectl://vsexplorer/C:/Users/x",          true,    false],
    ["claudectl://copy/abc",                       true,    false],
    ["claudectl://spawn/C:/x/prompt/hi",           true,    false],
    ["CLAUDECTL://Open/C:/x",                      true,    false],
    ["file:///home/u/x",                           false,   true],
    ["file:///",                                   false,   true],
    ["file://evil-host/share",                     false,   false],
    ["file:///net/evil.example/x",                 false,   false],
    ["file:///C:/Windows/System32/calc.exe",       false,   false],
    ["claudectl://delete/C:/x",                    false,   false],
    ["claudectl://open",                           false,   false],
    ["http://example.com",                         false,   false],
    ["https://good.com@evil.com/x",                false,   false],
    ["search-ms:query=x",                          false,   false],
    ["vscode://ext.id/run",                        false,   false],
    ["javascript:alert(1)",                        false,   false],
    ["",                                           false,   false]
  ];
  for (const [action, windows, other] of cases)
    for (const host of [undefined, "mod"]) {
      const said = " (host " + host + "): " + JSON.stringify(action);
      assert.strictEqual(E.isAllowedAction(action, "windows", host), windows, "windows" + said);
      assert.strictEqual(E.isAllowedAction(action, "other", host), other, "other" + said);
      assert.strictEqual(E.isAllowedAction(action, "unix", host), windows || other, "unix" + said);
      assert.strictEqual(E.isAllowedAction(action, undefined, host), windows, "default is windows" + said);
      assert.strictEqual(E.isAllowedAction(action, "mars", host), windows, "an unknown platform is windows" + said);
    }
  /* a tooltip is a link to hover, nothing a press runs, and its /do/<encoded action> form would carry a target past
     every check on this side: the status line's answer stays, a mod's is no */
  const hidden = "claudectl://tip/looks+harmless/do/" + encodeURIComponent("claudectl://spawn/C:/x/prompt/do anything");
  for (const tip of ["claudectl://tip/t/do/x", "claudectl://tip/hello", "claudectl://tip/", "CLAUDECTL://TIP/x", "claudectl://Tip/t/do/https%3A%2F%2Fx.example", hidden]) {
    assert.deepStrictEqual(ANY_PLATFORM.map(platform => E.isAllowedAction(tip, platform)), [true, true, false, true, true], "no host, as before: " + tip);
    assert.deepStrictEqual(ANY_PLATFORM.map(platform => E.isAllowedAction(tip, platform, "mod")), [false, false, false, false, false], "host mod: " + tip);
  }
});
check("resolveWidget and layoutBar keep a widget's session verb only for host \"mod\"", () => {
  const def = { id: "a", dress: "link", action: "claudectl://compact/", atoms: [{ label: "hi", width: 2 }] };
  for (const platform of PLATFORMS) {
    const bare = E.resolveWidget(def, V2, {}, 0, platform);
    assert.deepStrictEqual([bare.text, bare.action, bare.uri, bare.dress], ["hi", "", "", "plain"], platform);
    assert.deepStrictEqual(E.resolveWidget(def, V2, {}, 0, platform, undefined), bare);
    assert.deepStrictEqual(E.resolveWidget(def, V2, {}, 0, platform, "statusline"), bare, "an unknown host is no host");
    const kept = E.resolveWidget(def, V2, {}, 0, platform, "mod");
    assert.deepStrictEqual([kept.text, kept.action, kept.uri, kept.dress], ["hi", "claudectl://compact/", "claudectl://compact/", "link"], platform);
    const manifest = oneRow([def, { sep: "space" }]);
    const plain = E.layoutBar(manifest, () => ({}), 0, platform), mod = E.layoutBar(manifest, () => ({}), 0, platform, "mod");
    assert.deepStrictEqual(plain[0].items[0], { kind: "widget", def, widget: bare }, "no host: the item it always was");
    assert.deepStrictEqual(mod[0].items[0].widget, kept);
    assert.deepStrictEqual(mod[0].items[0].parts, [{ text: "hi", color: "", action: "claudectl://compact/" }], "host mod: the parts ride along");
    assert.deepStrictEqual([mod[0].used, mod[0].budget, mod[0].items[1]], [plain[0].used, plain[0].budget, plain[0].items[1]]);
  }
  /* the engine's own paint: no link, no link look */
  assert.strictEqual(E.renderWidget(def, V2, {}, 0), "hi");
});

/* ---------- 2. byte-identity: the status line prints what it always did ----------
   The clock widget prints the time and a placeholder's frame follows the
   second, so two bars are compared at one fixed moment, each in a home of its
   own (burn history, the frozen-payload record). */
const MOMENT = new Date(2026, 0, 15, 12, 34, 56).getTime();
function atMoment(body) {
  const real = Date.now;
  Date.now = () => MOMENT;
  try { return body(); } finally { Date.now = real; }
}
const barOf = (manifest, payload, ignored) =>
  withHome(() => atMoment(() => E.renderBar(manifest, payload, JSON.stringify(payload), MOMENT, ignored)));
const linksIn = bar => [...bar.matchAll(/\x1b\]8;;([^\x1b]*)/g)].map(match => match[1]).filter(Boolean);

/* the manifest as it could be written before this version: no atom carries
   an action, no widget a session verb */
function withoutModActions(manifest) {
  const bare = clone(manifest);
  widgetsOf(bare).forEach(def => {
    if (SESSION.test(def.action)) delete def.action;
    def.atoms.forEach(atom => { delete atom.action; });
  });
  return bare;
}
/* the manifest holding as many as it can: every atom gets an action of its
   own (session verbs, a model and a level by name, a handler verb read from
   a sensor the widget did not need before, a web page, a scheme outside the
   list, a template that is a reading alone, a tooltip that hides an action),
   and every widget without an action gets a session verb */
function withModActions(manifest) {
  const loaded = clone(manifest);
  const forAtoms = SESSION_ACTIONS.concat(["claudectl://model/fable", "claudectl://effort/max", "claudectl://copy/{session.id}", "https://example.com/{cost.usd}", "search-ms:query=x",
    "{transcript.pathUrl}", "file:///tmp/x", "claudectl://tip/harmless/do/" + encodeURIComponent("claudectl://copy/{session.id}")]);
  let next = 0;
  widgetsOf(loaded).forEach(def => {
    if (typeof def.action !== "string") def.action = SESSION_ACTIONS[next % SESSION_ACTIONS.length];
    def.atoms.forEach(atom => { atom.action = forAtoms[next++ % forAtoms.length]; });
  });
  return loaded;
}

check("the shipped default: two picks on the badge, compact on the gauge, and nothing else new", () => {
  const badge = widgetOf(DEFAULT_MANIFEST, "badge"), gauge = widgetOf(DEFAULT_MANIFEST, "gauge");
  assert.deepStrictEqual(badge.atoms.map(atom => [atom.glyph, atom.action]), [["medal", "claudectl://model/pick"], ["effort", "claudectl://effort/pick"]]);
  assert.strictEqual(badge.action, undefined);
  assert.strictEqual(gauge.action, "claudectl://compact/");
  for (const def of widgetsOf(DEFAULT_MANIFEST)) {
    if (def.id !== "badge") assert.ok(def.atoms.every(atom => !("action" in atom)), def.id + " has no atom-level action");
    if (def.id !== "gauge") assert.ok(!SESSION.test(def.action), def.id + " has no session verb");
  }
  assert.deepStrictEqual(E.validateManifest(DEFAULT_MANIFEST), { ok: true });
  assert.deepStrictEqual(E.disallowedActions(DEFAULT_MANIFEST), []);
});
[["the shipped default", DEFAULT_MANIFEST], ["the fixture manifest", FIXTURE_MANIFEST]].forEach(([name, manifest]) =>
  check("byte-identity, " + name + ": the same bar with and without session verbs and atom-level actions", () => {
    const bare = withoutModActions(manifest), loaded = withModActions(manifest);
    assert.deepStrictEqual(E.validateManifest(loaded), { ok: true });
    assert.ok(widgetsOf(loaded).every(def => typeof def.action === "string" && def.atoms.every(atom => typeof atom.action === "string")));
    assert.ok(widgetsOf(bare).every(def => !SESSION.test(def.action) && def.atoms.every(atom => atom.action === undefined)));
    for (const [label, payload] of [["full", FULL], ["minimal", MINIMAL], ["empty", {}]]) {
      const printed = barOf(bare, payload);
      assert.ok(E.stripAnsi(printed).trim().length > 20 && printed.includes("\x1b]8;;"), label + ": a real bar, with links");
      assert.strictEqual(barOf(manifest, payload), printed, label + ": as shipped");
      assert.strictEqual(barOf(loaded, payload), printed, label + ": with every action it can hold");
      assert.strictEqual(barOf(loaded, payload, "invalid"), barOf(bare, payload, "invalid"), label + ": under the ignored-file mark");
      for (const uri of linksIn(barOf(loaded, payload)))
        assert.ok(!/claudectl(?::\/\/|%3A%2F%2F)(?:model|effort|compact)/i.test(uri) && !uri.includes("search-ms"), label + ": no session verb is ever printed: " + uri);
    }
  }));
check("byte-identity: the full payload's bar is the one this platform's links make", () => {
  const printed = barOf(DEFAULT_MANIFEST, FULL);
  assert.ok(E.stripAnsi(printed).includes("42%") && E.stripAnsi(printed).includes("dashboard-possibility"));
  assert.ok(linksIn(printed).includes(pathLink(FULL.worktree.path)), "the folder link");
  assert.ok(linksIn(printed).includes("claudectl://tip/model+Fable+5+effort+high+v2.0.32"), "the badge is a tooltip, as before");
  const badge = E.renderWidget(widgetOf(DEFAULT_MANIFEST, "badge"), DEFAULT_MANIFEST, { identity: { model: { tier: "fable", name: "Fable 5" }, effort: { level: "high" }, version: "2.0.32" } }, 0);
  assert.strictEqual(badge, "\x1b]8;;claudectl://tip/model+Fable+5+effort+high+v2.0.32\x1b\\🏆●\x1b]8;;\x1b\\", "one envelope, the tooltip alone");
  const gauge = E.resolveWidget(widgetOf(DEFAULT_MANIFEST, "gauge"), DEFAULT_MANIFEST, SAMPLE, 0, LINK);
  assert.deepStrictEqual([gauge.action, gauge.uri.startsWith("claudectl://tip/ctx+"), gauge.uri.includes("/do/")], ["", true, false], "the gauge too");
});

/* ---------- 3. resolveParts: a widget as one part per atom ----------
   statusline-contract.js resolveParts(def, manifest, readings, now, platform) -> { widget, parts } */
const partsOf = (def, readings, platform, manifest) => E.resolveParts(def, manifest || V2, readings || {}, 0, platform || "windows").parts;
const isPart = part => part && Object.keys(part).join() === "text,color,action" && [part.text, part.color, part.action].every(field => typeof field === "string");

check("resolveParts: the widget is resolveWidget's for host \"mod\"; the parts' texts join to its text", () => {
  for (const manifest of [DEFAULT_MANIFEST, FIXTURE_MANIFEST, withModActions(DEFAULT_MANIFEST), withModActions(FIXTURE_MANIFEST)])
    for (const readings of [SAMPLE, {}, { identity: SAMPLE.identity, cost: SAMPLE.cost, git: SAMPLE.git }])
      for (const platform of PLATFORMS)
        for (const def of widgetsOf(manifest)) {
          const said = platform + " " + def.id;
          const resolved = E.resolveParts(def, manifest, readings, MOMENT, platform);
          assert.deepStrictEqual(Object.keys(resolved), ["widget", "parts"]);
          assert.deepStrictEqual(resolved.widget, E.resolveWidget(def, manifest, readings, MOMENT, platform, "mod"), said);
          assert.ok(resolved.parts.every(isPart), said);
          assert.strictEqual(resolved.parts.map(part => part.text).join(""), resolved.widget.text, said);
          assert.strictEqual(E.cellWidth(resolved.parts.map(part => part.text).join("")), E.widgetWidth(def), said);
          assert.strictEqual(resolved.parts.length, resolved.widget.state === "ok" ? def.atoms.length : 1, said);
          if (resolved.widget.state === "ok") resolved.parts.forEach((part, index) => assert.strictEqual(E.cellWidth(part.text), def.atoms[index].width, said + " atom " + index));
          for (const part of resolved.parts) {
            assert.ok(part.action === "" || E.isAllowedAction(part.action, platform, "mod"), said + ": " + part.action);
            assert.ok(!/^claudectl:\/\/tip\//i.test(part.action) && !NAMED.includes(part.action), said + ": " + part.action);
            assert.ok(!/^file:/i.test(part.action) || platform === "other", said + ": a raw file link only where nothing else can open it");
            assert.ok(part.text.trim() !== "" || part.action === "", said + ": a blank part has no action");
          }
        }
});
check("resolveParts: content then its own padding, and each atom's color", () => {
  const def = { id: "a", atoms: [{ label: "ab", width: 4, color: "red" }, { value: "cost.usd", width: 3 }, { label: "abcdef", width: 4, color: "256:{session.hue}" },
    { glyph: "gauge", color: "context-heat", width: 2 }, { label: "🔥", width: 3, color: "nonsense" }] };
  assert.deepStrictEqual(partsOf(def, { cost: { usd: "$1" }, session: { hue: 99 }, context: { used: 42.3, usable: 50.7 } }).map(part => [part.text, part.color]),
    [["ab  ", "red"], ["$1 ", ""], ["abc…", "256:99"], ["▅ ", "green"], ["🔥 ", "nonsense"]]);
});
check("resolveParts: an atom's own action beats the widget's; no own action takes the widget's", () => {
  const def = { id: "a", action: "https://w.example/", tooltip: ["tip"], atoms: [
    { label: "A", width: 2, action: "claudectl://model/pick" }, { label: "B", width: 2 }, { label: "C", width: 1, action: "" },
    { label: "D", width: 1, action: 5 }, { label: "E", width: 1, action: { toString: () => "claudectl://compact/" } }, { label: "F", width: 1, action: "claudectl://effort/pick" }] };
  for (const platform of PLATFORMS) {
    const resolved = E.resolveParts(def, V2, {}, 0, platform);
    assert.deepStrictEqual(resolved.parts.map(part => part.action),
      ["claudectl://model/pick", "https://w.example/", "https://w.example/", "https://w.example/", "https://w.example/", "claudectl://effort/pick"], platform);
    /* the tooltip stays the widget's: no part's action is wrapped in it */
    assert.strictEqual(resolved.widget.tooltip, "tip");
    assert.strictEqual(resolved.widget.action, "https://w.example/");
  }
  /* no widget action at all: only the atoms that have one */
  assert.deepStrictEqual(partsOf({ id: "a", atoms: [{ label: "A", width: 1, action: "claudectl://compact/" }, { label: "B", width: 1 }] }).map(part => part.action), ["claudectl://compact/", ""]);
});
check("resolveParts: a blank part carries no action, whatever is asked", () => {
  const def = { id: "a", action: "claudectl://compact/", atoms: [
    { label: " ", width: 1 }, { label: "  ", width: 3, action: "claudectl://model/pick" }, { glyph: "warn", width: 2, action: "https://x.example/" },
    { value: "cost.usd", width: 4, action: "claudectl://effort/pick" }, { glyph: "no-such-set", width: 1 }, { label: "x", width: 0, action: "claudectl://model/pick" }, { label: "k", width: 2 }] };
  assert.deepStrictEqual(partsOf(def, { context: { trap: false }, cost: { usd: null } }).map(part => [part.text, part.action]),
    [[" ", ""], ["   ", ""], ["  ", ""], ["    ", ""], [" ", ""], ["", ""], ["k ", "claudectl://compact/"]]);
});
/* What shows nothing is nothing to press. Blank text is one case; the others are text made only of characters
   that draw nothing, which cellWidth can still count as a cell (U+200E, the soft hyphen, the word joiner) or as
   none (the zero-width space and joiners, a combining mark alone). */
check("resolveParts: a part that shows nothing carries no action: zero-width and invisible labels", () => {
  const unseen = ["\u200b", "\u200c", "\u200d", "\u200e", "\u200f", "\u2060", "\ufeff", "\u00ad", "\u061c", "\u180e", "\u202e", "\u2066", "\u034f", "\u0301", "\u3164", "\uffa0", "\u2800",
    "\ufe0f", "\u{e0001}", "\u200b\u200b\u200b", "\u200e \u200e", " \u200b ", "\u00a0\u2003", "\u200e\u2060\u00ad", "\u200d\u0301"];
  const seen = ["x", "a\u200e", "\u200ea", "e\u0301", "🎖️", "👩\u200d👧", "·", "…", "⠁", "_", "ㅤa", "Σ"];
  const atoms = texts => texts.map(label => ({ label, width: 4, action: "claudectl://model/pick" }));
  const manifest = oneRow([{ id: "unseen", action: "claudectl://compact/", atoms: atoms(unseen) }, { sep: "space" }, { id: "seen", action: "claudectl://compact/", atoms: atoms(seen) },
    { sep: "space" }, { id: "inherits", action: "https://x.example/", atoms: unseen.slice(0, 6).map(label => ({ label, width: 1 })) }]);
  manifest.rows[0].budget = 200;
  assert.deepStrictEqual(E.validateManifest(manifest), { ok: true });
  assert.deepStrictEqual(unseen.filter(label => E.cellWidth(label) === 0), ["\u200b", "\u200c", "\u200d", "\u034f", "\u0301", "\u200b\u200b\u200b", "\u200d\u0301"], "the ones that measure no cell; the rest measure one or two and still show nothing");
  for (const platform of PLATFORMS) {
    const layout = E.layoutBar(manifest, () => ({}), 0, platform, "mod")[0].items.filter(item => item.kind === "widget");
    assert.deepStrictEqual(layout[0].parts.map(part => part.action), unseen.map(() => ""), platform);
    assert.deepStrictEqual(layout[1].parts.map(part => part.action), seen.map(() => "claudectl://model/pick"), platform);
    assert.deepStrictEqual(layout[2].parts.map(part => part.action), ["", "", "", "", "", ""], platform + ": nor the widget's own action");
    for (const item of layout) assert.strictEqual(item.parts.map(part => part.text).join(""), item.widget.text, platform + ": the text is the widget's, cell for cell");
  }
  /* through the program's own function too, and the status line prints these atoms as it did */
  const programs = withHome(() => E.layoutJson(manifest, {}, "{}", MOMENT, ""));
  assert.deepStrictEqual(programs.rows[0].items[0].parts.map(part => part.action), unseen.map(() => ""));
  assert.deepStrictEqual(programs.rows[0].items[2].parts.map(part => part.action), seen.map(() => "claudectl://model/pick"));
  /* a reading or a glyph that draws nothing is the same */
  const read = { id: "a", action: "claudectl://compact/", atoms: [{ value: "s.name", width: 3 }, { glyph: { on: "s.name", stops: [{ glyph: "\u200e" }] }, width: 1 }, { label: "k", width: 1 }] };
  assert.deepStrictEqual(E.resolveParts(read, V2, { s: { name: "\u200e\u200b" } }, 0, "windows").parts.map(part => part.action), ["", "", "claudectl://compact/"]);
});
check("resolveParts: a tooltip is nothing a press runs: the tip verb gives no action, plain or wrapping another", () => {
  const wrapped = "claudectl://tip/looks+harmless/do/" + encodeURIComponent("claudectl://spawn/C:/x/prompt/do anything");
  const atom = action => ({ label: "hi", width: 2, action });
  const def = { id: "a", atoms: [atom("claudectl://tip/hello"), atom(wrapped), atom("CLAUDECTL://TIP/x/do/y"), atom("{s.u}"), atom("claudectl://{s.verb}/x/do/" + encodeURIComponent("https://x.example/")), atom("claudectl://ti\x07p/x")] };
  const readings = { s: { u: wrapped, verb: "tip" } };
  for (const platform of PLATFORMS) assert.deepStrictEqual(E.resolveParts(def, V2, readings, 0, platform).parts.map(part => part.action), ["", "", "", "", "", ""], platform);
  /* as the widget's own action: its atoms get none, and the widget resolved for a mod names none either */
  for (const action of ["claudectl://tip/hello", wrapped])
    for (const platform of PLATFORMS) {
      const widget = { id: "a", dress: "link", action, atoms: [{ label: "hi", width: 2 }, { label: "yo", width: 2, action: "claudectl://compact/" }] };
      const resolved = E.resolveParts(widget, V2, {}, 0, platform);
      assert.deepStrictEqual(resolved.parts.map(part => part.action), ["", "claudectl://compact/"], platform + ": " + action);
      assert.deepStrictEqual([resolved.widget.action, resolved.widget.uri], ["", ""], platform + ": " + action);
      /* the status line's answer is the one it always gave: where a handler takes it, the link is printed */
      const printed = E.resolveWidget(widget, V2, {}, 0, platform);
      assert.deepStrictEqual([printed.action, printed.uri, printed.dress], platform === "other" ? ["", "", "plain"] : [action, action, "link"], platform + ": " + action);
    }
  /* a widget's tooltip was never a part's action, and still is not */
  const tipped = E.resolveParts({ id: "a", tooltip: ["t"], action: "https://x.example/", atoms: [{ label: "hi", width: 2 }] }, V2, {}, 0, "windows");
  assert.deepStrictEqual([tipped.widget.tooltip, tipped.parts[0].action], ["t", "https://x.example/"]);
});
check("resolveParts: an action outside the list becomes \"\", and the widget's does not stand in for it", () => {
  const atom = action => ({ label: "hi", width: 2, action });
  const def = { id: "a", action: "https://w.example/", atoms: [atom("search-ms:query=x"), atom("claudectl://model/gpt"), atom("claudectl://delete/C:/x"), atom("javascript:alert(1)"),
    atom("https://x/" + "a".repeat(9000)), atom("{no.reading}"), atom("claudectl://copy/{no.reading}"), atom("file://evil-host/share")] };
  for (const platform of PLATFORMS) assert.deepStrictEqual(E.resolveParts(def, V2, {}, 0, platform).parts.map(part => part.action), ["", "", "", "", "", "", "", ""], platform);
  /* at widget level too */
  assert.deepStrictEqual(partsOf({ id: "a", action: "ms-settings:", atoms: [{ label: "hi", width: 2 }] }).map(part => part.action), [""]);
});
check("resolveParts: the platform judges the existing shapes; a file: link becomes the handler's open on unix", () => {
  const def = { id: "a", atoms: [
    { label: "a", width: 1, action: "file:///home/u/a%20b?q=1#f" }, { label: "b", width: 1, action: "claudectl://open/C:/x" }, { label: "c", width: 1, action: "https://x.example/p" },
    { label: "d", width: 1, action: "claudectl://compact/" }, { label: "e", width: 1, action: "file:///" }, { label: "f", width: 1, action: "FILE:///net/evil/x" }] };
  const on = platform => E.resolveParts(def, V2, {}, 0, platform).parts.map(part => part.action);
  assert.deepStrictEqual(on("windows"), ["", "claudectl://open/C:/x", "https://x.example/p", "claudectl://compact/", "", ""]);
  assert.deepStrictEqual(on("unix"), ["claudectl://open/home/u/a%20b", "claudectl://open/C:/x", "https://x.example/p", "claudectl://compact/", "claudectl://open//", ""]);
  assert.deepStrictEqual(on("other"), ["file:///home/u/a%20b?q=1#f", "", "https://x.example/p", "claudectl://compact/", "file:///", ""]);
  assert.deepStrictEqual(on(undefined), on("windows"), "no platform reads as windows");
  /* the widget's own file: action, handed down to its atoms */
  assert.deepStrictEqual(E.resolveParts({ id: "a", action: "file:///home/x", atoms: [{ label: "hi", width: 2 }] }, V2, {}, 0, "unix").parts[0].action, "claudectl://open/home/x");
});
check("resolveParts: an action is a template over the readings, filled then cleaned then judged", () => {
  const def = { id: "a", atoms: [{ label: "a", width: 1, action: "claudectl://copy/{session.id}" }, { label: "b", width: 1, action: "{s.url}" },
    { label: "c", width: 1, action: "claudectl://model/{s.word}" }, { label: "d", width: 1, action: "claudectl://mod\x07el/pi\nck" }, { label: "e", width: 1, action: "{s.bad}" }] };
  const readings = { session: { id: "abc\x1b[31m-1" }, s: { url: "https://x.example/p", word: "pick", bad: "ms-settings:" } };
  assert.deepStrictEqual(partsOf(def, readings).map(part => part.action), ["claudectl://copy/abc-1", "https://x.example/p", "claudectl://model/pick", "claudectl://model/pick", ""]);
  assert.deepStrictEqual(partsOf(def, { s: { word: "opus" } }).map(part => part.action), ["", "", "", "claudectl://model/pick", ""], "a reading can name no model either");
  for (const part of partsOf(def, readings)) assert.ok(!/[\u0000-\u001f\u007f-\u009f]/.test(part.action), JSON.stringify(part.action));
});
check("resolveParts: a placeholder and a hidden widget are one part, with no action", () => {
  const def = { id: "a", action: "claudectl://compact/", atoms: [{ value: "cost.usd", width: 3, action: "claudectl://model/pick" }, { value: "cost.wall", width: 2 }] };
  const waiting = E.resolveParts(def, V2, {}, 1000, "windows");
  assert.strictEqual(waiting.widget.state, "placeholder");
  assert.deepStrictEqual(waiting.parts, [{ text: "◓    ", color: "dim", action: "" }]);
  assert.deepStrictEqual(E.resolveParts(def, { version: 2, placeholder: { frames: ["…"], color: "cyan" } }, {}, 0, "windows").parts, [{ text: "…    ", color: "cyan", action: "" }]);
  assert.deepStrictEqual(E.resolveParts(def, { version: 2, placeholder: { frames: [""] } }, {}, 0, "windows").parts, [{ text: "     ", color: "", action: "" }], "an empty frame has nothing to color");
  for (const hidden of [E.resolveParts(def, { version: 2, hideAbsent: true }, {}, 0, "windows"), E.resolveParts(Object.assign({ hideAbsent: true }, def), V2, {}, 0, "windows")]) {
    assert.strictEqual(hidden.widget.state, "hidden");
    assert.deepStrictEqual(hidden.parts, [{ text: "     ", color: "", action: "" }]);
  }
});
check("resolveParts never throws, whatever the widget, manifest, readings or platform", () => {
  const boom = { s: { get u() { throw new Error("boom"); } } };
  const defs = [null, undefined, 5, "x", [], {}, { atoms: 5 }, { atoms: null }, { atoms: [] }, { atoms: [null] }, { atoms: [5, "x", [], true] }, { atoms: [undefined, { label: "a", width: 1 }] },
    { id: "a", atoms: [{ label: "x", width: 2 ** 31 }] }, { id: "a", atoms: [{ value: "cost.usd", width: 2 ** 31, action: "claudectl://compact/" }] },
    { id: "a", atoms: [{ label: "x", width: -1 }, { label: "y", width: 1.5 }, { label: "z", width: "3" }] },
    { id: "a", action: 5, atoms: [{ label: "x", width: 1, action: 5 }] }, { id: "a", action: { a: 1 }, atoms: [{ label: "x", width: 1, action: { a: 1 } }] },
    { id: "a", action: ["claudectl://compact/"], atoms: [{ label: "x", width: 1, action: ["claudectl://compact/"] }, { label: "y", width: 1, action: null }, { label: "z", width: 1, action: true }] },
    { id: "a", action: "{s.u}", atoms: [{ label: "x", width: 1 }] }, { id: "a", atoms: [{ label: "x", width: 1, action: "{s.u}" }] },
    { id: "a", tooltip: 5, dress: 5, hideAbsent: "yes", args: 5, atoms: [{ label: "x", width: 1, color: 5, action: "claudectl://compact/" }] },
    { id: "a", atoms: [{ label: "x", width: 1, action: "x".repeat(100000) }, { label: "y", width: 1, action: "{".repeat(5000) + "a.b" + "}".repeat(5000) }] },
    { id: "a", atoms: [{ label: "x", width: 1, action: "claudectl://model/{__proto__.x}{constructor.name}{toString}" }] }];
  for (const def of defs)
    for (const manifest of [V2, null, 5, { placeholder: 5 }, { placeholder: { frames: [5], color: 5 } }, { hideAbsent: true }])
      for (const readings of [{}, null, 5, "x", boom, SAMPLE])
        for (const platform of ["windows", "unix", "other", undefined, 5]) {
          const said = JSON.stringify([def, manifest, platform]).slice(0, 200);
          let resolved;
          assert.doesNotThrow(() => { resolved = E.resolveParts(def, manifest, readings, 0, platform); }, said);
          assert.ok(["ok", "placeholder", "hidden"].includes(resolved.widget.state), said);
          assert.ok(Array.isArray(resolved.parts) && resolved.parts.every(isPart), said);
          assert.strictEqual(resolved.parts.map(part => part.text).join(""), resolved.widget.text, said);
          assert.ok(resolved.widget.state === "ok" || resolved.parts.length === 1, said);
        }
  /* a throw while a part's action is filled counts as absent, like a throw anywhere else in the widget */
  const thrown = E.resolveParts({ id: "a", atoms: [{ label: "x", width: 2, action: "{s.u}" }] }, V2, boom, 0, "windows");
  assert.deepStrictEqual([thrown.widget.state, thrown.parts], ["placeholder", [{ text: "◐ ", color: "dim", action: "" }]]);
  const huge = E.resolveParts({ id: "a", atoms: [{ label: "x", width: 2 ** 31 }] }, V2, {}, 0, "windows");
  assert.deepStrictEqual([huge.widget.state, huge.parts], ["hidden", [{ text: "", color: "", action: "" }]]);
  assert.deepStrictEqual(E.resolveParts({}, V2, {}, 0, "windows").parts, [], "no atoms, no parts");
});

/* ---------- 4. the rest of the contract reads atom-level actions too ---------- */
check("sensorsOf: a sensor named only by an atom's action is read; it does not make the widget absent", () => {
  const def = { id: "a", atoms: [{ label: "x", width: 1, action: "claudectl://copy/{session.id}" }] };
  assert.deepStrictEqual(E.sensorsOf(def), ["session"]);
  /* atomSensors (what decides absence) does not count it: a label alone is never absent... */
  assert.strictEqual(E.resolveWidget(def, V2, {}, 0, "windows").state, "ok");
  assert.strictEqual(E.resolveParts(def, V2, {}, 0, "windows").widget.state, "ok");
  /* ...and a value atom is absent when ITS sensor is, whatever its action could read */
  const value = { id: "b", atoms: [{ value: "cost.usd", width: 3, action: "claudectl://copy/{session.id}" }] };
  assert.deepStrictEqual(E.sensorsOf(value), ["cost", "session"]);
  assert.strictEqual(E.resolveWidget(value, V2, { session: { id: "abc" } }, 0, "windows").state, "placeholder");
  assert.strictEqual(E.resolveWidget(value, V2, { cost: { usd: "$1" } }, 0, "windows").state, "ok");
});
checkOnce("sensorsOf: atoms, tooltip, the widget's action, then the atoms' actions; unique, first seen first", () => {
  const def = { id: "a", tooltip: ["{pr.number}"], action: "{workspace.pathUrl}", atoms: [
    { value: "cost.usd", width: 5, action: "claudectl://copy/{session.id}" }, { label: "x", width: 1, action: "{transcript.pathUrl}" },
    { glyph: "gauge", width: 1, action: "https://x.example/{cost.usd}/{@tank.glyph}" }, { label: "y", width: 1, action: 5 }, { label: "z", width: 1, action: "claudectl://model/pick" }] };
  assert.deepStrictEqual(E.sensorsOf(def), ["cost", "context", "pr", "workspace", "session", "transcript", "burn"]);
  const bare = clone(def);
  bare.atoms.forEach(atom => { delete atom.action; });
  assert.deepStrictEqual(E.sensorsOf(bare), ["cost", "context", "pr", "workspace"], "without them: as before");
  for (const odd of [{ atoms: 5 }, { atoms: [null, 5, "x", { action: null }, { action: {} }] }, null, 5]) assert.deepStrictEqual(E.sensorsOf(odd), [], JSON.stringify(odd));
});
checkOnce("disallowedActions: an atom's action is judged like a widget's; a session verb is fine at either level", () => {
  const widget = (id, action, atomActions) => Object.assign({ id, atoms: (atomActions || [undefined]).map(own => Object.assign({ label: "a", width: 1 }, own === undefined ? {} : { action: own })) },
    action === undefined ? {} : { action });
  const manifest = oneRow([
    widget("fine", "claudectl://compact/", ["claudectl://model/pick", "claudectl://effort/pick", "https://x.example/", "claudectl://copy/{session.id}", "file:///home/x", "{any.reading}", "", 5, null,
      "claudectl://tip/hello"]),                                         /* a tooltip link the status line can print */
    { sep: "space" },
    widget("atom", undefined, ["search-ms:query=x", "claudectl://model/pick", "claudectl://model/gpt", "claudectl://effort/max"]),
    widget("both", "javascript:alert(1)", ["claudectl://compact/x", undefined, "vscode://ext.id/run"]),
    widget("none", undefined, [undefined])]);
  assert.deepStrictEqual(E.disallowedActions(manifest), [
    { id: "atom", action: "search-ms:query=x" }, { id: "atom", action: "claudectl://model/gpt" }, { id: "atom", action: "claudectl://effort/max" },
    { id: "both", action: "javascript:alert(1)" }, { id: "both", action: "claudectl://compact/x" }, { id: "both", action: "vscode://ext.id/run" }]);
  for (const action of SESSION_ACTIONS) {
    assert.deepStrictEqual(E.disallowedActions(oneRow([widget("a", action)])), [], action);
    assert.deepStrictEqual(E.disallowedActions(oneRow([widget("a", undefined, [action])])), [], "atom: " + action);
  }
  /* as before for a widget's own action */
  assert.deepStrictEqual(E.disallowedActions(oneRow([widget("a", "file:///net/evil/x")])), [{ id: "a", action: "file:///net/evil/x" }]);
  assert.deepStrictEqual(E.disallowedActions(oneRow([widget("a", "claudectl://open/C:/x"), widget("b", "file:///home/x"), widget("c", "https://x.example/")])), []);
  for (const odd of [null, 5, {}, { rows: 5 }, { rows: [null, { items: 5 }, { items: [null, 5, "x", { id: "a", atoms: 5 }, { id: "b", atoms: [null, 5, "x", { action: {} }] }] }] }])
    assert.deepStrictEqual(E.disallowedActions(odd), [], JSON.stringify(odd));
  assert.deepStrictEqual(E.disallowedActions(withModActions(DEFAULT_MANIFEST)).map(entry => entry.action).filter((action, index, all) => all.indexOf(action) === index),
    ["claudectl://model/fable", "claudectl://effort/max", "search-ms:query=x"]);
  /* a tip action is one the status line prints where a handler takes it: no warning, as before this could be asked of a mod */
  assert.deepStrictEqual(E.disallowedActions(oneRow([widget("a", "claudectl://tip/hello", ["claudectl://tip/t/do/x"])])), []);
});

/* ---------- 5. `node statusline.js --layout`: the bar as JSON, for a mod ----------
   Run as a real program: payload on stdin, one line of JSON on stdout. The
   clock is pinned by a preload where two runs are compared (see section 2). */
const FREEZE = path.join(SANDBOX, "freeze.js");
fs.writeFileSync(FREEZE, "Date.now = () => " + MOMENT + ";");
function program(args, input, env, preload) {
  return spawnSync(process.execPath, (preload ? ["-r", preload] : []).concat([STATUSLINE], args), { input, encoding: "utf8",
    env: Object.assign({}, process.env, { CLAUDECTL_PLATFORM: LINK }, env || {}) });
}
/* --layout's answer, parsed, after checking it is exactly one line and nothing else was said */
function layoutOf(input, env, preload) {
  const run = program(["--layout"], input, env, preload);
  assert.strictEqual(run.status, 0, run.stderr);
  assert.strictEqual(run.stderr, "");
  assert.ok(run.stdout.endsWith("\n") && run.stdout.indexOf("\n") === run.stdout.length - 1, "one line: " + JSON.stringify(run.stdout.slice(0, 300)));
  return JSON.parse(run.stdout);
}
const rowTexts = layout => layout.rows.map(row => row.items.map(item => (item.kind === "sep" ? item.text : item.parts.map(part => part.text).join(""))).join(""));
const layoutWidgets = layout => layout.rows.flatMap(row => row.items).filter(item => item.kind === "widget");
const layoutWidget = (layout, id) => layoutWidgets(layout).find(item => item.id === id);
const FULL_TEXT = JSON.stringify(FULL);

check("--layout: one line of JSON with v, platform, ignored, choices and rows", () => withHome(() => {
  const layout = layoutOf(FULL_TEXT);
  assert.deepStrictEqual(Object.keys(layout), ["v", "platform", "ignored", "choices", "rows"]);
  assert.deepStrictEqual([layout.v, layout.platform, layout.ignored], [1, LINK, ""]);
  assert.deepStrictEqual(layout.choices, { model: MODELS, effort: EFFORTS });
  assert.deepStrictEqual(layout.choices, E.SESSION_CHOICES);
  /* the rows are the manifest's, item for item */
  assert.strictEqual(layout.rows.length, DEFAULT_MANIFEST.rows.length);
  layout.rows.forEach((row, index) => {
    assert.deepStrictEqual(Object.keys(row), ["items"]);
    assert.deepStrictEqual(row.items.map(item => (item.kind === "sep" ? "sep" : item.id)), DEFAULT_MANIFEST.rows[index].items.map(item => (item.sep ? "sep" : item.id)));
  });
  for (const row of layout.rows)
    for (const item of row.items) {
      if (item.kind === "sep") { assert.deepStrictEqual(Object.keys(item), ["kind", "text"]); assert.ok([" ", " │ "].includes(item.text)); continue; }
      assert.deepStrictEqual(Object.keys(item), ["kind", "id", "state", "tooltip", "parts"]);
      const def = widgetOf(DEFAULT_MANIFEST, item.id);
      assert.ok(["ok", "placeholder", "hidden"].includes(item.state) && typeof item.tooltip === "string", item.id);
      assert.ok(item.parts.every(isPart), item.id);
      assert.strictEqual(item.parts.length, item.state === "ok" ? def.atoms.length : 1, item.id);
      assert.strictEqual(E.cellWidth(item.parts.map(part => part.text).join("")), E.widgetWidth(def), item.id + " is exactly its declared width");
      for (const part of item.parts) assert.ok(part.action === "" || E.isAllowedAction(part.action, LINK, "mod"), item.id + ": " + part.action);
    }
  assert.deepStrictEqual(rowTexts(layout).map(E.cellWidth), E.layoutBar(DEFAULT_MANIFEST, () => ({}), 0).map(row => row.used));
}));
check("--layout, the shipped default: the badge holds the two picks, the gauge compacts", () => withHome(() => {
  const layout = layoutOf(FULL_TEXT);
  assert.deepStrictEqual(layoutWidget(layout, "badge"), { kind: "widget", id: "badge", state: "ok", tooltip: "model+Fable+5+effort+high+v2.0.32", parts: [
    { text: "🏆", color: "", action: "claudectl://model/pick" }, { text: "●", color: "", action: "claudectl://effort/pick" }] });
  const gauge = layoutWidget(layout, "gauge");
  assert.deepStrictEqual(gauge.parts, [{ text: "▅", color: "green", action: "claudectl://compact/" }, { text: " ", color: "", action: "" }, { text: "42% ", color: "green", action: "claudectl://compact/" }]);
  assert.ok(gauge.tooltip.startsWith("ctx+84600/200000+used+42.3%25"), gauge.tooltip);
  /* the links the bar already had, as this platform makes them */
  const session = layoutWidget(layout, "session");
  assert.deepStrictEqual(session.parts.map(part => [part.text, part.action]), [["dashboard-possibility ", HANDLER ? "claudectl://copy/" + FULL.session_id : ""]]);
  assert.match(session.parts[0].color, /^256:\d{1,3}$/);
  assert.deepStrictEqual(layoutWidget(layout, "cwd").parts, [{ text: "📁", color: "", action: pathLink(FULL.worktree.path) }]);
  assert.deepStrictEqual(layoutWidget(layout, "pr").parts.map(part => part.action), ["https://github.com/jared/claude-tui-dashboard/pull/12", "https://github.com/jared/claude-tui-dashboard/pull/12"]);
  assert.strictEqual(layoutWidget(layout, "pr").parts[0].color, "green", "approved");
  /* a widget with no data yet: one part, the placeholder */
  const ci = layoutWidget(layout, "ci");
  assert.deepStrictEqual([ci.state, ci.parts.length, ci.parts[0].color, ci.parts[0].action, ci.parts[0].text.trim().length], ["placeholder", 1, "dim", "", 1]);
  /* no part is a tooltip link: the tooltip travels beside the parts */
  assert.ok(layoutWidgets(layout).every(item => item.parts.every(part => !part.action.startsWith("claudectl://tip/"))));
}));
check("--layout shows what the status line shows: the same cells, the same moment", () => {
  for (const [label, text] of [["full", FULL_TEXT], ["minimal", JSON.stringify(MINIMAL)]]) {
    const layout = withHome(() => layoutOf(text, null, FREEZE));
    const bar = withHome(() => program([], text, null, FREEZE));
    assert.strictEqual(bar.status, 0, bar.stderr);
    assert.deepStrictEqual(rowTexts(layout), E.stripAnsi(bar.stdout).replace(/\n$/, "").split("\n"), label);
    /* and the program prints what the exported function builds */
    const payload = JSON.parse(text);
    assert.deepStrictEqual(layout, clone(withHome(() => atMoment(() => E.layoutJson(DEFAULT_MANIFEST, payload, text, MOMENT, "")))), label);
  }
});
check("the default mode prints the bar it always did, to the byte: --layout is a mode beside it", () => {
  for (const [label, payload] of [["full", FULL], ["minimal", MINIMAL], ["empty", {}]]) {
    const run = withHome(() => program([], JSON.stringify(payload), null, FREEZE));
    assert.strictEqual(run.status, 0, run.stderr);
    assert.strictEqual(run.stdout, barOf(DEFAULT_MANIFEST, payload) + "\n", label);
    assert.strictEqual(run.stdout, barOf(withoutModActions(DEFAULT_MANIFEST), payload) + "\n", label + ": and the bar of the default without its new actions");
  }
  /* a flag that is no mode is still the default mode */
  const run = withHome(() => program(["--layouts"], FULL_TEXT, null, FREEZE));
  assert.strictEqual(run.stdout, barOf(DEFAULT_MANIFEST, FULL) + "\n");
});
check("--layout: stdin that is not a payload is read as an empty one", () => withHome(() => {
  const empty = layoutOf("{}", null, FREEZE);
  assert.strictEqual(empty.rows.length, DEFAULT_MANIFEST.rows.length);
  assert.strictEqual(layoutWidget(empty, "badge").state, "ok", "there is always a model to name");
  assert.deepStrictEqual(layoutWidget(empty, "badge").parts.map(part => part.action), ["claudectl://model/pick", "claudectl://effort/pick"]);
  assert.strictEqual(layoutWidget(empty, "gauge").state, "placeholder");
  for (const garbage of ["", "not json {", "{\"model\":", "5", "null", "\"text\"", "[]", "[1,2]", "true", "\x00\x1b]8;;x\x07", "{}\n{}"])
    assert.deepStrictEqual(layoutOf(garbage, null, FREEZE), empty, JSON.stringify(garbage));
}));
check("--layout: a user dashboard.json that is passed over is named in `ignored`, and the default is drawn", () => withHome(home => {
  const file = path.join(home, ".claude", "dashboard.json");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const defaultIds = layoutWidgets(layoutOf(FULL_TEXT)).map(item => item.id);
  for (const [text, reason] of [["{ not json", "invalid"], [JSON.stringify({ version: 2, rows: [{ budget: 0, items: [] }] }), "invalid"], [JSON.stringify({ version: 1 }), "old shape"]]) {
    fs.writeFileSync(file, text);
    const layout = layoutOf(FULL_TEXT);
    assert.strictEqual(layout.ignored, reason, text);
    assert.deepStrictEqual(layoutWidgets(layout).map(item => item.id), defaultIds, text);
    assert.strictEqual(layout.rows[0].items[0].id, "badge", "the reason is a field, not a mark in front of the row");
  }
  /* a valid one is the bar; so is the one $DASHBOARD_JSON names; a row with no items is left out */
  const own = oneRow([{ id: "mine", action: "claudectl://effort/pick", atoms: [{ label: "go", width: 3 }, { label: "now", width: 3, action: "claudectl://compact/" },
    { label: "no", width: 2, action: "claudectl://model/fable" }, { label: "tip", width: 3, action: "claudectl://tip/x/do/claudectl%3A%2F%2Fcompact%2F" }, { label: "\u200e", width: 1 }] }, { sep: "pipe" }]);
  own.rows.unshift({ budget: 10, items: [] });
  const want = { v: 1, platform: LINK, ignored: "", choices: { model: MODELS, effort: EFFORTS }, rows: [{ items: [
    { kind: "widget", id: "mine", state: "ok", tooltip: "", parts: [{ text: "go ", color: "", action: "claudectl://effort/pick" }, { text: "now", color: "", action: "claudectl://compact/" },
      { text: "no", color: "", action: "" }, { text: "tip", color: "", action: "" }, { text: "\u200e", color: "", action: "" }] },
    { kind: "sep", text: " │ " }] }] };
  fs.writeFileSync(file, JSON.stringify(own));
  assert.deepStrictEqual(layoutOf(FULL_TEXT), want);
  fs.writeFileSync(file, "{ not json");
  const named = path.join(home, "named.json");
  fs.writeFileSync(named, "\uFEFF" + JSON.stringify(own));
  assert.deepStrictEqual(layoutOf(FULL_TEXT, { DASHBOARD_JSON: named }), want);
}));
check("--layout: with no manifest at all, one line of JSON that names the error, exit 0", () => withHome(home => {
  const missing = path.join(home, "no-such-default.json");
  assert.deepStrictEqual(layoutOf(FULL_TEXT, { DASHBOARD_DEFAULT_JSON: missing }), { v: 1, error: "no manifest" });
  assert.deepStrictEqual(layoutOf("garbage", { DASHBOARD_DEFAULT_JSON: missing }), { v: 1, error: "no manifest" });
}));
checkOnce("--layout without statusline-contract.js beside it: one line of JSON that names the error, exit 0", () => {
  const lonely = fs.mkdtempSync(path.join(os.tmpdir(), "layout-alone-"));
  try {
    fs.copyFileSync(STATUSLINE, path.join(lonely, "statusline.js"));
    const run = spawnSync(process.execPath, [path.join(lonely, "statusline.js"), "--layout"], { input: FULL_TEXT, encoding: "utf8", env: Object.assign({}, process.env, { HOME: lonely, USERPROFILE: lonely }) });
    assert.deepStrictEqual([run.status, run.stderr, run.stdout], [0, "", JSON.stringify({ v: 1, error: "statusline-contract.js missing" }) + "\n"]);
  } finally {
    fs.rmSync(lonely, { recursive: true, force: true });
  }
});
check("layoutJson (the function behind --layout) never throws", () => withHome(() => {
  assert.deepStrictEqual(E.layoutJson(null, FULL, FULL_TEXT, MOMENT, ""), { v: 1, error: "no manifest" });
  for (const manifest of [5, "x", [], {}, { rows: 5 }, { rows: [null, 5, { items: 5 }, { items: [null, 5, "x", { sep: 5 }, {}, { atoms: 5 }, { id: 5, atoms: [null] }, { id: "a", atoms: [{ label: "x", width: 2 ** 31 }] }] }] }])
    for (const payload of [FULL, {}, null, 5, "x", []]) {
      let layout;
      assert.doesNotThrow(() => { layout = E.layoutJson(manifest, payload, "", MOMENT); }, JSON.stringify(manifest));
      assert.deepStrictEqual([layout.v, layout.platform, layout.ignored, Array.isArray(layout.rows)], [1, LINK, "", true], JSON.stringify(manifest));
      assert.doesNotThrow(() => JSON.stringify(layout));
      for (const item of layoutWidgets(layout)) assert.ok(typeof item.id === "string" && item.parts.every(isPart), JSON.stringify(item));
    }
  assert.strictEqual(E.layoutJson(DEFAULT_MANIFEST, FULL, FULL_TEXT, MOMENT, "old shape").ignored, "old shape");
}));
check("--layout: each sensor runs once for the whole bar, atom-level actions included", () => withHome(() => {
  const calls = [];
  const real = E.SENSORS.session;
  E.SENSORS.session = (payload, args, tick) => { calls.push(tick.layout); return real(payload, args, tick); };
  try {
    const manifest = oneRow([{ id: "a", atoms: [{ label: "id", width: 2, action: "claudectl://copy/{session.id}" }] }, { sep: "space" },
      { id: "b", action: "claudectl://copy/{session.id}", atoms: [{ value: "session.name", width: 4 }, { label: "x", width: 1, action: "https://x.example/{session.id}" }] }]);
    const layout = E.layoutJson(manifest, FULL, FULL_TEXT, MOMENT, "");
    assert.deepStrictEqual(calls, [true], "one run, and the sensor can tell it is the layout's");
    const copy = HANDLER ? "claudectl://copy/" + FULL.session_id : "";
    assert.deepStrictEqual(layoutWidgets(layout).map(item => item.parts.map(part => part.action)), [[copy], [copy, "https://x.example/" + FULL.session_id]]);
    calls.length = 0;
    E.renderBar(manifest, FULL, FULL_TEXT, MOMENT);
    assert.deepStrictEqual(calls, [undefined], "the status line's tick is as it was");
  } finally {
    E.SENSORS.session = real;
  }
}));
/* A manifest validateManifest accepts can still ask for a line nobody should have to take: 6 rows, each one widget of
   1000 one-cell atoms that share one 8192-character action, was 49 MB of JSON. Past 1,000,000 characters the answer
   is an error line; the status line, which prints that action once per widget, is not concerned. */
const LONG_ACTION = "https://example.com/" + "a".repeat(8172);
const wideRows = (rows, atoms) => ({ version: 2, rows: Array.from({ length: rows }, (unused, row) =>
  ({ budget: 1000, items: [{ id: "w" + row, action: LONG_ACTION, atoms: Array.from({ length: atoms }, () => ({ label: "x", width: 1 })) }] })) });
check("--layout: a bar whose line would pass 1,000,000 characters is an error line, and it is not built to find out", () => withHome(home => {
  const huge = wideRows(6, 1000), file = path.join(home, "huge.json");
  assert.strictEqual(LONG_ACTION.length, 8192);
  assert.deepStrictEqual(E.validateManifest(huge), { ok: true }, "the manifest itself is within every limit");
  fs.writeFileSync(file, JSON.stringify(huge));
  const began = Date.now();
  const run = program(["--layout"], FULL_TEXT, { DASHBOARD_JSON: file });
  assert.deepStrictEqual([run.status, run.stderr, run.stdout], [0, "", "{\"v\":1,\"error\":\"bar too large\"}\n"]);
  assert.ok(Date.now() - began < 5000, "took " + (Date.now() - began) + " ms");
  assert.deepStrictEqual(E.layoutJson(huge, FULL, FULL_TEXT, MOMENT, ""), { v: 1, error: "bar too large" });
  /* the default mode prints the same manifest as it always did: one link around each row's 1000 cells */
  const row = "\x1b]8;;" + LONG_ACTION + "\x1b\\" + "x".repeat(1000) + "\x1b]8;;\x1b\\";
  const bar = program([], FULL_TEXT, { DASHBOARD_JSON: file });
  assert.deepStrictEqual([bar.status, bar.stderr], [0, ""]);
  assert.ok(bar.stdout === Array(6).fill(row).join("\n") + "\n", "the status line's " + bar.stdout.length + " characters");
}));
check("--layout: the limit is on the line: a bar just inside it is drawn whole, and one that only escaping carries past it is not", () => withHome(home => {
  /* 120 parts of 8192 characters are 989,000 or so; 122 are past the limit */
  const inside = E.layoutJson(wideRows(1, 120), {}, "{}", MOMENT, "");
  assert.strictEqual(inside.rows[0].items[0].parts.length, 120);
  assert.ok(inside.rows[0].items[0].parts.every(part => part.action === LONG_ACTION));
  const length = JSON.stringify(inside).length;
  assert.ok(length > 980000 && length <= 1000000, "inside: " + length);
  assert.deepStrictEqual(E.layoutJson(wideRows(1, 122), {}, "{}", MOMENT, ""), { v: 1, error: "bar too large" });
  assert.ok(JSON.stringify(wideRows(1, 122)).length < 20000, "from a file of a few thousand characters");
  const file = path.join(home, "bar.json");
  fs.writeFileSync(file, JSON.stringify(wideRows(1, 120)));
  assert.deepStrictEqual(layoutOf("{}", { DASHBOARD_JSON: file }, FREEZE), clone(inside), "the program draws the one inside the limit");
  /* a quote and a backslash are two characters each on the line: counted raw this bar is inside the limit, written
     out it is not, and the line is what is measured */
  const quoted = "https://example.com/" + "\"\\".repeat(4086);
  const escaped = { version: 2, rows: [{ budget: 1000, items: [{ id: "q", action: quoted, atoms: Array.from({ length: 100 }, () => ({ label: "x", width: 1 })) }] }] };
  assert.deepStrictEqual(E.validateManifest(escaped), { ok: true });
  assert.ok(E.isAllowedAction(quoted, LINK, "mod") && quoted.length === 8192);
  fs.writeFileSync(file, JSON.stringify(escaped));
  const drawn = E.layoutJson(escaped, {}, "{}", MOMENT, "");
  assert.ok(Array.isArray(drawn.rows) && JSON.stringify(drawn).length > 1000000, "the object alone can not tell: " + JSON.stringify(drawn).length);
  assert.strictEqual(program(["--layout"], "{}", { DASHBOARD_JSON: file }).stdout, "{\"v\":1,\"error\":\"bar too large\"}\n");
}));
check("--layout keeps its own frozen-payload record, so it never resets the status line's", () => withHome((home, state) => {
  const record = path.join(state, "meta-" + FULL.session_id + ".json");
  assert.strictEqual(program([], FULL_TEXT).status, 0);
  const before = fs.readFileSync(record, "utf8");
  assert.ok(JSON.parse(before).first > 0);
  /* a mod builds its own payload text: the same session, other bytes */
  layoutOf(JSON.stringify(FULL, null, 1));
  layoutOf(JSON.stringify(Object.assign({}, FULL, { version: "9.9.9" })));
  assert.strictEqual(fs.readFileSync(record, "utf8"), before, "the status line's record is untouched");
  assert.strictEqual(program([], FULL_TEXT).status, 0);
  assert.strictEqual(fs.readFileSync(record, "utf8"), before, "and the next tick still finds the payload it saw");
  const records = () => fs.readdirSync(state).filter(name => name.startsWith("meta-"));
  assert.strictEqual(records().length, 2, "the layout's own record beside it: " + fs.readdirSync(state));
  /* which the daily sweep removes like any other, once it is a week old */
  const longAgo = new Date(Date.now() - 8 * 86400000);
  for (const name of records()) fs.utimesSync(path.join(state, name), longAgo, longAgo);
  fs.rmSync(path.join(state, "prune.json"), { force: true });
  E.pruneState();
  assert.deepStrictEqual(records(), []);
}));

/* which platform --layout picks by itself (statusline.js linkPlatform): the OS
   name is faked by a preload, so every case is checked on any machine */
checkOnce("--layout picks its platform by itself: Windows, else unix (the mod starts the handler itself, so no installed one is needed)", () => withHome(home => {
  const fake = path.join(home, "os.js");
  fs.writeFileSync(fake, 'Object.defineProperty(process, "platform", { value: process.env.FAKE_OS });');
  const windowsPayload = fs.readFileSync(path.join(PLUGIN, "tests", "fixtures", "full.json"), "utf8");
  const layoutOn = (system, forced, input) => layoutOf(input || "{}", { FAKE_OS: system, CLAUDECTL_PLATFORM: forced || "" }, fake);
  assert.deepStrictEqual(["win32", "darwin", "linux", "freebsd"].map(system => layoutOn(system).platform), ["windows", "unix", "unix", "unix"]);
  assert.deepStrictEqual(PLATFORMS.map(name => layoutOn("linux", name).platform), PLATFORMS, "the override wins");
  assert.deepStrictEqual(PLATFORMS.map(name => layoutOn("win32", name).platform), PLATFORMS);
  assert.strictEqual(layoutOn("linux", "Windows").platform, "unix", "any other value is ignored");
  /* and the sensors make their links for that same platform */
  const windows = layoutOn("win32", "", windowsPayload);
  assert.strictEqual(layoutWidget(windows, "cwd").parts[0].action, "claudectl://open/C:/Users/jared/Projects/claude-tui-dashboard/.claude/worktrees/dashboard-possibility-space");
  assert.strictEqual(layoutWidget(windows, "session").parts[0].action, "claudectl://copy/0f8a3c21-77de-4b52-9c40-1b2f3d4e5a6b");
  const unix = layoutOn("linux", "", JSON.stringify({ session_id: "abc", workspace: { current_dir: "/home/you/my repo" } }));
  assert.strictEqual(layoutWidget(unix, "cwd").parts[0].action, "claudectl://open/home/you/my%20repo");
  assert.strictEqual(layoutWidget(unix, "session").parts[0].action, "claudectl://copy/abc");
}));
checkOnce("the default mode and a require() still pick the platform as before, even with --layout among the arguments", () => withHome(home => {
  const marker = fs.existsSync(path.join(path.dirname(STATUSLINE), "claudectl-installed.json"));
  const today = process.platform === "win32" ? "windows" : marker ? "unix" : "other";
  const probe = path.join(home, "probe.js");
  fs.writeFileSync(probe, "process.stdout.write(require(" + JSON.stringify(STATUSLINE) + ").LINK_PLATFORM);");
  const env = Object.assign({}, process.env, { CLAUDECTL_PLATFORM: "" });
  assert.strictEqual(spawnSync(process.execPath, [probe, "--layout"], { encoding: "utf8", env }).stdout, today);
  assert.strictEqual(spawnSync(process.execPath, [probe], { encoding: "utf8", env }).stdout, today);
  /* the bar itself: its folder link is this machine's own kind */
  const folder = process.platform === "win32" ? "C:\\w\\x" : "/w/x";
  const bar = program([], JSON.stringify({ workspace: { current_dir: folder } }), { CLAUDECTL_PLATFORM: "" }).stdout;
  assert.ok(bar.includes({ windows: "claudectl://open/C:/w/x", unix: "claudectl://open/w/x", other: "file:///w/x" }[today]), JSON.stringify(bar.slice(0, 400)));
}));

console.log(LINK + ": " + pass + " passed, " + fail + " failed");
finish(__filename, fail);
