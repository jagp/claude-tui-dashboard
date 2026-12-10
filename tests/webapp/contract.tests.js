#!/usr/bin/env node
/* WEBAPP CONTRACT TESTS
   Purpose: prove the webapp runs on the shared widget-engine rules and keeps
   no copy of its own.

   The rules live in one file,
   plugins/claude-tui-dashboard/statusline/statusline-contract.js, which both
   the statusline and the webapp load. Its behaviour is tested once, in
   plugins/claude-tui-dashboard/tests/engine.tests.js. This file checks only
   what is webapp-only:
     1. index.html loads the shared file (once, by the right relative path)
     2. index.html does not redefine any of its functions
     3. the page's embedded preview data matches contract/sensors.sample.json
     4. the editor operations only the webapp calls (insertWidget, removeItem,
        moveItem, newAtom), which live in the shared file so they run here
     5. the shipped showcase survives import then export unchanged

   Run: node tests/webapp/contract.tests.js */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");

const ROOT = path.join(__dirname, "..", "..");
const HTML_PATH = path.join(ROOT, "webapp", "index.html");
const SHARED_PATH = path.join(ROOT, "plugins", "claude-tui-dashboard", "statusline", "statusline-contract.js");
/* normalise line endings: a Windows checkout (core.autocrlf) brings CRLF */
const html = fs.readFileSync(HTML_PATH, "utf8").replace(/\r\n/g, "\n");

let pass = 0, fail = 0;
function check(name, fn) {
  try { fn(); pass++; }
  catch (e) { fail++; console.error("FAIL " + name + "\n  " + String(e.message).split("\n").join("\n  ")); }
}

/* 1. the page loads the shared file exactly once, and the path resolves */
check("index.html loads statusline-contract.js once, by a path that exists", () => {
  const tags = [...html.matchAll(/<script\s+src="([^"]*statusline-contract\.js)"/g)];
  assert.strictEqual(tags.length, 1, "script tags found: " + tags.length);
  const resolved = path.resolve(path.dirname(HTML_PATH), tags[0][1]);
  assert.strictEqual(resolved, SHARED_PATH);
});

/* 2. no second copy: every function and constant the shared file exports
      must be declared only there */
check("index.html redefines none of the shared names", () => {
  const shared = Object.keys(require(SHARED_PATH));
  const redefined = shared.filter(name => new RegExp("(function|const|let|var|class)\\s+" + name + "\\b").test(html));
  assert.deepStrictEqual(redefined, []);
});
/* 2b. the same for the names the shared file keeps to itself. Both are
       classic scripts sharing one global scope, so a second top-level
       `const deepCopy` in the page is a SyntaxError that stops the whole page
       script; only a browser would show it. Checked at the page's top level
       (column 0), where a clash is fatal. */
check("index.html declares no top-level name the shared file already declares", () => {
  const sharedSource = fs.readFileSync(SHARED_PATH, "utf8").replace(/\r\n/g, "\n");
  const topLevel = source => [...source.matchAll(/^(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)].map(match => match[1]);
  const scripts = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]).join("\n");
  const clashes = topLevel(scripts).filter(name => topLevel(sharedSource).includes(name));
  assert.deepStrictEqual(clashes, []);
});

/* 3. preview data: the page's SAMPLE_READINGS equals the shared sample file */
check("SAMPLE_READINGS matches sensors.sample.json", () => {
  const m = html.match(/const SAMPLE_READINGS = (\{[\s\S]*?\n\});/);
  assert.ok(m, "SAMPLE_READINGS not found in index.html");
  const file = JSON.parse(fs.readFileSync(path.join(ROOT, "plugins", "claude-tui-dashboard", "contract", "sensors.sample.json"), "utf8"));
  delete file.$comment;
  assert.deepStrictEqual(JSON.parse(m[1]), file);
});

/* 4. the editor operations (atoms plan Task 5; lean D15, D17). They live in
      the shared file so they can be tested here without a browser; only the
      webapp calls them. Each returns a new manifest and leaves its input alone. */
const C = require(SHARED_PATH);
const SAMPLE = JSON.parse(fs.readFileSync(path.join(ROOT, "plugins", "claude-tui-dashboard", "contract", "sensors.sample.json"), "utf8"));
const DEFAULT_PATH = path.join(ROOT, "plugins", "claude-tui-dashboard", "statusline", "dashboard.default.json");
const W = id => ({ id, atoms: [{ label: id, width: 1 }] });          /* a one-label-atom widget */
const kindOf = item => item.sep || item.id;
const oneRow = items => ({ version: 2, separator: "space", rows: [{ budget: 150, items }] });
const kinds = (manifest, rowIndex) => manifest.rows[rowIndex || 0].items.map(kindOf);

check("insertWidget puts the default separator between widget neighbours", () => {
  const m = oneRow([W("a"), W("b")]);
  const out = C.insertWidget(m, 0, 1, W("n"));
  assert.deepStrictEqual(out.rows[0].items.map(kindOf), ["a", "space", "n", "space", "b"]);
});
check("insertWidget adds none beside an existing separator", () => {
  const m = oneRow([W("a"), { sep: "pipe" }]);
  assert.deepStrictEqual(C.insertWidget(m, 0, 2, W("n")).rows[0].items.map(kindOf), ["a", "pipe", "n"]);
});
check("insertWidget at an edge or into an empty row adds no separator there", () => {
  assert.deepStrictEqual(kinds(C.insertWidget(oneRow([]), 0, 0, W("n"))), ["n"]);
  assert.deepStrictEqual(kinds(C.insertWidget(oneRow([W("a")]), 0, 0, W("n"))), ["n", "space", "a"]);
  assert.deepStrictEqual(kinds(C.insertWidget(oneRow([W("a")]), 0, 99, W("n"))), ["a", "space", "n"]);   /* past the end: at the end */
});
check("insertWidget uses the manifest's default separator, or space when it names none", () => {
  const piped = Object.assign(oneRow([W("a")]), { separator: "pipe" });
  assert.deepStrictEqual(kinds(C.insertWidget(piped, 0, 1, W("n"))), ["a", "pipe", "n"]);
  const unnamed = oneRow([W("a")]);
  delete unnamed.separator;
  assert.deepStrictEqual(kinds(C.insertWidget(unnamed, 0, 1, W("n"))), ["a", "space", "n"]);
});
check("removeItem removes only the item", () => {
  const m = oneRow([W("a"), { sep: "space" }, W("b"), { sep: "pipe" }, W("c")]);
  assert.deepStrictEqual(kinds(C.removeItem(m, 0, 2)), ["a", "space", "pipe", "c"]);   /* separators around it stay */
  assert.deepStrictEqual(kinds(C.removeItem(m, 0, 1)), ["a", "b", "pipe", "c"]);       /* a separator goes: widgets abut */
});
check("moveItem moves only the item, within a row and across rows", () => {
  const m = { version: 2, separator: "space", rows: [
    { budget: 150, items: [W("a"), { sep: "space" }, W("b")] },
    { budget: 150, items: [W("c")] } ] };
  assert.deepStrictEqual(kinds(C.moveItem(m, 0, 0, 0, 2)), ["space", "b", "a"]);        /* toPos = where it ends up */
  const across = C.moveItem(m, 0, 2, 1, 0);
  assert.deepStrictEqual(kinds(across, 0), ["a", "space"]);
  assert.deepStrictEqual(kinds(across, 1), ["b", "c"]);                                 /* no separator added */
});
check("the editor operations never change their input and never throw on a bad address", () => {
  const m = oneRow([W("a"), { sep: "space" }, W("b")]);
  const before = JSON.stringify(m);
  C.insertWidget(m, 0, 1, W("n")); C.removeItem(m, 0, 0); C.moveItem(m, 0, 0, 0, 2);
  assert.strictEqual(JSON.stringify(m), before);
  assert.deepStrictEqual(C.insertWidget(m, 7, 0, W("n")), m);
  assert.deepStrictEqual(C.removeItem(m, 0, 9), m);
  assert.deepStrictEqual(C.moveItem(m, 0, 9, 0, 0), m);
  assert.deepStrictEqual(C.moveItem(m, 0, 0, 5, 0), m);
});
/* the position rule (the editor operations' header in the shared file):
   an item is PUT at an integer clamped into the row, anything else = the end;
   an item is TAKEN only from an integer position inside the row */
check("a negative or non-integer position: put positions clamp, take positions take nothing", () => {
  const m = oneRow([W("a"), { sep: "pipe" }, W("b")]);
  assert.deepStrictEqual(kinds(C.insertWidget(m, 0, -1, W("n"))), ["n", "space", "a", "pipe", "b"]);     /* negative: the start */
  assert.deepStrictEqual(kinds(C.insertWidget(m, 0, -99, W("n"))), ["n", "space", "a", "pipe", "b"]);
  [1.5, NaN, undefined, null, "1", Infinity].forEach(position =>
    assert.deepStrictEqual(kinds(C.insertWidget(m, 0, position, W("n"))), ["a", "pipe", "b", "space", "n"], "insert at " + String(position)));
  [-1, -99, 3, 1.5, NaN, undefined, null, "1", Infinity].forEach(position => {
    assert.deepStrictEqual(C.removeItem(m, 0, position), m, "remove at " + String(position));
    assert.deepStrictEqual(C.moveItem(m, 0, position, 0, 0), m, "move from " + String(position));
  });
  assert.deepStrictEqual(kinds(C.moveItem(m, 0, 2, 0, -1)), ["b", "a", "pipe"]);                         /* to: negative = the start */
  assert.deepStrictEqual(kinds(C.moveItem(m, 0, 0, 0, 1.5)), ["pipe", "b", "a"]);                        /* to: not an integer = the end */
  [-1, 1.5, "0", NaN].forEach(row => {
    assert.deepStrictEqual(C.insertWidget(m, row, 0, W("n")), m, "insert into row " + String(row));
    assert.deepStrictEqual(C.removeItem(m, row, 0), m, "remove from row " + String(row));
  });
});
check("insertWidget places a copy of the widget, not the caller's object", () => {
  const widget = W("n");
  const out = C.insertWidget(oneRow([]), 0, 0, widget);
  assert.notStrictEqual(out.rows[0].items[0], widget);
  assert.notStrictEqual(out.rows[0].items[0].atoms, widget.atoms);
  widget.atoms[0].label = "changed later";
  widget.id = "renamed";
  assert.deepStrictEqual(out.rows[0].items[0], W("n"));
});
check("the editor operations never throw: a manifest that is not an object gives the default manifest", () => {
  const cyclic = { version: 2, rows: [] }; cyclic.self = cyclic;
  [undefined, null, 7, "text", [], [oneRow([])], cyclic, { rows: 1n }].forEach(garbage => {
    assert.deepStrictEqual(C.insertWidget(garbage, 0, 0, W("n")), C.defaultManifest());
    assert.deepStrictEqual(C.removeItem(garbage, 0, 0), C.defaultManifest());
    assert.deepStrictEqual(C.moveItem(garbage, 0, 0, 0, 0), C.defaultManifest());
  });
  /* an object without usable rows is copied and left alone, as before */
  [{}, { rows: "x" }, { rows: [null] }, { rows: [{ budget: 5 }] }].forEach(odd => {
    assert.deepStrictEqual(C.insertWidget(odd, 0, 0, W("n")), odd);
    assert.deepStrictEqual(C.removeItem(odd, 0, 0), odd);
    assert.deepStrictEqual(C.moveItem(odd, 0, 0, 0, 0), odd);
  });
});
check("insertWidget inserts nothing when the widget is not an object", () => {
  const m = oneRow([W("a")]);
  const cyclic = { id: "loop" }; cyclic.self = cyclic;
  [null, undefined, 7, "widget", [W("n")], cyclic].forEach(notWidget =>
    assert.deepStrictEqual(C.insertWidget(m, 0, 1, notWidget), m, String(notWidget)));
});
check("newAtom returns null for an unknown kind and for a glyph object that is no inline set", () => {
  ["sep", "", undefined, null, "Label", 7].forEach(kind => assert.strictEqual(C.newAtom(kind, "x", SAMPLE), null, String(kind)));
  [{ on: "a.b" }, { on: "a.b", stops: "none" }, {}, []].forEach(notSet => assert.strictEqual(C.newAtom("glyph", notSet, SAMPLE), null, JSON.stringify(notSet)));
  assert.doesNotThrow(() => C.newAtom("label", { toString() { throw new Error("no text"); } }, SAMPLE));
  assert.doesNotThrow(() => C.newAtom("value", "cost.usd", undefined));
});
check("newAtom copies an inline glyph set and proposes its widest glyph", () => {
  const set = { on: "git.clean", stops: [{ is: true, glyph: "ok" }, { glyph: "dirty" }] };
  const atom = C.newAtom("glyph", set, SAMPLE);
  assert.deepStrictEqual(atom, { glyph: set, width: 5 });
  assert.notStrictEqual(atom.glyph, set);
  assert.notStrictEqual(atom.glyph.stops, set.stops);
  set.stops[0].glyph = "changed later";
  assert.strictEqual(atom.glyph.stops[0].glyph, "ok");
});
check("newAtom proposes one cell for a glyph set the catalog doesn't have", () => {
  assert.deepStrictEqual(C.newAtom("glyph", "nosuch", SAMPLE), { glyph: "nosuch", width: 1 });
  assert.deepStrictEqual(C.newAtom("glyph", "a-much-longer-unknown-set-name", SAMPLE).width, 1);
});
check("everything newAtom returns is an atom validateManifest accepts", () => {
  const refs = [["label", ""], ["label", "x"], ["value", "no.such"], ["glyph", "nosuch"], ["glyph", "medal"],
    ["glyph", { on: "a.b", stops: [] }], ["glyph", { on: "a.b" }], ["glyph", null], ["glyph", 7], ["other", "x"]];
  refs.forEach(([kind, ref], index) => {
    const atom = C.newAtom(kind, ref, SAMPLE);
    if (atom === null) return;
    assert.deepStrictEqual(C.validateManifest(C.insertWidget(C.defaultManifest(), 0, 0, { id: "w" + index, atoms: [atom] })), { ok: true }, kind + " " + JSON.stringify(ref));
  });
});
check("newAtom proposes the suggested width", () => {
  assert.strictEqual(C.newAtom("value", "context.percent", SAMPLE).width, C.suggestedWidth({ value: "context.percent" }, SAMPLE));
  assert.deepStrictEqual(C.newAtom("label", "ctx ", SAMPLE), { label: "ctx ", width: 4 });
  assert.deepStrictEqual(C.newAtom("glyph", "medal", SAMPLE), { glyph: "medal", width: 2 });
  assert.deepStrictEqual(C.newAtom("value", "cost.usd", SAMPLE), { value: "cost.usd", width: 8 });
});
check("a user width overrides the suggestion in the preview", () => {
  /* value atom suggested 4, set to 8 -> the widget prints 8 cells (D15) */
  const atom = C.newAtom("value", "context.percent", SAMPLE);
  assert.strictEqual(atom.width, 4);
  const narrow = C.insertWidget(oneRow([]), 0, 0, { id: "ctx", atoms: [atom] });
  assert.deepStrictEqual(C.previewRows(narrow, SAMPLE, 0), ["42% "]);
  const wide = C.insertWidget(oneRow([]), 0, 0, { id: "ctx", atoms: [Object.assign({}, atom, { width: 8 })] });
  assert.deepStrictEqual(C.previewRows(wide, SAMPLE, 0), ["42%     "]);
  assert.strictEqual(C.layoutBar(wide, () => SAMPLE, 0)[0].used, 8);
});
check("every widget the editor builds is a valid manifest", () => {
  let m = C.defaultManifest();
  ["label", "value", "glyph"].forEach((kind, index) => {
    const ref = { label: "hi", value: "cost.usd", glyph: "medal" }[kind];
    m = C.insertWidget(m, 0, index, { id: "w" + index, atoms: [C.newAtom(kind, ref, SAMPLE)] });
  });
  assert.deepStrictEqual(C.validateManifest(m), { ok: true });
});

/* 5. importing the shipped showcase and exporting it again changes nothing:
      the editor keeps the manifest itself as its model, unknown fields included */
check("the showcase round-trips through fromManifest and toManifest", () => {
  const showcase = JSON.parse(fs.readFileSync(DEFAULT_PATH, "utf8"));
  assert.deepStrictEqual(C.toManifest({ manifest: C.fromManifest(showcase).manifest }), showcase);
});

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
