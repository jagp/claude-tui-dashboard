# Live test cards: the status line and the band in a real session

**Throwaway spike.** It starts a real interactive `claude` in a pseudo-terminal, draws a test
card of every glyph family and control of `../aspects.json` in both containers (the status
line under the prompt, a mod's band above it), on both terminal screens (fullscreen and
classic), and reads by machine what arrived. No account and no model: the session talks to the
stand-in model server of the live harness.

It uses the harness in `plugins/claude-tui-dashboard/tests/live/` by `require`, and changes
nothing there. Run `npm ci` in that folder once (it holds `node-pty` and `@xterm/headless`).

## Run

```
node spikes/surface-chart/live/run.js              # everything, about 10 minutes
node spikes/surface-chart/live/run.js A            # the status line: A1 to A5
node spikes/surface-chart/live/run.js B C          # the band, then both at once
node spikes/surface-chart/live/run.js A3 B4        # single measurements
node spikes/surface-chart/live/run.js B --screens=fullscreen --terms=plain,wt
```

Needs `claude` on `PATH` (or `CLAUDE_BIN=<full path>`) and Node 22.18 or later: B1 reads the
band's own count from `hooks/cells.ts` directly, and an older Node prints `UNMEASURED` for it.
`SURFACE_CHART_OUT=<folder>` names another results folder.

One line per measurement:

| Line | Meaning |
| -- | -- |
| `PASS` | measured, and as an author would expect |
| `FINDING` | measured, and the author has to know it. Never a failure |
| `UNMEASURED` | could not be measured, with the reason. Never a failure |
| `INFO` | a fact about the run |
| `FAIL` | the harness failed (a session did not start, a card never drew). The only line that makes the exit code non-zero |

Results go to the results folder (`RESULTS` in `lib/probe-session.js`):
`live-terminal.last-run.txt` and `.json` after every run, `live-terminal.txt` and `.json` only
when everything was run. Each JSON record is
`{ id, aspect, container, screen, term, result, text, numbers, evidence, shows }`. A harness
failure leaves the screen, the scrollback, the debug log's end and the byte stream's end in
`live-terminal.failures/`.

An id reads `<measurement><screen>[-<terminal>][.<part>]`: `A3F-wt.osc8` is measurement A3, on
the **F**ullscreen screen (`C` is classic), with the session told it runs in Windows Terminal.

## What a headless terminal can and cannot show

The screen is `@xterm/headless`: a model of a terminal, with no window, no font and no person.

**It shows what Claude Code sends.** The exact bytes (escape sequences included), and where a
standards-following terminal puts each character: its row, its column, its colour and style,
the OSC 8 address a cell belongs to. It shows what Claude Code does with a key, a mouse
report, a pointer-motion report, and which program it starts.

**It does not show what a person sees.** In particular, none of these can be read here:

- whether a glyph is drawn at all, with which font, and how wide it LOOKS. Terminals disagree
  on cell widths, so every width is read under two rules (`lib/width-models.js`): `unicode11`,
  one code point at a time, the rule of xterm.js (which the VS Code terminal is built on), and
  `clusters`, which joins a grapheme into one run of cells. Neither is Windows Terminal or
  iTerm. A width that agrees in both is likely to hold; one that differs is where to look on
  a real terminal.
- a hover tooltip. The terminal program draws it from an OSC 8 address. The spike shows
  whether the address arrives, never the tooltip.
- what a click on a link does **on the classic screen**. Claude Code asks for no mouse
  reports there, so the terminal program handles the click itself.
- anything of Windows or macOS. Every run so far was on Linux.
- the Desktop app, VS Code's own panel, and the mobile app: this is the terminal surface only.

The session is also told **which terminal it is in**, because Claude Code changes what it sends
by that: `plain` (only `TERM=xterm-256color`), `wt` (`WT_SESSION` set, as Windows Terminal
sets it) and `vscode` (`TERM_PROGRAM=vscode`). The screen model stays the same. So `-wt` and
`-vscode` lines show what Claude Code sends when it believes it is in that terminal, on
Linux; they do not show that terminal. A3 adds six more names for one question, who gets a
link address that is not a web address: `hyperlinks` (`FORCE_HYPERLINK=1`), `iterm`, `vte`,
`kitty`, `tmux` and `apple` (the list is `TERMS` in `lib/lines.js`).

## The cards

Every sample stands between an ASCII tag and a `|` marker, so its cells can be counted:
`q07=🔗|` (status line), `t07=🔗|` (band, a Text), `b07=🔗|` (band, a plain Button's label).
The number is the sample's place in `aspects.json`, families g01 to g09.

### A: the status line

The `statusLine` command is `cards/statusline-card.js`. It prints what the run's `card.json`
says: the output of the **real engine** (`statusline/statusline.js`, with `$DASHBOARD_JSON` on
a temporary manifest), raw lines the manifest cannot express, or both. It writes every run
down, which is how the spike counts how often Claude Code runs the command.

| | Card | Read back |
| -- | -- | -- |
| A1 | a manifest of 76 label atoms, one per sample, plus four labels too long for their atom | for each sample: the contract's `cellWidth`, the cells Claude Code's layout gave it, each model's own width, where the marker stands, whether the bytes arrived unchanged, whether the glyph is whole (g01-g09, g13, g14) |
| A2 | a manifest with every colour of g11 and three widgets in the link dress; a raw line of other SGR styles and of sequences that are neither a style nor a link | the SGR the engine printed, the SGR Claude Code sent, the cell's attributes (g11, g12) |
| A3 | a manifest of widgets with a tooltip, an action, or both; a raw line of ten addresses of other schemes | which OSC 8 addresses reach the terminal, under each terminal name; what a plain, ctrl, alt and shift click on a link cell does, with no way to open an address, with a display, with `$BROWSER` (f01, f02, f03, f05) |
| A4 | a manifest with one widget that has no data, so the engine draws its placeholder frame | runs of the command and frame changes on screen in 6.5 s idle, for `refreshInterval` unset, 1, 2 and 0.5 (g10) |
| A5 | 12, then 100 numbered lines, each a 250-cell ruler, at 190, 100 and 60 columns | rows drawn, where the row is cut, the row limit against the terminal's height, the StatusLine site's props (g13, g14) |

### B: the band

The mod is `probe-mod/` (plugin name `surface-probe`). Which card it draws is the constant
`CARD` in `hooks/card.ts`; the runner writes that file into the **copy** of the mod a session
loads, never here.

| | Card | Read back |
| -- | -- | -- |
| B1 | every sample as a Text and as a plain Button label | as A1, plus the band's own count in `hooks/cells.ts` |
| B2 | Text colours by raw name, hex and theme key; dim and the other styles; five doubtful spellings, each tried alone by a hot reload | the cell's attributes; which spellings the engine refuses (g11) |
| B3 | keyed Boxes whose absolute child is shown on hover, placed above, below, beside and far above the glyph; Text and Button hover styles | whether a pointer-motion report reveals each, and whether keyboard focus does (f01) |
| B4 | Links to an https, an http, a file and a claudectl address | OSC 8 or not, whether the address is written out, what a click does (f03, f05) |
| B5 | a glyph changed by `$.clock.every` through a state write, every 250, 50 and 20 ms | redraws a second on screen, ticks that never reached it (g10) |
| B6 | one Button | click and `ctrl+x tab` then Enter (f11, f12); confirms the harness's own tests |
| B7 | Buttons that call `$.ui.status` and `$.ui.toast`, with a one-row status line also set | the row each is drawn on, against the prompt, the status line and the mode hint; whether a status text may carry a colour or a link |

### C: both at once

The band's glyph card and the status line's glyph card together at 190, 100 and 60 columns:
the rows each takes and their order around the prompt box. Two more cases draw a band row
wider than the terminal, and a band with more rows than it may take.

## What the spike adds to the harness

All of it in `lib/`, by wrapping or subclassing; the harness's files are not copied or changed.

- `probe-session.js`: `ProbeSession extends Session`. `cell(col, row)` reads every attribute of
  a cell (colours with their mode, bold, dim, italic, underline, inverse, strikethrough) and
  the **OSC 8 address of the cell**, which the model keeps but has no public reader for (read
  from its internals; if they move, the address reads as unknown and A3 says so).
  `hover(col, row)` sends a pointer-**motion** report; `mouse()` any press with modifiers.
  `escapes()`, `sgr()` and `osc8()` parse the raw byte stream the harness already keeps.
  `replay(model)` plays the same bytes into a second screen model. `dump()` writes to the
  results folder, not to the harness's `artefacts/`.
- `width-models.js`: the two width rules. `clusters` was written here; the published
  `@xterm/addon-unicode-graphemes` 0.4.0 gave every emoji above U+FFFF one cell on
  `@xterm/headless` 6.0.0 and is not used.
- `lines.js`: a runner with measurement lines instead of assertions, and the terminal names.
- `read.js`, `cards.js`, `measure-*.js`: the cards and their readers.

## Learned about the harness itself

- A session start costs about three seconds, so every card gets a fresh session.
- `Session.start` calls `settings(dirs)` before `prepare(dirs)`.
- The engine reloads a saved `--plugin-dir` mod within half a second, but only five times in
  quick succession; the sixth save waited about ten seconds. B2 therefore tries five spellings.
- The debug log says `hooks module <name>@inline loaded` for the first load and
  `... reloaded in N ms` after a save, and `StatusLine [<command>] completed with status 0`
  after each run of the status line command.
- A mod's tree the engine refuses is named in the debug log with the reason
  (`ui.render hook skipped: returned the wrong shape (...)`), and the band row is then empty.
