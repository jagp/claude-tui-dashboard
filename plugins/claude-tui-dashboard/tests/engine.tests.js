#!/usr/bin/env node
/* ENGINE CONTRACT TESTS
   Purpose: prove the widget-engine rules print what the shared example files
   in ../contract/ say they must.

   The rules live in one file, ../statusline/statusline-contract.js. The
   statusline require()s it and the webapp loads it with a <script> tag, so
   these checks cover both. (tests/webapp/contract.tests.js only checks what is
   webapp-only: that the page loads this file and keeps no copy of its own.)

   Run: node plugins/claude-tui-dashboard/tests/engine.tests.js */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { spawnSync } = require("child_process");

/* statusline.js only reads stdin when run as a program; required, it hands
   over the contract functions it runs on (see the end of statusline.js). */
const STATUSLINE = path.join(__dirname, "..", "statusline", "statusline.js");
const E = require(STATUSLINE);

const CONTRACT = path.join(__dirname, "..", "contract");
const readJson = file => JSON.parse(fs.readFileSync(path.join(CONTRACT, file), "utf8"));
const clone = value => JSON.parse(JSON.stringify(value));

let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.error("FAIL " + name + "\n  " + String(e.message).split("\n").join("\n  ")); }
}

/* 1. cell width: the code's copy of the wide ranges must match the shared
      file (the statusline can't read the JSON at runtime; this keeps the
      copy honest), then every vector. */
const cw = readJson("cell-width.vectors.json");
check("EAST_ASIAN_WIDE matches the contract file", () => assert.deepStrictEqual(E.EAST_ASIAN_WIDE, cw.eastAsianWide));
cw.vectors.forEach(([text, want]) =>
  check("cellWidth " + JSON.stringify(text), () => assert.strictEqual(E.cellWidth(text), want)));

/* 2. stripAnsi: colors (CSI) and OSC 8 links with either terminator go */
check("stripAnsi removes CSI and both OSC 8 terminators", () => {
  assert.strictEqual(E.stripAnsi("\x1b[31mred\x1b[39m"), "red");
  assert.strictEqual(E.stripAnsi("\x1b]8;;https://x\x1b\\link\x1b]8;;\x1b\\"), "link");
  assert.strictEqual(E.stripAnsi("\x1b]8;;https://x\x07link\x1b]8;;\x07"), "link");
});

/* 3. fitText: pad short text, cut long text to width-1 cells plus "…" */
[["ab", 4, "ab  "], ["abcdef", 4, "abc…"], ["中文字", 4, "中… "], ["x", 1, "x"], ["xy", 1, "…"],
 ["abc", 3, "abc"], ["ab", 1, "…"], ["🔥", 3, "🔥 "]]
  .forEach(([text, width, want]) =>
    check("fitText " + JSON.stringify([text, width]), () => assert.strictEqual(E.fitText(text, width), want)));

/* 4. sweep: whatever the text, the result is always exactly `width` cells */
cw.vectors.forEach(([text]) => {
  for (let width = 1; width <= 8; width++)
    check("fitText exact width " + JSON.stringify([text, width]), () =>
      assert.strictEqual(E.cellWidth(E.fitText(E.stripAnsi(text), width)), width));
});

/* 5. layout vectors: rows of static widgets, three ways
      - previewRows on the whole manifest
      - rowWidth from declared widths alone, which must equal the printed width
      - layoutRow fed pre-fitted labels */
readJson("layout.vectors.json").cases.forEach(c => {
  check("layout " + c.name, () => assert.deepStrictEqual(E.previewRows(c.manifest, {}, 0), c.expectRows));
  check("layout widths " + c.name, () => {
    const widths = c.manifest.rows.map(r => E.rowWidth(r, c.manifest.widgets.filter(w => w.row === r.row), c.manifest.separators));
    assert.deepStrictEqual(widths, c.expectWidths);
    assert.deepStrictEqual(c.expectRows.map(E.cellWidth), c.expectWidths);
  });
  check("layoutRow " + c.name, () => {
    const rows = c.manifest.rows.map(r => {
      const items = c.manifest.widgets
        .map((def, i) => ({ def, i }))
        .filter(x => x.def.row === r.row)
        .sort((a, b) => a.def.slot - b.def.slot || a.i - b.i)
        .map(x => ({ def: x.def, text: E.fitText(x.def.label, x.def.width) }));
      return E.layoutRow(r, items, c.manifest.separators);
    });
    assert.deepStrictEqual(rows, c.expectRows);
  });
});

/* 6. render vectors: widgets with sensor readings, placeholders, hiding */
readJson("render.vectors.json").cases.forEach(c =>
  check("render " + c.name, () => assert.deepStrictEqual(E.previewRows(c.manifest, c.readings, c.now), c.expectRows)));

/* 7. manifest validation: valid, or rejected with this exact reason */
readJson("manifest.vectors.json").cases.forEach(c =>
  check("validateManifest " + c.name, () => {
    const result = E.validateManifest(c.manifest);
    if (c.reason === null) assert.deepStrictEqual(result, { ok: true });
    else assert.deepStrictEqual(result, { ok: false, reason: c.reason });
  }));

/* 8. model round trip: the editor's model <-> the file, unknown fields kept */
check("defaultManifest is valid", () => assert.deepStrictEqual(E.validateManifest(E.defaultManifest()), { ok: true }));
check("round trip keeps unknown fields at every level", () => {
  const doc = E.defaultManifest();
  doc.futureTop = { a: 1 };
  doc.rows[0].futureRow = "x";
  doc.widgets.push({ id: "w1", row: 1, slot: 1, width: 3, glyph: "🔥", futureWidget: [1, 2], meta: { k: "v" } });
  assert.deepStrictEqual(E.toManifest(E.fromManifest(clone(doc))), doc);
});
check("toManifest output is valid", () => {
  const state = E.fromManifest(E.defaultManifest());
  assert.deepStrictEqual(E.validateManifest(E.toManifest(state)), { ok: true });
});
check("fromManifest fills missing separators and placeholder", () => {
  const state = E.fromManifest({ version: 2, rows: [{ row: 1, separator: "space", budget: 78 }], widgets: [] });
  const out = E.toManifest(state);
  assert.deepStrictEqual(out.separators, E.defaultManifest().separators);
  assert.deepStrictEqual(out.placeholder, E.defaultManifest().placeholder);
});

/* 9. tooltip sanitising + URI rule (August 5.3, 5.6) */
check("tooltip words join with +, % becomes %25", () =>
  assert.strictEqual(E.resolveTooltip(["burn", "{burn.rateText}%/h"], { burn: { rateText: "4.2" } }, ["burn"]), "burn+4.2%25/h"));
check("tooltip drops words with an empty placeholder, and whole groups", () =>
  assert.strictEqual(E.resolveTooltip(["git", ["ahead", "{git.ahead}"], ["behind", "{git.behind}"]], { git: { ahead: 2, behind: null } }, ["git"]), "git+ahead+2"));
check("tooltip whitespace -> +, non-ASCII dropped, 1000 clip", () => {
  assert.strictEqual(E.resolveTooltip(["a b", "é!"], {}, []), "a+b+!");
  assert.strictEqual(E.resolveTooltip(["x".repeat(1200)], {}, []).length, 1000);
});
check("composeUri rule", () => {
  assert.strictEqual(E.composeUri("hi", ""), "claudectl://tip/hi");
  assert.strictEqual(E.composeUri("", "https://x"), "https://x");
  assert.strictEqual(E.composeUri("hi", "claudectl://open/C:/x"), "claudectl://tip/hi/do/" + encodeURIComponent("claudectl://open/C:/x"));
});

/* 10. never throw: deployed without statusline-contract.js beside it, the
       statusline still prints its bar and exits 0 */
check("statusline prints without statusline-contract.js", () => {
  const lonely = fs.mkdtempSync(path.join(os.tmpdir(), "statusline-alone-"));
  try {
    fs.copyFileSync(STATUSLINE, path.join(lonely, "statusline.js"));
    const fixture = fs.readFileSync(path.join(__dirname, "fixtures", "minimal.json"), "utf8");
    const run = spawnSync(process.execPath, [path.join(lonely, "statusline.js")], {
      input: fixture, encoding: "utf8", env: { ...process.env, HOME: lonely, USERPROFILE: lonely, CLAUDE_TUI_DASHBOARD_NO_SPAWN: "1" }
    });
    assert.strictEqual(run.status, 0, run.stderr);
    assert.ok(run.stdout.trim().length > 0 && run.stdout.trim() !== "status", "printed: " + JSON.stringify(run.stdout));
  } finally {
    fs.rmSync(lonely, { recursive: true, force: true });
  }
});

/* 11. one widget, with color and link dress (plan Task 3; August 5.5, 5.6)
       renderWidget is the engine's: the contract fits plain text, then
       statusline.js wraps the fitted text in escape codes. Padding always
       sits outside both the color and the link. */
const BARE = { version: 2, rows: [{ row: 1, separator: "space" }], widgets: [] };
const widget = fields => Object.assign({ id: "w", row: 1, slot: 1, width: 4 }, fields);
const link = (uri, text) => "\x1b]8;;" + uri + "\x1b\\" + text + "\x1b]8;;\x1b\\";
const render = (fields, readings, now, manifest) => E.renderWidget(widget(fields), manifest || BARE, readings || {}, now || 0);

check("overflow with color: cut first, wrapped once", () =>
  assert.strictEqual(render({ label: "abcdef", color: "red" }), "\x1b[31mabc…\x1b[39m"));
check("short text: padding outside the color", () =>
  assert.strictEqual(render({ label: "ab", color: "green" }), "\x1b[32mab\x1b[39m  "));
check("parts keep their own colors across the cut", () =>
  assert.strictEqual(render({ label: [{ text: "ab", color: "green" }, { text: "cdef", color: "red" }] }),
    "\x1b[32mab\x1b[39m\x1b[31mc…\x1b[39m"));
check("parts in the widget color merge into one wrap", () =>
  assert.strictEqual(render({ label: ["a", "b"], color: "yellow" }), "\x1b[33mab\x1b[39m  "));
check("dim and 256 colors", () => {
  assert.strictEqual(render({ label: "ab", color: "dim" }), "\x1b[2mab\x1b[22m  ");
  assert.strictEqual(render({ sensor: "s", label: "ab", color: "256:{n}" }, { s: { n: 208 } }), "\x1b[38;5;208mab\x1b[39m  ");
});
check("color \"@ramp\" means the needle's color", () => {
  const heat = { heat: { on: "rate", stops: [{ atLeast: 15, color: "yellow" }, { color: "green" }] } };
  assert.strictEqual(render({ sensor: "s", label: "{rate}", ramps: heat, color: "@heat" }, { s: { rate: 20 } }), "\x1b[33m20\x1b[39m  ");
  assert.strictEqual(render({ sensor: "s", label: [{ text: "{rate}", color: "@heat" }], ramps: heat }, { s: { rate: 2 } }), "\x1b[32m2\x1b[39m   ");
});
check("August 5.4 tank: 🪫 when dry before reset, else 🔋", () => {
  const tank = { tank: { on: "dryBeforeReset", stops: [{ is: true, glyph: "🪫" }, { glyph: "🔋" }] } };
  assert.strictEqual(render({ sensor: "burn", glyph: "@tank", ramps: tank, width: 2 }, { burn: { dryBeforeReset: true } }), "🪫");
  assert.strictEqual(render({ sensor: "burn", glyph: "@tank", ramps: tank, width: 2 }, { burn: { dryBeforeReset: false } }), "🔋");
});
check("absent: dim placeholder frame by time; hidden: blank", () => {
  assert.strictEqual(render({ sensor: "s", label: "{x}", width: 3 }, {}, 0), "\x1b[2m◐\x1b[22m  ");
  assert.strictEqual(render({ sensor: "s", label: "{x}", width: 3 }, {}, 1000), "\x1b[2m◓\x1b[22m  ");
  assert.strictEqual(render({ sensor: "s", label: "{x}", width: 3, hideAbsent: true }, {}, 0), "   ");
});
check("link dress: envelope around the fitted text only", () =>
  assert.strictEqual(render({ label: "hi", action: "https://x", dress: "link", width: 5 }),
    link("https://x", "\x1b[4;36mhi\x1b[24;39m") + "   "));
check("link dress with a color", () =>
  assert.strictEqual(render({ label: "hi", action: "https://x", dress: "link", color: "red", width: 2 }),
    link("https://x", "\x1b[4;31mhi\x1b[24;39m")));
check("button dress: dim brackets count toward the width", () =>
  assert.strictEqual(render({ label: "go", action: "https://x", dress: "button", width: 6 }),
    "\x1b[2m[\x1b[22m" + link("https://x", "\x1b[4;36mgo\x1b[24;39m") + "\x1b[2m]\x1b[22m  "));
check("tooltip on a plain widget: bare envelope, text not restyled", () =>
  assert.strictEqual(render({ label: "hi", tooltip: ["100%", "two words"] }),
    link("claudectl://tip/100%25+two+words", "hi") + "  "));
check("tooltip and action: tip/do URI", () =>
  assert.strictEqual(render({ label: "hi", tooltip: ["t"], action: "claudectl://copy/abc", width: 2 }),
    link("claudectl://tip/t/do/" + encodeURIComponent("claudectl://copy/abc"), "hi")));
check("a ramp or template that throws renders as absent", () => {
  const boom = { s: { get dry() { throw new Error("boom"); } } };
  const ramps = { r: { on: "dry", stops: [{ is: true, glyph: "!" }] } };
  assert.strictEqual(render({ sensor: "s", glyph: "@r", ramps, width: 2 }, boom), "\x1b[2m◐\x1b[22m ");
  assert.strictEqual(render({ sensor: "s", label: "{dry}", width: 2 }, boom), "\x1b[2m◐\x1b[22m ");
});
check("a color named like an Object method is no color", () => {
  assert.strictEqual(render({ label: "ab", color: "toString" }), "ab  ");
  assert.strictEqual(render({ label: "ab", color: "constructor" }), "ab  ");
});
check("renderWidget never throws, even on a width too big to print", () =>
  assert.doesNotThrow(() => render({ label: "ab", width: 2 ** 30 })));
/* sweep: every dress x short / overflow / wide cut / placeholder / hidden
   prints exactly `width` visible cells */
["plain", "link", "button"].forEach(dress => {
  [["ab", {}], ["abcdefgh", {}], ["中文字", {}], ["{x}", { sensor: "s" }], ["{x}", { sensor: "s", hideAbsent: true }]]
    .forEach(([label, extra]) => {
      for (let width = 3; width <= 7; width++)
        check("renderWidget width " + JSON.stringify([dress, label, extra, width]), () => {
          const fields = Object.assign({ label, dress, action: "https://x", color: "red", width }, extra);
          const printed = render(fields);
          assert.strictEqual(E.cellWidth(printed), width);
          /* the engine prints what the webapp previews, plus escape codes only */
          assert.strictEqual(E.stripAnsi(printed), E.resolveWidget(widget(fields), BARE, {}, 0).text);
        });
    });
});

/* 12. the whole bar (plan Task 4; lean §4, August §6.1)
       renderBar(manifest, payload, raw, now) -> rows joined by "\n".
       Sensors come from E.SENSORS; tests add throwaway ones and remove them. */
const plainBar = (manifest, now) => E.stripAnsi(E.renderBar(manifest, {}, "", now || 0)).split("\n");
const oneRow = (widgets, extra) => Object.assign({ version: 2, rows: [{ row: 1, separator: "space" }], widgets }, extra || {});
function withSensor(id, fn, body) {
  E.SENSORS[id] = fn;
  try { body(); } finally { delete E.SENSORS[id]; }
}

readJson("layout.vectors.json").cases.forEach(c =>
  check("renderBar layout " + c.name, () => assert.deepStrictEqual(plainBar(c.manifest), c.expectRows)));
check("unknown sensor: placeholder, rest of the row intact", () =>
  assert.deepStrictEqual(plainBar(oneRow([
    { id: "a", row: 1, slot: 1, width: 1, label: "a" },
    { id: "b", row: 1, slot: 2, width: 2, sensor: "no-such-sensor", label: "{x}" },
    { id: "c", row: 1, slot: 3, width: 1, label: "c" }])), ["a ◐  c"]));
check("unknown sep: the row default", () =>
  assert.deepStrictEqual(plainBar(oneRow([
    { id: "a", row: 1, slot: 1, width: 1, label: "a" },
    { id: "b", row: 1, slot: 2, width: 1, label: "b", sep: "nope" }])), ["a b"]));
check("hideAbsent matrix (D5): either level hides, a widget can't un-hide", () => {
  const absent = hide => ({ id: "x", row: 1, slot: 1, width: 2, sensor: "no-such-sensor", label: "{x}", hideAbsent: hide });
  assert.deepStrictEqual(plainBar(oneRow([absent(false)], { hideAbsent: true })), ["  "]);
  assert.deepStrictEqual(plainBar(oneRow([absent(true)], { hideAbsent: false })), ["  "]);
  assert.deepStrictEqual(plainBar(oneRow([absent(false)], { hideAbsent: false })), ["◐ "]);
});
check("every label fragment drops: width blank cells, not the placeholder", () =>
  withSensor("test-modes", () => ({ plan: null, fast: null }), () =>
    assert.deepStrictEqual(plainBar(oneRow([
      { id: "m", row: 1, slot: 1, width: 3, sensor: "test-modes", label: ["{plan}", "{fast}"] },
      { id: "z", row: 1, slot: 2, width: 1, label: "z" }])), ["    z"])));
check("a sensor runs once per id + args per tick, and sees its args", () => {
  const calls = [];
  withSensor("test-count", (payload, args) => { calls.push(args.key); return { key: args.key }; }, () => {
    assert.deepStrictEqual(plainBar(oneRow([
      { id: "a", row: 1, slot: 1, width: 1, sensor: "test-count", args: { key: "x" }, label: "{key}" },
      { id: "b", row: 1, slot: 2, width: 1, sensor: "test-count", args: { key: "x" }, label: "{key}" },
      { id: "c", row: 1, slot: 3, width: 1, sensor: "test-count", args: { key: "y" }, label: "{key}" }])), ["x x y"]);
  });
  assert.deepStrictEqual(calls, ["x", "y"]);
});
check("a sensor that throws is absent; the bar still prints", () =>
  withSensor("test-boom", () => { throw new Error("boom"); }, () =>
    assert.deepStrictEqual(plainBar(oneRow([{ id: "a", row: 1, slot: 1, width: 1, sensor: "test-boom", label: "{x}" }])), ["◐"])));
check("several rows, in rows order", () =>
  assert.deepStrictEqual(plainBar({ version: 2, rows: [{ row: 2, separator: "space" }, { row: 1, separator: "space" }],
    widgets: [{ id: "a", row: 1, slot: 1, width: 1, label: "a" }, { id: "b", row: 2, slot: 1, width: 1, label: "b" }] }), ["b", "a"]));

check("separator names like Object methods fall back, never print undefined", () => {
  assert.deepStrictEqual(plainBar(oneRow([
    { id: "a", row: 1, slot: 1, width: 1, label: "a" },
    { id: "b", row: 1, slot: 2, width: 1, label: "b", sep: "constructor" }])), ["a b"]);
  assert.deepStrictEqual(plainBar({ version: 2, rows: [{ row: 1, separator: "toString" }], widgets: [
    { id: "a", row: 1, slot: 1, width: 1, label: "a" }, { id: "b", row: 1, slot: 2, width: 1, label: "b" }] }), ["a b"]);
  assert.strictEqual(E.rowWidth({ row: 1, separator: "toString" }, [{ slot: 1, width: 1 }, { slot: 2, width: 1 }]), 3);
});
check("a row with no widgets prints no line", () =>
  assert.deepStrictEqual(plainBar({ version: 2, rows: [{ row: 1 }, { row: 2 }, { row: 3 }],
    widgets: [{ id: "a", row: 1, slot: 1, width: 1, label: "a" }, { id: "c", row: 3, slot: 1, width: 1, label: "c" }] }), ["a", "c"]));
check("a sensor that returns a non-object is absent", () =>
  withSensor("test-string", () => "abc", () =>
    assert.deepStrictEqual(plainBar(oneRow([{ id: "a", row: 1, slot: 1, width: 1, sensor: "test-string", label: "{length}" }])), ["◐"])));

/* loadManifest: the user's file when valid v2, else the shipped default
   (both paths redirectable for tests), else null. Never throws. */
check("loadManifest: user file, else default, else null", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manifest-load-"));
  const saved = { user: process.env.DASHBOARD_JSON, fallback: process.env.DASHBOARD_DEFAULT_JSON };
  try {
    const user = path.join(dir, "dashboard.json"), fallback = path.join(dir, "dashboard.default.json");
    const good = oneRow([{ id: "u", row: 1, slot: 1, width: 1, label: "u" }]);
    const shipped = oneRow([{ id: "d", row: 1, slot: 1, width: 1, label: "d" }]);
    fs.writeFileSync(fallback, JSON.stringify(shipped));
    process.env.DASHBOARD_JSON = user;
    process.env.DASHBOARD_DEFAULT_JSON = fallback;
    fs.writeFileSync(user, JSON.stringify(good));
    assert.deepStrictEqual(E.loadManifest(), good, "valid v2");
    fs.writeFileSync(user, "﻿" + JSON.stringify(good));             /* Windows editors add a BOM */
    assert.deepStrictEqual(E.loadManifest(), good, "valid v2 with a BOM");
    for (const body of [JSON.stringify({ version: 1, row: [] }), "{nope", JSON.stringify(oneRow([{ id: "w", row: 1, slot: 1 }]))]) {
      fs.writeFileSync(user, body);
      assert.deepStrictEqual(E.loadManifest(), shipped, "fallback for " + body);
    }
    fs.rmSync(user);
    assert.deepStrictEqual(E.loadManifest(), shipped, "missing user file");
    fs.rmSync(fallback);
    assert.strictEqual(E.loadManifest(), null, "no default either");
  } finally {
    for (const [key, name] of [["user", "DASHBOARD_JSON"], ["fallback", "DASHBOARD_DEFAULT_JSON"]])
      if (saved[key] === undefined) delete process.env[name]; else process.env[name] = saved[key];
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
check("the shipped dashboard.default.json is a valid v2 manifest", () =>
  assert.deepStrictEqual(E.validateManifest(JSON.parse(fs.readFileSync(path.join(__dirname, "..", "statusline", "dashboard.default.json"), "utf8"))), { ok: true }));
check("the v1 row reader is gone", () =>
  assert.ok(!/dashboardRow/.test(fs.readFileSync(STATUSLINE, "utf8"))));

/* 13. sensors (plan Tasks 5-8; August §7): readings on the two fixtures.
       A sensor returns plain readings, or null when it has nothing (absent). */
const FIXTURES = path.join(__dirname, "fixtures");
const payloadOf = name => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8"));
const FULL = payloadOf("full.json"), MINIMAL = payloadOf("minimal.json");
const sense = (id, payload, args) => E.SENSORS[id](payload, args || {}, { now: Date.now(), raw: "", memo: new Map() });
const SAMPLE = readJson("sensors.sample.json");

check("identity readings", () => {
  assert.deepStrictEqual(sense("identity", FULL), { model: { tier: "fable", name: "Fable 5" }, effort: { level: "high" }, version: "2.0.32" });
  assert.deepStrictEqual(sense("identity", MINIMAL), { model: { tier: "sonnet", name: "Sonnet 4.5" }, effort: { level: "default" }, version: "2.0.32" });
  assert.deepStrictEqual(sense("identity", {}).model, { tier: "unknown", name: "unknown" });
});
check("context readings (trap rides along: a [1m] model or > 200k tokens)", () => {
  assert.deepStrictEqual(sense("context", FULL), { used: 42.3, percent: 42, size: 200000, usedTok: 84600, usableSize: 167000,
    usable: 50.7, usablePct: "50.7%", remaining: 57.7, trap: true });
  assert.strictEqual(sense("context", MINIMAL), null);
  const trapOnly = sense("context", { model: { id: "x[1m]" } });
  assert.strictEqual(trapOnly.trap, true);
  assert.strictEqual(trapOnly.used, null);
});
check("windows readings, per key and in aggregate", () => {
  const five = sense("windows", FULL, { key: "five_hour" });
  assert.match(five.resetStamp, /^\d{1,2}:\d{2}$/);
  assert.deepStrictEqual(Object.assign({}, five, { resetStamp: "*" }),
    { count: 2, key: "five_hour", short: "5h", used: 23.4, remaining: 77, resetStamp: "*" });
  const seven = sense("windows", FULL, { key: "seven_day" });
  assert.match(seven.resetStamp, /^\d{1,2}\/\d{1,2} \d{1,2}:\d{2}$/);
  assert.strictEqual(seven.remaining, 39);
  assert.strictEqual(seven.short, "7d");
  assert.deepStrictEqual(sense("windows", FULL), { count: 2 });
  assert.deepStrictEqual(sense("windows", MINIMAL), { count: 0 });
  assert.strictEqual(sense("windows", MINIMAL, { key: "five_hour" }), null);
  assert.strictEqual(sense("windows", FULL, { key: "nope" }), null);
});
check("tokens readings", () => {
  assert.deepStrictEqual(sense("tokens", FULL), { total: 96310, in: 1200, out: 350, cacheRead: 80210, cacheWrite: 2450, cacheHit: "95.6%" });
  assert.strictEqual(sense("tokens", MINIMAL), null);
});
check("cost readings (rateText only after 10 minutes)", () => {
  assert.deepStrictEqual(sense("cost", FULL), { usd: "$3.42", wallMs: 5400000, wall: "1h30m", apiMs: 483000, api: "8m3s",
    apiShare: 9, rate: 2.28, rateText: "$2.28/h" });
  assert.strictEqual(sense("cost", MINIMAL), null);
  const young = sense("cost", { cost: { total_cost_usd: 0.5, total_duration_ms: 120000 } });
  assert.strictEqual(young.rateText, null);
  assert.strictEqual(sense("cost", { cost: { total_cost_usd: 0 } }).usd, null);
});
check("sensor edge cases: zero, negative, clamps, precedence, fallbacks", () => {
  const ctx = cw => sense("context", { context_window: cw });
  assert.strictEqual(ctx({ used_percentage: -3 }), null, "negative % is absent");
  assert.strictEqual(sense("context", { exceeds_200k_tokens: true }).trap, true, "past 200k is a trap");
  assert.strictEqual(ctx({ used_percentage: 42.5 }).percent, 43, "face rounds");
  assert.strictEqual(ctx({ used_percentage: 42.3, remaining_percentage: 50 }).remaining, 50, "payload remaining wins");
  assert.strictEqual(ctx({ used_percentage: 99, context_window_size: 40000 }).usable, 100, "usable caps at 100");
  const win = w => sense("windows", { rate_limits: { five_hour: w } }, { key: "five_hour" });
  assert.strictEqual(win({ used_percentage: 0 }).remaining, 100, "0% used is a real reading");
  assert.strictEqual(win({ used_percentage: 100.6 }).remaining, 0, "remaining floors at 0");
  assert.strictEqual(win({ used_percentage: 5 }).resetStamp, null, "no reset time, no stamp");
  assert.deepStrictEqual(sense("windows", { rate_limits: { a: { used_percentage: null }, b: { used_percentage: 5 } } }), { count: 1 });
  assert.strictEqual(sense("tokens", { context_window: { total_input_tokens: 5, current_usage: { input_tokens: 5 } } }).cacheHit, null);
  assert.strictEqual(sense("identity", { model: { display_name: "opus vs haiku" } }).model.tier, "opus", "most capable first");
  assert.strictEqual(sense("identity", { model: { id: "claude-x" } }).model.name, "claude-x", "name falls back to the id");
  assert.strictEqual(sense("identity", { effort: { level: "turbo" } }).effort.level, "default", "unknown effort -> default (§7)");
  assert.strictEqual(sense("cost", { cost: { total_cost_usd: 1, total_duration_ms: 600000 } }).rateText, "$6.00/h", "10 minutes exactly is enough");
});

/* the default manifest at each threshold: face and color, widget by widget.
   faceOf renders one default widget from a crafted payload. */
const DEFAULT_MANIFEST = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "statusline", "dashboard.default.json"), "utf8"));
const defaultWidget = id => DEFAULT_MANIFEST.widgets.find(def => def.id === id);
function faceOf(id, payload) {
  const def = defaultWidget(id);
  const readings = {};
  Object.values(E.boundSensors(def)).forEach(sensorId => { readings[sensorId] = sense(sensorId, payload, def.args); });
  return E.renderWidget(def, DEFAULT_MANIFEST, readings, 0);
}
const SGR = { red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m" };
check("default gauge: block steps at 20/40/60/80", () =>
  [[19.9, "▁ 20%"], [20, "▃ 20%"], [40, "▅ 40%"], [60, "▇ 60%"], [80, "█ 80%"]].forEach(([used, face]) =>
    assert.ok(E.stripAnsi(faceOf("gauge", { context_window: { used_percentage: used } })).startsWith(face), used + " -> " + face)));
check("default gauge: usable 70 turns yellow, 90 red", () =>
  [[69.9, "green"], [70, "yellow"], [89.9, "yellow"], [90, "red"]].forEach(([used, color]) =>
    assert.ok(faceOf("gauge", { context_window: { used_percentage: used } }).includes(SGR[color]), used + " -> " + color)));
check("default windows: remaining <= 20 red, <= 45 yellow, else green", () =>
  [[80, "red"], [79, "yellow"], [55, "yellow"], [54, "green"]].forEach(([used, color]) =>
    assert.ok(faceOf("window-5h", { rate_limits: { five_hour: { used_percentage: used } } }).includes(SGR[color] + (100 - used) + "%"), used + " -> " + color)));
check("default spend: $2.50/h yellow, $6/h red; clock from 60 s", () => {
  [[2.49, "green"], [2.5, "yellow"], [5.99, "yellow"], [6, "red"]].forEach(([usd, color]) =>
    assert.ok(faceOf("spend", { cost: { total_cost_usd: usd, total_duration_ms: 3600000 } }).includes(SGR[color]), usd + " -> " + color));
  assert.strictEqual(E.stripAnsi(faceOf("clock", { cost: { total_duration_ms: 59999 } })).trim(), "");
  assert.ok(E.stripAnsi(faceOf("clock", { cost: { total_duration_ms: 60000 } })).startsWith("⏱ 1m0s"));
});
check("default badge, trap and the 7d pipe", () => {
  assert.ok(faceOf("badge", { model: { id: "claude-haiku" }, effort: { level: "max" } }).includes("🥉\x1b[33m★"));
  const trap = faceOf("trap", { model: { id: "x[1m]" } });
  assert.ok(trap.includes(SGR.yellow + "⚠") && trap.includes("claudectl://tip/warn+1M-context-burns-usage-credits-fast"));
  assert.strictEqual(E.resolveWidget(defaultWidget("trap"), DEFAULT_MANIFEST, {}, 0).state, "hidden");
  assert.ok(E.stripAnsi(E.renderBar(DEFAULT_MANIFEST, FULL, "", 0)).includes(" │ 📅"));
});
check("default cost and tokens fit realistic extremes", () => {
  assert.ok(!E.stripAnsi(faceOf("cost", { cost: { total_cost_usd: 1234.56 } })).includes("…"));
  assert.ok(faceOf("tokens", { context_window: { total_input_tokens: 1234567890 } }).includes("total+1234567890"));
});

/* the webapp previews with sensors.sample.json, so its keys must be the
   engine's real reading keys (plan Task 9, checked per sensor as it lands) */
[["identity", FULL], ["context", FULL], ["windows", FULL, { key: "five_hour" }], ["tokens", FULL], ["cost", FULL]]
  .forEach(([id, payload, args]) =>
    check("sensors.sample.json keys match the " + id + " sensor", () =>
      assert.deepStrictEqual(Object.keys(SAMPLE[id]).sort(), Object.keys(sense(id, payload, args)).sort())));

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
