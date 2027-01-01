# Moodline: build your statusline

A WYSIWYG bench for the claude-tui-dashboard statusline. You build each
widget from **atoms** (fixed text, a live sensor reading, or a glyph), give
every atom a width in terminal cells, place the widgets and separators on
rows, and export a `dashboard.json`.

The page edits the same `dashboard.json` (`version: 2`) manifest that the
statusline engine reads. It previews the bar with the engine's own layout
rules and cell-width algorithm, so what you see in the preview is what the
terminal prints. The full manifest rules are in
[`docs/superpowers/specs/2026-11-22-widget-engine-lean.md`](../docs/superpowers/specs/2026-11-22-widget-engine-lean.md);
where this README and the spec disagree, the spec wins.

## Terms

- **Atom**: the smallest piece of a widget. Exactly one of a **label** (text
  you type), a **value** (a sensor reading such as `cost.usd`, printed with
  its unit), or a **glyph** (one glyph picked by a reading from a glyph set).
  Every atom has a width in terminal cells and may have a color.
- **Widget**: a string of atoms printed left to right, with an optional
  tooltip and click action. Its width is the sum of its atoms' widths.
- **Separator**: an item you place between widgets (`space`, `pipe`, or a type
  you define). Nothing adds one for you at render time.
- **Row**: widgets and separators in the order you place them, with a
  **budget**, the most cells the row may occupy.
- **Preview**: the rows as the terminal prints them, from sample readings.
- **Export**: the current bar as a `dashboard.json` manifest. **Import**: load
  one back in.

## Who runs it

The webapp is **one public web page**, published by this project from its own
domain. People who use the plugin open that page; they don't download, build or
run anything. It works in a current browser on a computer, a tablet or a phone.
Its address is <https://claude-tui-dashboard.jagp.me/>.

This folder is the page's source, for people working on the project. See
[Work on the page](#work-on-the-page) and [Publish it](#publish-it).

The page asks no other site for anything. Its two typefaces are in `fonts/`
(SIL Open Font License, texts beside them), and your bar never leaves the
browser.

State autosaves to `localStorage` on every change and restores on load. When
the browser cannot save (its storage is full or blocked), a notice at the top
says the bar will be gone when the page reloads and points to **Export**: copy
the JSON or download `dashboard.json` to keep it. A saved bar the page cannot
open (too big, damaged, or from an older version) is set aside, not deleted: a
notice names the reason and offers to put it in the import box, download it,
or discard it. A
**skin** menu in the header switches the page's color scheme.

The preview uses **sample readings**
(`plugins/claude-tui-dashboard/contract/sensors.sample.json`), not your live
session, so you can see how an atom fills its width before you export.

## Work on the page

For maintainers and contributors only. Open `webapp/index.html` in a browser;
there is no server to start. Keep the whole repository together: the source
loads one shared script,
`../plugins/claude-tui-dashboard/statusline/statusline-contract.js` (see
[Tests](#tests)).

## Publish it

For the maintainer. The page and the plugin are released together, and nothing
needs doing by hand: Cloudflare Pages (project `claude-tui-dashboard`) is
connected to this repository and publishes the page whenever `main` changes,
which only a release does. It runs this command and serves `webapp/dist/`:

```bash
node webapp/build.js --url https://claude-tui-dashboard.jagp.me/
```

This writes `webapp/dist/`: the page, the contract file, the fonts and their
licenses. The page's title shows
the plugin version it was built from. `--url` adds the page's address to its
link-preview tags and changes nothing else; `--out <folder>` writes somewhere
else.

The built page carries a Content-Security-Policy: the browser runs only the
page's own scripts and connects to nothing. A host that adds scripts of its own
(analytics, for example) will find them blocked. To say which sites may show
the page in a frame, set `frame-ancestors` in the host's headers; a page cannot
say that itself.

The build only copies files. It uses no network, needs no packages, deletes
nothing, and refuses to write over the source.

## The panels

1. **Preview** (top): every row as the terminal prints it, in the colors the
   statusline prints, animated once a second (the placeholder spins). Your
   terminal's theme picks the exact shades. The bar stays at the top of the
   window while you scroll, with the widget you are editing outlined.
   - **start from default** loads the bar the plugin ships. An empty bar, as on
     a first visit, offers the same thing.
   - **undo** and **redo**, or Ctrl+Z and Ctrl+Shift+Z (Cmd on a Mac; Ctrl+Y
     also redoes). Typing in one field counts as one change until you pause.
     The steps last until you reload the page.
   - **links on** chooses the computer the bar runs on: Windows, macOS or Linux
     with the plugin's click handler, or macOS or Linux without it. It changes
     the sample folders and the link addresses. It is not part of the exported
     file; the statusline finds out for itself.
   - **clear all** removes every widget and separator from every row after a
     confirm; rows, separator types and settings stay.
2. **Rows**: one strip per row, listing its items in order.
   - A widget is a chip: `‹` and `›` move it one place, its name selects it
     for editing, and `✕` removes it.
   - A separator is a chip with a type menu and a `✕`. Deleting one makes its
     neighbours touch.
   - A `+` between items, and at both ends of the row, adds a separator at
     that spot. You can place several in a row.
   - **+ new widget** makes the next atom you pick start a new widget at the
     end of that row. The new widget gets the default separator between it and
     a neighbouring widget; nothing else is added or removed for you.
   - Each row has a **budget** and a meter (`used / budget` cells). A row over
     budget is flagged and blocks export. **+ add row** and **remove row**
     (once the row is empty) change the number of rows.
3. **Atoms** (palette): pick an atom to add it to the selected widget, or to
   start a new one.
   - **label**: type text and add it. Brackets and any other fixed mark are
     labels.
   - **value**: sensor readings grouped by sensor, each button showing the
     sample.
   - **glyph**: the catalog's glyph sets, each button showing the set's
     glyphs.

   A new atom arrives with a suggested width.
4. **Widget** (editor): the selected widget.
   - **id** and **row**, and **remove widget**.
   - A live read-out of how the widget prints, drawn in a box, with its cell
     count.
   - **Atoms, left to right**: for each atom, its kind and what it shows (the
     text, the reading, or the glyph set; a glyph can be an **inline set**
     written as JSON), its **width** in cells, its **color**, buttons to move
     or remove it, and how it prints on its own. When the width differs from
     the suggested one, a **use N** button sets it. Text too long for its
     width is cut and ends in `…`; shorter text is padded with spaces.
   - **tooltip**: words joined by `+`, with `{sensor.reading}` placeholders,
     or a JSON word list where a nested array is an optional group. Only
     ASCII 32 to 126 is allowed (see [Tooltip constraints](#tooltip-constraints)).
   - **action**: what a click does, picked from a list (copy session id, open
     folder, open folder in VS Code, start a new Claude session there, open PR, open CI checks, open repository, open issues, open logs
     folder, open base branch) or typed as a template.
   - **style as a link**: the link look (underlined, takes no cells); needs a
     tooltip or an action.
   - **hide when there is no data**: blank cells instead of the placeholder,
     for this widget.
   - **sensor arguments** (JSON), for a sensor that takes them, for example
     `{"windows":{"key":"seven_day"}}` to read the 7-day rate-limit window. The
     preview follows them. A `windows` value reads nothing without a window, so
     adding one to a widget that names none sets the 5-hour window.
   - **The link address the terminal gets** on the computer chosen above, with
     its character count, and a note when that computer leaves out the action or
     the tooltip.
5. **Settings**:
   - **hide every widget that has no data**: the bar-wide version of the
     widget setting (a widget can switch hiding on for itself, never off when
     this is on). A widget with no data otherwise shows the animated
     placeholder. Either way it keeps its width.
   - **Placeholder** frames (one per second) and color.
   - **Separators**: the default separator type (the one placed beside a new
     widget) and the list of types, each with the text it prints and its
     measured width. Add your own type, or remove one that is not in use.
6. **History**: one line for each change you make.
7. **Export**: the manifest as pretty JSON, with **copy** and **download
   dashboard.json**. Save it as `~/.claude/dashboard.json`. Export is blocked,
   with the reason shown, while a row is over its budget or the manifest is
   invalid.
8. **Import**: choose a `dashboard.json`, drop one anywhere on the page, or
   paste one. A chosen or dropped file is imported at once; undo takes it
   back. The whole file is checked first; an invalid manifest is rejected with
   the same reason the statusline would give. A file in the old shape (with a
   top-level `widgets` list) is rejected too: rebuild that bar here. **Add its
   rows below mine** or **replace my bar** says where it goes (an empty bar is
   always replaced). A bar over the statusline's size limits (1000 cells for
   an atom or a row, for example) is refused, and the editor refuses such a
   value too. When adding, a separator type in the file that shares a name
   with one of yours but prints differently is added under a new name (such as
   `pipe-2`), and the history line says so.

## The manifest

```json
{
  "version": 2,
  "separator": "space",
  "separators": {
    "space": { "text": " ", "width": 1 },
    "pipe": { "text": " │ ", "width": 3 }
  },
  "rows": [
    { "budget": 60, "items": [
      { "id": "badge",
        "atoms": [ { "glyph": "medal", "width": 2 }, { "glyph": "effort", "width": 1 } ] },
      { "sep": "space" },
      { "id": "context",
        "tooltip": ["ctx", "{context.used}%", "used"],
        "atoms": [ { "label": "ctx ", "width": 4 },
                   { "value": "context.percent", "color": "context-heat", "width": 4 } ] },
      { "sep": "pipe" },
      { "id": "cost", "atoms": [ { "value": "cost.usd", "width": 8 } ] }
    ] }
  ]
}
```

- `version`: must be `2`. Anything else, bad JSON, or a missing file makes the
  statusline use the plugin's `dashboard.default.json`.
- `rows`: printed in order. Each has a `budget` and `items`, printed left to
  right in the order listed.
- An item is a widget (`id`, `atoms`, and optionally `tooltip`, `action`,
  `dress`, `hideAbsent`, `args`) or a separator (`{ "sep": "<type>" }`).
- An atom is `{ "label": "text" }`, `{ "value": "sensor.reading" }` or
  `{ "glyph": "<set id>" }` (or an inline `{ "on": ..., "stops": [...] }`
  set), each with a required `width` and an optional `color`.
- `separators`: named types, each with the `text` it prints and the `width` in
  cells it takes. `width` must equal the cell width of `text`. `separator` is
  the default type the page places beside a new widget; the engine never reads
  it.
- `hideAbsent` and `placeholder` (`frames`, `color`) set what a widget with no
  data shows.

### Layout rules (the engine and the page agree)

For each row, in order: print each item. A widget prints its atoms, each at
exactly its `width`; a separator prints its type's text. There is no smart
layout: nothing collapses, reflows or drops, and the row is not shortened to
fit the terminal.

- **Width is exact.** Short content is padded with trailing spaces, so
  positions further along the row never move. Overlong content is cut at a
  grapheme boundary to at most `width - 1` cells and ends in `…` (a space
  fills the gap if the cut lands inside a 2-cell glyph).
- **No data** (every sensor the widget reads is absent) shows the placeholder,
  or blank cells when hidden. Both still occupy the full width.
- **Row width** is the sum of the widget widths plus the widths of the
  separators placed. The page keeps it at or under `budget`.
- **Cell width**: ANSI and OSC 8 sequences are stripped, wide emoji and East
  Asian Wide characters count 2, combining marks count 0.

### Tooltip constraints

ASCII bytes 32 to 126 only, **no raw spaces** (use `+ . - _ |` as separators),
max 1000 characters once resolved. Write a plain `%`: the statusline encodes it
to `%25`, and turns any whitespace in a reading into `+`. Why: the OSC 8 hover
tooltip IS the raw link address. VS Code collapses any address containing
whitespace to the word "Link", and Windows Terminal displays only the first
1024 characters. The editor does not warn about these limits: it applies them
and shows the resolved link address (with its length) under the widget. A
`/do/` in tooltip text is written `%2Fdo/` in the address, so a reading can
never turn a hover-only link into an action.

### How the link address is built

- no action: `claudectl://tip/` + tooltip
- no tooltip: the action as it is
- both: `claudectl://tip/` + tooltip + `/do/` + the percent-encoded action;
  without a click handler, the action alone, because nothing could unwrap it

An action counts only when it is an allowed link (the contract's
`isAllowedAction`):

| The bar runs on | `claudectl://` with a known verb | `file:///`, no host | `https://` |
|---|---|---|---|
| Windows | yes | no | yes |
| macOS or Linux, with the click handler | yes | yes | yes |
| macOS or Linux, without it | no | yes | yes |

Any other action is dropped, so the widget prints without it, and **import**
names each widget whose action can never be a link.

The `tip` verb does nothing on click. When a `/do/<encoded>` tail is present,
the protocol handler decodes it. A `claudectl://(open|vsexplorer|copy|spawn)/` action runs
after a Yes/No confirm naming it exactly; an `https://` action opens in the
browser with no confirm, after the handler parses it as https with a host. A
manifest cannot add a new verb.

## Tests

```bash
node plugins/claude-tui-dashboard/tests/engine.tests.js   # the shared rules
node tests/webapp/contract.tests.js                       # webapp-only checks
node tests/webapp/browser.tests.js                        # the page in a real browser
```

The first two need only Node. The browser test uses the source page and a
fresh build, at phone and laptop size, and needs Playwright. Without it the
test prints `SKIPPED`, except on CI, where that is a failure:

```bash
npm install --no-save --no-package-lock playwright@1.63.0
npx playwright install --with-deps chromium
```

Everything that must match the statusline (cell width, fitting, layout,
atoms, validation) lives in one file,
`plugins/claude-tui-dashboard/statusline/statusline-contract.js`, with no DOM
access. The statusline `require()`s it and this page loads it with a
`<script>` tag, so there is one copy, not two. The engine tests run it against
the shared files in `plugins/claude-tui-dashboard/contract/`:

| File | Pins |
|---|---|
| `cell-width.vectors.json` | cell widths, plus the East Asian Wide ranges |
| `layout.vectors.json` | item order, padding, truncation, separators |
| `render.vectors.json` | atoms, placeholder, hiding |
| `manifest.vectors.json` | which manifests are invalid, and the exact reason |
| `sensors.sample.json` | the readings the preview uses |

Three data copies remain, each pinned by a test: the East Asian Wide ranges in
the shared file, and the sample readings (`SAMPLE_READINGS`) and the default
bar (`DEFAULT_BAR`) embedded in `index.html`, because a page opened from disk
cannot read the files beside it. After changing either file, run
`node webapp/sync.js`. The webapp test also fails if the page stops
loading the shared file or declares its own copy of any shared function.

What the page has to work out itself, the test compares with the engine: the
color and underline of every character, the 7-day sample window, and every
sample link on all three platforms.

## The StateStore seam

All persistence goes through `class StateStore` in the `<script>` block:
`load()` / `save(state)` / `clear()` over `localStorage`. Swap the internals
of this one class and the app never notices (a future sync to a remote would
go here too; nothing of it exists yet).

## Restyling

The visual layer is neutral and overridable:

- one `:root` block of custom props (`--bg`, `--fg`, `--accent`, `--gap`, ...),
  with three palettes (`moodline`, `phosphor`, `mojibar`) switched by
  `<html data-theme="">` from the header's skin menu;
- BEM-ish classes on everything;
- `--ansi-*` props for the terminal's named colors in the preview;
- `--tap`, the smallest a control may be: 24 px, or 40 px on touch screens and
  narrow windows;
- state exposed as `data-*` attributes, never inline styles;
- a marked `THEME SKIN SLOT` section in the stylesheet where a new skin goes.
