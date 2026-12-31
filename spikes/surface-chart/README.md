# Spikes: what can be drawn and pressed where

THROWAWAY CODE. Nothing here is part of the plugin, and none of it should be
built on. It exists to answer one question with evidence: for each glyph family
and control of the bar, on each Claude Code surface (terminal fullscreen and
classic, Desktop app, VS Code, mobile), can it be drawn and activated, and in
which container: the band of buttons, the status line, or both?

| Folder | What it asks | How |
| -- | -- | -- |
| `aspects.json` | the rows of the chart | glyph families from `plugins/claude-tui-dashboard/docs/customizing-glyphs.md` and the shipped bar; controls from `dashboard-controls-catalog.md` and the band |
| `kit/` | which drawings and presses Claude Code's own validator accepts on each surface | `node spikes/surface-chart/kit/run.mjs` (offline, 2,006 cells) |
| `live/` | what Claude Code sends to a terminal for every glyph and control, in both containers and on both screens | `node spikes/surface-chart/live/run.js` (92 real sessions against a stand-in model server, about 10 minutes; needs `npm ci` in `plugins/claude-tui-dashboard/tests/live`) |
| `handoff/` | what reaches another surface when a session is handed off or resumed there, and which program put it there | two probes to run by hand; see `handoff/README.md` |
| `results/` | the two readable reports of the run of 31 December 2026 (Claude Code 2.1.358, Linux) | `kit-matrix.md`, `live-terminal.txt` |

What each kind of evidence can and cannot show:

- The validator never paints: it says a tree is accepted for a surface, not how
  it looks or whether a press works there.
- The live runs read a headless terminal model: they show what Claude Code
  SENDS and how a standards-following terminal lays it out, never what a person
  sees in Windows Terminal, iTerm or VS Code.
- The Desktop app, VS Code's panel and mobile have not been run at all.
