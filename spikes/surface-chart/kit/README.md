# surface-probe: what the test kit says each surface admits

**THROWAWAY SPIKE. Never install or load this plugin.** It exists only to be run under
`claude plugin test`, offline, with no session.

It asks Claude Code's own test kit, for each drawing surface (`terminal`, `desktop`, `vscode`,
`mobile`), which things a mod may draw in the band above the prompt (`AbovePrompt`) and at the
status line site (`StatusLine`), and which presses run. The rows come from `../aspects.json`.

## Rerun

```sh
# the whole thing: run the tests, collect the cells, write the chart
node spikes/surface-chart/kit/run.mjs [out folder]

# the tests alone (every cell is an `@@CELL {json}` line on stderr)
CLAUDE_CONFIG_DIR=/some/empty/folder claude plugin test spikes/surface-chart/kit

# the mod as the engine reads it (not offline, see below)
CLAUDE_CONFIG_DIR=/some/empty/folder claude plugin validate spikes/surface-chart/kit
```

`claude plugin test` is offline and wrote nothing into its config folder. `claude plugin validate`
is not: given an empty config folder it fetched and wrote the account's `.claude.json`,
`policy-limits.json` and `remote-settings.json` there. Give it a throwaway folder and delete the
folder afterwards (it holds the account's e-mail address).

`run.mjs` writes `kit-matrix.json`, `kit-matrix.md` and the raw `kit-run.stdout.txt` /
`kit-run.stderr.txt` into the out folder (default: `spikes/surface-chart/results`; pass
a folder, or set `SURFACE_CHART_OUT`). It gives the run a config folder of its own inside the out
folder (`CLAUDE_CONFIG_DIR`, removed again at the end), so nothing of your Claude Code settings is
read or written. It exits 0 when every test passed and every planned cell reported. One run takes
about fifteen seconds and is deterministic: two runs write the same `kit-matrix.json` and
`kit-matrix.md`.

Tested with Claude Code 2.1.358.

## How it works

- `hooks/register.tsx` is the mod. Its one `ui.render` hook, at `AbovePrompt` and `StatusLine`,
  draws ONE probe: a tree written as plain data (`types/index.d.ts`, `Spec`) that it reads from
  `$.state`, or one of a few fixed modes (the element table, a clock-driven spinner, a `Client`, a
  `Shader`, a rewrite of the status line's `text`, an echo of what the hook was handed).
- A test answers `state.get` with the probe it wants, mounts the site on a named surface, and
  reads the drawing back (`drawn`, `find`, `findAll`), or presses it (`press`, `input`, `select`).
- Nothing fails on a refusal. The hook's `.catch` draws the engine's own words
  (`next.error.message`) as a Text `@@REFUSED …`; an element constructor that throws is drawn as
  `@@THREW …`. So a refused cell carries its reason verbatim, and the run still exits 0.
- What a handler did (`onPress` and the rest) leaves the mod as a `$.ui.log` line `@@ACT {json}`,
  which the test's `ui.log` hook hears. (A test file and the mod do not share module variables.)
- A test file has no file system. Each result is printed as `@@CELL {json}`; `@@PLAN` lines say
  ahead which cells a test will report, so a probe that takes its test down still lands in the
  chart, as "kit cannot show". Each test file runs in a child of its own, and each limit probe is
  a test of its own.
- `tests/aspects.gen.ts` is `../aspects.json` as a module (a test cannot read a file); `run.mjs`
  writes it again at every run.

| file | probes |
| -- | -- |
| `tests/01-glyphs.test.tsx` | 1. every glyph family as Text, as a plain Button's label, in a coloured Text; read back code unit for code unit |
| `tests/02-colours.test.tsx` | 2. colour spellings, escape sequences inside a Text, styles |
| `tests/03-spinner.test.tsx` | 3. a spinner by timer + `$.ui.invalidate`, the redraw rate, a spinner by `Client` |
| `tests/04-elements.test.tsx` | 4. every element and the props that matter, the element table, `Client`, `Shader` |
| `tests/05-hover.test.tsx` | 5. the hover card that stands in for a tooltip, `hover` on Text and Button |
| `tests/06-presses.test.tsx` | 6. presses, and one `$` call per press with a test hook standing for the engine |
| `tests/07-limits.test.tsx` | 7. rows past `maxRows`, 500 Buttons, long texts, depth, node count |
| `tests/08-statusline.test.tsx` | 8. the `StatusLine` site: rewriting `text`, answering trees, mounting it off the terminal |
| `tests/09-status-toast.test.tsx` | 9. `$.ui.status` and `$.ui.toast` from a hook, by length and option |
| `tests/10-sites-and-modes.test.tsx` | 10. the terminal's two modes, and the rows the kit cannot answer |
| `tests/trees.ts`, `tests/harness.ts` | the tree probes, and what the tests share |

## What the kit can prove

- Whether a tree **validates** at a site on a surface, and the engine's exact reason when it does
  not: an element the site does not take, a prop that is not allowed, a value out of range, a
  tree past its bounds.
- What the engine **holds** for a tree it let through: the strings (emoji, variation selectors,
  joined emoji and braille all read back code unit for code unit), the props, and the places where
  it quietly holds something else: an element the surface's table lacks becomes an **empty Box**
  (no refusal), a `Link` that is not `https:` becomes plain `Text` off the terminal, a `Progress`
  becomes a Box and Text or stays a `Progress` by surface, text past 100,000 characters is cut.
- That a **press reaches the handler** with the surface it was mounted on, and that a `$` call a
  handler makes is **let through by the API** to whatever is beneath the mod.
- That a drawing **follows `$.ui.invalidate`**, and that a `Client` turns on the surface's clock.

## What the kit cannot prove

The types say it outright: "The kit exercises the mod's hooks and modules, never a surface's
paint." So:

- **Nothing about paint**: how many cells a glyph takes, whether an emoji shows as a picture,
  what colour a string becomes, whether text is cut with `…`, whether a row keeps its columns.
- **Nothing about input**: `press` names a Button by key and stands for "the person activating
  it". It does not tell a key from a click, and no focus chord, hotkey, hover or click on a `Link`
  is ever exercised.
- **Nothing about which sites a surface raises.** The kit mounts whatever site a test names on
  whatever surface it names: it mounts `StatusLine` on `desktop`, `vscode` and `mobile` exactly
  as on `terminal`, although the types say "Raised on the terminal surface only". So the three
  non-terminal columns of the status line table say what the validation does, not that the site
  exists there. Whether a status line shows inside the desktop app after a session is handed over
  (`/rc`, dispatch, a resume on another surface) can only be settled in a live session.
- **Nothing about the engine beneath the mod.** A test hook stands for it and answers whatever
  the test wrote, so "accepted" for `$.ui.copy`, `$.command.run`, `$.session.compact`,
  `$.process.run` means the API let the call through on that surface, not that a clipboard was
  written or a program started there. The same holds for cuts the engine makes (a toast's first
  2,000 characters) and its redraw rate limit: the kit draws once for every invalidate.
- **Nothing about the terminal's two modes.** The same tree gives the same answer under
  `viewport.isFullscreen` true and false.

## Things seen while building this that are not cells

- A void call the engine drops tells the mod nothing. `$.ui.toast("…", { key })` without
  `place: "bar"` returns `undefined`, and the hook beneath never hears it; the reason
  (`$.ui.toast dropped: key and priority need place: "bar"`) appears only in the engine's own
  report, which the kit prints under a *failing* test.
- A refused tree does not reject `mount`: the kit holds whatever is left, and marks the test
  failed at its end with "the engine reported: … hook was skipped". Only a hook whose `.catch`
  answers keeps the test green, which is why the mod has one.
- A tree at `StatusLine` that leaves out `await next(e)` earns the kit's advice: "Every mod shares
  that site, so what the mods beneath draw there is hidden."
- `$.ui.resolve(e)` holds all fourteen element names at run time on every surface (the
  surface's own first); the ones it lacks build without complaint and are then drawn as nothing.
- A `ui.focus` hook hears the band's `$.ui.focus` call with `component: "Pane"`.
- A very long line a test prints does not arrive in one piece (150,000 characters came broken, 20,000 whole), so a cell's detail is kept short.
