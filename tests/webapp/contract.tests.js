#!/usr/bin/env node
/* WEBAPP CONTRACT TESTS
   Purpose: check that the webapp runs on the shared widget-engine rules and
   keeps no copy of its own.

   The rules live in one file,
   plugins/claude-tui-dashboard/statusline/statusline-contract.js, which both
   the statusline and the webapp load. Its behaviour is tested once, in
   plugins/claude-tui-dashboard/tests/engine.tests.js. This file checks only
   what is webapp-only, without a browser and without dependencies:
     1. index.html loads the shared file (once, by the right relative path)
     2. index.html does not redefine any of its names:
        2a/2b  no second declaration (by regex over the page text)
        2c     no assignment to a shared name: window.X =, globalThis.X =,
               self.X =, a bare X =, Object.defineProperty / Object.assign
               on the global object
        2d     every free identifier of the page's scripts is declared in
               the page, a listed browser global, or an EXPORTED shared name
               (a typo, or a name the shared file keeps private, fails)
     3. the page's embedded copies match their files (contract/
        sensors.sample.json, statusline/dashboard.default.json), and its color
        list matches the colors the engine paints
     4. the editor operations only the webapp calls (insertWidget, removeItem,
        moveItem, newAtom), which live in the shared file so they run here
     5. the shipped showcase survives import then export unchanged
     6. the page's own scripts, run in node (vm) against a stub document:
        the preview it draws for the shipped showcase is the contract's own
        row walk; export, import (replace and add), the per-atom
        read-outs, the failed-save notice and the failed-copy message
     7. what the page works out itself where the engine is the judge, compared
        with the engine: colors and underlines, the sample's 7-day window, and
        every sample link on all three platforms
     8. undo and redo, starting from the default bar, choosing a platform, a
        page without its contract file, and the folder webapp/build.js makes

   What this file does NOT prove (browser.tests.js does): layout and CSS,
   focus and keyboard behaviour, and event wiring beyond the handlers
   sections 6 and 8 call directly. Checks 2c and 2d read the page with a small
   scanner (scanScript below), not a JavaScript parser: 2d treats a name
   declared anywhere in the page as declared everywhere in it.

   Run: node tests/webapp/contract.tests.js */
"use strict";
const fs = require("fs");
const path = require("path");
const assert = require("assert");
const vm = require("vm");
const os = require("os");
const { spawnSync } = require("child_process");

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

/* 2c, 2d. A scanner for the page's scripts, enough to list its identifiers.
   scanScript(source) -> [{ type: "name" | "punct", text }] with comments,
   strings and regex literals removed:
     1. // and block comments are skipped
     2. a quoted string is skipped whole (backslash escapes honoured); a
        template literal too, and one with a ${...} part is refused, because
        code inside it would go unread
     3. a "/" starts a regex literal when the token before it cannot end a
        value (an operator, an opening bracket, a keyword such as return);
        it runs to the next unescaped "/" outside a [...] class
     4. a word is a "name" token; anything else is one "punct" token, with
        "=>", "===", "!==", "==", "!=", "<=", ">=", "?." and "..." kept whole
        so that a lone "=" always means assignment */
function scanScript(source) {
  const tokens = [];
  const regexMayFollow = () => {
    const last = tokens[tokens.length - 1];
    if (!last) return true;
    if (last.type === "name") return ["return", "typeof", "case", "in", "of", "new", "delete", "void", "throw", "else"].includes(last.text);
    return ![")", "]", "}"].includes(last.text);
  };
  let at = 0;
  while (at < source.length) {
    const character = source[at], pair = source.slice(at, at + 2);
    if (/\s/.test(character)) { at++; continue; }
    if (pair === "//") { at = source.indexOf("\n", at); if (at === -1) at = source.length; continue; }
    if (pair === "/*") { at = source.indexOf("*/", at) + 2; continue; }
    if (character === '"' || character === "'" || character === "`") {
      let end = at + 1;
      while (end < source.length && source[end] !== character) end += source[end] === "\\" ? 2 : 1;
      if (character === "`" && source.slice(at, end).includes("${")) throw new Error("scanScript does not read template literals with ${...}");
      tokens.push({ type: "punct", text: "\"\"" });                 /* a string: a value, never a name */
      at = end + 1;
      continue;
    }
    if (character === "/" && regexMayFollow()) {
      let end = at + 1, inClass = false;
      while (end < source.length && (inClass || source[end] !== "/")) {
        if (source[end] === "\\") end++;
        else if (source[end] === "[") inClass = true;
        else if (source[end] === "]") inClass = false;
        end++;
      }
      end++;
      while (/[a-z]/.test(source[end] || "")) end++;                /* flags */
      tokens.push({ type: "punct", text: "\"\"" });
      at = end;
      continue;
    }
    const word = /^[A-Za-z_$][\w$]*/.exec(source.slice(at, at + 80));
    if (word) { tokens.push({ type: "name", text: word[0] }); at += word[0].length; continue; }
    const number = /^\d[\w.]*/.exec(source.slice(at, at + 40));
    if (number) { tokens.push({ type: "punct", text: "0" }); at += number[0].length; continue; }
    const operator = ["===", "!==", "...", "=>", "==", "!=", "<=", ">=", "?."].find(text => source.startsWith(text, at)) || character;
    tokens.push({ type: "punct", text: operator });
    at += operator.length;
  }
  return tokens;
}

const KEYWORDS = ("break case catch class const continue default delete do else false finally for function get if in instanceof let new null of return static super switch this throw true try typeof undefined var void while").split(" ");

/* freeNames(tokens) -> the names a script reads or calls without declaring
   them, unique, in first-seen order.
     used     = a name that is not a keyword, not a property (after "." or
                "?."), not an object key (after "{" or "," and before ":"),
                and not a class method's own name (see declared)
     declared = any name the script declares anywhere:
                after const / let / var / function / class / catch(
                in a destructuring pattern after const / let / var
                a further declarator: after "," and before a lone "="
                a parameter: before "=>", or anywhere inside the (...) that
                  closes just before "=>" or just before a "{" that opens a
                  function or method body
                a class method's name: a name followed by (...) and "{"
   Declared is by name, not by scope: enough to catch a name nothing in the
   page defines, which is what 2d is for. */
function freeNames(tokens) {
  const text = index => (tokens[index] ? tokens[index].text : "");
  const isName = index => !!tokens[index] && tokens[index].type === "name" && !KEYWORDS.includes(tokens[index].text);
  const declared = new Set();
  const methodNames = new Set();                                   /* token indexes of method names */
  /* the index of the "(" matching the ")" at closeIndex */
  const openOf = closeIndex => {
    let depth = 0;
    for (let index = closeIndex; index >= 0; index--) {
      if (text(index) === ")") depth++;
      if (text(index) === "(" && --depth === 0) return index;
    }
    return -1;
  };
  const declareBetween = (from, to) => { for (let index = from; index < to; index++) if (isName(index) && text(index - 1) !== "." && text(index - 1) !== ":" ) declared.add(text(index)); };
  tokens.forEach((token, index) => {
    if (token.type === "name" && ["const", "let", "var"].includes(token.text)) {
      if (text(index + 1) === "[" || text(index + 1) === "{") {    /* a pattern: every name up to its "=" */
        let end = index + 1;
        while (end < tokens.length && text(end) !== "=") end++;
        declareBetween(index + 1, end);
      } else declared.add(text(index + 1));
    }
    if (token.type === "name" && ["function", "class"].includes(token.text) && isName(index + 1)) declared.add(text(index + 1));
    if (isName(index) && text(index - 1) === "," && text(index + 1) === "=") declared.add(token.text);
    if (isName(index) && text(index + 1) === "=>") declared.add(token.text);
    if (token.text === ")" && (text(index + 1) === "=>" || text(index + 1) === "{")) {
      const open = openOf(index), before = text(open - 1);
      const isControl = ["if", "for", "while", "switch", "catch"].includes(before);
      if (before === "catch" || !isControl) {
        /* "{" after ")" : a function or method body unless it follows a control keyword */
        if (text(index + 1) === "=>" || before === "function" || before === "catch" || (tokens[open - 1] && tokens[open - 1].type === "name" && !KEYWORDS.includes(before)) || text(open - 2) === "function") {
          declareBetween(open + 1, index);
          if (text(index + 1) === "{" && isName(open - 1) && text(open - 2) !== "function" && text(open - 2) !== "." && text(open - 2) !== "new") methodNames.add(open - 1);
        }
      }
    }
  });
  const free = [];
  tokens.forEach((token, index) => {
    if (!isName(index) || methodNames.has(index)) return;
    if (text(index - 1) === "." || text(index - 1) === "?.") return;
    if (text(index + 1) === ":" && (text(index - 1) === "{" || text(index - 1) === ",")) return;
    if (!declared.has(token.text) && !free.includes(token.text)) free.push(token.text);
  });
  return free;
}

const SHARED_SOURCE = fs.readFileSync(SHARED_PATH, "utf8").replace(/\r\n/g, "\n");
const PAGE_SCRIPTS = [...html.matchAll(/<script>([\s\S]*?)<\/script>/g)].map(match => match[1]);
const PAGE_TOKENS = scanScript(PAGE_SCRIPTS.join("\n;\n"));
const SHARED_EXPORTS = Object.keys(require(SHARED_PATH));
/* every top-level name of the shared file, exported or kept to itself */
const SHARED_TOP_LEVEL = [...SHARED_SOURCE.matchAll(/^(?:async\s+)?(?:function\*?|const|let|var|class)\s+([A-Za-z_$][\w$]*)/gm)].map(match => match[1]);
/* what the page takes from the browser and the language, and nothing else */
const BROWSER_GLOBALS = ("document window localStorage navigator URL Blob Date JSON Math Number String Object Array Set Map Error " +
  "Boolean Promise Intl setTimeout clearTimeout setInterval").split(" ");

check("the scanner reads strings, comments and regex literals as the page writes them", () => {
  const names = source => scanScript(source).filter(token => token.type === "name").map(token => token.text);
  assert.deepStrictEqual(names("a(\"b c\", 'd', /[&<>\"']/g) // e\n/* f */ g"), ["a", "g"]);
  assert.deepStrictEqual(names("x = y / z / w"), ["x", "y", "z", "w"]);                  /* division, not a regex */
  assert.deepStrictEqual(names("s.split(/\\s+/).filter(Boolean)"), ["s", "split", "filter", "Boolean"]);
  assert.throws(() => scanScript("`a ${b}`"));
});
check("the free-name check reports a name nothing defines, and spares declared ones", () => {
  const free = source => freeNames(scanScript(source));
  assert.deepStrictEqual(free("const a = 1, b = 2; function f(c, d) { return noSuchName(a + b + c + d); }"), ["noSuchName"]);
  assert.deepStrictEqual(free("class V { render() { const { e, g } = this.h; return [e, g].map(item => deepCopy(item)); } }"), ["deepCopy"]);
  assert.deepStrictEqual(free("const o = { key: value1, other: cond ? yes : no }; o.prop.deep(arg);"), ["value1", "cond", "yes", "no", "arg"]);
  assert.deepStrictEqual(free("try { run(); } catch (error) { for (const x of list) if (x) error(x); }"), ["run", "list"]);
});
check("index.html uses only its own names, browser globals and exported shared names", () => {
  const unknown = freeNames(PAGE_TOKENS).filter(name => !BROWSER_GLOBALS.includes(name) && !SHARED_EXPORTS.includes(name));
  assert.deepStrictEqual(unknown, [], "names nothing defines for the page (shared names must be exported): " + unknown.join(", "));
  /* and the check is not vacuous: the page does call the contract */
  ["layoutBar", "resolveWidget", "validateManifest", "insertWidget", "newAtom"].forEach(name =>
    assert.ok(PAGE_TOKENS.some(token => token.type === "name" && token.text === name), "the page never names " + name));
});
check("index.html never assigns to a shared name", () => {
  const scripts = PAGE_SCRIPTS.join("\n");
  const shared = SHARED_TOP_LEVEL.concat(SHARED_EXPORTS);
  /* through the global object: window.X =, globalThis["X"] =, self.X = */
  const viaGlobal = [...scripts.matchAll(/\b(?:window|globalThis|self)\s*(?:\.\s*([A-Za-z_$][\w$]*)|\[\s*["'`]([^"'`]+)["'`]\s*\])\s*=(?!=)/g)].map(match => match[1] || match[2]);
  assert.deepStrictEqual(viaGlobal.filter(name => shared.includes(name)), []);
  assert.ok(viaGlobal.includes("actionmoji"), "the pattern should at least see the page's own window.actionmoji =");
  /* a computed name can't be read here, and neither can a bulk write: none at all */
  assert.ok(!/\b(?:window|globalThis|self)\s*\[(?!\s*["'`])/.test(scripts), "computed write or read on the global object");
  assert.ok(!/Object\s*\.\s*(?:defineProperty|defineProperties|assign)\s*\(\s*(?:window|globalThis|self)\b/.test(scripts), "Object.defineProperty / assign on the global object");
  /* a bare X = (the shared functions are plain globals, so this would replace one) */
  const bare = PAGE_TOKENS.filter((token, index) => token.type === "name" && shared.includes(token.text) &&
    PAGE_TOKENS[index + 1] && PAGE_TOKENS[index + 1].text === "=" && !(PAGE_TOKENS[index - 1] && PAGE_TOKENS[index - 1].text === ".")).map(token => token.text);
  assert.deepStrictEqual(bare, []);
});

/* 3. preview data: the page's SAMPLE_READINGS equals the shared sample file */
check("SAMPLE_READINGS matches sensors.sample.json", () => {
  const m = html.match(/const SAMPLE_READINGS = (\{[\s\S]*?\n\});/);
  assert.ok(m, "SAMPLE_READINGS not found in index.html");
  const file = JSON.parse(fs.readFileSync(path.join(ROOT, "plugins", "claude-tui-dashboard", "contract", "sensors.sample.json"), "utf8"));
  delete file.$comment;
  assert.deepStrictEqual(JSON.parse(m[1]), file, "the copy differs from its file; run: node webapp/sync.js");
});

check("DEFAULT_BAR matches dashboard.default.json", () => {
  const m = html.match(/const DEFAULT_BAR = (\{[\s\S]*?\n\});/);
  assert.ok(m, "DEFAULT_BAR not found in index.html");
  assert.deepStrictEqual(JSON.parse(m[1]), JSON.parse(fs.readFileSync(path.join(ROOT, "plugins", "claude-tui-dashboard", "statusline", "dashboard.default.json"), "utf8")), "the copy differs from its file; run: node webapp/sync.js");
});

/* 3b. the color names the page offers are the ones the engine paints. The
       engine keeps its table to itself (statusline.js exports neither `C` nor
       sgrPair), so this reads it from the source: the keys of `const C = {...}`
       plus the "dim" that sgrPair handles by name. The page's list is read
       the same way, from its `const COLOR_NAMES = [...]` line. */
check("COLOR_NAMES matches the colors the engine paints", () => {
  const engine = fs.readFileSync(path.join(ROOT, "plugins", "claude-tui-dashboard", "statusline", "statusline.js"), "utf8").replace(/\r\n/g, "\n");
  const table = engine.match(/^const C = \{([^}]*)\};/m);
  assert.ok(table, "the engine's color table (const C = {...}) was not found");
  assert.ok(/color === "dim"/.test(engine), "the engine no longer handles \"dim\" by name");
  const painted = [...table[1].matchAll(/([A-Za-z]+)\s*:/g)].map(match => match[1]).concat(["dim"]);
  const offered = html.match(/const COLOR_NAMES = (\[[^\]]*\]);/);
  assert.ok(offered, "COLOR_NAMES not found in index.html");
  assert.deepStrictEqual(JSON.parse(offered[1]).slice().sort(), painted.slice().sort());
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

/* 6. the page's own scripts, run in node.
      bootPage(options) -> a vm context that has loaded, in the page's order,
      the shared file and then every inline <script> of index.html, exactly
      as a browser's one global scope would (classic scripts, shared top-level
      names). The browser is a stub: enough for the scripts to load and for
      `new App()` to draw once.
        document   every selector gives a stub element (one per selector, so
                   a test can read back what the page wrote to "#bar")
        storage    a Map; options.saved seeds the autosave; options.storageFull
                   makes every write throw, as a full quota does
        clock      Date.now() is pinned (placeholder frames move by the second)
        timers     never fire
      options.before: script text run after the shared file and before the
      page's scripts (used to prove a tampered global would be caught).
      Values come out of the context as JSON (pageValue), so they compare
      with deepStrictEqual against values made here. */
const NOW = 5000;
function bootPage(options) {
  options = options || {};
  const elements = new Map();
  const stubElement = () => ({
    hidden: false, innerHTML: "", textContent: "", value: "", className: "", disabled: false, dataset: {}, options: [], sheet: { cssRules: [], insertRule() {} },
    setAttribute() {}, removeAttribute() {}, getAttribute() { return null; }, addEventListener() {},
    querySelector() { return null; }, querySelectorAll() { return []; }, contains() { return false; }, closest() { return null; },
    focus() {}, select() {}
  });
  const elementFor = selector => { if (!elements.has(selector)) elements.set(selector, stubElement()); return elements.get(selector); };
  const stored = new Map(options.saved ? [["actionmoji.v2", typeof options.saved === "string" ? options.saved : JSON.stringify(options.saved)]] : []);
  const sandbox = {
    document: {
      activeElement: null, documentElement: stubElement(),
      querySelector: elementFor, getElementById: id => elementFor("#" + id), querySelectorAll: () => [],
      addEventListener() {}, contains: () => true, execCommand: () => options.copyWorks === true
    },
    localStorage: {
      getItem: key => (stored.has(key) ? stored.get(key) : null),
      setItem: (key, value) => { if (options.storageFull) throw new Error("QuotaExceededError"); stored.set(key, String(value)); },
      removeItem: key => { stored.delete(key); }
    },
    navigator: {}, URL: { createObjectURL: () => "blob:stub", revokeObjectURL() {} }, Blob: function Blob() {},
    setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1
  };
  sandbox.window = sandbox;
  const context = vm.createContext(sandbox);
  vm.runInContext("Date.now = () => " + NOW + ";", context);
  vm.runInContext(SHARED_SOURCE, context, { filename: "statusline-contract.js" });
  if (options.before) vm.runInContext(options.before, context);
  PAGE_SCRIPTS.forEach((script, index) => vm.runInContext(script, context, { filename: "index.html script " + (index + 1) }));
  return { context, element: elementFor, stored };
}
/* pageValue(page, "expression", ...args): the expression's value inside the
   page; the arguments are visible there as `args` (passed in as JSON) */
function pageValue(page, expression, ...args) {
  page.context.__args = JSON.stringify(args);
  const json = vm.runInContext("(() => { const args = JSON.parse(__args); return JSON.stringify(" + expression + "); })()", page.context);
  return json === undefined ? undefined : JSON.parse(json);
}
/* the terminal rows a drawn "#bar" holds: each line's aria-label, and the
   same line read back out of its cell boxes (both must be the row's text) */
const unescapeHtml = text => text.replace(/&(amp|lt|gt|quot|#39);/g, (whole, name) => ({ amp: "&", lt: "<", gt: ">", quot: '"', "#39": "'" }[name]));
function drawnRows(page) {
  /* only spans inside a line, so its first </div> is its end */
  const lines = [...page.element("#bar").innerHTML.matchAll(/<div class="bar__line" role="img" aria-label="([^"]*)">([\s\S]*?)<\/div>/g)];
  return { labels: lines.map(line => unescapeHtml(line[1])), cells: lines.map(line => unescapeHtml(line[2].replace(/<[^>]*>/g, ""))) };
}
const SHOWCASE = JSON.parse(fs.readFileSync(DEFAULT_PATH, "utf8"));
const savedBar = manifest => ({ schemaVersion: 3, manifest, log: [], selectedId: null, targetRow: 0 });

check("the page's scripts load and boot in node, on the shared file's exports", () => {
  const page = bootPage();
  assert.strictEqual(pageValue(page, "typeof actionmoji"), "object");
  assert.deepStrictEqual(pageValue(page, "SAMPLE_READINGS"), (() => { const sample = Object.assign({}, SAMPLE); delete sample.$comment; return sample; })());
  assert.deepStrictEqual(pageValue(page, "actionmoji.manifest"), C.fromManifest(C.defaultManifest()).manifest);
});
/* The bar's rows as the engine joins them: the contract's row walk, each
   widget with the readings its own args ask for. (previewRows takes one set of
   readings for the whole bar, so it cannot show two rate-limit windows.) The
   7-day numbers are written out here, not taken from the page. */
const SEVEN_DAY = { count: 2, key: "seven_day", short: "7d", used: 61.2, remaining: 39, resetStamp: "8/5 19:20" };
const readingsOf = def => Object.assign({}, SAMPLE, def.args && def.args.windows && def.args.windows.key === "seven_day" ? { windows: SEVEN_DAY } : {});
const contractRows = manifest => C.layoutBar(manifest, readingsOf, NOW).filter(row => row.items.length)
  .map(row => row.items.map(item => (item.kind === "widget" ? item.widget.text : item.text)).join(""));
check("the preview the page draws for the shipped showcase is the contract's row walk", () => {
  const expected = contractRows(SHOWCASE);
  assert.match(expected[0], /5h 77% 14:40 7d 39%/);
  /* where no widget has args, that is previewRows itself */
  const noArgs = JSON.parse(JSON.stringify(SHOWCASE), (key, value) => (key === "args" ? undefined : value));
  noArgs.rows[0].items = noArgs.rows[0].items.filter(item => !/^window-/.test(item.id));
  assert.deepStrictEqual(pageValue(bootPage(), "previewLines(args[0], " + NOW + ")", noArgs), C.previewRows(noArgs, SAMPLE, NOW));
  assert.ok(expected.length >= 2 && expected.every(row => row.trim() !== ""), "the showcase should print rows");
  const page = bootPage({ saved: savedBar(SHOWCASE) });
  assert.deepStrictEqual(pageValue(page, "previewLines(actionmoji.manifest, " + NOW + ")"), expected);
  assert.deepStrictEqual(drawnRows(page), { labels: expected, cells: expected });
  /* and a row the page did not make up: change the bar, draw again */
  const oneWidget = C.insertWidget(C.defaultManifest(), 0, 0, { id: "ctx", atoms: [{ label: "ctx ", width: 6 }, { value: "context.percent", width: 5 }] });
  const second = bootPage({ saved: savedBar(oneWidget) });
  assert.deepStrictEqual(drawnRows(second).labels, ["ctx   42%  "]);
});
check("a tampered or padded preview would be seen (the two checks above are not vacuous)", () => {
  const expected = contractRows(SHOWCASE);
  /* what a page with this script run before its own draws, or null when it fails to boot */
  const drawnWith = before => { try { return drawnRows(bootPage({ saved: savedBar(SHOWCASE), before })).labels; } catch (error) { return null; } };
  assert.deepStrictEqual(drawnWith(""), expected);
  /* a page that replaced a contract function for itself */
  assert.notDeepStrictEqual(drawnWith("window.layoutBar = () => [];"), expected);
  assert.notDeepStrictEqual(drawnWith("window.resolveWidget = (def) => ({ state: 'ok', text: '?'.repeat(widgetWidth(def)), segments: [], padding: 0, uri: '' });"), expected);
  /* a page that pads the contract's rows */
  assert.notDeepStrictEqual(drawnWith("const realRows = layoutBar; window.layoutBar = (...all) => realRows(...all).map(row => Object.assign(row, { items: row.items.concat([{ kind: 'sep', text: ' ' }]) }));"), expected);
});
check("the page exports the state's manifest: the showcase comes back unchanged", () => {
  const page = bootPage({ saved: savedBar(SHOWCASE) });
  assert.deepStrictEqual(JSON.parse(pageValue(page, "exportText(actionmoji.state)")), SHOWCASE);
  assert.deepStrictEqual(pageValue(page, "actionmoji.exportBlockers()"), []);
});
check("import, replace mode: the file becomes the bar; a bad file changes nothing", () => {
  const page = bootPage();
  const bar = oneRow([W("mine")]);
  const result = pageValue(page, "importManifest(args[0], args[1], true)", bar, JSON.stringify(SHOWCASE));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(C.toManifest({ manifest: result.manifest }), SHOWCASE);
  assert.deepStrictEqual(result.renamed, []);
  assert.strictEqual(pageValue(page, "importManifest(args[0], '   ', true)", bar).ok, false);
  assert.match(pageValue(page, "importManifest(args[0], '{not json', false)", bar).message, /not JSON/);
  assert.match(pageValue(page, "importManifest(args[0], args[1], false)", bar, JSON.stringify({ version: 1, rows: [] })).message, /version must be 2/);
});

/* Q1 (grill 2026-12-16): an action outside the allowlist still imports, but
   the import result names it so the page can warn; the showcase has none */
check("import: actions that can never be links are reported, not rejected", () => {
  const page = bootPage();
  const bar = C.defaultManifest();
  assert.deepStrictEqual(pageValue(page, "importManifest(args[0], args[1], true)", bar, JSON.stringify(SHOWCASE)).dropped, []);
  const file = { version: 2, rows: [{ budget: 20, items: [
    { id: "evil", action: "search-ms:query=x", atoms: [{ label: "x", width: 1 }] },
    { id: "fine", action: "https://x.com", atoms: [{ label: "y", width: 1 }] }] }] };
  const result = pageValue(page, "importManifest(args[0], args[1], true)", bar, JSON.stringify(file));
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.dropped, [{ id: "evil", action: "search-ms:query=x" }]);
});

/* import, add mode (the page's addRowsBelow): the bar's rows and the imported
   rows must each print exactly as they did on their own */
const withTypes = (manifest, separators) => Object.assign(manifest, { separators });
const addBelow = (bar, file) => pageValue(bootPage(), "importManifest(args[0], args[1], false)", bar, JSON.stringify(file));
function assertPrintsAsBefore(bar, file, merged) {
  const rows = manifest => C.layoutBar(manifest, () => SAMPLE, NOW).map(row => row.items.map(item => (item.kind === "widget" ? item.widget.text : item.text)).join(""));
  assert.deepStrictEqual(rows(merged), rows(C.fromManifest(bar).manifest).concat(rows(C.fromManifest(file).manifest)));
  assert.deepStrictEqual(C.validateManifest(C.toManifest({ manifest: merged })), { ok: true });
}
check("import, add mode: a clashing separator type comes in under a new name and prints as in its file", () => {
  const bar = withTypes(oneRow([W("a"), { sep: "pipe" }, W("b")]), { space: { text: " ", width: 1 }, pipe: { text: " │ ", width: 3 } });
  const file = withTypes(oneRow([W("a"), { sep: "pipe" }, W("c"), { sep: "space" }, W("d")]), { space: { text: " ", width: 1 }, pipe: { text: "<<>>", width: 4 } });
  const result = addBelow(bar, file);
  assert.strictEqual(result.ok, true);
  assert.deepStrictEqual(result.renamed, [{ from: "pipe", to: "pipe-2" }]);
  assert.deepStrictEqual(result.manifest.separators, { space: { text: " ", width: 1 }, pipe: { text: " │ ", width: 3 }, "pipe-2": { text: "<<>>", width: 4 } });
  assert.deepStrictEqual(kinds(result.manifest, 0), ["a", "pipe", "b"]);
  assert.deepStrictEqual(kinds(result.manifest, 1), ["a-2", "pipe-2", "c", "space", "d"]);        /* same definition: reused as is */
  assert.deepStrictEqual(C.previewRows(result.manifest, SAMPLE, NOW), ["a │ b", "a<<>>c d"]);
  assertPrintsAsBefore(bar, file, result.manifest);
});
check("import, add mode: a fresh type name avoids every name either side uses", () => {
  const bar = withTypes(oneRow([W("a"), { sep: "pipe" }, W("b"), { sep: "pipe-2" }, W("e")]), { pipe: { text: "|", width: 1 }, "pipe-2": { text: "!", width: 1 } });
  const file = withTypes(oneRow([W("c"), { sep: "pipe" }, W("d"), { sep: "pipe-3" }, W("f")]), { pipe: { text: "::", width: 2 }, "pipe-3": { text: "#", width: 1 } });
  const result = addBelow(bar, file);
  assert.deepStrictEqual(result.renamed, [{ from: "pipe", to: "pipe-4" }]);
  assertPrintsAsBefore(bar, file, result.manifest);
});
check("import, add mode: types that are not written in a file still print as they did", () => {
  /* the file places "pipe" without defining it (the catalog's " │ "); the bar defines its own */
  const bar = withTypes(oneRow([W("a"), { sep: "pipe" }, W("b")]), { pipe: { text: "/", width: 1 } });
  const file = withTypes(oneRow([W("c"), { sep: "pipe" }, W("d"), { sep: "dot" }, W("e")]), { dot: { text: "·", width: 1 } });
  const result = addBelow(bar, file);
  assert.deepStrictEqual(result.renamed, [{ from: "pipe", to: "pipe-2" }]);
  assert.deepStrictEqual(result.manifest.separators["pipe-2"], { text: " │ ", width: 3 });
  assertPrintsAsBefore(bar, file, result.manifest);
  /* the other way round: the bar places a type it doesn't define, the file defines it differently */
  const result2 = addBelow(file, bar);
  assert.deepStrictEqual(result2.renamed, [{ from: "pipe", to: "pipe-2" }]);
  assertPrintsAsBefore(file, bar, result2.manifest);
});
check("import, add mode: a clashing type no imported row places is left behind; the inputs are not changed", () => {
  const bar = withTypes(oneRow([W("a"), { sep: "pipe" }, W("b")]), { pipe: { text: "|", width: 1 } });
  const file = withTypes(oneRow([W("c")]), { pipe: { text: "::", width: 2 }, extra: { text: "+", width: 1 } });
  const barBefore = JSON.stringify(bar);
  const result = addBelow(bar, file);
  assert.deepStrictEqual(result.renamed, []);
  assert.deepStrictEqual(Object.keys(result.manifest.separators), ["pipe", "extra"]);              /* a new name comes along */
  assert.strictEqual(JSON.stringify(bar), barBefore);
  assertPrintsAsBefore(bar, file, result.manifest);
  /* the showcase below itself: every id renamed, no type renamed, both halves print the same */
  const twice = addBelow(SHOWCASE, SHOWCASE);
  assert.deepStrictEqual(twice.renamed, []);
  assertPrintsAsBefore(SHOWCASE, SHOWCASE, twice.manifest);
});

/* 7. the engine as the judge.
      askEngine(platform, script, input) -> what the script prints as JSON, run
      in a node of its own: the engine settles its link platform once, when it
      is loaded. In the script, `engine` is statusline.js and `input` the data. */
const ENGINE_PATH = path.join(ROOT, "plugins", "claude-tui-dashboard", "statusline", "statusline.js");
function askEngine(platform, script, input) {
  const run = spawnSync(process.execPath, ["-e", "const engine = require(process.argv[1]); const input = JSON.parse(require('fs').readFileSync(0, 'utf8')); process.stdout.write(JSON.stringify((() => { " + script + " })()));", ENGINE_PATH],
    { input: JSON.stringify(input), encoding: "utf8", env: Object.assign({}, process.env, { CLAUDECTL_PLATFORM: platform }), maxBuffer: 1 << 26 });
  assert.strictEqual(run.status, 0, run.stderr);
  return JSON.parse(run.stdout);
}
const LINK_PLATFORMS = ["windows", "unix", "other"];
/* painted(text) -> { uri, look: [[character, color, underlined], ...] } from the
   engine's escape codes: a small terminal that knows the codes sgrPair writes.
   A blank cell's color cannot be seen, so only its underline is kept. */
function painted(ansi) {
  const names = { 31: "red", 32: "green", 33: "yellow", 35: "magenta", 36: "cyan" };
  let color = "", dim = false, line = false, uri = "", at = 0;
  const look = [];
  while (at < ansi.length) {
    const link = /^\x1b\]8;;([^\x1b]*)\x1b\\/.exec(ansi.slice(at)), codes = /^\x1b\[([\d;]*)m/.exec(ansi.slice(at));
    if (link) { uri = uri || link[1]; at += link[0].length; continue; }
    if (codes) {
      const list = codes[1].split(";").map(Number);
      while (list.length) {
        const code = list.shift();
        if (code === 38) { list.shift(); color = "256:" + list.shift(); }
        else if (names[code]) color = names[code];
        else if (code === 39) color = "";
        else if (code === 2 || code === 22) dim = code === 2;
        else if (code === 4 || code === 24) line = code === 4;
        else throw new Error("a code this test does not know: " + code);
      }
      at += codes[0].length;
      continue;
    }
    look.push([ansi[at], ansi[at] === " " ? "" : dim ? "dim" : color, line]);
    at++;
  }
  return { uri, look };
}
check("every character has the color and underline the engine prints, on all three platforms", () => {
  /* the shipped bar, plus the corners it leaves out: every dress and color, blanks at both ends, a name nobody knows */
  const label = (text, width, color) => Object.assign({ label: text, width }, color === undefined ? {} : { color });
  const corners = ["", "red", "dim", "256:0", "256:143", "256:231", "256:255", "nosuch", "context-heat", "256:{session.hue}"].flatMap(color => [
    { id: "a", atoms: [label("x y", 5, color)] },
    { id: "b", tooltip: "tip", atoms: [label("x y", 5, color)] },
    { id: "c", dress: "link", action: "{pr.url}", atoms: [label(" ", 2, color), label("x y", 5, color), label("z", 1, "green"), label("", 2, color)] },
    { id: "d", dress: "link", action: "claudectl://copy/x", atoms: [label("copy", 4, color)] }]);
  const defs = SHOWCASE.rows.flatMap(row => row.items.filter(item => !item.sep)).concat(corners);
  const page = bootPage();
  let colored = 0, underlined = 0;
  LINK_PLATFORMS.forEach(platform => {
    const readings = pageValue(page, "args[0].map(def => sampleFor(def, args[1]))", defs, platform);
    const printed = askEngine(platform, "return input.defs.map((def, index) => engine.renderWidget(def, {}, input.readings[index], " + NOW + "));", { defs, readings });
    const drawn = pageValue(page, "args[0].map(def => { const widget = resolveWidget(def, {}, sampleFor(def, args[1]), " + NOW + ", args[1]); return { uri: widget.uri, text: widget.text, paint: widgetPaint(widget) }; })", defs, platform);
    defs.forEach((def, index) => {
      const look = drawn[index].text.split("").map((character, at) => {
        const paint = drawn[index].paint[at] || { color: "", link: false };
        if (paint.color) colored++;
        if (paint.link) underlined++;
        return [character, character === " " ? "" : paint.color, paint.link];
      });
      assert.deepStrictEqual({ uri: drawn[index].uri, look }, painted(printed[index]), platform + ", widget " + def.id + " " + JSON.stringify(def.atoms));
    });
  });
  assert.ok(colored > 300 && underlined > 100, "colored " + colored + ", underlined " + underlined + ": too few to prove anything");
});
check("256:N is the fixed palette terminals share", () => {
  const rules = pageValue(bootPage(), "xtermRules()");
  assert.strictEqual(rules.length, 256);
  const colorOf = index => /color: ([^;]+);/.exec(rules[index])[1];
  assert.ok(rules.every((rule, index) => rule.startsWith('.cell[data-color="256:' + index + '"] {')));
  assert.deepStrictEqual([16, 21, 143, 196, 231, 232, 255].map(colorOf),
    ["rgb(0,0,0)", "rgb(0,0,255)", "rgb(175,175,95)", "rgb(255,0,0)", "rgb(255,255,255)", "rgb(8,8,8)", "rgb(238,238,238)"]);
});
check("the sample's two rate-limit windows are what the engine's sensor reads from the fixture session", () => {
  const payload = JSON.parse(fs.readFileSync(path.join(ROOT, "plugins", "claude-tui-dashboard", "tests", "fixtures", "full.json"), "utf8"));
  const asked = [{}, { key: "five_hour" }, { key: "seven_day" }, { key: "nosuch" }];
  const read = askEngine("windows", "return input.asked.map(args => engine.SENSORS.windows(input.payload, args));", { asked, payload });
  const shown = pageValue(bootPage(), "args[0].map(key => sampleFor({ args: { windows: key } }, 'windows').windows)", asked);
  /* the stamp is a local time, so only its shape can be compared */
  const shape = window => (window && window.resetStamp ? Object.assign({}, window, { resetStamp: window.resetStamp.replace(/\d+/g, "0") }) : window);
  assert.deepStrictEqual(shown.map(shape), read.map(shape));
  assert.deepStrictEqual(pageValue(bootPage(), "[undefined, {}, { args: 'x' }, { args: { windows: 7 } }].map(def => sampleFor(def, 'windows').windows)"), [0, 0, 0, 0].map(() => ({ count: 2 })));
});
check("every sample link and folder is what the engine makes on that platform", () => {
  const page = bootPage();
  LINK_PLATFORMS.forEach(platform => {
    const sample = pageValue(page, "sampleFor({}, args[0])", platform);
    const payload = { session_id: sample.session.id, session_name: sample.session.name, transcript_path: sample.transcript.path,
      workspace: { current_dir: sample.workspace.path, repo: { owner: sample.workspace.repoOwner, name: sample.workspace.repoName } },
      worktree: { path: sample.workspace.path, branch: sample.workspace.branch, name: sample.workspace.wtName, original_branch: sample.workspace.baseBranch } };
    const read = askEngine(platform, "return ['workspace', 'transcript', 'session'].map(id => engine.SENSORS[id](input, {}));", payload);
    assert.deepStrictEqual(sample.workspace, read[0], platform);
    assert.deepStrictEqual(sample.transcript, read[1], platform);
    assert.strictEqual(sample.session.copyHint, read[2].copyHint, platform);
    /* nothing of Windows is left in the others */
    if (platform !== "windows") assert.ok(!/C:|C--|\\/.test(JSON.stringify(sample).replace(/\\"/g, "")), platform + " still names a Windows folder");
  });
  assert.strictEqual(pageValue(page, "sampleFor({}, 'unix').workspace.pathUrl"), "claudectl://open/home/you/Projects/my-repo");
  assert.strictEqual(pageValue(page, "sampleFor({}, 'other').workspace.pathUrl"), "file:///home/you/Projects/my-repo");
});

/* 8. what the page does with the bar */
check("undo and redo: a change is a step, a burst of typing is one, picking a widget is none", () => {
  const page = bootPage();
  const run = script => vm.runInContext(script, page.context);
  const bar = () => pageValue(page, "actionmoji.manifest");
  const steps = () => pageValue(page, "[actionmoji.undone.length, actionmoji.redone.length]");
  const empty = bar();
  run("actionmoji.undo(); actionmoji.redo();");                    /* nothing to go to: nothing happens */
  assert.deepStrictEqual(bar(), empty);
  run("actionmoji.addAtom('value', 'cost.usd');");
  const one = bar();
  assert.deepStrictEqual(steps(), [1, 0]);
  run("actionmoji.mutate(state => { state.selectedId = null; }); actionmoji.mutate(state => { state.platform = 'other'; });");
  assert.deepStrictEqual(steps(), [1, 0]);
  /* typing: the same field within the gap joins, after a pause or in another field it does not */
  const type = (field, value, at) => run("Date.now = () => " + at + "; document.activeElement = " + field + "; actionmoji.mutate(state => { state.manifest.rows[0].budget = " + value + "; }, { live: true });");
  run("var fieldA = document.querySelector('#a'), fieldB = document.querySelector('#b');");
  type("fieldA", 1, 10000); type("fieldA", 12, 10400); type("fieldA", 120, 10800);
  assert.deepStrictEqual(steps(), [2, 0]);
  type("fieldA", 121, 20000); type("fieldB", 122, 20100);
  assert.deepStrictEqual(steps(), [4, 0]);
  run("actionmoji.undo(); actionmoji.undo();");
  assert.strictEqual(bar().rows[0].budget, 120);
  run("actionmoji.undo();");
  assert.deepStrictEqual(bar(), one);
  run("actionmoji.undo();");
  assert.deepStrictEqual(bar(), empty);
  assert.deepStrictEqual(steps(), [0, 4]);
  assert.deepStrictEqual(JSON.parse(page.stored.get("actionmoji.v2")).manifest, empty, "what undo shows is what is saved");
  run("actionmoji.redo();");
  assert.deepStrictEqual(bar(), one);
  assert.strictEqual(pageValue(page, "actionmoji.state.platform"), "other", "the platform is not part of the bar");
  run("actionmoji.addAtom('label', 'x');");                         /* a new change ends the way forward */
  assert.deepStrictEqual(steps(), [2, 0]);
});
check("start from default: the shipped bar, exported unchanged; it asks only when something would be lost", () => {
  const page = bootPage();
  vm.runInContext("var asked = 0, answer = true; window.confirm = () => { asked++; return answer; }; actionmoji.startDefault();", page.context);
  assert.deepStrictEqual(JSON.parse(pageValue(page, "exportText(actionmoji.state)")), SHOWCASE);
  assert.strictEqual(pageValue(page, "asked"), 0);
  vm.runInContext("actionmoji.mutate(state => { state.manifest.rows.pop(); }); answer = false; actionmoji.startDefault();", page.context);
  assert.deepStrictEqual(pageValue(page, "[asked, actionmoji.manifest.rows.length]"), [1, 1]);
  /* the page's own copy is never the one being edited */
  assert.strictEqual(pageValue(page, "DEFAULT_BAR.rows.length"), SHOWCASE.rows.length);
});
check("a rate-limit value brings its window along, so the terminal prints what its button showed", () => {
  const page = bootPage();
  vm.runInContext("actionmoji.addAtom('value', 'windows.remaining');", page.context);
  assert.deepStrictEqual(pageValue(page, "actionmoji.selected().widget.args"), { windows: { key: "five_hour" } });
  assert.match(pageValue(page, "previewLines(actionmoji.manifest, " + NOW + ")")[0], /^77%/);
  const named = pageValue(page, "(() => { const def = { args: { windows: { key: 'seven_day' }, other: 1 } }; nameWindow(def, { value: 'windows.used' }); return def.args; })()");
  assert.deepStrictEqual(named, { windows: { key: "seven_day" }, other: 1 });
  assert.strictEqual(pageValue(page, "(() => { const def = {}; nameWindow(def, { value: 'windows.count' }); nameWindow(def, { value: 'cost.usd' }); nameWindow(def, { label: 'windows.used' }); return def.args === undefined; })()"), true);
});
check("the platform starts as the browser's own, and a saved choice wins", () => {
  const page = bootPage();
  const guesses = [
    [{ platform: "Win32", userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)" }, "windows"],
    [{ userAgentData: { platform: "Windows" } }, "windows"],
    [{ platform: "MacIntel", userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)" }, "unix"],
    [{ platform: "Linux x86_64", userAgent: "Mozilla/5.0 (X11; Linux x86_64)" }, "unix"],
    [{ platform: "iPhone", userAgent: "Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X)" }, "unix"],
    [{}, "windows"]];
  guesses.forEach(([nav, expected]) => assert.strictEqual(pageValue(page, "guessPlatform(args[0])", nav), expected, JSON.stringify(nav)));
  assert.strictEqual(pageValue(bootPage({ saved: Object.assign(savedBar(SHOWCASE), { platform: "other" }) }), "actionmoji.state.platform"), "other");
  assert.strictEqual(pageValue(bootPage({ saved: Object.assign(savedBar(SHOWCASE), { platform: "amiga" }) }), "actionmoji.state.platform"), "windows");
  assert.deepStrictEqual(pageValue(page, "PLATFORMS.map(entry => entry[0])"), LINK_PLATFORMS);
});
check("without the contract file the page says so and starts nothing", () => {
  const elements = new Map(), attributes = {};
  const elementFor = id => { if (!elements.has(id)) elements.set(id, { hidden: true, textContent: "" }); return elements.get(id); };
  const context = vm.createContext({ document: {
    getElementById: elementFor, querySelector: () => ({ src: "https://host/statusline-contract.js" }),
    documentElement: { setAttribute: (name, value) => { attributes[name] = value; }, getAttribute: name => (name in attributes ? attributes[name] : null) } } });
  const thrown = PAGE_SCRIPTS.map(script => { try { vm.runInContext(script, context); return null; } catch (error) { return error.message; } });
  assert.deepStrictEqual(thrown, [null, null, "Moodline stopped: see the message on the page"]);
  assert.strictEqual(attributes["data-stopped"], "missing");
  assert.deepStrictEqual([elementFor("stopped-missing").hidden, elementFor("stopped-old").hidden], [false, true]);
  assert.strictEqual(elementFor("stopped-where").textContent, "https://host/statusline-contract.js");
  assert.ok(/id="stopped-missing"[^>]*\bhidden\b/.test(html) && /id="stopped-old"[^>]*\bhidden\b/.test(html), "the messages must start hidden in the markup");
});
check("the page asks no other site for anything", () => {
  const loads = [...html.matchAll(/(?:\ssrc=|\shref=|url\()["']?([^"')\s>]+)/g)].map(match => match[1]).filter(address => !/^(data:|#)/.test(address));
  assert.deepStrictEqual(loads.filter(address => /^(https?:)?\/\//.test(address)), []);
  loads.forEach(address => assert.ok(fs.existsSync(path.join(path.dirname(HTML_PATH), address)), address + " does not exist"));
});

/* Size limits. They are the contract's (validateManifest); what is checked
   here is that every way into the page asks it before anything is laid out,
   and that the page then holds the bar it had. A bar this wide takes minutes
   to draw, so a missing check shows as a hang. */
const HUGE = 1000000;
const wideBar = () => ({ version: 2, rows: [{ budget: 10, items: [{ id: "wide", atoms: [{ label: "x", width: HUGE }] }] }] });
const contractRefuses = manifest => { const check = C.validateManifest(manifest); assert.strictEqual(check.ok, false, "the contract has no size limit"); return check.reason; };
check("an oversized bar is refused by every import, with the contract's reason", () => {
  const reason = contractRefuses(wideBar()), page = bootPage();
  [true, false].forEach(replace => {
    const result = pageValue(page, "importManifest(args[0], args[1], args[2])", C.defaultManifest(), JSON.stringify(wideBar()), replace);
    assert.deepStrictEqual(result, { ok: false, message: "import rejected:\n  ! " + reason });
  });
  assert.match(pageValue(page, "importManifest(args[0], ' '.repeat(2000000) + '{}', true)", oneRow([])).message, /over 1 MB/);
  /* each fits, the two together do not: rows are added until the contract stops it */
  const bar = C.fromManifest(oneRow([W("a")])).manifest;
  const row = index => ({ budget: 150, items: [W("r" + index)] });
  while (bar.rows.length < 5000 && C.validateManifest(bar).ok) bar.rows.push(row(bar.rows.length));
  assert.ok(bar.rows.length < 5000, "the contract does not limit the number of rows");
  bar.rows.pop();
  const both = pageValue(page, "importManifest(args[0], args[1], false)", bar, JSON.stringify(oneRow([W("z")])));
  assert.strictEqual(both.ok, false);
  assert.match(both.message, /with its rows below yours/);
});
check("a bar with too much text or far too deep a nesting is refused, narrow as it is", () => {
  const page = bootPage(), bar = C.defaultManifest();
  const one = widget => JSON.stringify({ version: 2, rows: [{ budget: 10, items: [Object.assign({ id: "a", atoms: [{ label: "x", width: 1 }] }, widget)] }] });
  const refusal = text => pageValue(page, "importManifest(args[0], args[1], true)", bar, text).message;
  assert.match(refusal(one({ atoms: [{ label: "e" + "\u0301".repeat(200000), width: 1 }] })), /larger than \d+ characters/);
  assert.match(refusal(one({}).replace('"id"', '"tooltip":' + "[".repeat(20000) + '"x"' + "]".repeat(20000) + ',"id"')), /nested more than 40 deep/);
  assert.strictEqual(refusal(one({ tooltip: ["a", ["b", ["c"]]] })), undefined);
});
check("an edit over the limits is taken back: nothing saved, nothing to undo, the reason on screen", () => {
  const page = bootPage({ saved: savedBar(SHOWCASE) });
  const before = page.stored.get("actionmoji.v2");
  const kept = pageValue(page, "actionmoji.mutate(state => { state.manifest.rows[0].items[0].atoms[0].width = " + HUGE + "; actionmoji.note('widened'); })");
  assert.strictEqual(kept, false);
  assert.deepStrictEqual(pageValue(page, "toManifest(actionmoji.state)"), SHOWCASE);
  assert.deepStrictEqual(pageValue(page, "[actionmoji.undone.length, actionmoji.state.log.length]"), [0, 0]);
  assert.strictEqual(page.stored.get("actionmoji.v2"), before);
  assert.match(page.element("#status").textContent, /^not changed: /);
  assert.strictEqual(page.element("#status").dataset.tone, "err");
});
check("a saved bar that can't be opened is set aside with the reason, and the page starts empty", () => {
  const empty = C.fromManifest(C.defaultManifest()).manifest;
  /* saved by a page without the limit, and too deep to be written out again */
  const deep = JSON.stringify(savedBar(oneRow([W("a")]))).replace('"id"', '"tooltip":' + "[".repeat(20000) + '"x"' + "]".repeat(20000) + ',"id"');
  const cases = [
    [savedBar(wideBar()), contractRefuses(wideBar()), JSON.stringify(wideBar(), null, 2)],
    [{ schemaVersion: 2, widgets: [1] }, "older version", JSON.stringify({ schemaVersion: 2, widgets: [1] })],
    ["{not json", "could not be read", "{not json"],
    [deep, "nested more than 40 deep", deep]];
  cases.forEach(([saved, reason, text]) => {
    const page = bootPage({ saved });
    assert.deepStrictEqual(pageValue(page, "actionmoji.manifest"), empty);
    assert.strictEqual(page.element("#rescue").hidden, false);
    assert.ok(page.element("#rescue-text").textContent.includes(reason), page.element("#rescue-text").textContent);
    assert.ok(!page.stored.has("actionmoji.v2"), "the next load would meet it again");
    assert.strictEqual(JSON.parse(page.stored.get("actionmoji.v2.aside")).text, text);
    vm.runInContext("window.confirm = () => true; actionmoji.rescueDiscard(); actionmoji.renderAll();", page.context);
    assert.strictEqual(page.element("#rescue").hidden, true);
    assert.ok(!page.stored.has("actionmoji.v2.aside"));
  });
  assert.strictEqual(bootPage({ saved: savedBar(SHOWCASE) }).element("#rescue").hidden, true);
});
check("a saved bar that passes the check but can't be drawn does not stop the page", () => {
  const page = bootPage({ saved: savedBar(SHOWCASE), before: "const realLayout = layoutBar; window.layoutBar = (manifest, ...rest) => { if (manifest.rows[0].items.length) throw new Error('too deep'); return realLayout(manifest, ...rest); };" });
  assert.match(page.element("#rescue-text").textContent, /could not be drawn \(too deep\)/);
  assert.deepStrictEqual(JSON.parse(JSON.parse(page.stored.get("actionmoji.v2.aside")).text), SHOWCASE);
});

/* the folder for hosting: complete, on its own, and safe to run again */
check("webapp/build.js makes a folder that needs nothing outside it", () => {
  const work = fs.mkdtempSync(path.join(os.tmpdir(), "moodline-build-"));
  const run = (...args) => spawnSync(process.execPath, [path.join(ROOT, "webapp", "build.js"), ...args], { encoding: "utf8", cwd: work });
  try {
    const out = path.join(work, "site");
    fs.mkdirSync(out);
    fs.writeFileSync(path.join(out, "CNAME"), "mine");
    assert.strictEqual(run("--out", "site").status, 0);
    const page = fs.readFileSync(path.join(out, "index.html"), "utf8");
    const version = JSON.parse(fs.readFileSync(path.join(ROOT, "plugins", "claude-tui-dashboard", ".claude-plugin", "plugin.json"), "utf8")).version;
    assert.ok(page.includes('id="version" title="the plugin version this page was built from">v' + version + "</span>"), "the version is not on the page");
    assert.ok(!page.includes("../"), "the page still points outside its folder");
    assert.ok(!/<!--\/?\s?build:/.test(page), "a build mark is left");
    [...page.matchAll(/(?:<script src="|url\(")([^"]+)"/g)].map(match => match[1].replace(/\?.*/, "")).forEach(name => assert.ok(fs.existsSync(path.join(out, name)), name + " is missing"));
    assert.deepStrictEqual(fs.readFileSync(path.join(out, "statusline-contract.js")), fs.readFileSync(SHARED_PATH));
    assert.strictEqual(fs.readFileSync(path.join(out, "CNAME"), "utf8"), "mine", "a file of the host's was touched");
    /* its security policy names what the page has and nothing more */
    const policy = /<meta http-equiv="Content-Security-Policy" content="([^"]+)">/.exec(page);
    assert.ok(policy && policy.index < page.indexOf("<style>"), "the policy must come before what it governs");
    const rules = Object.fromEntries(policy[1].split("; ").map(rule => [rule.split(" ")[0], rule.split(" ").slice(1)]));
    const hashes = tag => [...page.matchAll(new RegExp("<" + tag + ">([\\s\\S]*?)</" + tag + ">", "g"))].map(match => "'sha256-" + require("crypto").createHash("sha256").update(match[1]).digest("base64") + "'");
    assert.strictEqual(hashes("script").length, 3);
    assert.deepStrictEqual(rules, { "default-src": ["'none'"], "script-src": ["'self'"].concat(hashes("script")), "style-src": hashes("style"), "font-src": ["'self'"], "img-src": ["data:"],
      "connect-src": ["'none'"], "object-src": ["'none'"], "base-uri": ["'none'"], "form-action": ["'none'"] });
    assert.ok(!page.includes("\r"), "a browser hashes LF text");
    /* again, with an address */
    assert.strictEqual(run("--out", "site", "--url", "https://example.com/bar/?a=1&b=2").status, 0);
    assert.ok(fs.readFileSync(path.join(out, "index.html"), "utf8").includes('<link rel="canonical" href="https://example.com/bar/?a=1&amp;b=2">'));
    /* refused, and the source is as it was */
    [["--out", path.join(ROOT, "webapp")], ["--out", path.dirname(SHARED_PATH)], ["--url", "http://example.com"], ["--url", "nonsense"], ["--out"], ["site"], ["--deploy", "x"]].forEach(args => {
      const refused = run(...args);
      assert.strictEqual(refused.status, 1, args.join(" "));
      assert.match(refused.stderr, /^build stopped: /);
    });
    assert.strictEqual(fs.readFileSync(HTML_PATH, "utf8").replace(/\r\n/g, "\n"), html);
  } finally { fs.rmSync(work, { recursive: true, force: true }); }
});

/* the widget editor's per-atom read-out: each atom's cells of the WHOLE
   widget's text, never the atom resolved as a widget of its own */
check("an atom's read-out is its slice of what the whole widget prints", () => {
  const page = bootPage();
  const faces = def => pageValue(page, "atomTexts(args[0], resolveWidget(args[0], actionmoji.manifest, SAMPLE_READINGS, " + NOW + ").text)", def);
  const whole = def => C.resolveWidget(def, C.defaultManifest(), SAMPLE, NOW);
  /* a partly absent widget: "nosuch" has no readings, "cost" has. Alone, the
     first atom would show the placeholder; in the widget it prints blank. */
  const partly = { id: "w", atoms: [{ value: "nosuch.reading", width: 3 }, { label: "$", width: 2 }, { value: "cost.usd", width: 6 }] };
  assert.strictEqual(whole(partly).state, "ok");
  assert.deepStrictEqual(faces(partly), ["   ", "$ ", "$3.42 "]);
  assert.strictEqual(C.resolveWidget({ id: "w", atoms: [partly.atoms[0]] }, C.defaultManifest(), SAMPLE, NOW).state, "placeholder");
  /* wide glyphs, a cut, and a wholly absent widget: the slices always join to the widget's text */
  const others = [
    { id: "w", atoms: [{ label: "日本語", width: 4 }, { glyph: "medal", width: 2 }, { label: "abcdef", width: 3 }] },
    { id: "w", atoms: [{ value: "nosuch.a", width: 1 }, { value: "nosuch.b", width: 1 }, { value: "nosuch.c", width: 4 }] },
    { id: "w", atoms: [{ label: "e\u0301x", width: 2 }, { label: "", width: 3 }] }
  ];
  others.concat([partly]).forEach(def => {
    const texts = faces(def);
    assert.strictEqual(texts.length, def.atoms.length);
    assert.strictEqual(texts.join(""), whole(def).text, JSON.stringify(def.atoms));
  });
  assert.strictEqual(faces(others[0])[0], "日… ");                 /* a cut through a 2-cell grapheme: …, then a space */
  assert.strictEqual(faces(others[0])[2], "ab…");
  assert.deepStrictEqual(faces(others[0]).map(text => C.cellWidth(text)), [4, 2, 3]);
});

/* failures the page must say out loud */
check("a failed autosave shows the notice, and a later good save clears it", () => {
  const full = bootPage({ storageFull: true });
  assert.strictEqual(full.element("#save-warning").hidden, false, "the stub starts unhidden; boot must not touch it");
  full.element("#save-warning").hidden = true;                      /* as the page's markup has it */
  vm.runInContext("actionmoji.mutate(() => {});", full.context);
  assert.strictEqual(full.element("#save-warning").hidden, false);
  assert.strictEqual(full.stored.size, 0);
  const fine = bootPage();
  fine.element("#save-warning").hidden = false;
  vm.runInContext("actionmoji.mutate(() => {});", fine.context);
  assert.strictEqual(fine.element("#save-warning").hidden, true);
  assert.ok(fine.stored.has("actionmoji.v2"));
  assert.ok(/id="save-warning"[^>]*\bhidden\b/.test(html), "the notice must start hidden in the markup");
});
check("copy says it failed when neither the clipboard nor the copy command worked", () => {
  const failed = bootPage({ copyWorks: false });
  vm.runInContext("actionmoji.copyExport();", failed.context);
  assert.strictEqual(failed.element("#status").dataset.tone, "err");
  assert.match(failed.element("#status").textContent, /copy failed/);
  const worked = bootPage({ copyWorks: true });
  vm.runInContext("actionmoji.copyExport();", worked.context);
  assert.strictEqual(worked.element("#status").dataset.tone, "ok");
});

console.log(pass + " passed, " + fail + " failed");
process.exit(fail ? 1 : 0);
