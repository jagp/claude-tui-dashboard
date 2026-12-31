#!/usr/bin/env node
/* ENGINE CONTRACT TESTS
   Purpose: prove the widget-engine rules print what the shared example files
   in ../contract/ say they must.

   The rules live in one file, ../statusline/statusline-contract.js. The
   statusline require()s it and the webapp loads it with a <script> tag, so
   these checks cover both. (tests/webapp/contract.tests.js only checks what is
   webapp-only: that the page loads this file and keeps no copy of its own.)

   Links depend on the platform, so the suite runs once per link platform
   (fixtures/platform.js): with CLAUDECTL_PLATFORM unset, this one command
   covers windows, unix and other on any machine; set, only that one.

   Run: node plugins/claude-tui-dashboard/tests/engine.tests.js */
"use strict";
const fs = require("fs");
const os = require("os");
const path = require("path");
const assert = require("assert");
const { spawnSync } = require("child_process");
const { PLATFORMS, LINK, RERUN, localPath, fullPayload, pathLink, finish } = require("./fixtures/platform.js");

/* nothing here may read or write the developer's own ~/.claude, or start `gh`
   (the git worker checks below switch workers on for themselves) */
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), "engine-tests-"));
process.env.HOME = process.env.USERPROFILE = SANDBOX;
process.env.CLAUDE_TUI_DASHBOARD_NO_SPAWN = "1";
delete process.env.NoDefaultCurrentDirectoryInExePath;           /* the engine sets it, and a check says so */
process.on("exit", () => { try { fs.rmSync(SANDBOX, { recursive: true, force: true }); } catch (error) { /* temp folder: left to the OS */ } });

/* statusline.js only reads stdin when run as a program; required, it hands
   over the contract functions it runs on (see the end of statusline.js). */
const STATUSLINE = path.join(__dirname, "..", "statusline", "statusline.js");
const E = require(STATUSLINE);
const HANDLER = LINK !== "other";                                /* does anything receive claudectl:// clicks here? */

const CONTRACT = path.join(__dirname, "..", "contract");
const readJson = file => JSON.parse(fs.readFileSync(path.join(CONTRACT, file), "utf8"));
const clone = value => JSON.parse(JSON.stringify(value));

let pass = 0, fail = 0;
check("the engine runs under the platform this suite is checking", () => assert.strictEqual(E.LINK_PLATFORM, LINK));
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

/* 5. layout vectors: whole rows of static widgets, from the manifest alone
      - previewRows must equal expectRows
      - the row's declared `used` (layoutBar) must equal the printed width */
const widgetOf = (c, index) => E.layoutBar(c.manifest, () => c.readings || {}, c.now || 0)[0].items[index || 0].widget;
readJson("layout.vectors.json").cases.forEach(c => {
  check("layout " + c.name, () => assert.deepStrictEqual(E.previewRows(c.manifest, {}, 0), c.expectRows));
  check("layout widths " + c.name, () => {
    const used = E.layoutBar(c.manifest, () => ({}), 0).filter(row => row.items.length > 0).map(row => row.used);
    assert.deepStrictEqual(used, c.expectWidths);
    assert.deepStrictEqual(c.expectRows.map(E.cellWidth), c.expectWidths);
  });
  check("layout manifest is valid " + c.name, () => assert.deepStrictEqual(E.validateManifest(c.manifest), { ok: true }));
});
check("layoutBar: one entry per row, in order, with budget, used and items", () => {
  const bar = E.layoutBar({ version: 2, rows: [{ budget: 9, items: [{ id: "a", atoms: [{ label: "a", width: 2 }] }, { sep: "pipe" }] }, { budget: 5, items: [] }] }, () => ({}), 0);
  assert.deepStrictEqual(bar.map(row => [row.budget, row.used, row.items.length]), [[9, 5, 2], [5, 0, 0]]);
  assert.deepStrictEqual(bar[0].items.map(item => item.kind), ["widget", "sep"]);
  assert.deepStrictEqual([bar[0].items[1].type, bar[0].items[1].text], ["pipe", " │ "]);
  assert.strictEqual(bar[0].items[0].def.id, "a");
});
check("layoutBar asks for each widget's readings; a throw there leaves it absent", () => {
  const asked = [];
  const bar = E.layoutBar({ version: 2, rows: [{ budget: 9, items: [{ id: "a", atoms: [{ value: "cost.usd", width: 2 }] }, { id: "b", atoms: [{ value: "cost.usd", width: 2 }] }] }] },
    def => { asked.push(def.id); if (def.id === "b") throw new Error("boom"); return { cost: { usd: "$1" } }; }, 0);
  assert.deepStrictEqual(asked, ["a", "b"]);
  assert.deepStrictEqual(bar[0].items.map(item => item.widget.text), ["$1", "◐ "]);
});

/* 6. render vectors: widgets with sensor readings, placeholders, hiding,
      glyph sets, colors, links */
readJson("render.vectors.json").cases.forEach(c => {
  check("render " + c.name, () => assert.deepStrictEqual(E.previewRows(c.manifest, c.readings, c.now), c.expectRows));
  check("render manifest is valid " + c.name, () => assert.deepStrictEqual(E.validateManifest(c.manifest), { ok: true }));
  check("render exact width " + c.name, () => {
    const shown = widgetOf(c);
    assert.strictEqual(E.cellWidth(shown.text), E.widgetWidth(c.manifest.rows[0].items[0]));
    assert.strictEqual(E.stripAnsi(shown.segments.map(segment => segment.text).join("") + " ".repeat(shown.padding)), shown.text);
  });
  if (c.expectSegments) check("render segments " + c.name, () =>
    assert.deepStrictEqual(widgetOf(c).segments.map(segment => [segment.text, segment.color]), c.expectSegments));
  if (c.expectTooltip !== undefined) check("render tooltip " + c.name, () => assert.strictEqual(widgetOf(c).tooltip, c.expectTooltip));
  if (c.expectAction !== undefined) check("render action " + c.name, () => assert.strictEqual(widgetOf(c).action, c.expectAction));
  if (c.expectDress !== undefined) check("render dress " + c.name, () => assert.strictEqual(widgetOf(c).dress, c.expectDress));
  if (c.expectSensors) check("sensorsOf and widgetWidth " + c.name, () => {
    assert.deepStrictEqual(E.sensorsOf(c.manifest.rows[0].items[0]), c.expectSensors);
    assert.strictEqual(E.widgetWidth(c.manifest.rows[0].items[0]), c.expectWidth);
  });
});
check("a widget with a tooltip but no atom reading a sensor is not absent (lean §5)", () =>
  assert.strictEqual(E.previewRows({ version: 2, rows: [{ budget: 9, items: [{ id: "a", tooltip: ["{git.ahead}"], atoms: [{ label: "hi", width: 2 }] }] }] }, {}, 0)[0], "hi"));
check("a widget with nothing visible carries no link", () => {
  const blank = { id: "a", action: "https://x", dress: "link", atoms: [{ glyph: "warn", width: 2 }] };
  const shown = E.resolveWidget(blank, { version: 2 }, { context: { trap: false } }, 0);
  assert.deepStrictEqual([shown.text, shown.uri, shown.action], ["  ", "", "https://x"]);
});
check("resolveWidget never throws on a throwing reading: the widget is absent", () => {
  const boom = { cost: { get usd() { throw new Error("boom"); } } };
  const shown = E.resolveWidget({ id: "a", atoms: [{ value: "cost.usd", width: 3 }] }, { version: 2 }, boom, 0);
  assert.deepStrictEqual([shown.state, shown.text], ["placeholder", "◐  "]);
});
check("resolveWidget states: ok, placeholder, hidden", () => {
  const def = { id: "a", atoms: [{ value: "cost.usd", width: 3 }] };
  assert.strictEqual(E.resolveWidget(def, { version: 2 }, { cost: { usd: "$1" } }, 0).state, "ok");
  assert.strictEqual(E.resolveWidget(def, { version: 2 }, {}, 0).state, "placeholder");
  assert.strictEqual(E.resolveWidget(def, { version: 2, hideAbsent: true }, {}, 0).state, "hidden");
});

/* 7. manifest validation: valid, or rejected with this exact reason */
readJson("manifest.vectors.json").cases.forEach(c =>
  check("validateManifest " + c.name, () => {
    const result = E.validateManifest(c.manifest);
    if (c.reason === null) assert.deepStrictEqual(result, { ok: true });
    else assert.deepStrictEqual(result, { ok: false, reason: c.reason });
  }));

/* 8. model round trip: the editor's model <-> the file, unknown fields kept */
check("defaultManifest is valid, two empty rows of 150", () => {
  const made = E.defaultManifest();
  assert.deepStrictEqual(E.validateManifest(made), { ok: true });
  assert.deepStrictEqual([made.separator, made.rows.map(row => [row.budget, row.items.length])], ["space", [[150, 0], [150, 0]]]);
  assert.deepStrictEqual(made.separators, E.CATALOG.separators);
});
check("round trip keeps unknown fields at every level", () => {
  const doc = E.defaultManifest();
  doc.futureTop = { a: 1 };
  doc.rows[0].futureRow = "x";
  doc.rows[0].items.push({ id: "w1", atoms: [{ glyph: "medal", width: 2, futureAtom: 1 }], futureWidget: [1, 2], meta: { k: "v" } });
  assert.deepStrictEqual(E.toManifest(E.fromManifest(clone(doc))), doc);
});
check("toManifest output is valid", () => {
  const state = E.fromManifest(E.defaultManifest());
  assert.deepStrictEqual(E.validateManifest(E.toManifest(state)), { ok: true });
});
check("fromManifest fills missing separators, placeholder, default separator and row budgets", () => {
  const state = E.fromManifest({ version: 2, rows: [{ items: [] }, {}] });
  const out = E.toManifest(state);
  assert.deepStrictEqual(out.separators, E.defaultManifest().separators);
  assert.deepStrictEqual(out.placeholder, E.defaultManifest().placeholder);
  assert.strictEqual(out.separator, "space");
  assert.deepStrictEqual(out.rows, [{ budget: 150, items: [] }, { budget: 150, items: [] }]);
  assert.deepStrictEqual(E.validateManifest(out), { ok: true });
});

/* 9. tooltip sanitising + URI rule (August 5.3, 5.6); names are full */
check("tooltip words join with +, % becomes %25", () =>
  assert.strictEqual(E.resolveTooltip(["burn", "{burn.rateText}%/h"], { burn: { rateText: "4.2" } }), "burn+4.2%25/h"));
check("tooltip drops words with an empty placeholder, and whole groups", () =>
  assert.strictEqual(E.resolveTooltip(["git", ["ahead", "{git.ahead}"], ["behind", "{git.behind}"]], { git: { ahead: 2, behind: null } }), "git+ahead+2"));
check("tooltip whitespace -> +, non-ASCII dropped, 1000 clip", () => {
  assert.strictEqual(E.resolveTooltip(["a b", "é!"], {}), "a+b+!");
  assert.strictEqual(E.resolveTooltip(["x".repeat(1200)], {}).length, 1000);
});
check("composeUri rule", () => {
  assert.strictEqual(E.composeUri("hi", ""), "claudectl://tip/hi");
  assert.strictEqual(E.composeUri("", "https://x"), "https://x");
  assert.strictEqual(E.composeUri("hi", "claudectl://open/C:/x"), "claudectl://tip/hi/do/" + encodeURIComponent("claudectl://open/C:/x"));
});

/* 9b. sensorsOf, widgetWidth: what a widget needs and how wide it is */
check("sensorsOf: atoms, glyph and color sets, tooltip and action, unique, first seen first", () => {
  const def = { id: "a", tooltip: ["{pr.number}", "{@tank.say}"], action: "{workspace.pathUrl}", atoms: [
    { label: "x", width: 1 }, { value: "cost.usd", width: 5 }, { glyph: "burn-heat", width: 1 },
    { value: "session.name", color: "256:{session.hue}", width: 3 }, { value: "tokens.total", color: "fuel", width: 3 },
    { glyph: { on: "git.ahead", stops: [{ glyph: "x" }] }, width: 1 }] };
  assert.deepStrictEqual(E.sensorsOf(def), ["cost", "burn", "session", "tokens", "windows", "git", "pr", "workspace"]);
  assert.deepStrictEqual(E.sensorsOf({ id: "b", atoms: [{ label: "x", width: 1 }] }), []);
  assert.deepStrictEqual(E.sensorsOf({ id: "c" }), []);
});
check("widgetWidth is the sum of the atom widths", () => {
  assert.strictEqual(E.widgetWidth({ atoms: [{ label: "a", width: 2 }, { value: "cost.usd", width: 7 }] }), 9);
  assert.strictEqual(E.widgetWidth({}), 0);
});
check("the removed pre-atom names are gone from the contract", () =>
  ["previewLayout", "sortRowWidgets", "separatorBefore", "layoutRow", "rowWidth", "boundSensors", "DEFAULT_SEPARATORS", "DEFAULT_BUDGET"].forEach(name =>
    assert.ok(!(name in E) || E[name] === undefined, name)));

/* 9c. fix round 1: nothing visible carries no link; the contract never throws;
       zero-cell atoms; prototype-named sensors; old-shape test; cleaning */
const SAMPLE_FOR_FIX = readJson("sensors.sample.json");
const BLANKS = (action, atoms) => E.resolveWidget({ id: "a", action: "https://x", dress: "link", atoms }, { version: 2 }, { context: { trap: false } }, 0);
check("every atom blank: no link, however many atoms (the interior padding is not content)", () => {
  [[{ glyph: "warn", width: 2 }], [{ glyph: "warn", width: 2 }, { glyph: "warn", width: 2 }],
   [{ label: " ", width: 1 }, { glyph: "warn", width: 2 }, { label: "  ", width: 3 }]].forEach(atoms => {
    const shown = BLANKS("https://x", atoms);
    assert.deepStrictEqual([shown.uri, shown.dress], ["", "plain"], JSON.stringify(atoms));
  });
  assert.strictEqual(BLANKS("https://x", [{ glyph: "warn", width: 2 }, { label: "k", width: 1 }]).uri, "https://x");
});
check("the contract never throws, whatever the manifest, widget or width", () => {
  const HUGE = { id: "a", atoms: [{ label: "x", width: 2 ** 31 }] };
  assert.doesNotThrow(() => E.resolveWidget(HUGE, { version: 2 }, {}, 0));
  const huge = E.resolveWidget(HUGE, { version: 2 }, {}, 0);
  assert.deepStrictEqual([huge.state, huge.text, huge.uri], ["hidden", "", ""]);
  assert.doesNotThrow(() => E.resolveWidget({ id: "a", atoms: [{ value: "cost.usd", width: 2 ** 31 }] }, { version: 2 }, { cost: { usd: "$1" } }, 0));
  assert.doesNotThrow(() => E.resolveWidget(null, { version: 2 }, {}, 0));
  assert.doesNotThrow(() => E.resolveWidget({ id: "a", atoms: [{ label: "a", width: 1 }] }, null, {}, 0));
  assert.doesNotThrow(() => E.resolveWidget({ id: "a", atoms: [{ value: "cost.usd", width: 2 }] }, null, null, 0));
  [null, undefined, 5, "x", [], {}, { rows: 5 }, { rows: null }, { rows: [null, 5, {}, { items: 5 }, { items: [null, 5, "x", { sep: null }, { sep: 5 }] }] },
   { rows: [{ items: [{ sep: "pipe" }] }], separators: { pipe: null } }, { rows: [{ items: [{ sep: "pipe" }] }], separators: { pipe: 5 } },
   { rows: [{ items: [{ sep: "pipe" }] }], separators: 5 }, { rows: [{ items: [{ sep: "pipe" }] }], separators: null }].forEach(odd => {
    assert.doesNotThrow(() => E.layoutBar(odd, () => ({}), 0), JSON.stringify(odd));
    assert.doesNotThrow(() => E.previewRows(odd, {}, 0), JSON.stringify(odd));
  });
  [null, undefined, 5, "x", [], {}, { rows: 5 }, { rows: [] }].forEach(odd => assert.deepStrictEqual(E.layoutBar(odd, () => ({}), 0), [], JSON.stringify(odd)));
  assert.deepStrictEqual(E.previewRows({ rows: [{ items: [{ sep: "pipe" }] }], separators: { pipe: null } }, {}, 0), [" │ "], "a null entry falls through to the catalog");
  assert.deepStrictEqual(E.previewRows({ rows: [{ items: [{ sep: "pipe" }] }], separators: { pipe: 5 } }, {}, 0), [" │ "]);
  assert.deepStrictEqual(E.previewRows({ rows: [{ items: [{ sep: "nope" }] }], separators: { nope: null } }, {}, 0), [" "], "no entry anywhere: one space");
  assert.deepStrictEqual([E.sensorsOf(null), E.sensorsOf(undefined), E.sensorsOf(5), E.widgetWidth(null), E.widgetWidth(5)], [[], [], [], 0, 0]);
  assert.strictEqual(E.suggestedWidth({ glyph: { stops: [null] } }, SAMPLE_FOR_FIX), 1);
  assert.strictEqual(E.suggestedWidth(null, SAMPLE_FOR_FIX), 1);
  assert.deepStrictEqual(E.fromManifest(null), { manifest: E.defaultManifest() });
  assert.deepStrictEqual(E.fromManifest([]), { manifest: E.defaultManifest() });
  assert.deepStrictEqual(E.toManifest({}), E.defaultManifest());
  assert.deepStrictEqual(E.toManifest(null), E.defaultManifest());
  assert.doesNotThrow(() => E.validateManifest({ version: 2, rows: [null, { budget: 1, items: [] }] }));
  assert.doesNotThrow(() => E.fromManifest({ version: 2, rows: [null, 5, { items: 3 }] }));
});
check("an atom whose width is not a positive integer prints zero cells (printed = widgetWidth = used)", () => {
  [undefined, 0, -3, 2.5, "3", null, NaN].forEach(width => {
    const def = { id: "a", atoms: [{ label: "ab", width: 2 }, { label: "cdef", width }, { value: "cost.usd", width }] };
    const shown = E.resolveWidget(def, { version: 2 }, { cost: { usd: "$1" } }, 0);
    assert.strictEqual(shown.text, "ab", String(width));
    assert.strictEqual(E.widgetWidth(def), 2);
    assert.strictEqual(E.layoutBar({ rows: [{ budget: 9, items: [def] }] }, () => ({ cost: { usd: "$1" } }), 0)[0].used, 2);
  });
  assert.strictEqual(E.widgetWidth({ atoms: [{ label: "a", width: -3 }, { label: "b", width: 4 }] }), 4);
});
check("a prototype-named sensor is absent like any unknown one", () =>
  ["constructor", "toString", "__proto__", "hasOwnProperty"].forEach(name => {
    const shown = E.resolveWidget({ id: "a", atoms: [{ value: name + ".x", width: 3 }] }, { version: 2 }, {}, 0);
    assert.deepStrictEqual([shown.state, shown.text], ["placeholder", "◐  "], name);
  }));
check("old shape: only a real pre-atom file predates atoms; leftover empty widgets do not", () => {
  const reason = doc => E.validateManifest(doc).reason;
  const PREDATES = "this manifest uses widgets[]; it predates atoms and must be rebuilt in the webapp";
  assert.deepStrictEqual(E.validateManifest({ version: 2, widgets: [], rows: [] }), { ok: true });
  assert.deepStrictEqual(E.validateManifest({ version: 2, widgets: [], rows: [{ budget: 150, items: [] }] }), { ok: true });
  assert.strictEqual(reason({ version: 2, widgets: [{ id: "a" }], rows: [] }), PREDATES);
  assert.strictEqual(reason({ version: 2, widgets: [], rows: [{ row: 1, separator: "space", budget: 78 }] }), PREDATES);
  assert.strictEqual(reason({ version: 2, widgets: [{ id: "a" }] }), PREDATES);
  assert.strictEqual(reason({ version: 2, widgets: [] }), "rows must be an array");
});
check("placeholder frames and separator text are cleaned; a non-string frame is blank", () => {
  const def = { id: "a", atoms: [{ value: "cost.usd", width: 4 }] };
  const frame = (frames, now) => E.resolveWidget(def, { version: 2, placeholder: { frames } }, {}, now).text;
  assert.strictEqual(frame(["\u001b[31mX\nY"], 0), "X" + "Y" + "  ");
  assert.strictEqual(frame([null], 0), "    ");
  assert.strictEqual(frame([5], 0), "    ");
  assert.strictEqual(frame(["a", "b"], 1000), "b   ");
  [NaN, -1000, Infinity, "x", null, undefined].forEach(now => assert.strictEqual(frame(["a", "b"], now), "a   ", String(now)));
  assert.deepStrictEqual(E.previewRows({ rows: [{ items: [{ sep: "n" }] }], separators: { n: { text: "\n", width: 1 } } }, {}, 0), [""]);
  assert.deepStrictEqual(E.previewRows({ rows: [{ items: [{ sep: "n" }, { sep: "e" }] }], separators: { n: { text: "\n", width: 1 }, e: { text: "\u001b[31m|", width: 2 } } }, {}, 0), ["|"]);
});

/* 10. never throw: deployed without statusline-contract.js beside it, the
       statusline exits 0 and prints one line naming the missing file and
       the fix (the widgets need the contract; there is no bar without it) */
check("statusline prints without statusline-contract.js", () => {
  const lonely = fs.mkdtempSync(path.join(os.tmpdir(), "statusline-alone-"));
  try {
    fs.copyFileSync(STATUSLINE, path.join(lonely, "statusline.js"));
    const fixture = fs.readFileSync(path.join(__dirname, "fixtures", "minimal.json"), "utf8");
    const run = spawnSync(process.execPath, [path.join(lonely, "statusline.js")], {
      input: fixture, encoding: "utf8", env: { ...process.env, HOME: lonely, USERPROFILE: lonely, CLAUDE_TUI_DASHBOARD_NO_SPAWN: "1" }
    });
    assert.strictEqual(run.status, 0, run.stderr);
    assert.ok(run.stdout.includes("statusline-contract.js") && run.stdout.includes("activate-dashboard"), "printed: " + JSON.stringify(run.stdout));
  } finally {
    fs.rmSync(lonely, { recursive: true, force: true });
  }
});

/* 11. one widget, with color and link dress (plan Task 3; August 5.5, 5.6)
       renderWidget is the engine's: the contract fits plain text, then
       statusline.js wraps the fitted text in escape codes. The link envelope
       (and, under link dress, the underline and colour) runs from the first
       non-blank cell to the last non-blank cell of the widget, continuous
       across blank gaps between atoms; blank cells before the first and after
       the last (a blank leading atom, the padding) are bare: no envelope, no
       underline, no colour. A plain widget with a tooltip or action follows the
       same envelope rule, unstyled. Widgets are atom-shaped:
       `atoms` is a list of { label | value | glyph, color?, width }. */
const BARE = { version: 2, rows: [] };
const widget = fields => Object.assign({ id: "w", atoms: [{ label: "x", width: 4 }] }, fields);
const atom = (kind, text, width, color) => Object.assign({ [kind]: text, width }, color ? { color } : {});
const link = (uri, text) => "\x1b]8;;" + uri + "\x1b\\" + text + "\x1b]8;;\x1b\\";
const render = (fields, readings, now, manifest) => E.renderWidget(widget(fields), manifest || BARE, readings || {}, now || 0);

check("overflow with color: cut first, wrapped once", () =>
  assert.strictEqual(render({ atoms: [atom("label", "abcdef", 4, "red")] }), "\x1b[31mabc…\x1b[39m"));
check("short text: padding outside the color", () =>
  assert.strictEqual(render({ atoms: [atom("label", "ab", 4, "green")] }), "\x1b[32mab\x1b[39m  "));
check("atoms keep their own colors across the cut", () =>
  assert.strictEqual(render({ atoms: [atom("label", "ab", 2, "green"), atom("label", "cdef", 2, "red")] }),
    "\x1b[32mab\x1b[39m\x1b[31mc…\x1b[39m"));
check("neighbouring atoms in one color merge into one wrap", () =>
  assert.strictEqual(render({ atoms: [atom("label", "a", 1, "yellow"), atom("label", "b", 3, "yellow")] }), "\x1b[33mab\x1b[39m  "));
check("dim and 256 colors", () => {
  assert.strictEqual(render({ atoms: [atom("label", "ab", 4, "dim")] }), "\x1b[2mab\x1b[22m  ");
  assert.strictEqual(render({ atoms: [atom("label", "ab", 4, "256:{s.n}")] }, { s: { n: 208 } }), "\x1b[38;5;208mab\x1b[39m  ");
});
check("a color set picks the color from a reading (the needle's color)", () => {
  const heat = { on: "s.rate", stops: [{ atLeast: 15, color: "yellow" }, { color: "green" }] };
  assert.strictEqual(render({ atoms: [atom("value", "s.rate", 4, heat)] }, { s: { rate: 20 } }), "\x1b[33m20\x1b[39m  ");
  assert.strictEqual(render({ atoms: [atom("value", "s.rate", 4, heat)] }, { s: { rate: 2 } }), "\x1b[32m2\x1b[39m   ");
});
check("August 5.4 tank: 🪫 when dry before reset, else 🔋", () => {
  assert.strictEqual(render({ atoms: [atom("glyph", "tank", 2)] }, { burn: { dryBeforeReset: true } }), "🪫");
  assert.strictEqual(render({ atoms: [atom("glyph", "tank", 2)] }, { burn: { dryBeforeReset: false } }), "🔋");
});
check("absent: dim placeholder frame by time; hidden: blank", () => {
  const absent = { atoms: [atom("value", "s.x", 3)] };
  assert.strictEqual(render(absent, {}, 0), "\x1b[2m◐\x1b[22m  ");
  assert.strictEqual(render(absent, {}, 1000), "\x1b[2m◓\x1b[22m  ");
  assert.strictEqual(render(Object.assign({ hideAbsent: true }, absent), {}, 0), "   ");
});
check("link dress: envelope around the fitted text only", () =>
  assert.strictEqual(render({ atoms: [atom("label", "hi", 5)], action: "https://x", dress: "link" }),
    link("https://x", "\x1b[4;36mhi\x1b[24;39m") + "   "));
check("link dress with a color", () =>
  assert.strictEqual(render({ atoms: [atom("label", "hi", 2, "red")], action: "https://x", dress: "link" }),
    link("https://x", "\x1b[4;31mhi\x1b[24;39m")));
check("dress \"button\" is read as link: no brackets, no dim marks (D21)", () =>
  assert.strictEqual(render({ atoms: [atom("label", "go", 6)], action: "https://x", dress: "button" }),
    link("https://x", "\x1b[4;36mgo\x1b[24;39m") + "    "));
check("tooltip on a plain widget: bare envelope, text not restyled", () =>
  assert.strictEqual(render({ atoms: [atom("label", "hi", 4)], tooltip: ["100%", "two words"] }),
    link("claudectl://tip/100%25+two+words", "hi") + "  "));
/* with a handler, both travel as tip/do; without one, the action alone when it can run at all, else the tip alone */
check("tooltip and action: tip/do URI where a handler unwraps it, else the plain action", () => {
  const both = action => render({ atoms: [atom("label", "hi", 2)], tooltip: ["t"], action });
  const wrapped = action => link("claudectl://tip/t/do/" + encodeURIComponent(action), "hi");
  assert.strictEqual(both("claudectl://copy/abc"), HANDLER ? wrapped("claudectl://copy/abc") : link("claudectl://tip/t", "hi"));
  assert.strictEqual(both("https://x"), HANDLER ? wrapped("https://x") : link("https://x", "hi"));
  assert.strictEqual(both("file:///home/x"), { windows: link("claudectl://tip/t", "hi"), unix: wrapped("claudectl://open/home/x"), other: link("file:///home/x", "hi") }[LINK]);
});
check("composeUri: the three shapes, per platform", () => {
  for (const platform of [undefined, ...PLATFORMS]) {
    assert.strictEqual(E.composeUri("t", "", platform), "claudectl://tip/t", "a tooltip alone is hover text everywhere");
    assert.strictEqual(E.composeUri("", "https://x", platform), "https://x");
    assert.strictEqual(E.composeUri("t", "https://x", platform), platform === "other" ? "https://x" : "claudectl://tip/t/do/https%3A%2F%2Fx");
  }
});
/* the envelope / link-style span (D): first non-blank cell to last non-blank cell, exact strings */
const BLANK = atom("glyph", { on: "s.x", stops: [{ is: true, glyph: "!" }] }, 3);
const OFF = { s: { x: false } };
check("link dress: the underline runs across an interior gap between atoms, and the envelope with it", () => {
  const two = [atom("label", "ab", 4, "red"), atom("label", "cd", 2, "green")];
  const printed = render({ atoms: two, action: "https://x", dress: "link" });
  assert.strictEqual(printed, link("https://x", "\x1b[4;31mab\x1b[24;39m\x1b[4;36m  \x1b[24;39m\x1b[4;32mcd\x1b[24;39m"));
  assert.strictEqual(E.stripAnsi(printed), "ab  cd");
  assert.strictEqual(render({ atoms: [atom("label", "ab", 4), atom("label", "cd", 2)], action: "https://x", dress: "link" }),
    link("https://x", "\x1b[4;36mab  cd\x1b[24;39m"));
});
check("link dress: a blank leading atom is bare, the link starts at the first printed cell", () => {
  const printed = render({ atoms: [BLANK, atom("label", "ok", 2)], action: "https://x", dress: "link" }, OFF);
  assert.strictEqual(printed, "   " + link("https://x", "\x1b[4;36mok\x1b[24;39m"));
  assert.strictEqual(E.stripAnsi(printed), "   ok");
});
check("link dress: blank atoms after the last printed cell are bare too", () => {
  const printed = render({ atoms: [atom("label", "ok", 2), BLANK, atom("label", " ", 1)], action: "https://x", dress: "link" }, OFF);
  assert.strictEqual(printed, link("https://x", "\x1b[4;36mok\x1b[24;39m") + "    ");
});
check("plain dress with a tooltip: bare envelope over the printed cells only, blank atoms outside it", () => {
  const trailing = render({ atoms: [atom("label", "hi", 2), BLANK, atom("glyph", { on: "s.x", stops: [{ is: true, glyph: "!" }] }, 2)], tooltip: ["t"] }, OFF);
  assert.strictEqual(trailing, link("claudectl://tip/t", "hi") + "     ");
  assert.strictEqual(E.stripAnsi(trailing), "hi     ");
  const leading = render({ atoms: [BLANK, atom("label", "hi", 2, "red"), atom("label", "yo", 2)], tooltip: ["t"] }, OFF);
  assert.strictEqual(leading, "   " + link("claudectl://tip/t", "\x1b[31mhi\x1b[39myo"));
});
/* a literal action is the one URI part that reaches the envelope unencoded (composeUri returns it as is when
   there is no tooltip); the contract strips every C0/C1 control character (ESC, BEL, newline, tab, DEL, 0x80-0x9f)
   from the resolved URI on every path, so no consumer can be broken out of its row or its OSC 8 envelope */
const CONTROL = /[\u0000-\u001f\u007f-\u009f]/;
check("control characters never reach the URI: action only, tooltip only, both", () => {
  const dirty = "https://x/\u001b\\evil\u0007\nmore\tend\u007f\u0085\u009b";
  const resolve = (fields, readings) => E.resolveWidget(widget(Object.assign({ atoms: [atom("label", "hi", 4)] }, fields)), BARE, readings || {}, 0);
  const onlyAction = resolve({ action: dirty });
  assert.strictEqual(onlyAction.uri, "https://x/\\evilmoreend");
  assert.strictEqual(onlyAction.action, "https://x/\\evilmoreend");
  const onlyTip = resolve({ tooltip: ["a\u001bb", "c\nd", "{s.w}"] }, { s: { w: "x\u0007y" } });
  assert.ok(!CONTROL.test(onlyTip.uri), JSON.stringify(onlyTip.uri));
  const both = resolve({ tooltip: ["t"], action: dirty });
  assert.strictEqual(both.uri, "claudectl://tip/t/do/" + encodeURIComponent("https://x/\\evilmoreend"));
  assert.ok(!CONTROL.test(both.uri) && !CONTROL.test(both.action));
  /* a reading filled into the action is cleaned too, and a template that is nothing but control bytes is no action */
  const filled = E.resolveWidget(widget({ atoms: [atom("label", "hi", 4)], action: "{s.u}" }), BARE, { s: { u: "https://y/\u001b[31m\r\n" } }, 0);
  assert.ok(!CONTROL.test(filled.uri), JSON.stringify(filled.uri));
  assert.strictEqual(resolve({ action: "\u001b\u0007\n" }).uri, "");
});
check("a link with control bytes in its action: one line, escapes stripped equals the preview", () => {
  for (const action of ["https://x\n", "https://x/\u001b\\evil\u0007\nmore"]) {
    const manifest = { version: 2, rows: [{ budget: 20, items: [
      { id: "a", dress: "link", action, atoms: [{ label: "hi", width: 4 }] }, { sep: "space" }, { id: "b", atoms: [{ label: "next", width: 4 }] }] }] };
    assert.deepStrictEqual(E.validateManifest(manifest), { ok: true });
    const raw = E.renderBar(manifest, {}, "", 0);
    assert.ok(!raw.includes("\n") && !raw.includes("\x07"), JSON.stringify(raw));
    assert.strictEqual(raw.split("\x1b]8;;").length, 3, "exactly one envelope, opened and closed: " + JSON.stringify(raw));
    assert.strictEqual(E.stripAnsi(raw), "hi   next");
    assert.strictEqual(E.stripAnsi(raw), E.previewRows(manifest, {}, 0).join("\n"));
  }
});
check("a glyph set or reading that throws renders as absent", () => {
  const boom = { s: { get dry() { throw new Error("boom"); } } };
  const inline = { on: "s.dry", stops: [{ is: true, glyph: "!" }] };
  assert.strictEqual(render({ atoms: [atom("glyph", inline, 2)] }, boom), "\x1b[2m◐\x1b[22m ");
  assert.strictEqual(render({ atoms: [atom("value", "s.dry", 2)] }, boom), "\x1b[2m◐\x1b[22m ");
});
check("a color named like an Object method is no color", () => {
  assert.strictEqual(render({ atoms: [atom("label", "ab", 4, "toString")] }), "ab  ");
  assert.strictEqual(render({ atoms: [atom("label", "ab", 4, "constructor")] }), "ab  ");
});
check("renderWidget never throws, even on a width too big to print", () =>
  assert.doesNotThrow(() => render({ atoms: [atom("label", "ab", 2 ** 30)] })));
/* sweep: every dress x short / overflow / wide cut / placeholder / hidden
   prints exactly `width` visible cells */
["plain", "link", "button"].forEach(dress => {
  [["short", { label: "ab" }, {}], ["overflow", { label: "abcdefgh" }, {}], ["wide cut", { label: "中文字" }, {}],
   ["absent", { value: "s.x" }, {}], ["absent, hidden", { value: "s.x" }, { hideAbsent: true }]]
    .forEach(([name, face, extra]) => {
      for (let width = 3; width <= 7; width++)
        check("renderWidget width " + JSON.stringify([dress, name, width]), () => {
          const fields = Object.assign({ dress, action: "https://x", atoms: [Object.assign({ color: "red", width }, face)] }, extra);
          const printed = render(fields);
          assert.strictEqual(E.cellWidth(printed), width);
          /* the engine prints what the webapp previews, plus escape codes only */
          assert.strictEqual(E.stripAnsi(printed), E.resolveWidget(widget(fields), BARE, {}, 0).text);
        });
    });
});

/* 12. the whole bar (plan Task 3; lean §4, D20, August §6.1)
       renderBar(manifest, payload, raw, now) -> rows joined by "\n": the
       contract's layoutBar resolves every row item, the engine paints it.
       Sensors come from E.SENSORS; tests add throwaway ones and remove them. */
const SAMPLE = readJson("sensors.sample.json");
const DEFAULT_MANIFEST = JSON.parse(fs.readFileSync(path.join(__dirname, "..", "statusline", "dashboard.default.json"), "utf8"));
const plainBar = (manifest, now) => E.stripAnsi(E.renderBar(manifest, {}, "", now || 0)).split("\n");
const oneRow = (items, extra) => Object.assign({ version: 2, rows: [{ budget: 150, items }] }, extra || {});
const labelWidget = (id, text, width) => ({ id, atoms: [{ label: text, width: width || 1 }] });
const SPACE = { sep: "space" };
function withSensor(id, fn, body) {
  E.SENSORS[id] = fn;
  try { body(); } finally { delete E.SENSORS[id]; }
}
/* every real sensor answers from `readings` (the preview's data) for the length of `body` */
function withSensors(readings, body) {
  const saved = Object.assign({}, E.SENSORS);
  for (const id of Object.keys(E.SENSORS)) E.SENSORS[id] = () => (readings[id] ?? null);
  try { return body(); } finally { Object.assign(E.SENSORS, saved); }
}

readJson("layout.vectors.json").cases.forEach(c =>
  check("renderBar layout " + c.name, () => assert.deepStrictEqual(plainBar(c.manifest), c.expectRows)));
check("engine equals preview", () => {                         // D20
  const fixtureManifest = JSON.parse(fs.readFileSync(path.join(__dirname, "fixtures", "manifest-v2.json"), "utf8"));   /* the multi-atom coloured link widgets */
  const manifests = [DEFAULT_MANIFEST, fixtureManifest, ...readJson("layout.vectors.json").cases.map(c => c.manifest), ...readJson("render.vectors.json").cases.map(c => c.manifest)];
  for (const manifest of manifests)
    for (const readings of [SAMPLE, {}]) {
      const engine = withSensors(readings, () => E.stripAnsi(E.renderBar(manifest, {}, "", 0)));
      assert.strictEqual(engine, E.previewRows(manifest, readings, 0).join("\n"));
    }
});
check("the engine walks rows through layoutBar only: no row loop of its own", () => {
  const source = fs.readFileSync(STATUSLINE, "utf8");
  for (const name of ["sortRowWidgets", "layoutRow", "rowWidth", "boundSensors", "separatorBefore", "previewLayout", "DEFAULT_SEPARATORS", "DEFAULT_BUDGET", "manifest.widgets"])
    assert.ok(!source.includes(name), name);
  assert.ok(!/\bbutton\b/.test(source.replace(/(?<!:)\/\/.*$/gm, "")), "no button dress code");
});
check("unknown sensor: placeholder, rest of the row intact", () =>
  assert.deepStrictEqual(plainBar(oneRow([
    labelWidget("a", "a"), SPACE,
    { id: "b", atoms: [{ value: "no-such-sensor.x", width: 2 }] }, SPACE,
    labelWidget("c", "c")])), ["a ◐  c"]));
check("unknown sep type: one space", () =>
  assert.deepStrictEqual(plainBar(oneRow([labelWidget("a", "a"), { sep: "nope" }, labelWidget("b", "b")])), ["a b"]));
check("hideAbsent matrix (D5): either level hides, a widget can't un-hide", () => {
  const absent = hide => ({ id: "x", hideAbsent: hide, atoms: [{ value: "no-such-sensor.x", width: 2 }] });
  assert.deepStrictEqual(plainBar(oneRow([absent(false)], { hideAbsent: true })), ["  "]);
  assert.deepStrictEqual(plainBar(oneRow([absent(true)], { hideAbsent: false })), ["  "]);
  assert.deepStrictEqual(plainBar(oneRow([absent(false)], { hideAbsent: false })), ["◐ "]);
});
check("every reading empty: width blank cells, not the placeholder", () =>
  withSensor("test-modes", () => ({ plan: null, fast: null }), () =>
    assert.deepStrictEqual(plainBar(oneRow([
      { id: "m", atoms: [{ value: "test-modes.plan", width: 2 }, { value: "test-modes.fast", width: 1 }] }, SPACE,
      labelWidget("z", "z")])), ["    z"])));
check("a sensor runs once per id + args per tick, and sees its own args", () => {
  const calls = [];
  withSensor("test-count", (payload, args) => { calls.push(args.key); return { key: args.key }; }, () => {
    const reader = (id, key) => ({ id, args: { "test-count": { key } }, atoms: [{ value: "test-count.key", width: 1 }] });
    assert.deepStrictEqual(plainBar(oneRow([reader("a", "x"), SPACE, reader("b", "x"), SPACE, reader("c", "y")])), ["x x y"]);
  });
  assert.deepStrictEqual(calls, ["x", "y"]);
});
check("the same sensor with no args runs once for two widgets", () => {
  let calls = 0;
  withSensor("test-once", () => { calls++; return { v: "v" }; }, () => {
    const reader = id => ({ id, atoms: [{ value: "test-once.v", width: 1 }] });
    assert.deepStrictEqual(plainBar(oneRow([reader("a"), SPACE, reader("b")])), ["v v"]);
  });
  assert.strictEqual(calls, 1);
});
check("a sensor named only by a tooltip or an action still runs", () => {
  const seen = [];
  withSensor("test-tip", () => { seen.push("tip"); return { word: "w" }; }, () =>
    withSensor("test-act", () => { seen.push("act"); return { url: "https://x" }; }, () => {
      const bar = E.renderBar(oneRow([{ id: "a", tooltip: ["{test-tip.word}"], action: "{test-act.url}", atoms: [{ label: "a", width: 1 }] }]), {}, "", 0);
      assert.ok(bar.includes("\x1b]8;;" + (HANDLER ? "claudectl://tip/w/do/" + encodeURIComponent("https://x") : "https://x") + "\x1b\\"), JSON.stringify(bar));
    }));
  assert.deepStrictEqual(seen, ["tip", "act"]);
});
check("a sensor that throws is absent; the bar still prints", () =>
  withSensor("test-boom", () => { throw new Error("boom"); }, () =>
    assert.deepStrictEqual(plainBar(oneRow([{ id: "a", atoms: [{ value: "test-boom.x", width: 1 }] }])), ["◐"])));
check("a throwing sensor blanks only its own atom (isolated per sensor, not by the widget's catch)", () =>
  withSensor("test-boom2", () => { throw new Error("boom"); }, () =>
    withSensor("test-fine", () => ({ v: "OK" }), () =>
      assert.deepStrictEqual(plainBar(oneRow([{ id: "a", atoms: [{ value: "test-boom2.x", width: 2 }, { value: "test-fine.v", width: 2 }] }])), ["  OK"]))));
check("separators print bare on the raw bar: no SGR, no OSC around the text", () => {
  const colored = (id, text, color) => ({ id, atoms: [{ label: text, width: 1, color }] });
  const manifest = oneRow([colored("a", "a", "red"), { sep: "pipe" }, { id: "l", dress: "link", action: "https://x", atoms: [{ label: "l", width: 1 }] }, SPACE, colored("b", "b", "green")],
    { separators: { pipe: { text: " │ ", width: 3 } } });
  assert.strictEqual(E.renderBar(manifest, {}, "", 0),
    "\x1b[31ma\x1b[39m │ " + link("https://x", "\x1b[4;36ml\x1b[24;39m") + " \x1b[32mb\x1b[39m");
});
check("the bar's own time reaches the placeholder frame (layoutBar gets `now`)", () => {
  const absent = oneRow([{ id: "a", atoms: [{ value: "no-such-sensor.x", width: 1 }] }]);
  assert.deepStrictEqual(plainBar(absent, 0), ["◐"]);
  assert.deepStrictEqual(plainBar(absent, 1000), ["◓"]);
  assert.deepStrictEqual(plainBar(absent, 2000), ["◑"]);
});
check("a sensor gets (payload, args, tick): the payload as given, the tick's now, raw and memo", () => {
  let got = null;
  const payload = { marker: 1 };
  withSensor("test-tick", (...given) => { got = given; return { v: "v" }; }, () =>
    E.renderBar(oneRow([{ id: "a", args: { "test-tick": { k: 1 } }, atoms: [{ value: "test-tick.v", width: 1 }] }]), payload, "RAW", 1234));
  assert.strictEqual(got.length, 3);
  assert.strictEqual(got[0], payload);
  assert.deepStrictEqual(got[1], { k: 1 });
  assert.strictEqual(got[2].now, 1234);
  assert.strictEqual(got[2].raw, "RAW");
  assert.ok(got[2].memo instanceof Map);
});
check("several rows, in rows order", () =>

  assert.deepStrictEqual(plainBar({ version: 2, rows: [
    { budget: 9, items: [labelWidget("b", "b")] }, { budget: 9, items: [labelWidget("a", "a")] }] }), ["b", "a"]));
check("separator type names like Object methods fall back, never print undefined", () => {
  assert.deepStrictEqual(plainBar(oneRow([labelWidget("a", "a"), { sep: "constructor" }, labelWidget("b", "b")])), ["a b"]);
  assert.deepStrictEqual(plainBar(oneRow([labelWidget("a", "a"), { sep: "toString" }, labelWidget("b", "b")], { separators: { pipe: { text: " │ ", width: 3 } } })), ["a b"]);
  assert.strictEqual(E.layoutBar(oneRow([labelWidget("a", "a"), { sep: "toString" }, labelWidget("b", "b")]), () => ({}), 0)[0].used, 3);
});
check("a row with no items prints no line", () =>
  assert.deepStrictEqual(plainBar({ version: 2, rows: [
    { budget: 9, items: [labelWidget("a", "a")] }, { budget: 9, items: [] }, { budget: 9, items: [labelWidget("c", "c")] }] }), ["a", "c"]));
check("a sensor that returns a non-object is absent", () =>
  withSensor("test-string", () => "abc", () =>
    assert.deepStrictEqual(plainBar(oneRow([{ id: "a", atoms: [{ value: "test-string.length", width: 1 }] }])), ["◐"])));
check("the printed row is exactly its declared width (layoutBar used)", () =>
  withSensors(SAMPLE, () => {
    const lines = E.renderBar(DEFAULT_MANIFEST, {}, "", 0).split("\n");
    const used = E.layoutBar(DEFAULT_MANIFEST, () => SAMPLE, 0).filter(row => row.items.length > 0).map(row => row.used);
    assert.deepStrictEqual(lines.map(E.cellWidth), used);
  }));
check("the shipped default fits every row's budget (declared widths)", () => {
  for (const row of E.layoutBar(DEFAULT_MANIFEST, () => ({}), 0)) assert.ok(row.used <= row.budget, row.used + " > " + row.budget);
});

/* loadManifest -> { manifest, ignored }: the user's file when valid v2, else
   the shipped default (both paths redirectable for tests), else null. Never
   throws. ignored names why an existing user file was passed over (the ⚠
   mark, grill Q3): "old shape" or "invalid", and "" when it is absent. */
check("loadManifest: user file, else default, else null", () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "manifest-load-"));
  const saved = { user: process.env.DASHBOARD_JSON, fallback: process.env.DASHBOARD_DEFAULT_JSON };
  try {
    const user = path.join(dir, "dashboard.json"), fallback = path.join(dir, "dashboard.default.json");
    const good = oneRow([labelWidget("u", "u")]);
    const shipped = oneRow([labelWidget("d", "d")]);
    fs.writeFileSync(fallback, JSON.stringify(shipped));
    process.env.DASHBOARD_JSON = user;
    process.env.DASHBOARD_DEFAULT_JSON = fallback;
    fs.writeFileSync(user, JSON.stringify(good));
    assert.deepStrictEqual(E.loadManifest(), { manifest: good, ignored: "" }, "valid v2");
    fs.writeFileSync(user, "﻿" + JSON.stringify(good));             /* Windows editors add a BOM */
    assert.deepStrictEqual(E.loadManifest(), { manifest: good, ignored: "" }, "valid v2 with a BOM");
    const oldShape = { version: 2, rows: [{ row: 1, separator: "space", budget: 40 }], widgets: [{ id: "w", row: 1, slot: 1, width: 1, label: "w" }] };
    const noWidth = oneRow([{ id: "w", atoms: [{ label: "w" }] }]);
    for (const [body, reason] of [[JSON.stringify({ version: 1, row: [] }), "old shape"], ["{nope", "invalid"],
                                  [JSON.stringify(oldShape), "old shape"], [JSON.stringify(noWidth), "invalid"]]) {
      fs.writeFileSync(user, body);
      assert.deepStrictEqual(E.loadManifest(), { manifest: shipped, ignored: reason }, "fallback for " + body);
    }
    fs.rmSync(user);
    assert.deepStrictEqual(E.loadManifest(), { manifest: shipped, ignored: "" }, "missing user file: no mark");
    fs.writeFileSync(fallback, "{nope");
    assert.strictEqual(E.loadManifest().manifest, null, "a broken default too");
    fs.rmSync(fallback);
    assert.strictEqual(E.loadManifest().manifest, null, "no default either");
  } finally {
    for (const [key, name] of [["user", "DASHBOARD_JSON"], ["fallback", "DASHBOARD_DEFAULT_JSON"]])
      if (saved[key] === undefined) delete process.env[name]; else process.env[name] = saved[key];
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
/* the ⚠ mark (grill Q3): one yellow cell in front of the first printed line,
   a tip link naming the reason; nothing when the user's file was used; the
   engine-equals-preview rule (D20) still holds for every other cell */
check("an ignored manifest puts a one-cell ⚠ in front of the first line only", () => {
  const manifest = { version: 2, rows: [{ items: [labelWidget("a", "a")] }, { items: [labelWidget("b", "b")] }] };
  assert.strictEqual(E.cellWidth("\u26A0"), 1, "the mark measures one cell");
  const plain = E.renderBar(manifest, {}, "", 0);
  assert.strictEqual(E.renderBar(manifest, {}, "", 0, ""), plain, "no reason, no mark");
  for (const reason of ["old shape", "invalid"]) {
    const marked = E.renderBar(manifest, {}, "", 0, reason).split("\n");
    assert.strictEqual(E.stripAnsi(marked[0]), "\u26A0" + E.stripAnsi(plain.split("\n")[0]), reason + ": line 1 gains the mark");
    assert.strictEqual(marked[1], plain.split("\n")[1], reason + ": line 2 untouched");
    assert.ok(marked[0].includes("claudectl://tip/your+dashboard.json+is+ignored+(" + reason.replace(" ", "+") + "):+run+/claude-tui-dashboard:diagnose"), marked[0]);
    assert.ok(marked[0].includes("\x1b[33m\u26A0"), "painted yellow");
  }
});
/* sizes (contract/manifest.vectors.json pins the small cases): a manifest can
   come from a stranger, and one line of JSON must not print megabytes */
check("size limits: what a manifest may not ask for, and that the limits are far above real use", () => {
  const reason = doc => E.validateManifest(doc).reason || "";
  const label = (id, text, width) => ({ id, atoms: [{ label: text, width }] });
  const rows = (count, items) => ({ version: 2, rows: Array.from({ length: count }, () => ({ budget: 1, items })) });
  assert.strictEqual(reason(rows(50, [])), "");
  assert.strictEqual(reason(rows(51, [])), "more than 50 rows");
  assert.strictEqual(reason(rows(1, Array(1000).fill({ sep: "zero" }))), "", "the unknown separator is one space");
  const zero = { separators: { zero: { text: "", width: 0 } } };
  assert.strictEqual(reason(Object.assign(rows(1, Array(1000).fill({ sep: "zero" })), zero)), "");
  assert.strictEqual(reason(Object.assign(rows(1, Array(1001).fill({ sep: "zero" })), zero)), "rows[0] has more than 1000 items");
  const marks = { separators: { m: { text: "a" + "\u0301".repeat(200), width: 1 } } };                /* one cell, 201 characters */
  assert.strictEqual(reason(Object.assign(rows(1, Array(40).fill({ sep: "m" })), marks)), "");
  assert.strictEqual(reason(Object.assign(rows(1, Array(60).fill({ sep: "m" })), marks)), "rows[0] prints more than 10000 characters of separators");
  assert.strictEqual(reason(oneRow([label("a", "x".repeat(199000), 5)])), "");
  assert.strictEqual(reason(oneRow([label("a", "x".repeat(200000), 5)])), "larger than 200000 characters");
  assert.strictEqual(reason(Object.assign(oneRow([]), { placeholder: { frames: ["x".repeat(101)] } })), "placeholder frame 0 is longer than 100 characters");
  let deep = [];
  for (let level = 0; level < 200000; level++) deep = [deep];
  assert.strictEqual(reason(oneRow([{ id: "a", atoms: [{ label: "a", width: 1 }], tooltip: deep }])), "nested too deeply");
  /* real bars use a tenth of any of it */
  assert.ok(JSON.stringify(DEFAULT_MANIFEST).length < 20000 && DEFAULT_MANIFEST.rows.length <= 5);
  for (const row of E.layoutBar(DEFAULT_MANIFEST, () => ({}), 0)) assert.ok(row.used <= 200);
});
check("size limits: the largest valid bars render in moments", () => {
  const atoms = Array.from({ length: 4 }, () => ({ value: "session.name", color: "256:{session.hue}", width: 250 }));
  const wide = { version: 2, rows: Array.from({ length: 50 }, (none, row) => ({ budget: 1, items: [{ id: "w" + row, atoms }] })) };
  const sensors = { version: 2, rows: [{ budget: 1, items: [{ id: "s", tooltip: Array.from({ length: 15000 }, (none, index) => "{" + index.toString(36) + "}"), atoms: [{ label: "x", width: 1 }] }] }] };
  for (const manifest of [wide, sensors]) {
    assert.deepStrictEqual(E.validateManifest(manifest), { ok: true });
    const began = Date.now(), printed = withSensors(SAMPLE, () => E.renderBar(manifest, {}, "", 0));
    assert.ok(printed.length > 0 && printed.length < 1e6, "printed " + printed.length);
    assert.ok(Date.now() - began < 2000, "took " + (Date.now() - began) + " ms");
  }
});
check("the shipped dashboard.default.json is a valid v2 manifest", () =>
  assert.deepStrictEqual(E.validateManifest(DEFAULT_MANIFEST), { ok: true }));
check("the v1 row reader is gone", () =>
  assert.ok(!/dashboardRow/.test(fs.readFileSync(STATUSLINE, "utf8"))));

/* 13. sensors (plan Tasks 5-8; August §7): readings on the two fixtures.
       A sensor returns plain readings, or null when it has nothing (absent). */
const FIXTURES = path.join(__dirname, "fixtures");
const payloadOf = name => JSON.parse(fs.readFileSync(path.join(FIXTURES, name), "utf8"));
const FULL = fullPayload(), MINIMAL = payloadOf("minimal.json");
const sense = (id, payload, args) => E.SENSORS[id](payload, args || {}, { now: Date.now(), raw: "", memo: new Map() });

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

/* the fixture manifest (tests/fixtures/manifest-v2.json) has a widget for
   every sensor: face and color, widget by widget, at each threshold.
   faceOf renders one fixture widget from a crafted payload. */
const FIXTURE_MANIFEST = payloadOf("manifest-v2.json");
const fixtureWidget = id => FIXTURE_MANIFEST.rows.flatMap(row => row.items).find(item => item.id === id);
function faceOf(id, payload) {
  const def = fixtureWidget(id);
  const readings = {};
  E.sensorsOf(def).forEach(sensorId => { readings[sensorId] = sense(sensorId, payload, def.args && def.args[sensorId]); });
  return E.renderWidget(def, FIXTURE_MANIFEST, readings, 0);
}
const SGR = { red: "\x1b[31m", green: "\x1b[32m", yellow: "\x1b[33m" };
check("gauge: block steps at 20/40/60/80", () =>
  [[19.9, "▁ 20%"], [20, "▃ 20%"], [40, "▅ 40%"], [60, "▇ 60%"], [80, "█ 80%"]].forEach(([used, face]) =>
    assert.ok(E.stripAnsi(faceOf("gauge", { context_window: { used_percentage: used } })).startsWith(face), used + " -> " + face)));
check("gauge: usable 70 turns yellow, 90 red", () =>
  [[69.9, "green"], [70, "yellow"], [89.9, "yellow"], [90, "red"]].forEach(([used, color]) =>
    assert.ok(faceOf("gauge", { context_window: { used_percentage: used } }).includes(SGR[color]), used + " -> " + color)));
check("windows: remaining <= 20 red, <= 45 yellow, else green", () =>
  [[80, "red"], [79, "yellow"], [55, "yellow"], [54, "green"]].forEach(([used, color]) =>
    assert.ok(faceOf("window-5h", { rate_limits: { five_hour: { used_percentage: used } } }).includes(SGR[color] + (100 - used) + "%"), used + " -> " + color)));
check("spend: $2.50/h yellow, $6/h red; the clock shows wall time", () => {
  [[2.49, "green"], [2.5, "yellow"], [5.99, "yellow"], [6, "red"]].forEach(([usd, color]) =>
    assert.ok(faceOf("spend", { cost: { total_cost_usd: usd, total_duration_ms: 3600000 } }).includes(SGR[color]), usd + " -> " + color));
  assert.ok(E.stripAnsi(faceOf("clock", { cost: { total_duration_ms: 60000 } })).startsWith("⏱ 1m0s"));
});
check("badge, trap and the pipe between the windows", () => withHome(() => {
  assert.ok(faceOf("badge", { model: { id: "claude-haiku" }, effort: { level: "max" } }).includes("🥉\x1b[33m★"));
  const trap = faceOf("trap", { model: { id: "x[1m]" } });
  assert.ok(trap.includes(SGR.yellow + "⚠") && trap.includes("claudectl://tip/warn+1M-context-burns-usage-credits-fast"));
  assert.strictEqual(E.resolveWidget(fixtureWidget("trap"), FIXTURE_MANIFEST, {}, 0).state, "hidden");
  assert.ok(E.stripAnsi(E.renderBar(FIXTURE_MANIFEST, FULL, "", 0)).includes(" │ 7d"));
}));
check("cost and tokens fit realistic extremes", () => {
  const cost = E.stripAnsi(faceOf("cost", { cost: { total_cost_usd: 1234.56 } }));
  assert.ok(cost.startsWith("~$1234.56") && !cost.includes("…"), JSON.stringify(cost));
  const tokens = faceOf("tokens", { context_window: { total_input_tokens: 1234567890 } });
  assert.ok(E.stripAnsi(tokens).startsWith("Σ 1234567890") && !E.stripAnsi(tokens).includes("…"), JSON.stringify(E.stripAnsi(tokens)));
  assert.ok(tokens.includes("total+1234567890"));
});

/* Task 6: a stop's `say` is a word list; "{@ramp.say}" as a whole tooltip
   word expands to it, dropping whole if any of its words drops (August §5.3) */
check("tooltip {@set.say} expands the needle's words (catalog tank)", () => {
  const tip = (readings) => E.resolveTooltip(["burn", "{@tank.say}", "x"], { burn: readings });
  assert.strictEqual(tip({ dryBeforeReset: true, resetAt: "15:20" }), "burn+RUNS-DRY-BEFORE-RESET+15:20+x");
  assert.strictEqual(tip({ dryBeforeReset: false, resetAt: "15:20" }), "burn+x", "catch-all stop has no say");
  assert.strictEqual(tip({ dryBeforeReset: true, resetAt: null }), "burn+x", "a say word drops: the whole say drops");
});

/* stateful sensors write under ~/.claude/dashboard-state: run them with
   HOME/USERPROFILE pointed at a throwaway directory */
function withHome(body) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), "engine-home-"));
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  process.env.HOME = home; process.env.USERPROFILE = home;
  try { body(home, path.join(home, ".claude", "dashboard-state")); }
  finally {
    for (const name of Object.keys(saved)) if (saved[name] === undefined) delete process.env[name]; else process.env[name] = saved[name];
    fs.rmSync(home, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });   /* Windows: a git still running holds its folder */
  }
}
const writeJson = (file, value) => { fs.mkdirSync(path.dirname(file), { recursive: true }); fs.writeFileSync(file, JSON.stringify(value)); };
const djb2 = text => { let h = 5381; for (let i = 0; i < text.length; i++) h = ((h * 33) ^ text.charCodeAt(i)) >>> 0; return h.toString(36).padStart(7, "0").slice(0, 7); };

check("burn readings, history side effect, absence", () => withHome((home, state) => {
  const history = path.join(state, FULL.session_id + ".json");
  assert.strictEqual(sense("burn", FULL), null, "first sample: no trend yet");
  assert.strictEqual(JSON.parse(fs.readFileSync(history, "utf8")).length, 1, "but the sample is kept");
  writeJson(history, [{ t: Date.now() - 300000, five_hour_used: 20, seven_day_used: 60 }]);
  const burn = sense("burn", FULL);
  assert.strictEqual(burn.rateText, "41");
  assert.strictEqual(Math.round(burn.rate), 41);
  assert.match(burn.emptyAt, /^\d{1,2}:\d{2}$/);
  assert.match(burn.resetAt, /^\d{1,2}:\d{2}$/);
  assert.strictEqual(burn.dryBeforeReset, false, "the fixture's reset is in the past");
  assert.strictEqual(burn.sevenDayUsed, 61.2);
  assert.strictEqual(burn.samples, 2);
  writeJson(history, [{ t: Date.now() - 300000, five_hour_used: 90, seven_day_used: 60 }]);
  assert.strictEqual(sense("burn", FULL), null, "usage fell (a reset): absent");
  const soon = JSON.parse(JSON.stringify(FULL));
  soon.rate_limits.five_hour.resets_at = Math.floor(Date.now() / 1000) + 4 * 3600;
  writeJson(history, [{ t: Date.now() - 300000, five_hour_used: 20, seven_day_used: 60 }]);
  assert.strictEqual(sense("burn", soon).dryBeforeReset, true);
  assert.strictEqual(JSON.parse(fs.readFileSync(history, "utf8")).length, 2, "history grows each tick");
  assert.strictEqual(sense("burn", MINIMAL), null, "no rate limits: absent, and nothing to sample");
}));
check("cache readings from the transcript tail", () => withHome(home => {
  const transcript = path.join(home, "t.jsonl");
  const entry = ageMs => JSON.stringify({ timestamp: new Date(Date.now() - ageMs).toISOString(),
    message: { usage: { input_tokens: 5, cache_creation: { ephemeral_5m_input_tokens: 100 } } } }) + "\n";
  fs.writeFileSync(transcript, entry(60000));
  const warm = sense("cache", { transcript_path: transcript });
  assert.strictEqual(warm.state, "warm");
  assert.strictEqual(warm.ttl, "5m");
  assert.match(warm.left, /^[34]:\d\d$/);
  assert.ok(warm.leftMs > 230000 && warm.leftMs <= 240000);
  assert.strictEqual(warm.expiredAt, null);
  fs.writeFileSync(transcript, entry(600000));
  const cold = sense("cache", { transcript_path: transcript });
  assert.deepStrictEqual([cold.state, cold.left, cold.leftMs], ["cold", null, null]);
  assert.match(cold.expiredAt, /^\d{1,2}:\d{2}$/);
  fs.writeFileSync(transcript, entry(2 * 86400000));
  assert.strictEqual(sense("cache", { transcript_path: transcript }), null, "a day cold: dead session");
  assert.strictEqual(sense("cache", FULL), null, "no transcript file");
  assert.strictEqual(sense("cache", MINIMAL), null);
}));
check("stale readings: render stamp, frozen payload", () => withHome((home, state) => {
  const fresh = sense("stale", FULL);
  assert.match(fresh.stamp, /^\d\d:\d\d:\d\d$/);
  assert.strictEqual(fresh.hm, fresh.stamp.slice(0, 5), "hm is the stamp without its seconds");
  assert.deepStrictEqual([fresh.frozen, fresh.frozenFor], [false, null]);
  writeJson(path.join(state, "meta-" + FULL.session_id + ".json"), { h: djb2(""), first: Date.now() - 200000 });
  const frozen = sense("stale", FULL);
  assert.strictEqual(frozen.frozen, true);
  assert.strictEqual(frozen.frozenFor, "3m20s");
  assert.strictEqual(sense("stale", MINIMAL).frozen, false, "no session id: never frozen, never absent");
}));
check("pet readings and the kill switch", () => {
  assert.deepStrictEqual(sense("pet", FULL), { score: 336.31, level: 5, mood: "busy", fedK: 96, alive: "1h30m", lines: 150 });
  assert.strictEqual(sense("pet", MINIMAL), null);
  const worried = JSON.parse(JSON.stringify(FULL));
  worried.context_window.used_percentage = 65;
  assert.strictEqual(sense("pet", worried).mood, "worried");
  worried.rate_limits.five_hour.used_percentage = 90;
  assert.strictEqual(sense("pet", worried).mood, "frazzled");
  process.env.CLAUDE_TUI_DASHBOARD_NO_PET = "1";
  try { assert.strictEqual(sense("pet", FULL), null); } finally { delete process.env.CLAUDE_TUI_DASHBOARD_NO_PET; }
});
check("account readings from ~/.claude.json, cached six hours", () => withHome((home, state) => {
  assert.strictEqual(sense("account", FULL), null, "unknown");
  fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "a@b.c", organizationName: "Acme" } }));
  assert.strictEqual(sense("account", FULL), null, "the cached null holds for six hours");
  fs.rmSync(path.join(state, "account.json"));
  assert.deepStrictEqual(sense("account", FULL), { email: "a@b.c", org: "Acme" });
}));

/* fixture widgets at their thresholds. faceFrom renders one fixture widget
   from readings directly (the stateful sensors need files otherwise). */
const faceFrom = (id, readings) => E.renderWidget(fixtureWidget(id), FIXTURE_MANIFEST, readings, 0);
const burnReadings = (rate, dry) => ({ burn: { rate, rateText: rate >= 10 ? String(Math.round(rate)) : rate.toFixed(1),
  emptyAt: "23:59", dryBeforeReset: dry, resetAt: "22:00", sevenDayUsed: 50, samples: 3 } });
check("burn: green under 15 %/h, yellow from 15, red when dry; widest face fits", () => {
  assert.ok(faceFrom("burn", burnReadings(14.9, false)).includes(SGR.green + "15%/h"), "prints 15 (whole from 10) but is still under 15");
  assert.ok(faceFrom("burn", burnReadings(15, false)).includes(SGR.yellow + "15%/h"));
  const dry = faceFrom("burn", burnReadings(3, true));
  assert.ok(dry.includes("🪫") && dry.includes(SGR.red + "3.0%/h") && dry.includes("RUNS-DRY-BEFORE-RESET+22:00"));
  for (const rateText of ["10.0", "9999"]) {
    const readings = burnReadings(50, false); readings.burn.rateText = rateText;
    assert.ok(!E.stripAnsi(faceFrom("burn", readings)).includes("…"), rateText + "%/h fits");
  }
});
check("cache: yellow under a minute, green above, dim ice when cold", () => {
  const warm = leftMs => ({ cache: { state: "warm", left: "0:59", leftMs, ttl: "5m", expiredAt: null } });
  assert.ok(faceFrom("cache", warm(59999)).includes(SGR.yellow + "0:59"));
  assert.ok(faceFrom("cache", warm(60000)).includes(SGR.green + "0:59"));
  const cold = faceFrom("cache", { cache: { state: "cold", left: null, leftMs: null, ttl: "1h", expiredAt: "15:20" } });
  assert.ok(cold.includes("\x1b[2m🧊") && cold.includes("cache+cold+TTL+1h+expired+15:20+next-msg-rewrites-cache"));
});
check("stale: dim stamp, yellow stamp* when frozen", () => {
  assert.ok(faceFrom("stale", { stale: { stamp: "12:05:09", frozen: false, frozenFor: null } }).includes("\x1b[2m12:05:09"));
  const frozen = faceFrom("stale", { stale: { stamp: "12:05:09", frozen: true, frozenFor: "3m20s" } });
  assert.ok(frozen.includes(SGR.yellow + "12:05:09*") && frozen.includes("payload-frozen+3m20s+(long-turn?)"));
});
check("burn heat reads the unrounded rate", () => withHome((home, state) => {
  writeJson(path.join(state, FULL.session_id + ".json"), [{ t: Date.now() - 3600000, five_hour_used: 23.4 - 14.96, seven_day_used: 60 }]);
  assert.ok(sense("burn", FULL).rate < 15);
}));

/* Task 7: session, churn, modes */
check("session readings: name else id prefix, a stable readable hue", () => {
  const full = sense("session", FULL);
  assert.deepStrictEqual([full.id, full.name], [FULL.session_id, "dashboard-possibility"]);
  assert.ok(Number.isInteger(full.hue) && full.hue >= 16 && full.hue <= 231);
  assert.strictEqual(sense("session", FULL).hue, full.hue, "same id, same hue");
  assert.strictEqual(sense("session", MINIMAL).name, "min00000");
  assert.strictEqual(sense("session", {}), null);
});
check("churn readings: signed net; absent at zero", () => {
  assert.deepStrictEqual(sense("churn", FULL), { added: 120, removed: 30, net: "+90" });
  assert.strictEqual(sense("churn", { cost: { total_lines_added: 1, total_lines_removed: 6 } }).net, "-5");
  assert.strictEqual(sense("churn", MINIMAL), null);
});
check("modes readings: never absent; off chips read null/false", () => {
  assert.deepStrictEqual(sense("modes", FULL), { vim: "NORMAL", thinking: true, fast: true, agentName: "reviewer", agentShort: "reviewer",
    style: "explanatory", addedDirs: [], addedCount: null, addedList: null });
  assert.deepStrictEqual(sense("modes", MINIMAL), { vim: null, thinking: false, fast: false, agentName: null, agentShort: null,
    style: null, addedDirs: [], addedCount: null, addedList: null });
  const busy = sense("modes", { agent: { name: "a-very-long-agent-name" }, output_style: { name: "default" }, workspace: { added_dirs: ["C:\\one", "C:\\two"] } });   /* plain text to this sensor on every platform */
  assert.deepStrictEqual([busy.agentShort, busy.style, busy.addedCount, busy.addedList], ["a-very-long-", null, 2, "C:\\one C:\\two"]);
});
check("session, churn and mode-chip widgets", () => {
  const session = faceOf("session", FULL);
  assert.ok(session.includes("\x1b[38;5;" + sense("session", FULL).hue + "mdashboard-possibility"));
  assert.strictEqual(session.includes("/do/" + encodeURIComponent("claudectl://copy/" + FULL.session_id)), HANDLER);
  assert.ok(faceOf("churn", FULL).includes(SGR.green + "+120\x1b[39m  " + SGR.red + "-30"));
  assert.ok(faceOf("churn", FULL).includes("claudectl://tip/lines+added+120+removed+30+net=+90"));
  const vim = mode => faceOf("vim", { vim: { mode } });
  assert.ok(vim("insert").includes(SGR.green + "INSERT") && vim("visual").includes("\x1b[35mVISUAL") && vim("normal").includes("\x1b[2mNORMAL"));
  for (const [id, face] of [["thinking", "💭"], ["fast", "⚡"], ["agent", "🤖 reviewer"], ["style", "🎨 explanatory"]])
    assert.ok(faceOf(id, FULL).includes(face), id);
  for (const id of ["vim", "thinking", "fast", "agent", "style", "dirs"])
    assert.strictEqual(E.stripAnsi(faceOf(id, MINIMAL)), " ".repeat(E.widgetWidth(fixtureWidget(id))), id + " off: blank, no link");
  for (const id of ["vim", "thinking", "fast", "agent", "style", "dirs"])
    assert.ok(!faceOf(id, MINIMAL).includes("\x1b]8"), id + " off: no link envelope");
  const dirs = faceOf("dirs", { workspace: { added_dirs: ["C:\\one", "C:\\two"] } });
  assert.ok(dirs.includes("📂+2") && dirs.includes("claudectl://tip/added-dirs+C:\\one+C:\\two"));
});

check("session hue is pinned: the fixture id, and one reflected off near-black", () => {
  assert.strictEqual(sense("session", FULL).hue, 143);
  assert.strictEqual(sense("session", { session_id: "a" }).hue, 78);     /* h=97: r1 g4 b2, sum 7 -> 16+36+24+2 */
  assert.strictEqual(sense("session", { session_id: "abc" }).hue, 213);  /* h=96354: r0 g3 b0, sum 3 < 4 -> reflected r5 g2 b5 -> 16+180+12+5 */
});
check("churn: only adds or only removes still show; net at zero is +0", () => {
  assert.deepStrictEqual(sense("churn", { cost: { total_lines_added: 4 } }), { added: 4, removed: 0, net: "+4" });
  assert.deepStrictEqual(sense("churn", { cost: { total_lines_removed: 4 } }), { added: 0, removed: 4, net: "-4" });
  assert.strictEqual(sense("churn", { cost: { total_lines_added: 3, total_lines_removed: 3 } }).net, "+0");
  assert.strictEqual(E.resolveWidget(fixtureWidget("churn"), FIXTURE_MANIFEST, {}, 0).state, "placeholder", "no churn: absent");
  assert.ok(!E.stripAnsi(faceOf("churn", { cost: { total_lines_added: 12345, total_lines_removed: 67890 } })).includes("…"));
});
check("chip tooltips and faces read the right readings", () => {
  const long = { agent: { name: "a-very-long-agent-name" }, vim: { mode: "insert" }, thinking: { enabled: true }, fast_mode: true, output_style: { name: "learning" } };
  const agent = faceOf("agent", long);
  assert.ok(E.stripAnsi(agent).startsWith("🤖 a-very-long-") && agent.includes("claudectl://tip/agent+a-very-long-agent-name"));
  assert.ok(faceOf("vim", long).includes("claudectl://tip/vim+INSERT"));
  assert.ok(faceOf("thinking", long).includes("claudectl://tip/thinking+enabled"));
  assert.ok(faceOf("fast", { fast_mode: true }).includes("⚡") && !faceOf("fast", { thinking: { enabled: true } }).includes("⚡"));
  assert.ok(faceOf("fast", { fast_mode: true }).includes("claudectl://tip/fast-mode+on"));
  assert.ok(faceOf("style", long).includes("claudectl://tip/output-style+learning"));
  assert.ok(faceOf("session", FULL).includes("claudectl://tip/session+" + FULL.session_id + (HANDLER ? "+click+copies+id/do/" : "\x1b\\")));
});
check("a tooltip word made only of non-ASCII drops whole (no trailing +)", () => {
  assert.strictEqual(E.resolveTooltip(["agent", "{s.name}"], { s: { name: "审查" } }), "agent");     /* the word fills, then sanitizes to nothing */
  assert.strictEqual(E.resolveTooltip(["agent", "{s.name}", "x"], { s: { name: "审查" } }), "agent+x");
  assert.strictEqual(E.resolveTooltip(["agent", "{s.name}"], { s: { name: "ab审" } }), "agent+ab", "a word with some ASCII keeps its ASCII");
});
/* the handler splits the tip part on its last "/do/" and runs what follows as an action, so tooltip text (a
   literal word or a reading) must never leave "/do/" in the tip: only the "/" that begins it is encoded (%2F) */
const DO = /\/do\//gi;
const doCount = uri => (uri.match(DO) || []).length;
check("tooltip text can not make a hover-only link an action: the '/' that begins /do/ is encoded", () => {
  const attack = "x/do/claudectl://copy/y";
  const tipOnly = render({ atoms: [atom("label", "hi", 4)], tooltip: ["agent", "{s.name}"] }, { s: { name: attack } });
  assert.strictEqual(tipOnly, link("claudectl://tip/agent+x%2Fdo/claudectl://copy/y", "hi") + "  ");
  assert.strictEqual(doCount(tipOnly), 0);
  assert.strictEqual(E.composeUri(E.resolveTooltip(["agent", "{s.name}"], { s: { name: attack } }), ""), "claudectl://tip/agent+x%2Fdo/claudectl://copy/y");
  const withAction = render({ atoms: [atom("label", "hi", 4)], tooltip: ["agent", "{s.name}"], action: "https://real" }, { s: { name: attack } });
  assert.strictEqual(withAction, link(HANDLER ? "claudectl://tip/agent+x%2Fdo/claudectl://copy/y/do/" + encodeURIComponent("https://real") : "https://real", "hi") + "  ");
  assert.strictEqual(doCount(withAction), HANDLER ? 1 : 0, "the real action stays the only /do/");
});
check("tooltip /do/ guard: any case, literal words, adjacent and joined words, a trailing /do, the clip", () => {
  const tip = (words, readings) => E.resolveTooltip(words, readings || {});
  assert.strictEqual(tip(["a/DO/b", "c/Do/d"]), "a%2FDO/b+c%2FDo/d");
  assert.strictEqual(tip(["/do/do/x"]), "%2Fdo%2Fdo/x", "every beginning is encoded, overlapping ones too");
  assert.strictEqual(tip(["x/do", "/y"]), "x/do+/y", "a word ending /do: the join + keeps it from the next word's /");
  assert.strictEqual(tip(["x", "a/do"]), "x+a%2Fdo", "a /do at the very end would meet the appended /do/");
  assert.strictEqual(tip(["x/", "do/y"]), "x/+do/y", "a split across two words is not the sequence");
  assert.strictEqual(tip(["x/ do/y"]), "x/+do/y");
  assert.strictEqual(tip(["x/{s.a}"], { s: { a: "do/y" } }), "x%2Fdo/y", "text made by a reading filling a word");
  const trailing = E.composeUri(tip(["see", "x/do"]), "claudectl://copy/z");
  assert.strictEqual(doCount(trailing), 1, trailing);
  /* legitimate slashes are untouched */
  assert.strictEqual(tip(["C:/a/b", "5/5", "o/n", "dir/done/x", "/d/o/"]), "C:/a/b+5/5+o/n+dir/done/x+/d/o/");
  /* a clip through an escape drops the stub instead of leaving a broken %2 */
  const clipped = tip(["x".repeat(998) + "/do/y"]);
  assert.strictEqual(clipped, "x".repeat(998));
  assert.strictEqual(tip(["x".repeat(999) + "%"]), "x".repeat(999));
});
check("without statusline-contract.js, even unparseable stdin prints the named fix", () => {
  const lonely = fs.mkdtempSync(path.join(os.tmpdir(), "statusline-alone-"));
  try {
    fs.copyFileSync(STATUSLINE, path.join(lonely, "statusline.js"));
    for (const input of ["", "{", "[1,2", "\x00\x01"]) {
      const run = spawnSync(process.execPath, [path.join(lonely, "statusline.js")], {
        input, encoding: "utf8", env: { ...process.env, HOME: lonely, USERPROFILE: lonely, CLAUDE_TUI_DASHBOARD_NO_SPAWN: "1" } });
      assert.strictEqual(run.status, 0);
      assert.ok(run.stdout.includes("statusline-contract.js"), JSON.stringify(input) + " printed " + JSON.stringify(run.stdout));
    }
  } finally {
    fs.rmSync(lonely, { recursive: true, force: true });
  }
});

/* Task 8: workspace, git, pr, ci, transcript; and the legacy bridge is gone */
check("workspace readings: worktree, branch, chip, base", () => {
  const wt = FULL.worktree;
  assert.deepStrictEqual(sense("workspace", FULL), {
    branch: wt.branch, branchShort: "f/dashboard-possibility-space", path: wt.path, pathUrl: pathLink(wt.path),
    vscodeUrl: pathLink(wt.path, "vsexplorer"), newSessionUrl: pathLink(wt.path, "spawn"),
    basename: "dashboard-possibility-space", folder: null, wtName: wt.name, wtChip: true,
    repoOwner: null, repoName: null, repoUrl: null, baseBranch: "develop", baseTarget: pathLink(wt.original_cwd) });
  const plain = sense("workspace", { workspace: { current_dir: localPath("C:\\code\\my repo"), repo: { owner: "o", name: "n" } } });
  assert.deepStrictEqual([plain.branch, plain.folder, plain.basename, plain.wtChip], [null, "my repo", "my repo", false]);
  assert.strictEqual(plain.pathUrl, { windows: "claudectl://open/C:/code/my%20repo", unix: "claudectl://open/code/my%20repo", other: "file:///code/my%20repo" }[LINK]);
  assert.deepStrictEqual([plain.repoUrl, plain.repoOwner, plain.repoName], ["https://github.com/o/n", "o", "n"]);
  const based = sense("workspace", { workspace: { current_dir: localPath("C:\\x"), repo: { owner: "o", name: "n" } }, worktree: { path: localPath("C:\\x"), branch: "feature/a b" } });
  assert.strictEqual(based.baseTarget, "https://github.com/o/n/tree/feature/a%20b");
  assert.strictEqual(sense("workspace", MINIMAL).path, null, "never absent, readings empty");
});
check("git readings from a scratch repo (zeros are null; clean; op)", () => withHome(home => {
  const repo = path.join(home, "repo");
  fs.mkdirSync(repo);
  const git = (...args) => spawnSync("git", args, { cwd: repo, encoding: "utf8" });
  if (git("init", "-q").status !== 0) return;                              /* no git on PATH: nothing to test */
  const payload = { workspace: { current_dir: repo } };
  assert.deepStrictEqual(sense("git", payload), { ahead: null, behind: null, staged: null, modified: null, untracked: null,
    conflicts: null, stash: null, op: null, clean: true });
  fs.writeFileSync(path.join(repo, "a.txt"), "a\n"); git("add", "a.txt");
  fs.writeFileSync(path.join(repo, "b.txt"), "b\n");
  fs.rmSync(path.join(home, ".claude", "dashboard-state"), { recursive: true, force: true });   /* drop the 15 s cache */
  const dirty = sense("git", payload);
  assert.deepStrictEqual([dirty.staged, dirty.untracked, dirty.clean], [1, 1, false]);
  fs.writeFileSync(path.join(repo, ".git", "MERGE_HEAD"), "0".repeat(40) + "\n");
  assert.strictEqual(sense("git", payload).op, "MERGE");
  assert.strictEqual(sense("git", { workspace: { current_dir: home } }), null, "not a repo");
  assert.strictEqual(sense("git", MINIMAL), null);
}));
check("pr and ci readings; merged or closed counts as absent", () => withHome((home, state) => {
  assert.deepStrictEqual(sense("pr", FULL), { number: 12, url: FULL.pr.url, reviewState: "approved", checksUrl: FULL.pr.url + "/checks" });
  assert.strictEqual(sense("ci", FULL), null, "no cache yet");
  const cache = path.join(state, "ci-12-" + djb2(FULL.workspace.current_dir) + ".json");
  writeJson(cache, { at: Date.now(), state: "OPEN", checks: { pass: 2, fail: 1, pending: 0, total: 3 } });
  assert.deepStrictEqual(sense("ci", FULL), { pass: 2, fail: 1, pending: null, total: 3, tally: "2/3", checksUrl: FULL.pr.url + "/checks" });
  for (const done of ["MERGED", "CLOSED"]) {
    writeJson(cache, { at: Date.now(), state: done, checks: { pass: 3, fail: 0, pending: 0, total: 3 } });
    assert.strictEqual(sense("pr", FULL), null, done);
    assert.strictEqual(sense("ci", FULL), null, done);
  }
  assert.strictEqual(sense("pr", MINIMAL), null);
  assert.strictEqual(sense("pr", { pr: { number: 3 } }), null, "no url");
}));
check("transcript readings", () => {
  const tp = FULL.transcript_path, logsDir = (LINK === "windows" ? path.win32 : path.posix).dirname(tp);
  assert.deepStrictEqual(sense("transcript", FULL), { path: tp, pathUrl: pathLink(tp), logsDir, logsUrl: pathLink(logsDir) });
  assert.strictEqual(sense("transcript", { transcript_path: "bare.jsonl" }).logsUrl, null, "no folder to open");
  assert.strictEqual(sense("transcript", MINIMAL), null);
});
check("navigation widgets", () => withHome((home, state) => {
  const where = faceOf("where", FULL);
  assert.ok(where.includes("⑂ f/dashboard-possibility-space") && where.includes("\x1b]8;;" + pathLink(FULL.worktree.path) + "\x1b\\"));
  assert.ok(E.stripAnsi(faceOf("folder", { workspace: { current_dir: localPath("C:\\code\\proj") } })).startsWith("📂 proj"));
  assert.ok(E.stripAnsi(faceOf("where", { workspace: { current_dir: localPath("C:\\code\\proj") } })).trim() === "", "no branch: the branch widget is blank");
  assert.ok(faceOf("pr", FULL).includes("\x1b[4;32m🔗 PR #12"), "approved: green link");
  writeJson(path.join(state, "ci-12-" + djb2(FULL.workspace.current_dir) + ".json"), { at: Date.now(), checks: { pass: 2, fail: 1, pending: 0, total: 3 } });
  const ci = faceOf("ci", FULL);
  assert.ok(ci.includes(SGR.red + "2/3") && ci.includes("\x1b]8;;" + FULL.pr.url + "/checks\x1b\\"), "red rollup, opens the checks page");
  const repo = { workspace: { current_dir: localPath("C:\\x"), repo: { owner: "o", name: "n" } } };
  assert.ok(faceOf("repo", repo).includes("🌐 n") && faceOf("issues", repo).includes("https://github.com/o/n/issues"));
  assert.strictEqual(E.stripAnsi(faceOf("issues", MINIMAL)).trim(), "", "no repo: no issues link");
  assert.strictEqual(E.stripAnsi(faceOf("logs", FULL)).trim(), "[📒]");
  assert.strictEqual(E.stripAnsi(faceOf("transcript", FULL)).trim(), "[📜]");
  assert.strictEqual(E.stripAnsi(faceOf("base", FULL)).trim(), "[🌳]");
}));
check("workspace edge cases: chip only when names differ, host, branch needs a path", () => {
  const same = sense("workspace", { worktree: { path: localPath("C:\\w"), branch: "wt", name: "wt" } });
  assert.strictEqual(same.wtChip, false, "worktree named like its branch: no chip");
  assert.strictEqual(sense("workspace", { workspace: { repo: { owner: "o", name: "n", host: "git.example.com" } } }).repoUrl, "https://git.example.com/o/n");
  assert.deepStrictEqual([sense("workspace", { workspace: { git_worktree: "b" } }).branch, sense("workspace", { workspace: { git_worktree: "b" } }).branchShort], [null, null]);
  assert.ok(faceOf("where", FULL).includes("\x1b[4;36m⑂"), "where is a link");
});
check("git: an op is never clean, and leads the face so it is never cut", () => withHome(home => {
  const repo = path.join(home, "repo");
  fs.mkdirSync(repo);
  if (spawnSync("git", ["init", "-q"], { cwd: repo }).status !== 0) return;
  fs.writeFileSync(path.join(repo, ".git", "MERGE_HEAD"), "0".repeat(40) + "\n");
  assert.strictEqual(sense("git", { workspace: { current_dir: repo } }).clean, false);
  const busy = { git: { ahead: 2, behind: 1, staged: 3, modified: 12, untracked: 9, conflicts: 1, stash: 1, op: "CHERRY-PICK", clean: false } };
  assert.ok(E.stripAnsi(faceFrom("git", busy)).startsWith("CHERRY-PICK"));
  /* both directions, on the same readings: the op is the face's first 11 cells when set, blank when not */
  const calm = faceFrom("git", { git: Object.assign({}, busy.git, { op: null }) });
  assert.strictEqual(E.stripAnsi(calm).slice(0, 11), " ".repeat(11), "no op: its cells stay blank");
  assert.ok(!E.stripAnsi(calm).includes("CHERRY") && !calm.includes("CHERRY"), "no op: nothing of the old one");
  const rebase = faceFrom("git", { git: { clean: true, op: "REBASE" } });
  assert.ok(E.stripAnsi(rebase).startsWith("REBASE     "), "op on otherwise empty readings");
  assert.ok(rebase.includes("claudectl://tip/git+REBASE"), "and in the tooltip");
}));
check("pr colors per review state; ci color order; total 0 absent", () => withHome((home, state) => {
  const pr = review => faceOf("pr", Object.assign({}, FULL, { pr: Object.assign({}, FULL.pr, { review_state: review }) }));
  assert.ok(pr("changes_requested").includes("\x1b[4;31m"));
  assert.ok(pr("draft").includes("\x1b[2;4m"));
  assert.ok(pr("pending").includes("\x1b[4;33m"));
  assert.ok(pr("other").includes("\x1b[4;36m"), "unknown state: the plain link look");
  assert.ok(!E.stripAnsi(faceOf("pr", Object.assign({}, FULL, { pr: { number: 100360, url: "https://x/pull/100360" } }))).includes("…"));
  const ci = checks => faceFrom("ci", { ci: Object.assign({ checksUrl: "https://x/checks" }, checks) });
  assert.ok(ci({ pass: 1, fail: 1, pending: 1, total: 3 }).includes(SGR.red + "1/3"), "a failure beats pending");
  assert.ok(ci({ pass: 1, fail: null, pending: 2, total: 3 }).includes(SGR.yellow + "1/3"));
  assert.ok(ci({ pass: 3, fail: null, pending: null, total: 3 }).includes(SGR.green + "3/3"));
  writeJson(path.join(state, "ci-12-" + djb2(FULL.workspace.current_dir) + ".json"), { at: Date.now(), checks: { pass: 0, fail: 0, pending: 0, total: 0 } });
  assert.strictEqual(sense("ci", FULL), null, "no checks at all");
}));
check("a broken manifest still prints the default bar, exit 0 (D11)", () => withHome(() => {
  const broken = path.join(FIXTURES, "..", "..", "statusline", "no-such-user-file.json");
  const run = spawnSync(process.execPath, [STATUSLINE], { input: JSON.stringify(FULL), encoding: "utf8",
    env: { ...process.env, CLAUDE_TUI_DASHBOARD_NO_SPAWN: "1", DASHBOARD_JSON: broken, DASHBOARD_DEFAULT_JSON: "" } });
  assert.strictEqual(run.status, 0, run.stderr);
  assert.ok(E.stripAnsi(run.stdout).trim().length > 0 && E.stripAnsi(run.stdout).includes("42%"), JSON.stringify(run.stdout));
}));
check("render wires the ⚠ mark: an old-shape user file, run as a program", () => withHome(home => {
  const old = path.join(home, "old.json");
  fs.writeFileSync(old, JSON.stringify({ version: 1 }));
  const run = spawnSync(process.execPath, [STATUSLINE], { input: JSON.stringify(FULL), encoding: "utf8",
    env: { ...process.env, CLAUDE_TUI_DASHBOARD_NO_SPAWN: "1", DASHBOARD_JSON: old, DASHBOARD_DEFAULT_JSON: "" } });
  assert.strictEqual(run.status, 0, run.stderr);
  assert.ok(E.stripAnsi(run.stdout).startsWith("⚠"), JSON.stringify(run.stdout.slice(0, 200)));
}));
check("the legacy bridge is gone: the bar is the manifest", () => {
  const source = fs.readFileSync(STATUSLINE, "utf8");
  for (const name of ["gitIntelText", "ciSegment", "PR_STYLE", "line2Parts", "function tip("]) assert.ok(!source.includes(name), name);
  withHome(home => {
    const oneRowFile = path.join(home, "one-row.json");
    fs.writeFileSync(oneRowFile, JSON.stringify(oneRow([labelWidget("a", "a")])));
    const run = spawnSync(process.execPath, [STATUSLINE], { input: JSON.stringify(FULL), encoding: "utf8",
      env: { ...process.env, CLAUDE_TUI_DASHBOARD_NO_SPAWN: "1", DASHBOARD_JSON: oneRowFile } });
    assert.strictEqual(run.stdout.trim().split("\n").length, 1, "a one-row manifest prints one line");
  });
});

/* Task 9: the shipped default prints exactly its declared row widths on a
   real payload, and is deployed and removed with the engine */
check("shipped default on full.json: each line is exactly its row's declared width", () => withHome(() => {
  const lines = E.renderBar(DEFAULT_MANIFEST, FULL, JSON.stringify(FULL), Date.now()).split("\n");
  const widths = E.layoutBar(DEFAULT_MANIFEST, () => ({}), 0).filter(row => row.items.length > 0).map(row => row.used);
  assert.deepStrictEqual(lines.map(E.cellWidth), widths);
}));
check("the fixture manifest is valid and prints every row on full.json", () => withHome(() => {
  assert.deepStrictEqual(E.validateManifest(FIXTURE_MANIFEST), { ok: true });
  const lines = E.renderBar(FIXTURE_MANIFEST, FULL, JSON.stringify(FULL), Date.now()).split("\n");
  assert.deepStrictEqual(lines.map(E.cellWidth), E.layoutBar(FIXTURE_MANIFEST, () => ({}), 0).map(row => row.used));
}));
check("sensors.sample.json keys match git and ci", () => withHome((home, state) => {
  writeJson(path.join(state, "ci-12-" + djb2(FULL.workspace.current_dir) + ".json"), { at: Date.now(), checks: { pass: 1, fail: 0, pending: 0, total: 1 } });
  assert.deepStrictEqual(Object.keys(SAMPLE.ci).sort(), Object.keys(sense("ci", FULL)).sort());
  const repo = path.join(home, "repo");
  fs.mkdirSync(repo);
  if (spawnSync("git", ["init", "-q"], { cwd: repo }).status !== 0) return;
  assert.deepStrictEqual(Object.keys(SAMPLE.git).sort(), Object.keys(sense("git", { workspace: { current_dir: repo } })).sort());
}));
check("every sensor id has a sample, and every sample a sensor", () => {
  const sampleIds = Object.keys(SAMPLE).filter(id => id !== "$comment").sort();
  assert.deepStrictEqual(sampleIds, Object.keys(E.SENSORS).sort());
});
check("activate deploys dashboard.default.json; unregister and deactivate remove it", () => {
  const read = rel => fs.readFileSync(path.join(__dirname, "..", rel), "utf8");
  assert.ok(read("skills/activate-dashboard/SKILL.md").includes("statusline/dashboard.default.json` → `~/.claude/dashboard.default.json"));
  assert.ok(read("statusline/claudectl-unregister.ps1").includes("dashboard.default.json"));
  assert.ok(read("skills/deactivate-dashboard/SKILL.md").includes("~/.claude/dashboard.default.json"));
  assert.ok(!/\bv1\b|row 3/.test(read("skills/diagnose/SKILL.md")), "diagnose no longer mentions v1 or row 3");
});

/* grill Q7: activate and deactivate tell the dashboard's own statusline by
   this marker line (or, for older copies, claudectl:// text), so a second
   activation never backs the dashboard up as the user's previous statusline */
check("statusline.js carries the deployed-statusline marker the installers look for", () => {
  const read = file => fs.readFileSync(path.join(__dirname, "..", file), "utf8");
  assert.ok(/^\/\/ claude-tui-dashboard:deployed-statusline$/m.test(read("statusline/statusline.js").replace(/\r/g, "")));
  for (const file of ["statusline/claudectl-register.ps1", "statusline/claudectl-unregister.ps1",
                      "skills/activate-dashboard/SKILL.md", "skills/deactivate-dashboard/SKILL.md"])
    assert.ok(read(file).includes("claude-tui-dashboard:deployed-statusline"), file);
});
/* activate's JSON-argument mode: run the skill's own bash block, as an agent
   following it would, on the shipped default (it contains apostrophes), a
   bad manifest, bad JSON, and an object that tries to inject a command */
check("activate config-mode command: safe quoting, engine reasons", () => {
  if (spawnSync("bash", ["-c", "true"]).status !== 0) return;              /* no bash here: nothing to test */
  const skill = fs.readFileSync(path.join(__dirname, "..", "skills", "activate-dashboard", "SKILL.md"), "utf8").replace(/\r\n/g, "\n");
  const block = (skill.match(/```bash\n([\s\S]*?validateManifest[\s\S]*?)```/) || [])[1];
  assert.ok(block && block.includes("<the object>"), "the command block with its <the object> placeholder");
  const root = path.join(__dirname, "..").replace(/\\/g, "/");
  const cwd = fs.mkdtempSync(path.join(os.tmpdir(), "config-mode-"));
  /* as a script file: Windows mangles non-ASCII (the emoji) in a bash -c argument */
  const runWith = object => {
    fs.writeFileSync(path.join(cwd, "step.sh"), block.replace(/\$\{CLAUDE_PLUGIN_ROOT\}/g, root).replace("<the object>", () => object));
    return spawnSync("bash", ["step.sh"], { encoding: "utf8", cwd });
  };
  /* LF, as an agent pastes it (a CRLF checkout would hide the heredoc's end marker from bash) */
  const shipped = fs.readFileSync(path.join(__dirname, "..", "statusline", "dashboard.default.json"), "utf8").replace(/\r\n/g, "\n");
  assert.deepStrictEqual(JSON.parse(runWith(shipped).stdout), { ok: true });
  assert.deepStrictEqual(JSON.parse(runWith('{"version":1,"row":[]}').stdout), { ok: false, reason: "version must be 2" });
  assert.strictEqual(JSON.parse(runWith("{nope").stdout).ok, false, "bad JSON is a reason, not a stack trace");
  const injected = runWith(`{"version":2,"rows":[],"widgets":[],"note":"a'; echo INJECTED > injected.txt; echo '"}`);
  assert.deepStrictEqual(JSON.parse(injected.stdout), { ok: true });
  assert.ok(!fs.existsSync(path.join(cwd, "injected.txt")), "the object is data, never shell");
  fs.rmSync(cwd, { recursive: true, force: true });
});

/* the webapp previews with sensors.sample.json, so its keys must be the
   engine's real reading keys (plan Task 9, checked per sensor as it lands) */
[["identity", FULL], ["context", FULL], ["windows", FULL, { key: "five_hour" }], ["tokens", FULL], ["cost", FULL], ["pet", FULL],
 ["session", FULL], ["churn", FULL], ["modes", FULL], ["workspace", FULL], ["pr", FULL], ["transcript", FULL]]
  .forEach(([id, payload, args]) =>
    check("sensors.sample.json keys match the " + id + " sensor", () =>
      assert.deepStrictEqual(Object.keys(SAMPLE[id]).sort(), Object.keys(sense(id, payload, args)).sort())));
/* the stateful ones need a seeded home to be present at all */
check("sensors.sample.json keys match burn, cache, stale, account", () => withHome((home, state) => {
  writeJson(path.join(state, FULL.session_id + ".json"), [{ t: Date.now() - 300000, five_hour_used: 20, seven_day_used: 60 }]);
  const transcript = path.join(home, "t.jsonl");
  fs.writeFileSync(transcript, JSON.stringify({ timestamp: new Date().toISOString(), message: { usage: { input_tokens: 1 } } }) + "\n");
  fs.writeFileSync(path.join(home, ".claude.json"), JSON.stringify({ oauthAccount: { emailAddress: "a@b.c" } }));
  const live = { burn: sense("burn", FULL), cache: sense("cache", { transcript_path: transcript }), stale: sense("stale", FULL), account: sense("account", FULL) };
  for (const id of Object.keys(live)) assert.deepStrictEqual(Object.keys(SAMPLE[id]).sort(), Object.keys(live[id]).sort(), id);
}));

/* ---------- catalog (atoms plan Task 1; lean D14, D15, D18) ---------- */
check("formatValue adds the catalog ornament", () => {
  assert.strictEqual(E.formatValue("context.percent", SAMPLE), "42%");
  assert.strictEqual(E.formatValue("cost.usd", SAMPLE), "$3.42");          // already text: no ornament
});
check("formatValue is empty, ornament too, for an empty reading", () => {
  assert.strictEqual(E.formatValue("git.behind", SAMPLE), "");             // null in the sample
  assert.strictEqual(E.formatValue("nope.nothing", SAMPLE), "");
});
check("no ornamented reading already carries its mark", () => {
  for (const [ref, mark] of Object.entries(E.CATALOG.ornaments)) {
    const text = String(E.readingOf(ref, SAMPLE));
    assert.ok(text !== "undefined", ref + " is not in the sample");
    if (mark.before) assert.ok(!text.startsWith(mark.before), ref);        // "$3.42" + "$" would print "$$3.42"
    if (mark.after) assert.ok(!text.endsWith(mark.after), ref);
  }
});
check("every glyph set reads a reading the sample has", () => {
  for (const [id, set] of Object.entries(E.CATALOG.glyphSets))
    for (const ref of [set.on, ...set.stops.map(stop => stop.on).filter(Boolean)])
      assert.ok(E.readingOf(ref, SAMPLE) !== undefined, id + " reads " + ref);   // the full ref: 24 sets were rewritten by hand
});
check("suggested width holds 100%", () => {
  assert.ok(E.suggestedWidth({ value: "context.percent" }, SAMPLE) >= 4);
});
check("suggested widths for label and glyph", () => {
  assert.strictEqual(E.suggestedWidth({ label: "Σ " }, SAMPLE), 2);
  assert.strictEqual(E.suggestedWidth({ glyph: "medal" }, SAMPLE), 2);
  assert.strictEqual(E.suggestedWidth({ glyph: "no-such-set" }, SAMPLE), 1, "an unknown set prints blank: one cell, not the length of its name");
});

check("glyphSetOf resolves ids and inline sets, else null", () => {
  assert.strictEqual(E.glyphSetOf("medal"), E.CATALOG.glyphSets.medal);
  const inline = { on: "cost.rate", stops: [{ glyph: "x" }] };
  assert.strictEqual(E.glyphSetOf(inline), inline);
  assert.strictEqual(E.glyphSetOf("nope"), null);
  assert.strictEqual(E.glyphSetOf(42), null);
  assert.strictEqual(E.glyphSetOf({}), null);
});
check("every catalog width and ornament names a reading the sample has", () => {
  for (const ref of [...Object.keys(E.CATALOG.widths), ...Object.keys(E.CATALOG.ornaments)])
    assert.ok(E.readingOf(ref, SAMPLE) !== undefined, ref + " is not in the sample");
});
check("suggested width of a percent reading holds 100%, and the unrounded ones 100.0%", () => {
  for (const ref of ["context.used", "context.remaining", "windows.used", "burn.sevenDayUsed", "context.usablePct", "tokens.cacheHit"])
    assert.ok(E.suggestedWidth({ value: ref }, SAMPLE) >= E.cellWidth("100.0%"), ref);
  for (const ref of ["context.percent", "windows.remaining", "cost.apiShare"])      /* whole numbers */
    assert.ok(E.suggestedWidth({ value: ref }, SAMPLE) >= E.cellWidth("100%"), ref);
});
/* every reading the sample holds, as a dotted id (objects descend; a list is one reading) */
const sampleReadingIds = (object, prefix) => Object.entries(object).flatMap(([key, value]) =>
  key === "$comment" ? [] : value && typeof value === "object" && !Array.isArray(value)
    ? sampleReadingIds(value, prefix + key + ".") : [prefix + key]);
check("every sample reading, printed as a value atom, fits its suggested width with no ellipsis", () => {
  const ids = sampleReadingIds(SAMPLE, "");
  assert.ok(ids.length > 100, "the sample is walked: " + ids.length);
  for (const ref of ids) {
    const text = E.formatValue(ref, SAMPLE);
    const width = E.suggestedWidth({ value: ref }, SAMPLE);
    assert.ok(E.cellWidth(text) <= width, ref + " prints " + JSON.stringify(text) + " in " + width);
    assert.strictEqual(E.fitText(text, width).trimEnd(), text, ref);
  }
});
check("a reading that is null in the sample still gets a usable suggested width", () => {
  for (const ref of sampleReadingIds(SAMPLE, "").filter(id => E.readingOf(id, SAMPLE) === null))
    assert.ok(E.suggestedWidth({ value: ref }, SAMPLE) > 1, ref + " proposes 1 cell");
  assert.ok(E.suggestedWidth({ value: "git.op" }, SAMPLE) >= E.cellWidth("CHERRY-PICK"));
});
/* the shipped default is the showcase: where a value atom reads a reading the catalog sizes, the two agree.
   Deliberate exceptions, each with its reason. */
const DEFAULT_WIDTH_EXCEPTIONS = {
  "windows.resetStamp": "the default's 5h widget shows only the H:MM stamp (5 cells); the catalog width holds the 7-day M/D H:MM stamp too"
};
check("the shipped default's value atoms have the catalog's suggested width (listed exceptions aside)", () => {
  let compared = 0;
  for (const item of DEFAULT_MANIFEST.rows.flatMap(row => row.items))
    for (const atom of item.atoms || []) {
      if (typeof atom.value !== "string" || !Object.prototype.hasOwnProperty.call(E.CATALOG.widths, atom.value)) continue;
      if (DEFAULT_WIDTH_EXCEPTIONS[atom.value]) { assert.ok(atom.width <= E.CATALOG.widths[atom.value], atom.value); continue; }
      assert.strictEqual(E.CATALOG.widths[atom.value], atom.width, item.id + " " + atom.value);
      compared++;
    }
  assert.ok(compared >= 15, "compared " + compared);
});

/* 13. the showcase default (plan Task 4; lean §3.1, D19)
       The shipped dashboard.default.json is a marquee example, not a limit:
       these checks pin the showcase's faces, so a change to the showcase
       changes them on purpose. Every expected string is spec §3.1, rendered
       from sensors.sample.json (trailing pad cells are trimmed). */
const SHOWCASE_ROWS = [
  "🏆● ▅ 42%  ⚠ │ 5h 77% 14:40 7d 77%  │ 🔋 4.2%/h → 18:40  │ Σ 96310     $3.42    $2.28/h   ⏱ 1h30m   🔥 4:12  │ dashboard-possibility  🐉 +120  -30",
  "NORMAL 💭 ⚡ 🤖 reviewer     🎨 explanatory │ ⑂ f/dashboard-possibility-space   ↑2  ●3  ✚1     │ 🔗 PR #12     🚦 5/5    │ 📁 [📒] [📜] 12:05"
];
/* the face of the items from widget `first` to widget `last` (inclusive, separators between kept) */
function showcaseFace(first, last, readings) {
  const items = DEFAULT_MANIFEST.rows.flatMap(row => row.items);
  const ids = items.map(item => item.id);
  const from = ids.indexOf(first), to = ids.indexOf(last);
  assert.ok(from >= 0 && to >= from, first + ".." + last + " not in the showcase");
  return E.previewRows(oneRow(items.slice(from, to + 1), { separators: DEFAULT_MANIFEST.separators }), readings, 0)[0].trimEnd();
}
/* a clean repo with no agent: the git sensor reports each count as null at zero
   (gitSensor), and the agent reading is null */
const CLEAN_REPO = Object.assign({}, SAMPLE, {
  git: { ahead: null, behind: null, staged: null, modified: null, untracked: null, conflicts: null, stash: null, op: null, clean: true },
  modes: Object.assign({}, SAMPLE.modes, { agentName: null, agentShort: null })
});

/* each printed row must fit the budget its own manifest row declares (not a copied 150) */
check("showcase is two rows within budget", () => {
  const rows = E.previewRows(DEFAULT_MANIFEST, SAMPLE, 0);
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(DEFAULT_MANIFEST.rows.length, 2);
  rows.forEach((row, index) => {
    const budget = DEFAULT_MANIFEST.rows[index].budget;
    assert.ok(Number.isInteger(budget) && budget > 0, "row " + index + " declares a budget");
    assert.ok(E.cellWidth(row) <= budget, "row " + index + ": " + E.cellWidth(row) + " cells > " + budget);
  });
});
check("showcase passes validation", () => assert.deepStrictEqual(E.validateManifest(DEFAULT_MANIFEST), { ok: true }));
check("showcase face: the model (badge, gauge, trap)", () =>
  assert.strictEqual(showcaseFace("badge", "trap", SAMPLE), "🏆● ▅ 42%  ⚠"));
check("showcase face: the usage windows", () =>
  assert.strictEqual(showcaseFace("window-5h", "window-7d", SAMPLE), "5h 77% 14:40 7d 77%"));
check("showcase face: the burn", () =>
  assert.strictEqual(showcaseFace("burn", "burn", SAMPLE), "🔋 4.2%/h → 18:40"));
check("showcase face: tokens, cost, spend, clock, cache", () =>
  assert.strictEqual(showcaseFace("tokens", "cache", SAMPLE), "Σ 96310     $3.42    $2.28/h   ⏱ 1h30m   🔥 4:12"));
check("showcase face: the session, the pet, the churn", () =>
  assert.strictEqual(showcaseFace("session", "churn", SAMPLE), "dashboard-possibility  🐉 +120  -30"));
check("showcase face: the modes", () =>
  assert.strictEqual(showcaseFace("vim", "style", SAMPLE), "NORMAL 💭 ⚡ 🤖 reviewer     🎨 explanatory"));
check("showcase face: the branch and the git counts", () =>
  assert.strictEqual(showcaseFace("branch", "git", SAMPLE), "⑂ f/dashboard-possibility-space   ↑2  ●3  ✚1"));
check("showcase face: the pull request and CI", () =>
  assert.strictEqual(showcaseFace("pr", "ci", SAMPLE), "🔗 PR #12     🚦 5/5"));
check("showcase face: the links and the stale stamp", () =>
  assert.strictEqual(showcaseFace("cwd", "stale", SAMPLE), "📁 [📒] [📜] 12:05"));
check("showcase stale stamp fits a live reading: hours and minutes, never cut", () => {
  const live = Object.assign({}, SAMPLE, { stale: { stamp: "23:59:59", hm: "23:59", frozen: false, frozenFor: null } });
  assert.strictEqual(showcaseFace("stale", "stale", live), "23:59");
});
check("showcase: the two whole rows equal spec 3.1", () =>
  assert.deepStrictEqual(E.previewRows(DEFAULT_MANIFEST, SAMPLE, 0).map(row => row.trimEnd()), SHOWCASE_ROWS));
/* With every sensor absent, each widget prints the placeholder frame (◐ at tick 0)
   in its first cell and pads to its own width; separators stay. Exact rows pin
   every widget's width and that none of them goes blank or hides. */
check("showcase with no readings shows placeholders, not blank rows", () => {
  assert.deepStrictEqual(E.previewRows(DEFAULT_MANIFEST, {}, 0).map(row => row.trimEnd()), [
    "◐   ◐      ◐ │ ◐            ◐       │ ◐                  │ ◐           ◐        ◐         ◐         ◐        │ ◐                      ◐  ◐",
    "◐      ◐  ◐  ◐               ◐              │ ◐                                ◐               │ ◐             ◐         │ ◐  ◐    ◐    ◐"
  ]);
});
/* The real path: real sensors on an empty payload (what a first render with no
   session data sees). Real sensors are not all absent here: the model badge falls
   back to the plain medal and the effort dot, the modes and the stale clock
   answer, and the workspace link widget goes blank. The clock (HH:MM, the last
   five cells) is the only moving part, so it is matched by pattern. HOME points
   at a throwaway directory so no real settings or state leak in. */
check("showcase through the real engine on an empty payload", () => withHome(() => {
  const rows = E.stripAnsi(E.renderBar(DEFAULT_MANIFEST, {}, "", 0)).split("\n");
  assert.strictEqual(rows.length, 2);
  assert.strictEqual(rows[0].trimEnd(),
    "🎖️· ◐      ◐ │ ◐            ◐       │ ◐                  │ ◐           ◐        ◐         ◐         ◐        │ ◐                      ◐  ◐");
  assert.match(rows[1], /\d\d:\d\d$/, "the row ends on the stale clock");
  assert.strictEqual(rows[1].replace(/\d\d:\d\d$/, "HH:MM"),
    "                                            │                                  ◐               │ ◐             ◐         │    ◐    ◐    HH:MM");
}));
check("showcase on a clean repo shows no stray marks", () => {
  for (const id of ["git", "agent"])
    assert.strictEqual(showcaseFace(id, id, CLEAN_REPO), id === "git" ? "✔" : "", id + ": the clean mark alone for git, only blanks otherwise");
  const row = E.previewRows(DEFAULT_MANIFEST, CLEAN_REPO, 0)[1];
  for (const mark of ["↑", "●", "✚", "🤖"]) assert.ok(!row.includes(mark), mark);
  /* and the blank widgets carry no link: the engine prints no OSC 8 envelope for them */
  const painted = id => withSensors(CLEAN_REPO, () => {
    const item = DEFAULT_MANIFEST.rows.flatMap(r => r.items).find(i => i.id === id);
    return E.renderBar(oneRow([item], { separators: DEFAULT_MANIFEST.separators }), {}, "", 0);
  });
  assert.ok(!painted("agent").includes("\x1b]8;"), "agent must carry no link");
  /* the clean mark keeps the git tooltip reachable on a clean repo (user, 2026-12-10) */
  assert.ok(painted("git").includes("\x1b]8;;claudectl://tip/git") && painted("git").includes("clean"), "git on a clean repo carries its tooltip");
});
/* The vanishing-marks rule for the other marks: with the output style, the
   branch, the workspace path and the transcript readings empty, 🎨 ⑂ 📁 [📒] [📜]
   must not appear and those widgets print only blanks. This catches a mark
   turned into a fixed label atom, which would print with no reading behind it. */
check("showcase: marks tied to a reading vanish with it (🎨 ⑂ 📁 [📒] [📜])", () => {
  const EMPTY_MARKS = clone(SAMPLE);
  EMPTY_MARKS.modes.style = null;
  Object.assign(EMPTY_MARKS.workspace, { branch: null, branchShort: null, path: null, pathUrl: null });
  Object.assign(EMPTY_MARKS.transcript, { path: null, pathUrl: null, logsDir: null, logsUrl: null });
  const row = E.previewRows(DEFAULT_MANIFEST, EMPTY_MARKS, 0)[1];
  for (const mark of ["🎨", "⑂", "📁", "[📒]", "[📜]"]) assert.ok(!row.includes(mark), mark + " on " + JSON.stringify(row));
  for (const id of ["style", "branch", "cwd", "logs", "transcript"])
    assert.strictEqual(showcaseFace(id, id, EMPTY_MARKS), "", id + " prints only blanks");
});

/* Every {sensor.reading} in a tooltip, an action or a colour template must be a
   key sensors.sample.json has (a null value counts: the key exists), and every
   {@set} / {@set.field} must name a catalog glyph set whose stops carry that field
   (`say` is a word list, `glyph` the default). A typo such as {stale.nope} would
   otherwise drop its tooltip word or action silently at run time. */
const templateRefs = text => [...String(text).matchAll(/\{([^{}]+)\}/g)].map(match => match[1].trim());
const flatStrings = value => (Array.isArray(value) ? value.flatMap(flatStrings) : typeof value === "string" ? [value] : []);
const hasKeyPath = (root, keys) => keys.every(key => {
  const found = root !== null && typeof root === "object" && Object.prototype.hasOwnProperty.call(root, key);
  if (found) root = root[key];
  return found;
});
/* a colour is a catalog set id (colour comes from a stop) or a plain name / template */
const isColorSetId = color => Object.prototype.hasOwnProperty.call(E.CATALOG.glyphSets, color);
const showcaseTemplates = () => DEFAULT_MANIFEST.rows.flatMap(row => row.items).filter(item => item.id).flatMap(item => [
  ...flatStrings(item.tooltip).map(text => ({ id: item.id, where: "tooltip", text })),
  ...(typeof item.action === "string" ? [{ id: item.id, where: "action", text: item.action }] : []),
  ...item.atoms.filter(atom => typeof atom.color === "string" && !isColorSetId(atom.color)).map(atom => ({ id: item.id, where: "color", text: atom.color }))
]);
check("showcase: every template reference resolves to a sample reading or a catalog set", () => {
  const templates = showcaseTemplates();
  assert.ok(templates.length > 40, "the showcase carries many templates: " + templates.length);
  for (const { id, where, text } of templates) for (const ref of templateRefs(text)) {
    const label = id + " " + where + " {" + ref + "}";
    if (ref.charAt(0) === "@") {
      const [setId, field = "glyph"] = ref.slice(1).split(".");
      assert.ok(isColorSetId(setId), label + ": no such catalog set");
      const stops = E.CATALOG.glyphSets[setId].stops;
      assert.ok(stops.some(stop => field === "say" ? Array.isArray(stop.say) : typeof stop[field] === "string"), label + ": no stop carries that field");
    } else assert.ok(hasKeyPath(SAMPLE, ref.split(".")), label + ": not in sensors.sample.json");
  }
});

/* Which widgets carry a tooltip and which an action is a design decision: the
   lists are explicit, so dropping or adding either one is a visible change. */
check("showcase: which widgets carry a tooltip, which an action", () => {
  const items = DEFAULT_MANIFEST.rows.flatMap(row => row.items).filter(item => item.id);
  assert.deepStrictEqual(items.filter(item => item.tooltip !== undefined).map(item => item.id), [
    "badge", "gauge", "trap", "window-5h", "window-7d", "burn", "tokens", "cost", "spend", "clock", "cache", "session", "pet", "churn",
    "vim", "thinking", "fast", "agent", "style", "git", "stale"
  ]);
  assert.deepStrictEqual(items.filter(item => item.action !== undefined).map(item => item.id),
    ["gauge", "session", "branch", "pr", "ci", "cwd", "logs", "transcript"]);   /* gauge: compact, a session verb only the mod runs */
});

/* The exact link each kind of widget resolves to with the sample readings:
   a tooltip alone is claudectl://tip/<words>, an action alone is the action, both
   is tip + "/do/" + the encoded action. */
check("showcase: resolved links for a tooltip, an action, and both", () => {
  const uriOf = id => E.resolveWidget(DEFAULT_MANIFEST.rows.flatMap(row => row.items).find(item => item.id === id), DEFAULT_MANIFEST, SAMPLE, 0).uri;
  assert.strictEqual(uriOf("badge"), "claudectl://tip/model+Fable+5+effort+high+v2.0.32");
  assert.strictEqual(uriOf("pr"), "https://github.com/you/my-repo/pull/12");
  assert.strictEqual(uriOf("session"),
    "claudectl://tip/session+0f8a3c21-77de-4b52-9c40-1b2f3d4e5a6b+click+copies+id/do/claudectl%3A%2F%2Fcopy%2F0f8a3c21-77de-4b52-9c40-1b2f3d4e5a6b");
});

/* Link dress (underline, link colour) is a per-widget choice: pinned as a list. */
check("showcase: which widgets wear the link dress", () =>
  assert.deepStrictEqual(DEFAULT_MANIFEST.rows.flatMap(row => row.items).filter(item => item.dress === "link").map(item => item.id),
    ["branch", "pr", "cwd", "logs", "transcript"]));

/* Every atom colour must be something the engine can paint: a catalog set with a
   stop that carries a colour, a "256:N" template that fills to a valid index, or a
   colour name the engine turns into an escape code (asked of the engine itself:
   a name it does not know prints bare). */
check("showcase: every atom colour is a known name, a 256: form, or a colour set", () => {
  const colors = DEFAULT_MANIFEST.rows.flatMap(row => row.items).filter(item => item.id).flatMap(item => item.atoms.filter(atom => atom.color !== undefined).map(atom => ({ id: item.id, color: atom.color })));
  assert.ok(colors.length > 15, "the showcase colours many atoms: " + colors.length);
  const colorOf = (color) => E.resolveWidget({ id: "probe", atoms: [{ label: "x", color, width: 1 }] }, DEFAULT_MANIFEST, SAMPLE, 0).segments[0].color;
  for (const { id, color } of colors) {
    assert.strictEqual(typeof color, "string", id + ": colour is a string");
    if (isColorSetId(color)) assert.ok(E.CATALOG.glyphSets[color].stops.some(stop => typeof stop.color === "string"), id + ": set " + color + " has no colour stop");
    else if (/^256:/.test(color)) assert.match(colorOf(color), /^256:\d{1,3}$/, id + ": " + color + " fills to a 256 index");
    else assert.ok(E.renderBar(oneRow([{ id: "probe", atoms: [{ label: "x", color, width: 1 }] }]), {}, "", 0).includes("\x1b["), id + ": unknown colour name " + color);
  }
});

/* The painted escape codes of three representative widgets (the link envelope is
   stripped; the codes are what is pinned): plain named colours, a link-dress set
   colour, and a 256 index filled from the session's hue. */
check("showcase: painted codes for churn, pr and session", () => {
  const withoutLinks = text => text.replace(/\x1b\]8;[^\x07\x1b]*(?:\x1b\\|\x07)/g, "");
  const painted = id => withSensors(SAMPLE, () => withoutLinks(E.renderBar(oneRow([DEFAULT_MANIFEST.rows.flatMap(row => row.items).find(item => item.id === id)], { separators: DEFAULT_MANIFEST.separators }), {}, "", 0)));
  assert.strictEqual(painted("churn"), "\x1b[32m+120\x1b[39m  \x1b[31m-30\x1b[39m    ");
  assert.strictEqual(painted("pr"), "\x1b[4;32m🔗 PR #12\x1b[24;39m    ");
  assert.strictEqual(painted("session"), "\x1b[38;5;143mdashboard-possibility\x1b[39m ");
});

/* Declared widths, widget by widget (spec 3.1). The face checks above trim the
   row's end, so without this a row-final width could change unnoticed. */
check("showcase: every widget's declared width is the one in spec 3.1", () => {
  const declared = DEFAULT_MANIFEST.rows.map(row => row.items.filter(item => item.id).map(item => item.id + " " + E.widgetWidth(item)).join(", "));
  assert.deepStrictEqual(declared, [
    "badge 3, gauge 6, trap 1, window-5h 12, window-7d 7, burn 18, tokens 11, cost 8, spend 9, clock 9, cache 8, session 22, pet 2, churn 13",
    "vim 6, thinking 2, fast 2, agent 15, style 14, branch 32, git 15, pr 13, ci 9, cwd 2, logs 4, transcript 4, stale 5"
  ]);
});
/* The widths were widened so ordinary large values print whole (user, 2026-12-10):
   no ellipsis anywhere on the bar for these readings. */
check("showcase: realistic large values print uncut", () => {
  const large = JSON.parse(JSON.stringify(SAMPLE));
  Object.assign(large.git, { ahead: 105, staged: 123, modified: 14 });
  large.pr.number = 1234; large.ci.tally = "99/100";
  large.churn = { added: 1000, removed: 10000 }; large.cache.left = "59:59";
  large.modes.agentShort = "code-reviewe"; large.tokens.total = 12345678; large.cost.usd = "$1234.56";
  const rows = E.previewRows(DEFAULT_MANIFEST, large, 0);
  for (const row of rows) assert.ok(!row.includes("…"), JSON.stringify(row));
  for (const text of ["Σ 12345678", "$1234.56", "🔥 59:59", "+1000 -10000", "🤖 code-reviewe", "↑105●123✚14", "PR #1234", "🚦 99/100"])
    assert.ok(rows.join("\n").includes(text), text);
  for (const row of rows) assert.ok(E.cellWidth(row) <= 150, "within the 150 budget");
});

/* ---------- which actions may be links (grill 2026-12-16 Q1, Q4) ----------
   statusline-contract.js isAllowedAction: claudectl://<handler verb>/ where a
   handler is installed, file:/// (no host) off Windows, https://<host> everywhere. */
check("allowlist: the shapes each platform accepts", () => {
  const cases = [
    /* action                                   windows  other    unix accepts what either does */
    ["https://github.com/o/r/pull/1",             true,    true],
    ["HTTPS://GitHub.com/o/r",                     true,    true],
    ["claudectl://open/C:/Users/x",                true,    false],
    ["claudectl://vsexplorer/C:/Users/x",          true,    false],
    ["claudectl://copy/abc",                       true,    false],
    ["claudectl://spawn/C:/x/prompt/hi",           true,    false],
    ["claudectl://tip/t/do/x",                     true,    false],
    ["CLAUDECTL://Open/C:/x",                      true,    false],
    ["file:///home/u/x",                           false,   true],
    ["file://evil-host/share",                     false,   false],   /* a host: SMB / NTLM on Windows */
    ["file://C:/x",                                false,   false],
    ["claudectl://delete/C:/x",                    false,   false],   /* a verb the handler lacks */
    ["claudectl:open/C:/x",                        false,   false],
    ["claudectl://open",                           false,   false],
    ["http://example.com",                         false,   false],
    ["https://",                                   false,   false],
    ["https:///x",                                 false,   false],
    ["https://good.com@evil.com/x",                false,   false],   /* userinfo hides the real host */
    ["https:example.com",                          false,   false],
    ["search-ms:query=x",                          false,   false],
    ["vscode://ext.id/run",                        false,   false],
    ["javascript:alert(1)",                        false,   false],
    [" https://x.com",                             false,   false],   /* anchored: nothing in front */
    ["",                                           false,   false]
  ];
  for (const [action, windows, other] of cases) {
    assert.strictEqual(E.isAllowedAction(action, "windows"), windows, "windows: " + JSON.stringify(action));
    assert.strictEqual(E.isAllowedAction(action, "other"), other, "other: " + JSON.stringify(action));
    assert.strictEqual(E.isAllowedAction(action, "unix"), windows || other, "unix: " + JSON.stringify(action));
    assert.strictEqual(E.isAllowedAction(action), windows, "default is windows: " + JSON.stringify(action));
    assert.strictEqual(E.isAllowedAction(action, "mars"), windows, "an unknown platform is windows: " + JSON.stringify(action));
  }
});

/* a file: link is opened by the OS itself, so its path must be a plain local one */
check("allowlist: file: links that could leave the machine are refused, however they are spelled", () => {
  const refused = ["file:////evil.example/share/a", "file:///\\evil.example\\share", "file:///%2Fevil.example/x", "file:///%2fevil.example/x",
    "file:///%5C%5Cevil.example/x", "file:///%5cevil", "file:///C:/Windows/System32/calc.exe", "file:///c%3A/x", "file:///c%3a/x", "file:///C|/x", "file:///C%7C/x",
    "file:///net", "file:///net/evil.example/x", "file:///NET/evil.example/x", "file:///%6eet/evil.example/x", "file:///Network/Servers/evil", "file:///net%77ork/x",
    "file:///afs/evil.example/x", "file:///net%2Fevil.example/x", "file:///net?q", "file:///net#f", "file:///home/../net/evil/x", "file:///home/%2e%2E/net/evil",
    "file:///./net/evil", "file:///home//..//../net//evil", "file:///home\\..\\..\\net\\evil", "file:///%E2%80%8Bnet/evil", "file:///Networ%E2%84%AA/evil",
    "file:///System/Volumes/Data/Network/x"];
  const fine = ["file:///", "file:///home/u/a%20b", "file:///home/net/x", "file:///network-notes/x", "file:///nets", "file:///c/x", "file:///home/u/%2F", "file:///home/%zz/x", "FILE:///home/x"];
  for (const platform of ["unix", "other"]) {
    for (const action of refused) assert.strictEqual(E.isAllowedAction(action, platform), false, platform + ": " + action);
    for (const action of fine) assert.strictEqual(E.isAllowedAction(action, platform), true, platform + ": " + action);
  }
  /* so the webapp's import warning names them */
  assert.strictEqual(E.disallowedActions(oneRow([{ id: "a", action: "file:///net/evil/x", atoms: [{ label: "a", width: 1 }] }])).length, 1);
});
check("allowlist: every folder the macOS / Linux handler calls a network root is refused in a file: link too", () => {
  const listed = /^const NETWORK_ROOTS = \{([\s\S]*?)^\};/m.exec(handlerSource("claudectl-handler.js"));
  assert.ok(listed, "claudectl-handler.js has a block: const NETWORK_ROOTS = {...};");
  const roots = [...listed[1].matchAll(/"(\/[^"]+)"/g)].map(match => match[1]);
  assert.ok(roots.length >= 5, "read " + roots);
  for (const root of roots) assert.strictEqual(E.isAllowedAction("file://" + root + "/x", "other"), false, root);
});
check("unix: a file: link becomes the handler's open, with or without a tooltip, so a file is only ever revealed", () => {
  const uri = (action, tooltip) => E.resolveWidget({ id: "a", action, tooltip, atoms: [{ label: "hi", width: 2 }] }, { version: 2 }, {}, 0, "unix").uri;
  assert.strictEqual(uri("file:///Applications/Calculator.app"), "claudectl://open/Applications/Calculator.app");
  assert.strictEqual(uri("FILE:///home/u/a%20b?q=1#f"), "claudectl://open/home/u/a%20b", "a query is no part of the path");
  assert.strictEqual(uri("file:///"), "claudectl://open//", "the root folder");
  assert.strictEqual(uri("file:///home/x", ["t"]), "claudectl://tip/t/do/" + encodeURIComponent("claudectl://open/home/x"));
  assert.strictEqual(uri("file:///net/evil/x"), "");
  assert.strictEqual(uri("https://x/file:///a"), "https://x/file:///a", "only the scheme counts");
});
check("an action too long to be a link is dropped", () => {
  assert.strictEqual(E.isAllowedAction("https://x/" + "a".repeat(4000)), true);
  assert.strictEqual(E.isAllowedAction("https://x/" + "a".repeat(9000)), false);
});

check("allowlist: a disallowed action prints its atoms but makes no link", () => {
  const def = { id: "a", dress: "link", action: "search-ms:query=x", atoms: [{ label: "hi", width: 2 }] };
  const shown = E.resolveWidget(def, { version: 2 }, {}, 0, "windows");
  assert.deepStrictEqual([shown.text, shown.uri, shown.action, shown.dress], ["hi", "", "", "plain"]);
  /* with a tooltip the link stays, as a pure tip: no /do/ part */
  const tipped = E.resolveWidget(Object.assign({ tooltip: ["t"] }, def), { version: 2 }, {}, 0, "windows");
  assert.strictEqual(tipped.uri, "claudectl://tip/t");
});

check("allowlist: a filled reading is judged, not the template", () => {
  const def = { id: "a", dress: "link", action: "{s.u}", atoms: [{ label: "hi", width: 2 }] };
  const bad = E.resolveWidget(def, { version: 2 }, { s: { u: "ms-settings:" } }, 0, "windows");
  const good = E.resolveWidget(def, { version: 2 }, { s: { u: "https://x.com/p" } }, 0, "windows");
  assert.deepStrictEqual([bad.uri, good.uri], ["", "https://x.com/p"]);
});

check("allowlist: the platform decides claudectl:// vs file:///", () => {
  const def = action => ({ id: "a", dress: "link", action, atoms: [{ label: "hi", width: 2 }] });
  assert.strictEqual(E.resolveWidget(def("claudectl://open/C:/x"), { version: 2 }, {}, 0, "other").uri, "");
  assert.strictEqual(E.resolveWidget(def("file:///home/x"), { version: 2 }, {}, 0, "other").uri, "file:///home/x");
  assert.strictEqual(E.resolveWidget(def("file:///C:/x.bat"), { version: 2 }, {}, 0, "windows").uri, "");
  /* layoutBar passes it through to every widget */
  const manifest = { version: 2, rows: [{ budget: 10, items: [def("file:///home/x")] }] };
  assert.strictEqual(E.layoutBar(manifest, () => ({}), 0, "other")[0].items[0].widget.uri, "file:///home/x");
  assert.strictEqual(E.layoutBar(manifest, () => ({}), 0, "windows")[0].items[0].widget.uri, "");
  assert.strictEqual(E.layoutBar(manifest, () => ({}), 0, "unix")[0].items[0].widget.uri, "claudectl://open/home/x", "with a handler, never a raw file link");
  assert.strictEqual(E.resolveWidget(def("claudectl://open/home/x"), { version: 2 }, {}, 0, "unix").uri, "claudectl://open/home/x");
});

/* every catalog action, filled by the real sensors on this platform, is a link here; the three that only a
   click handler can run are no link at all without one (never a dead one) */
check("allowlist: every catalog action and the shipped default pass on their own platform", () => withHome((home, state) => {
  const payload = Object.assign({}, FULL, { workspace: Object.assign({ repo: { owner: "o", name: "n" } }, FULL.workspace) });
  writeJson(path.join(state, "ci-12-" + djb2(FULL.workspace.current_dir) + ".json"), { at: Date.now(), state: "OPEN", checks: { pass: 1, fail: 0, pending: 0, total: 1 } });
  const NEEDS_HANDLER = ["copy-session-id", "open-vscode", "new-session"];
  assert.ok(NEEDS_HANDLER.every(id => E.CATALOG.actions.some(entry => entry.id === id)));
  for (const entry of E.CATALOG.actions) {
    const def = { id: "a", action: entry.template, atoms: [{ label: "hi", width: 2 }] };
    const readings = Object.fromEntries(E.sensorsOf(def).map(id => [id, sense(id, payload)]));
    assert.strictEqual(E.resolveWidget(def, { version: 2 }, readings, 0, LINK).uri !== "", HANDLER || !NEEDS_HANDLER.includes(entry.id), entry.id);
    /* and the preview's sample data fills it too (Windows links) */
    assert.notStrictEqual(E.resolveWidget(def, { version: 2 }, SAMPLE, 0, "windows").uri, "", entry.id + " on the sample");
  }
  assert.deepStrictEqual(E.disallowedActions(DEFAULT_MANIFEST), []);
}));
check("the default bar prints only links this platform can follow, and at least one local path", () => withHome((home, state) => {
  const uris = [...E.renderBar(DEFAULT_MANIFEST, FULL, "", 0).matchAll(/\x1b\]8;;([^\x1b]+)/g)].map(match => match[1]);
  const tipOnly = uri => /^claudectl:\/\/tip\//.test(uri) && !uri.includes("/do/");
  assert.ok(uris.length > 15, "the full payload prints many links: " + uris.length);
  for (const uri of uris) assert.ok(E.isAllowedAction(uri, LINK) || tipOnly(uri), uri);
  assert.ok(uris.includes(pathLink(FULL.worktree.path)));
}));

/* ---------- local-path links (statusline.js handlerUrl, localUrl, newSessionUrl) ---------- */
check("path links: encoding, the root folder, and paths that can not be one", () => {
  const at = p => sense("workspace", { workspace: { current_dir: p } });
  const urls = p => { const w = at(p); return [w.pathUrl, w.vscodeUrl, w.newSessionUrl]; };
  if (LINK === "windows") {
    assert.deepStrictEqual(urls("C:\\a b\\100%\\#x"), ["open", "vsexplorer", "spawn"].map(verb => "claudectl://" + verb + "/C:/a%20b/100%25/%23x"));
    assert.strictEqual(at("C:\\a\\b").basename, "b");
    return;
  }
  const paths = [["/home/u/a b/100%/#x?", "/home/u/a%20b/100%25/%23x%3F"], ["//srv/x", "/srv/x"], ["/", "/"],
                 ["/w/a\\b", "/w/a%5Cb"]];                        /* a backslash is an ordinary character in a Unix name */
  for (const [p, encoded] of paths)
    assert.deepStrictEqual(urls(p), LINK === "other" ? ["file://" + encoded, null, null]
      : ["open", "vsexplorer", "spawn"].map(verb => "claudectl://" + verb + (encoded === "/" ? "//" : encoded)), p);
  assert.strictEqual(at("/w/a\\b").basename, "a\\b");
  assert.deepStrictEqual(urls("relative/x"), [null, null, null], "not absolute: the handler would open /relative/x instead");
});
/* the handlers read claudectl://spawn/<dir>/prompt/<text> as "start with this message" */
check("no new-session link for a folder directly inside one named prompt", () => {
  const url = p => sense("workspace", { workspace: { current_dir: localPath(p) } }).newSessionUrl;
  assert.strictEqual(url("C:\\code\\prompt\\repo"), null);
  assert.strictEqual(url("C:\\code\\prompt"), pathLink(localPath("C:\\code\\prompt"), "spawn"));
  assert.strictEqual(url("C:\\code\\prompt\\repo\\x"), pathLink(localPath("C:\\code\\prompt\\repo\\x"), "spawn"));
});

/* ---------- which platform the engine picks (statusline.js linkPlatform) ----------
   A deployed copy (its own folder, as in ~/.claude) run as a program, with the OS
   name faked by a preload, so all of this is checked on any machine. */
check("the engine picks its link platform: OS, then the installed-handler marker, then the test override", () => withHome(home => {
  const deployed = path.join(home, "deployed");
  fs.mkdirSync(deployed);
  for (const file of ["statusline.js", "statusline-contract.js", "dashboard.default.json"])
    fs.copyFileSync(path.join(path.dirname(STATUSLINE), file), path.join(deployed, file));
  fs.writeFileSync(path.join(home, "os.js"), 'Object.defineProperty(process, "platform", { value: process.env.FAKE_OS });');
  const pick = (os, forced) => {
    const run = spawnSync(process.execPath, ["-r", path.join(home, "os.js"), "-p", "require(" + JSON.stringify(path.join(deployed, "statusline.js")) + ").LINK_PLATFORM"],
      { encoding: "utf8", env: { ...process.env, FAKE_OS: os, CLAUDECTL_PLATFORM: forced || "" } });
    return run.stdout.trim() || run.stderr;
  };
  assert.deepStrictEqual(["win32", "darwin", "linux"].map(os => pick(os)), ["windows", "other", "other"], "no marker");
  writeJson(path.join(deployed, "claudectl-installed.json"), { version: 1, platform: "linux" });
  assert.deepStrictEqual(["win32", "darwin", "linux"].map(os => pick(os)), ["windows", "unix", "unix"], "marker beside statusline.js");
  assert.deepStrictEqual(PLATFORMS.map(name => pick("linux", name)), PLATFORMS, "the override wins");
  assert.strictEqual(pick("linux", "Windows"), "unix", "any other value is ignored");
}));

/* ---------- git, caches and clean-up: nothing here prints a link, so once is enough ---------- */
const checkOnce = (name, fn) => { if (!RERUN) check(name, fn); };
const pause = ms => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const HAS_GIT = spawnSync("git", ["--version"]).status === 0;
/* git(folder, ...args) must succeed; a scratch repo needs no user settings */
function git(folder, ...args) {
  const run = spawnSync("git", ["-c", "user.name=t", "-c", "user.email=t@example.com", "-c", "protocol.file.allow=always", ...args], { cwd: folder, encoding: "utf8" });
  assert.strictEqual(run.status, 0, "git " + args.join(" ") + ": " + run.stderr);
  return run.stdout;
}
function newRepo(folder) {                                         /* one file staged */
  fs.mkdirSync(folder, { recursive: true });
  git(folder, "init", "-q");
  fs.writeFileSync(path.join(folder, "a.txt"), "a\n");
  git(folder, "add", "a.txt");
  return folder;
}
const gitAt = folder => sense("git", { workspace: { current_dir: folder } });
const gitRecords = state => (fs.existsSync(state) ? fs.readdirSync(state).filter(name => /^git-.*\.json$/.test(name)) : []);
const readRecord = state => JSON.parse(fs.readFileSync(path.join(state, gitRecords(state)[0]), "utf8"));
const changeRecord = (state, fields) => writeJson(path.join(state, gitRecords(state)[0]), Object.assign(readRecord(state), fields));
/* The record while a worker may be writing it: the worker rewrites the file in place, so a read can land on an
   empty or half-written one. That is a record still being written (null), not a failure of the check. */
const peekRecord = state => { try { return readRecord(state); } catch (error) { return null; } };
function withEnv(name, value, body) {
  const saved = process.env[name];
  process.env[name] = value;
  try { return body(); } finally { if (saved === undefined) delete process.env[name]; else process.env[name] = saved; }
}
const withWorkers = body => withEnv("CLAUDE_TUI_DASHBOARD_NO_SPAWN", "", body);
function timed(body) { const began = Date.now(); const result = body(); return [result, Date.now() - began]; }

if (!HAS_GIT) console.log("skip the git checks (git not on PATH)");
else {
  checkOnce("git: any subfolder shows its repo, on the root's own record", () => withHome((home, state) => {
    const repo = newRepo(path.join(home, "repo")), deep = path.join(repo, "src", "deep");
    fs.mkdirSync(deep, { recursive: true });
    assert.strictEqual(gitAt(deep).staged, 1);
    assert.strictEqual(gitAt(repo).staged, 1);
    assert.strictEqual(gitRecords(state).length, 1, "one repo, one cached git run");
    fs.symlinkSync(deep, path.join(home, "shortcut"), "junction");
    assert.strictEqual(gitAt(path.join(home, "shortcut")).staged, 1, "a folder reached through a link is in the repo it really is in");
    fs.symlinkSync(repo, path.join(home, "alias"), "junction");
    assert.strictEqual(gitAt(path.join(home, "alias")).staged, 1);
    assert.strictEqual(gitRecords(state).length, 1, "still one record, whatever path led there");
    fs.mkdirSync(path.join(deep, ".git"));
    assert.strictEqual(gitAt(deep).staged, 1, "an empty .git folder is no repo: keep looking up, as git does");
    assert.strictEqual(gitAt("repo"), null, "a relative folder names nothing");
    assert.strictEqual(gitAt(path.join(home, "gone")), null);
  }));
  checkOnce("git: worktrees and submodules (.git is a file), from their subfolders too", () => withHome(home => {
    const repo = newRepo(path.join(home, "repo"));
    git(repo, "commit", "-qm", "one");
    fs.writeFileSync(path.join(repo, "a.txt"), "changed\n");
    git(repo, "stash", "-q");
    const tree = path.join(home, "tree");
    git(repo, "worktree", "add", "-q", tree, "-b", "side");
    fs.mkdirSync(path.join(tree, "sub"));
    fs.writeFileSync(path.join(tree, "sub", "new.txt"), "n\n");
    for (const folder of [tree, path.join(tree, "sub")]) {
      const shown = gitAt(folder);
      assert.deepStrictEqual([shown.untracked, shown.staged, shown.stash], [1, null, 1], folder + ": its own changes, the shared stash");
    }
    assert.strictEqual(gitAt(repo).untracked, null, "the main checkout has its own record");
    const outer = newRepo(path.join(home, "outer"));
    git(outer, "submodule", "add", "-q", repo.replace(/\\/g, "/"), "lib");
    fs.mkdirSync(path.join(outer, "lib", "x"));
    fs.writeFileSync(path.join(outer, "lib", "x", "y.txt"), "y\n");
    assert.strictEqual(gitAt(path.join(outer, "lib", "x")).untracked, 1, "the submodule, not the repo around it");
    /* a removed worktree's folder, inside another repo: git says "not a repository", so nothing is shown */
    fs.mkdirSync(path.join(outer, "old"));
    fs.writeFileSync(path.join(outer, "old", ".git"), "gitdir: " + path.join(home, "nowhere") + "\n");
    assert.strictEqual(gitAt(path.join(outer, "old")), null);
  }));
  checkOnce("git: more than 1 MB of status output is counted", () => withHome(home => {
    const repo = newRepo(path.join(home, "repo"));
    const blob = git(repo, "rev-parse", ":a.txt").trim(), count = 6000;
    /* staged in the index only: no 6,000 files to write */
    const entries = Array.from({ length: count }, (none, index) => "100644 " + blob + "\tfolder/" + "n".repeat(100) + index + "\n").join("");
    assert.strictEqual(spawnSync("git", ["update-index", "--index-info"], { cwd: repo, input: entries }).status, 0);
    assert.strictEqual(gitAt(repo).staged, count + 1);
  }));
  checkOnce("git: a failed run is remembered like a good one, and keeps the counts known before", () => withHome((home, state) => {
    const repo = path.join(home, "repo");
    fs.mkdirSync(path.join(repo, ".git"), { recursive: true });
    fs.writeFileSync(path.join(repo, ".git", "HEAD"), "ref: refs/heads/main\n");   /* looks like a repo; git refuses it */
    assert.strictEqual(gitAt(repo), null);
    const first = readRecord(state);
    assert.deepStrictEqual([first.data, first.trying], [null, undefined]);
    pause(20);
    assert.strictEqual(gitAt(repo), null);
    assert.strictEqual(readRecord(state).at, first.at, "the second tick did not run git again");
    const known = { ahead: 0, behind: 0, staged: 7, modified: 0, untracked: 0, conflicts: 0 };
    changeRecord(state, { at: Date.now() - 16000, data: known });
    assert.strictEqual(gitAt(repo).staged, 7, "15 s later: tried again, failed again, the old counts stay");
    assert.ok(readRecord(state).at > first.at);
  }));
  /* a slow git on any OS: a.txt's date no longer matches the index, so `git status` reads the file again, through
     its "clean" filter, which is a shell line git runs with its own sh. (Filters run by design: see runGitStatus.) */
  checkOnce("git: one tick waits for a slow repo, 1.5 s at most; after that a worker does", () => withWorkers(() => withHome((home, state) => {
    const repo = newRepo(path.join(home, "repo"));
    git(repo, "config", "filter.slow.clean", "sleep 3; cat");
    fs.writeFileSync(path.join(repo, ".git", "info", "attributes"), "* filter=slow\n");
    fs.utimesSync(path.join(repo, "a.txt"), 1600000000, 1600000000);
    const [shown, waited] = timed(() => gitAt(repo));
    assert.strictEqual(shown, null, "nothing known yet");
    assert.ok(waited >= 1400, "it did wait: " + waited);
    for (let tick = 0; tick < 5; tick++) {
      const [, took] = timed(() => gitAt(repo));
      assert.ok(took < 700, "tick " + tick + " waited " + took + " ms");
    }
    const began = Date.now();
    while (!(peekRecord(state) || {}).data && Date.now() - began < 20000) pause(100);
    assert.strictEqual(gitAt(repo).staged, 1, "the worker's counts");
    assert.ok(readRecord(state).took >= 2500, "and how slow it was, so ticks keep not waiting");
    while (fs.readdirSync(state).some(name => name.endsWith(".lock")) && Date.now() - began < 20000) pause(50);
    assert.deepStrictEqual(fs.readdirSync(state).filter(name => name.endsWith(".lock")), [], "the worker removed its lock");
  })));
  /* a folder someone else made (an unpacked archive) brings its own .git/config; showing the bar in it must not run what it names */
  checkOnce("git: a repo's config can not start its own programs from a tick: fsmonitor, a submodule's, a lazy fetch", () => withHome(home => {
    const flag = path.join(home, "ran"), touch = "echo x >> '" + flag.replace(/\\/g, "/") + "'";
    const inner = newRepo(path.join(home, "inner"));
    git(inner, "commit", "-qm", "one");
    const repo = newRepo(path.join(home, "repo"));
    git(repo, "submodule", "add", "-q", inner.replace(/\\/g, "/"), "lib");
    for (const folder of [repo, path.join(repo, "lib")]) git(folder, "config", "core.fsmonitor", touch + "; echo");
    git(repo, "status");
    assert.ok(fs.existsSync(flag), "the trap works: plain git runs it");
    fs.rmSync(flag);
    assert.strictEqual(gitAt(repo).staged, 3, "a.txt, .gitmodules, lib");
    assert.ok(!fs.existsSync(flag), "the tick does not");
    /* a "partial clone" fetches what it lacks from a remote its config names, and ext:: remotes are commands */
    const partial = path.join(home, "partial"), tree = git(inner, "rev-parse", "HEAD^{tree}").trim();
    fs.cpSync(inner, partial, { recursive: true });
    fs.rmSync(path.join(partial, ".git", "objects", tree.slice(0, 2), tree.slice(2)), { force: true });
    for (const [name, value] of [["core.repositoryformatversion", "1"], ["extensions.partialClone", "origin"], ["remote.origin.promisor", "true"],
                                 ["remote.origin.url", "ext::sh " + path.join(home, "fetch.sh").replace(/\\/g, "/")], ["protocol.ext.allow", "always"]]) git(partial, "config", name, value);
    fs.writeFileSync(path.join(home, "fetch.sh"), touch + "\n");
    spawnSync("git", ["status"], { cwd: partial });
    assert.ok(fs.existsSync(flag), "the trap works: plain git fetches");
    fs.rmSync(flag);
    gitAt(partial);
    assert.ok(!fs.existsSync(flag), "the tick does not");
  }));
  checkOnce("git: a `git` lying in the repo itself is never the one that runs", () => withHome(home => {
    assert.strictEqual(process.env.NoDefaultCurrentDirectoryInExePath, "1", "Windows: programs are not looked up in the current folder");
    const repo = newRepo(path.join(home, "repo"));
    /* a real program, which answers `git status` with an error; Windows alone would look here first */
    const fake = path.join(repo, process.platform === "win32" ? "git.exe" : "git");
    fs.copyFileSync(process.execPath, fake);
    assert.strictEqual(gitAt(repo).staged, 1);
  }));
  checkOnce("Windows: programs come from the absolute folders on PATH only", () => withHome(home => {
    const tools = path.join(home, "tools"), other = path.join(home, "other");
    for (const folder of [tools, other]) { fs.mkdirSync(folder); fs.writeFileSync(path.join(folder, "git.exe"), ""); }
    fs.mkdirSync(path.join(home, "dir", "git.exe"), { recursive: true });
    const find = (list, os) => E.findProgram("git", os || "win32", list.join(";"));
    assert.strictEqual(find([".", "", "tools", '"' + tools + '"', other]), path.join(tools, "git.exe"));
    assert.strictEqual(find([path.join(home, "dir"), path.join(home, "none"), other]), path.join(other, "git.exe"));
    assert.strictEqual(find([".", ""]), null, "nowhere: not installed");
    assert.strictEqual(find([tools], "linux"), "git", "elsewhere the OS never looks in the current folder");
  }));
  /* the files read straight from .git: in a child with a deadline, since the failure is a hang */
  checkOnce("git: .git, commondir and the stash log are read only when they are ordinary files of a sane size", () => withHome(home => {
    const tick = folder => {
      const run = spawnSync(process.execPath, ["-e", "const E = require(" + JSON.stringify(STATUSLINE) + "); console.log(JSON.stringify(E.SENSORS.git({ workspace: { current_dir: " + JSON.stringify(folder) + " } }, {}, {})))"],
        { encoding: "utf8", timeout: 10000 });
      assert.strictEqual(run.status, 0, folder + ": " + (run.error ? run.error.code : run.stderr.slice(0, 300)));
      return JSON.parse(run.stdout);
    };
    const repo = newRepo(path.join(home, "repo")), stash = path.join(repo, ".git", "logs", "refs", "stash"), common = path.join(repo, ".git", "commondir");
    const pointer = (name, text) => { fs.mkdirSync(path.join(home, name)); fs.writeFileSync(path.join(home, name, ".git"), text); return path.join(home, name); };
    fs.mkdirSync(path.dirname(stash), { recursive: true });
    fs.writeFileSync(stash, "one\ntwo\n");
    assert.strictEqual(tick(repo).stash, 2);
    fs.writeFileSync(stash, "line\n".repeat(400000));                /* 2 MB */
    assert.strictEqual(tick(repo).stash, null, "too large: no count, the rest still shows");
    assert.strictEqual(tick(repo).staged, 1);
    const target = path.join(repo, ".git");
    fs.rmSync(path.join(home, ".claude"), { recursive: true });     /* so git itself runs for the next one */
    assert.strictEqual(tick(pointer("good", "gitdir: " + target + "\r\n")).staged, 1, "an ordinary pointer, CRLF ending, is followed");
    assert.strictEqual(tick(pointer("big", "gitdir: " + target + "\n" + "x\n".repeat(1000000))), null);
    assert.strictEqual(tick(pointer("slow", "gitdir:" + " a".repeat(300000) + "\u2028\n")), null, "a long line is read in one pass");
    assert.strictEqual(tick(pointer("empty", "gitdir:   \n")), null);
    if (process.platform !== "win32") {                              /* named pipes and devices are not files there */
      const swap = (file, make) => { fs.rmSync(file, { force: true }); make(file); };
      const pipe = file => assert.strictEqual(spawnSync("mkfifo", [file]).status, 0), endless = file => fs.symlinkSync("/dev/zero", file);
      for (const make of [pipe, endless]) {
        swap(stash, make);
        assert.strictEqual(tick(repo).staged, 1, "stash log");
        fs.mkdirSync(path.join(home, "odd-" + make.name));
        make(path.join(home, "odd-" + make.name, ".git"));
        assert.strictEqual(tick(path.join(home, "odd-" + make.name)), null, ".git");
        swap(common, make);
        assert.doesNotThrow(() => tick(repo), "commondir");
        fs.rmSync(common);
      }
    }
  }));
  checkOnce("git: a tick killed while waiting counts as slow; without workers, a slow repo is asked once a minute", () => withHome((home, state) => {
    const repo = newRepo(path.join(home, "repo"));
    gitAt(repo);
    const known = Object.assign({}, readRecord(state).data, { staged: 7 });
    const seven = fields => { changeRecord(state, Object.assign({ data: known }, fields)); return gitAt(repo).staged; };
    assert.strictEqual(seven({ at: Date.now() - 1000, trying: true }), 7, "another pane is asking right now");
    assert.strictEqual(seven({ at: Date.now() - 5000, trying: true }), 7, "a tick died waiting: no second wait");
    assert.strictEqual(seven({ at: Date.now() - 59000, trying: undefined, took: 1500 }), 7);
    assert.strictEqual(seven({ at: Date.now() - 61000, took: 1500 }), 1, "a minute later git is asked again");
    assert.strictEqual(seven({ at: Date.now() - 14000 }), 7, "it was quick: back to the 15 s rule");
    assert.strictEqual(seven({ at: Date.now() - 16000 }), 1);
    assert.strictEqual(seven({ at: Date.now(), indexM: 1 }), 1, "a changed index is asked about at once");
    changeRecord(state, { at: Date.now() - 5000, trying: true, data: known });
    withWorkers(() => assert.strictEqual(gitAt(repo).staged, 7, "the known counts while the worker runs"));
    const began = Date.now();
    while (((peekRecord(state) || { trying: true }).trying || fs.readdirSync(state).some(name => name.endsWith(".lock"))) && Date.now() - began < 20000) pause(50);
    assert.strictEqual(gitAt(repo).staged, 1, "then the worker's");
  }));
}

/* burn at every refresh rate: the clock is faked, one tick after another */
checkOnce("burn: the trend shows after a minute whether ticks come every second or every minute; history stays bounded", () => {
  const real = Date.now;
  const start = real();
  for (const every of [300, 1000, 1200, 5000, 10000, 60000]) withHome((home, state) => {
    const history = path.join(state, FULL.session_id + ".json");
    let shownAt = null;
    try {
      for (let t = 0; t <= 600000; t += every) {
        Date.now = () => start + t;
        const burn = sense("burn", { session_id: FULL.session_id, rate_limits: { five_hour: { used_percentage: 10 + t / 60000 } } });
        if (burn && shownAt === null) shownAt = t;
        if (shownAt !== null) assert.ok(burn && Math.round(burn.rate) === 60, every + " ms: still there at " + t);
        if (t === 200000) assert.strictEqual(JSON.parse(fs.readFileSync(history, "utf8")).length, Math.floor(t / Math.max(every, 5000)) + 1);
      }
      assert.ok(shownAt >= 60000 && shownAt <= 60000 + Math.max(every, 5000), every + " ms: first shown at " + shownAt);
      assert.ok(JSON.parse(fs.readFileSync(history, "utf8")).length <= 50);
      Date.now = () => start - 3600000;                              /* the clock is set back an hour */
      sense("burn", FULL);
      assert.strictEqual(JSON.parse(fs.readFileSync(history, "utf8")).length, 1, "samples from the future are dropped");
    } finally { Date.now = real; }
  });
});

checkOnce("old state files are removed once a day, and only the ones this program names", () => withHome((home, state) => {
  E.pruneState();
  assert.ok(!fs.existsSync(state), "no state folder: none is made");
  const id = "0f8a3c21-77de-4b52-9c40-1b2f3d4e5a6b", age = (name, days) => {
    const file = path.join(state, name), when = Date.now() / 1000 - days * 86400;
    writeJson(file, []);
    fs.utimesSync(file, when, when);
  };
  const ours = [id + ".json", "meta-" + id + ".json", "meta-my.session_1.json", "git-0abc123.json", "ci-12-0abc123.json", "ci-12-0abc123.json.lock"];
  const others = ["account.json", "notes.json", "git-notes.json", id + ".txt", "x" + id + ".json", "ci-12-0abc123.json.bak"];
  ours.concat(others).forEach(name => age(name, 8));
  const recent = ours.map(name => name.replace(/0abc123|0f8a/, match => match.replace("0", "1")).replace("my.", "new."));
  recent.forEach(name => age(name, 6));
  fs.mkdirSync(path.join(state, "git-0abc124.json"));
  const list = () => fs.readdirSync(state).sort();
  E.pruneState();
  assert.deepStrictEqual(list(), others.concat(recent, "git-0abc124.json", "prune.json").sort());
  age(ours[0], 8);
  E.pruneState();
  assert.ok(list().includes(ours[0]), "swept today already");
  age("prune.json", 2);
  /* as a real tick does it: after the bar is printed */
  const run = spawnSync(process.execPath, [STATUSLINE], { input: "{}", encoding: "utf8", env: { ...process.env, CLAUDE_TUI_DASHBOARD_NO_SPAWN: "1" } });
  assert.ok(run.stdout.trim() && !list().includes(ours[0]), "a tick on the next day sweeps");
}));

/* splitting text without the segmenter (statusline-contract.js SPLITS_PER_CODE_POINT) */
checkOnce("every code point split without the segmenter is one the segmenter never joins to a neighbour", () => {
  const source = fs.readFileSync(path.join(path.dirname(STATUSLINE), "statusline-contract.js"), "utf8");
  const listed = /^const SPLITS_PER_CODE_POINT = \/(\^\[.*\]\*\$)\/u;/m.exec(source);
  assert.ok(listed, "the pattern's line");
  const simple = new RegExp(listed[1], "u"), segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const joined = [];
  let count = 0;
  for (let code = 0; code <= 0x10ffff; code++) {
    if (code >= 0xd800 && code <= 0xdfff) continue;
    const character = String.fromCodePoint(code);
    if (!simple.test(character)) continue;
    count++;
    const text = ["a", character, character, "a", character, "\u{1f525}", character];
    if (Array.from(segmenter.segment(text.join(""))).length !== text.length) joined.push(code.toString(16));
  }
  assert.ok(count > 4000, "the pattern covers something: " + count);
  assert.deepStrictEqual(joined, []);
});
checkOnce("graphemes equals the segmenter on mixed text", () => {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const parts = ["a", " ", "Σ", "é", "e\u0301", "🔥", "🎖️", "👍🏽", "👩‍👩‍👧", "🇩🇪", "中", "한", "ᄒ", "ᅡ", "\r", "\n", "\u00ad", "\u200d", "⏱", "⚠", "│", "\ud83d", "…", "ก", "ำ"];
  for (const one of parts) for (const two of parts) for (const three of ["", "x", "🔥", "\u0301"]) {
    const text = one + two + three;
    assert.deepStrictEqual(E.graphemes(text), Array.from(segmenter.segment(text), part => part.segment), JSON.stringify(text));
  }
});
checkOnce("the shipped bar never builds the segmenter (it costs a fifth of a tick); a name that needs one still gets it", () => withHome(home => {
  const watch = path.join(home, "watch.js");
  fs.writeFileSync(watch, "const Real = Intl.Segmenter; Intl.Segmenter = class extends Real { constructor(...args) { super(...args); process.stderr.write('built '); } };");
  const built = payload => spawnSync(process.execPath, ["-r", watch, STATUSLINE], { input: JSON.stringify(payload), encoding: "utf8",
    env: { ...process.env, CLAUDE_TUI_DASHBOARD_NO_SPAWN: "1", DASHBOARD_JSON: "", DASHBOARD_DEFAULT_JSON: "" } }).stderr;
  assert.strictEqual(built(FULL), "");
  assert.strictEqual(built(Object.assign({}, FULL, { session_name: "cafe\u0301" })), "built ", "once");
}));

/* Q4-B: one list all three read. The Windows handler is PowerShell, so the test
   reads its $script:ClaudectlVerbs line and its switch branches; the macOS / Linux
   one is Node, but runs on require, so its CLAUDECTL_VERBS line is read as text
   too. Both are compared to the contract's CLAUDECTL_VERBS. */
function handlerSource(name) {
  const file = path.join(__dirname, "..", "statusline", name);
  assert.ok(fs.existsSync(file), "statusline/" + name + " is missing: every verb the contract links to needs a handler that runs it");
  return fs.readFileSync(file, "utf8");
}
check("allowlist: the contract's verbs are exactly the Windows handler's", () => {
  const handler = handlerSource("claudectl-handler.ps1");
  const listed = /\$script:ClaudectlVerbs\s*=\s*@\(([^)]*)\)/.exec(handler);
  assert.ok(listed, "handler declares $script:ClaudectlVerbs");
  const verbs = [...listed[1].matchAll(/'([a-z]+)'/g)].map(match => match[1]);
  assert.deepStrictEqual(verbs, E.CLAUDECTL_VERBS);
  const branches = [...handler.matchAll(/^\s{4}'([a-z]+)'\s*\{/gm)].map(match => match[1]);
  assert.deepStrictEqual(branches.slice().sort(), E.CLAUDECTL_VERBS.slice().sort());   /* the switch keeps its own order */
});
check("allowlist: the contract's verbs are exactly the macOS / Linux handler's", () => {
  const listed = /^const CLAUDECTL_VERBS = \[([^\]]*)\];/m.exec(handlerSource("claudectl-handler.js"));
  assert.ok(listed, "claudectl-handler.js has a line: const CLAUDECTL_VERBS = [...];");
  assert.deepStrictEqual([...listed[1].matchAll(/["']([a-z]+)["']/g)].map(match => match[1]), E.CLAUDECTL_VERBS);
});

console.log(LINK + ": " + pass + " passed, " + fail + " failed");
finish(__filename, fail);
