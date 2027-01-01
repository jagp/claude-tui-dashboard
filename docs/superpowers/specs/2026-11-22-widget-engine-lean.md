# Widget engine, lean spec

**Date:** 2026-11-22 (ratified 2026-11-24; amended 2026-12-04: atoms; ratified 2026-12-05)
**Status:** Ratified through D21 (D21, the brackets decision, is the user's, 2026-12-05; D14–D19 amended 2026-12-04, corrected and
ratified with D20 by the user 2026-12-05, together with both *Claude's calls*
it raised: the catalog fixes each reading's ornament, and an atom without
`width` makes the manifest invalid). Commit 9a29654 (2026-12-05, after that ratification) added four more *Claude's calls*. One is **confirmed**: the contract adds ornaments from its catalog and sensors keep numbers (D14; user, 2026-12-09, choosing "catalog-fixed ornaments" over per-atom `before`/`after` strings). The other three were **confirmed** by the user on 2026-12-16 (grill Q10, all three accepted; see `docs/pending-decisions-2026-12-15-design.md`): the catalog lives in `statusline-contract.js` instead of `contract/catalog.json` (D18); an empty reading blanks its atom while labels always print (§5); one row walk in the contract (D20). Decisions are
the user's; calls left to Claude are marked *Claude's call* and can be
overridden.
**Replaces:** `2026-08-29-widget-engine-design.md` (the August draft) wherever
the two disagree. §7 lists the August sections that still apply. The July
v1 documents are archived (§9).

## 1. What it is

`statusline.js` splits into an **engine** (code) and a **manifest** (JSON).
The manifest is the bar, written down: rows of widgets and separators, in the
order they print. Each widget is a short string of **atoms**: fixed text, a
live value, or a glyph. The engine runs the sensors, draws each atom at its
width, and prints the rows exactly as listed. The **webapp** builds the same
manifest by clicking atoms together, and previews it with the same code
(`statusline-contract.js`).

The contract codifies **what widgets can do** (sensors, readings, glyph sets,
actions, separator types), never what a bar must say. Users type any label at
any width. The shipped default is one showcase bar among unlimited others
(D19).

Matching today's bar output is **not** a goal. The new contract defines the
output.

## 2. Decisions

| # | Decision |
|---|---|
| D1 | ~~`slot` is a sort key.~~ **Superseded by D16:** order is the order of the manifest's arrays. |
| D2 | The manifest is `~/.claude/dashboard.json` with `version: 2`. The plugin ships `dashboard.default.json`, used when the user has no manifest. *Claude's call:* the atom format keeps `version: 2`, because no v2 file has shipped yet. |
| D3 | `cluster` is a documentation label only. The engine ignores it. |
| D4 | A widget may read several sensors. There is no one-sensor rule. |
| D5 | **Hiding is opt-in, at two levels.** `hideAbsent` can be set on the manifest and on any widget; both default to off. A widget is hidden when *either* level is on: the two never cancel. With hiding off, a widget with no data shows the **placeholder**: a single animated glyph that means "collecting data" (§5). With hiding on, it shows blank space. Either way it occupies its full width. |
| D6 | **No smart layout.** The engine never inserts, collapses, reflows or drops anything. It prints the row's items in order, each at its width. (Amended by D17: separators are items too.) |
| D7 | **Exact width.** Every atom occupies exactly its width in terminal cells. Shorter content is padded with trailing spaces; longer content is cut to `width − 1` cells and ends with `…`. A widget's width is the sum of its atoms' widths. The webapp enforces each row's budget while the user builds the bar. |
| D8 | Keep this spec lean: anything not needed now is listed in §8. |
| D9 | **Several separator types.** The manifest defines named types; `space` and `pipe` ship. (Amended by D17: where they go is explicit.) |
| D10 | ~~The default manifest is today's statusline.~~ **Superseded by D19.** |
| D11 | **v1 is retired.** The engine reads only `version: 2`. Anything else (a missing file, bad JSON, another version) falls back to `dashboard.default.json`. |
| D12 | **One shared implementation.** Cell width, fitting, layout and validation live in `statusline/statusline-contract.js`, which the engine `require`s and the webapp loads with a `<script>` tag. §5.1 is its reference pseudocode, and the conformance vectors (§6) prove it against the terminal. |
| D13 | **Placeholder:** `◐ ◓ ◑ ◒`, dimmed, advancing once a second. Any frames can be configured. |
| D14 | **A widget is a string of atoms** (user, 2026-12-04). Three atom types: **`label`** (text the user typed, any length), **`value`** (a sensor reading, printed with its ornament), **`glyph`** (a sensor reading shown as a glyph from a glyph set: the August draft's "ramp"). The widget, not the atom, owns the tooltip and the click action. **A unit is part of its value** (user, 2026-12-05): the `%` in `42%` or the `$` in `$1.23` is an ornament (a mark that qualifies the number), not a label and not an atom. It prints inside the value atom, counts toward that atom's width, and nothing can be placed between the number and its ornament. Each reading's ornament comes from the catalog (D18) and is added by the shared contract when a `value` atom prints; sensors keep numeric readings as numbers, so glyph and color thresholds can still compare them. A reading the sensor already emits as text (`cost.usd` → `$3.42`) has no catalog ornament. |
| D15 | **The manifest states every width** (corrected by the user, 2026-12-05). Every atom carries `width`. The webapp proposes defaults (a `label`: its text's width; a `glyph`: the widest glyph in its set; a `value`: the catalog's suggested width for that reading, ornament included) and the user may override any of them. The engine reads widths and never works one out itself: if the catalog suggests 5 cells and the manifest says 8, the engine prints 8. Nothing caps a width; the only minimum is 1 cell. |
| D16 | **Order is array order.** A row is the array of its items; rows print in array order. No `row` or `slot` numbers. |
| D17 | **Separators are atoms the user places** (user, 2026-12-04). They sit between widgets in a row's items, can be strung together, added at the edges, changed, or deleted so two widgets abut. The engine inserts none. When the webapp adds a widget, it puts the manifest's default separator (`separator`, normally `space`) between the new widget and each neighbour; the user can then override or remove it. |
| D18 | **One functionality catalog** lists what can be placed. *Claude's call (2026-12-05):* it is the `CATALOG` constant in `statusline-contract.js`, because that file already reaches both the engine (deployed beside it) and the webapp (a `<script>` tag that works from `file://`); a separate JSON file would reach neither. `CATALOG` holds the glyph sets, each reading's ornament and suggested width, the click actions, and the separator types; the sensors, their readings and a sample of each stay in `contract/sensors.sample.json`. The webapp builds its atom buttons from both. Neither lists bars, labels or widths of a bar. |
| D19 | **The shipped default is a showcase** (user, 2026-12-04): the bar in the plugin's screenshots and demos, two rows within 150 cells, grouped by theme. Its layout choices are choices for that showcase, not limits on what users can build. Tests that pin its faces are tests of the showcase, not of the contract. |
| D20 | **The engine reproduces the webapp exactly** (user, 2026-12-05). The webapp's preview is the reference; the engine's output for the same manifest must match it cell for cell. *Claude's call:* one function in the shared contract walks the rows and resolves every item; the engine only adds colors and links to its result, and a test checks that the engine's output with escapes stripped equals the preview. The engine makes no layout decisions of its own: no inserted separators, no inferred widths, no reflow. Anything the user sees in the preview, including extra spacing they added for readability, comes from the manifest. **One named exception** (grill Q3, 2026-12-16): when the user's `dashboard.json` exists but is passed over (an old shape, or invalid), the engine starts the first line with a one-cell yellow ⚠ whose tooltip names the reason and points to the diagnose skill. The preview never shows it; for every other cell the rule holds. |
| D21 | **Brackets are ordinary characters** (user, 2026-12-05). There is no `button` dress. A bracket is text like any other (part of a glyph's face, a `label` atom, or a separator type's text); bracketing a link is an entirely optional convention, not a mechanism (user, 2026-12-09). It counts toward the declared width, so what the webapp previews is exactly what the engine prints. `dress` keeps one value, `link`, which styles a widget as a link and takes no cells. |

## 3. Manifest

```json
{
  "version": 2,
  "hideAbsent": false,
  "placeholder": { "frames": ["◐", "◓", "◑", "◒"], "color": "dim" },
  "separator": "space",
  "separators": {
    "space": { "text": " ",   "width": 1 },
    "pipe":  { "text": " │ ", "width": 3 }
  },
  "rows": [
    { "budget": 150, "items": [
      { "id": "badge", "atoms": [ { "glyph": "medal", "width": 2 }, { "glyph": "effort", "width": 1 } ],
        "tooltip": ["model", "{identity.model.name}"] },
      { "sep": "space" },
      { "id": "cost", "atoms": [ { "value": "cost.usd", "width": 8 } ] },
      { "sep": "pipe" },
      { "id": "context", "atoms": [ { "label": "ctx ", "width": 4 }, { "value": "context.percent", "width": 4 } ] },
      { "sep": "space" }, { "sep": "space" },
      { "id": "tokens", "atoms": [ { "label": "Σ ", "width": 2 }, { "value": "tokens.total", "width": 9 } ] }
    ] }
  ]
}
```

- **`separator`**: the default separator type the webapp inserts (D17). The engine never reads it.
- **`separators`**: named types, each with the text it prints and the cells it takes. `width` must equal the cell width of `text` (§5.1); validation checks this.
- **`rows[]`**: each has `budget` (cells, enforced by the webapp) and `items`, an array of widgets and separator items, printed in order.
- **Separator item**: `{ "sep": "<type>" }`.
- **Widget item**: `id` (unique), `atoms` (array), optional `tooltip`, `action`, `dress`, `hideAbsent`, `args` (per sensor, e.g. `{ "windows": { "key": "five_hour" } }`), `cluster` (a documentation label).
- **Atoms:**
  - Every atom has `width` (D15). The engine never computes one. *Claude's call, ratified 2026-12-05:* an atom without `width` makes the manifest invalid, so the engine falls back to the default (D11).
  - `{ "label": "text", "width": n, "color"?: c }`
  - `{ "value": "<sensor>.<reading>", "width": n, "color"?: c }`: prints the reading with its catalog ornament (`context.percent` → `42%`, `burn.rateText` → `4.2%/h`); the ornament counts toward `width` (D14). A reading the sensor already emits as text, such as `cost.usd` (`$1.23`), has no ornament.
  - `{ "glyph": "<glyph set id>", "width": n }` for a catalog set, or `{ "glyph": { "on": "<sensor>.<reading>", "stops": [...] }, "width": n }` inline (stops and matchers per August §5.4).
  - `color` is a color name (August §5.5) or a glyph set whose stops carry colors (*Claude's call*: this keeps "red under 20%" without an expression language).
- **Tooltips and actions** stay templates (August §5.3), reading `{<sensor>.<reading>}`: they are prose, not laid out, so they don't need atoms.
- Unknown fields are ignored by the engine and preserved by tooling.

### 3.1 The showcase (D19)

The shipped `dashboard.default.json` (user, 2026-12-05). Two rows, each `budget: 150`, grouped by theme, shown here rendered from `contract/sensors.sample.json` with each row's trailing padding trimmed (`│` = a `pipe` separator; one space between widgets = a `space` separator). A showcase, not a limit (D19): tests that pin these faces test the showcase.

```
row 1 (150 cells), the model, its spend, the session:
🏆● ▅ 42%  ⚠ │ 5h 77% 14:40 7d 77%  │ 🔋 4.2%/h → 18:40  │ Σ 96310     $3.42    $2.28/h   ⏱ 1h30m   🔥 4:12  │ dashboard-possibility  🐉 +120  -30
row 2 (141 cells), modes, the repo, links:
NORMAL 💭 ⚡ 🤖 reviewer     🎨 explanatory │ ⑂ f/dashboard-possibility-space   ↑2  ●3  ✚1     │ 🔗 PR #12     🚦 5/5    │ 📁 [📒] [📜] 12:05
```


Widths were widened on 2026-12-10 (user: "widen all eight") so realistic live values print uncut: a PR number to 6 digits, CI to `99/100` (one `ci.tally` reading, so no gap opens inside it), churn to `+99999-999999`, cache to `59:59`, a 12-character agent, git counts to 3 digits, tokens to 9 digits, cost to `$9999.99`. The git widget leads with a green `✔` when the repo is clean (user, 2026-12-10), so it is never blank inside a repo.

A showcase widget with no data shows the placeholder (user, 2026-12-10: "make it a setting, but default to spinner circles"). The setting is D5's `hideAbsent`, off in the showcase at both levels; turning it on for the bar or for one widget blanks those cells instead. The showcase sets it on no widget.

The stamp closing row 2 is `stale.hm`, hours and minutes (user, 2026-12-09); the sensor's `stamp` keeps its seconds for the tooltip.

`[📒]` and `[📜]` are one glyph atom each: the showcase writes an inline glyph set whose stop carries the whole face, brackets included, so they vanish with the glyph (D21; user, 2026-12-09). The catalog's own sets stay bare.

Declared widths, in order. Row 1: badge 3, gauge 6, trap 1, 5h window 12, 7d window 7, burn 18, tokens 11, cost 8, spend 9, clock 9, cache 8, session 22, pet 2, churn 13. Row 2: vim 6, thinking 2, fast 2, agent 15, style 14, branch 32, git 15, PR 13, CI 9, cwd 2, logs 4, transcript 4, stale 5. Dropped from today's four rows: `account`, `repo`, `issues`, `base`, `dirs`, `usage-na`. They stay buildable: from their sensors' readings, with a value atom where the reading is already text, otherwise with an inline glyph set (the catalog keeps no set for them).

**Marks that vanish with their value:** a mark that means nothing without its reading (`↑ ● ✚` in git, `🤖` before the agent, `🎨` before the style, `⑂` before the branch) is a **glyph atom** whose set has a `present: true` stop carrying the mark and a catch-all stop with `glyph: ""`. It is never a label, because labels always print (§5). Units on numbers stay ornaments.

## 4. Layout (the engine/webapp sync contract)

For each row, in array order: print each item in order (a widget at its width, §5; a separator as its text), then join the rows with newlines. A row with no items prints no line. That's the whole layout. A row's width is the sum of its items' widths, and the webapp keeps it `≤ budget`.

## 5. Rendering one widget

- **Atoms in order**, each at exactly its width (D7). A cut through a 2-cell grapheme is filled with a space so the total stays exact.
- **No data:** a widget is *absent* when every sensor its atoms read is absent. An absent widget renders the placeholder's current frame across its whole width, or blank space when hidden (D5). If only some of its sensors are absent, or a present sensor's reading is empty (`null`, missing or `""`), *Claude's call:* each atom that reads it prints as blank cells of its width, ornament included, and every other atom prints normally. Labels always print. (This replaces the August draft's "drop the whole fragment" rule, which shifted text inside a widget.)
- **Animation:** the frame is `frames[floor(now / 1 s) mod frames.length]`.
- **Readings are plain text.** Escape sequences and control characters are stripped from every reading before it is measured.
- **Errors:** a widget whose rendering throws is treated as absent. The engine as a whole never throws and always prints (§5.2).

### 5.1 Cell width (reference pseudocode)

Both implementations follow this exactly. ANSI escape sequences (colors, OSC 8
links) are stripped before measuring.

```
cellWidth(text):
  total = 0
  for each grapheme g in text            # Intl.Segmenter, granularity "grapheme"
    total += graphemeWidth(g)
  return total

graphemeWidth(g):
  if g contains a code point with Emoji_Presentation
     or Regional_Indicator, or contains U+FE0F        -> 2
  if g's first code point is East Asian Wide or Fullwidth -> 2
  if g is only zero-width code points
     (combining marks, U+200B–U+200D, U+FE00–U+FE0F)  -> 0
  otherwise                                           -> 1
```

`Intl.Segmenter` and Unicode property escapes exist in Node ≥ 20 and in
current browsers, so neither side needs a library. The East Asian Wide and
Fullwidth test is a short, fixed list of code-point ranges; the list is
stored under the `eastAsianWide` key of `cell-width.vectors.json` and
copied into the one shared implementation (`statusline-contract.js`, which
the engine and the webapp both load). (Flags are two regional indicators and
keycaps are `digit + FE0F + 20E3`; neither is `Extended_Pictographic` with
presentation, which is why the first rule tests presentation directly.) *Claude's call:* the vectors, not the prose, are the
tiebreaker if the two ever disagree.

### 5.2 Constraints carried from the v1 plan

- The engine never throws and always prints. Any internal failure falls back to simpler output: a broken widget becomes absent, a broken manifest falls back to the default.
- No npm dependencies. Plain Node, CommonJS, built-in modules only.
- Paths under `~/.claude` can be redirected by environment variable (`DASHBOARD_JSON` for the manifest) so tests never touch the real home directory.
- Link actions keep the tip/do URI rule and the handler's allowlist; nothing in the manifest can add a new verb.

## 6. Tests

Tests pin this contract, not today's output.

- **Engine:** items print in array order, separators exactly where placed (none added, strings of them and edge separators allowed); each atom type at its width (label from its text or `width`, value from `width`, glyph from its set); padding and overflow truncation, including a cut through a 2-cell grapheme; the placeholder across a whole absent widget and its frame selection; hiding at manifest level, widget level, and both (a widget cannot un-hide); a partly absent widget blanks only the atoms that read the missing sensor; multi-sensor widgets; fallback to the default manifest on a missing, corrupt, or v1 file; never throws.
- **Catalog:** every glyph set in the `CATALOG` constant of `statusline-contract.js` validates, and every sensor's sample readings match what the engine's sensor returns on the fixtures.
- **Conformance vectors:** one shared file, `cell-width.vectors.json`, of `[text, expectedWidth]` pairs covering ASCII, combining marks, CJK, single emoji, emoji with U+FE0F, ZWJ sequences, flags, and text wrapped in ANSI colors and OSC 8 links. The engine's tests (`tests/engine.tests.js`) run every vector.
- **Webapp:** `tests/webapp/contract.tests.js` runs no vectors. It checks that `index.html` loads the shared contract once and keeps no copy or redefinition of its names, that its embedded sample readings equal `contract/sensors.sample.json`, that the editor operations (`insertWidget`, `removeItem`, `moveItem`, `newAtom`) work, that the shipped showcase survives import then export, and that the page's own scripts, run in node against a stub document, draw the contract's `previewRows` and handle export, import, the read-outs, a failed save and a failed copy. Layout and CSS need a browser.
- **Layout vectors:** a second shared file of small manifests with their expected row widths, run by the engine tests, so the engine's output and the contract's layout arithmetic (the webapp calls the same functions) are checked against the same cases.

## 7. Still in force from the August draft

| August section | Status |
|---|---|
| §5.3 templates and placeholders | in force for tooltips and actions only; labels are atoms (D14) |
| §5.4 ramps, stops, matchers | in force as glyph sets (D14); a glyph set is a ramp |
| §5.5 colors and dress | in force, except the `button` dress (D21) |
| §5.6 the tip/do link URI | in force |
| §7 sensor catalog | in force; "absent" now means placeholder (or hidden, D5); `windows` with `args.key: "*"` is retired |
| §6.1 tick | in force |
| §3 glossary | in force, except the entries voided below |

**Void:** clusters as structure (§5.1 layout, the `Cluster` class), `glue`,
`show`, `fill`, twins, flex items, §6.3 layout, §6.4 fill, §8 v1
compatibility, §10 fidelity, the "80-check suite stays green" invariant, and
assumptions A1, A3 and A5.

## 8. Not built (recorded)

- A new `add-widget` skill that works on any row (waits for the engine; the
  August-era branch is archived as the tag `archive/add-widget-skill`).
- Per-session state snapshots with history (task 3 of the July plan, never
  built).
- The long-term verb catalog, Layer B bridges, and Mission Control from the
  July design spec (archived, §9).

## 9. Archived v1 documents

Moved to `docs/superpowers/archive/` on 2026-11-24, each with a header saying
so:

- `2026-07-11-claude-dashboard-design.md`: the v1 design. Its constraints are
  carried in §5.2; its long-term vision is recorded in §8.
- `2026-07-11-dashboard-v1.md`: the v1 implementation plan. Everything but
  task 3 shipped in a different form as v1.0 and v1.1.0.
