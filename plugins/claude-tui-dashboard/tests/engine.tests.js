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

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
