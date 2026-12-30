# claude-tui-dashboard

A Claude Code statusline where everything you'd want to jump to is a
**clickable link**, every glyph is a **gauge wearing an emoji face** (hover it
— the tooltip carries the exact numbers as designed prose), and the session's
vital signs read off self-ordering glyphs and threshold colors — no legend
needed.

```
🏆● ▅ 42%  ⚠ │ 5h 77% 14:40 7d 39%  │ 🔋 4.2%/h → 18:40  │ Σ 96310     $3.42    $2.28/h   ⏱ 1h30m   🔥 4:12  │ dashboard-possibility  🐉 +120  -30
NORMAL 💭 ⚡ 🤖 reviewer     🎨 explanatory │ ⑂ f/dashboard-possibility-space   ↑2  ●3  ✚1     │ 🔗 PR #12     🚦 5/5    │ 📁 [📒] [📜] 12:05
```

That is the shipped bar, drawn from sample readings. It is a showcase of what
the manifest can do, not a limit on it. The bar comes from a **manifest**
(`statusline/dashboard.default.json`, or your own `~/.claude/dashboard.json`):
each widget is a string of atoms (fixed text, a sensor reading, or a glyph),
and every atom has a width in cells, so nothing shifts from render to render.
A widget waiting for data shows a dim spinning ◐ at its width. See
[The manifest](#the-manifest).

## What each piece means

**Row 1: vitals** (green/yellow/red = each meter's own thresholds)

| Piece | Meaning |
|-------|---------|
| 🥉 🥈 🥇 🏆 | Model as a medal ladder: haiku, sonnet, opus, fable (🎖️ = unknown model) |
| ○ ◐ ● ◉ ★ | Reasoning effort: low, medium, high, xhigh (ultracode), max (yellow star) |
| ▁▃▅▇█ `42%` | Context-window fill, colored by the autocompact-aware usable % (window minus the 33k reserve; hover for the math), so it warns before autocompact looms |
| ⚠ | 1M-context trap: a `[1m]` model or a session over 200k burns usage credits fast |
| `5h 77% 14:40` | 5-hour rate-limit window: **remaining** % (colored) and the reset time |
| `7d 77%` | 7-day window, remaining % (hover for the reset stamp) |
| 🔋/🪫 `4.2%/h → 18:40` | Burn rate and the time the 5-hour window runs empty, projected from render-to-render history. 🪫 means you run dry before the reset |
| Σ `96310` | Exact session token count, raw digits (hover: per-stream breakdown and cache hit rate) |
| `$3.42` | Estimated session cost (hover: wall vs API time) |
| `$2.28/h` | Spend rate, projected linearly |
| ⏱ `1h30m` | Session wall clock (hover: API share, the "thinking ratio") |
| 🔥 `4:12` / 🧊 | Prompt-cache warmth: countdown to the cache TTL, read from the transcript tail. 🧊 = cold, so the next message re-pays the cache write |
| `my-session` | Session name, hue hashed from the session id so it is stable across panes; click copies the id |
| 🥚🐣🐥🦕🐉 | Session buddy: grows with lines, minutes and tokens (hover for its level and mood). `CLAUDE_TUI_DASHBOARD_NO_PET=1` hides it |
| `+120 -30` | Lines added and removed this session |

**Row 2: modes and navigation** (a link is an OSC 8 hyperlink; Ctrl/Alt+click)

| Piece | Meaning |
|-------|---------|
| `NORMAL` 💭 ⚡ 🤖 `name` 🎨 `style` | Mode marks, blank when off: vim mode (INSERT green, VISUAL magenta), thinking, fast mode, agent, output style |
| ⑂ `f/branch-name` | Link: opens the branch folder in your file manager (long branch names are shortened to `f/first-three-words`) |
| ↑2 ●3 ✚1 | Git counts: ahead, staged, modified. Each mark vanishes with its count |
| 🔗 `PR #12` | Link: the pull request on GitHub, colored by review state (green approved, red changes requested, yellow pending, dim draft) |
| 🚦 `5/5` | CI checks passed over total (via `gh`, refreshed in a detached child so renders never block); click opens the checks page |
| 📁 | Link: the current folder |
| [📒] | Link: the Claude Code logs folder for this session |
| [📜] | Link: the session transcript file |
| `12:05` | When this render happened (hover: how long the payload has been frozen during a long turn) |

The sensors also read the account (email and organization), the other git
counts (behind, untracked, conflicts, stash, an operation in progress) and the
repository's URLs. The shipped bar leaves them out; add them with the
webapp, the project's public bar builder (its address is in the
[repository README](../../README.md#customizing)).

## The manifest

The bar is `~/.claude/dashboard.json` when that file is a valid `version: 2`
manifest, else the shipped `dashboard.default.json`. A missing file, bad JSON,
an old `version: 1` export, or a file in the earlier version 2 shape (one with
a top-level `widgets` list) all fall back to the default. When the file exists
but is ignored, the bar starts with a yellow ⚠ that says "old shape" or
"invalid" on hover. To find out why, import it in
the webapp (it names the reason), or run
`/claude-tui-dashboard:diagnose`, or `/claude-tui-dashboard:activate-dashboard`
with the file's JSON as its argument (config mode: validates, deploys
nothing). Then rebuild the bar in the webapp or rewrite the file by hand.

The webapp edits and exports the same format. The full rules are in
[`docs/superpowers/specs/2026-11-22-widget-engine-lean.md`](../../docs/superpowers/specs/2026-11-22-widget-engine-lean.md).
The short version:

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

- **`rows`**: printed in order. Each has a `budget` (its width in cells, which
  the webapp enforces) and `items`, printed left to right in the order listed.
- **An item** is a widget or a separator. A separator is `{ "sep": "space" }`
  (or `pipe`, or a type you define under `separators`). Separators are items
  you place; nothing is inserted for you at render time. A row of widgets with
  no separator items prints them touching.
- **A widget** has an `id` and a list of `atoms`, plus optional `tooltip`,
  `action` (what a click does, such as `claudectl://copy/{session.id}`),
  `dress` (`"link"` gives it the link look; it needs a tooltip or an action), `hideAbsent` and `args` (for a sensor that
  takes arguments, such as which rate-limit window to read).
- **An atom** is exactly one of `{ "label": "text" }`, a fixed string;
  `{ "value": "sensor.reading" }`, a live reading; or `{ "glyph": "medal" }`,
  one glyph picked by a reading. Each atom needs a `width` in terminal cells
  and may have a `color`: a name (`dim`, `red`, `green`, `yellow`, `magenta`,
  `cyan`), `256:N` for a 256-color index, or a set whose stops carry colors,
  such as `context-heat`.
- **Units come with the reading.** `context.percent` prints `42%` and
  `burn.rateText` prints `4.2%/h`. You don't write the unit.
- **Every atom states its width.** The engine never works one out. Text too
  long for its width is cut and ends in `…`; shorter text is padded with
  spaces. A row is never reflowed, even when the terminal is narrower than it,
  and the webapp preview matches what the terminal prints.
- **No data.** A widget whose sensors have nothing to report shows the
  animated placeholder at its full width. Set `hideAbsent` on the bar or on
  one widget to show blank cells instead. Either way the cells stay reserved.
  The shipped bar keeps the placeholder.
- **A mark that vanishes with its reading** (the ↑ before the ahead count, the
  🤖 before the agent name) is a glyph atom with an inline set. See
  [`docs/customizing-glyphs.md`](docs/customizing-glyphs.md).
- **Brackets and other decoration** are plain characters: in a label
  (`{ "label": "[", "width": 1 }`) or in a glyph's face, as `[📒]` is.

## Hover tooltips

Most segments are OSC 8 links whose URI **is** the tooltip —
`claudectl://tip/5h+23.4%25+resets+15:20+remaining+77%25` reads as prose in the
hover bubble. Tips are space-free printable ASCII (VS Code collapses any
whitespace-bearing URI to the word "Link"; Windows Terminal shows the first
1024 chars), and a click on a `tip` link is a no-op in the handler — except
tip + `/do/` composites (like the session chip), which confirm before
re-dispatching through the same allowlist. Sensors persist tiny caches under
`~/.claude/dashboard-state/`; add `"refreshInterval"` to your `statusLine`
setting so countdowns tick while you're idle. `CLAUDE_TUI_DASHBOARD_NO_SPAWN=1`
disables the detached CI and git refresh children; a slow repository is then
asked once a minute.

## Why the `claudectl://` protocol

VS Code's integrated terminal intercepts `file://` links and opens them in
Quick Open instead of Explorer. It **must** hand an unknown scheme to the OS,
so the statusline emits `claudectl://open/...` links and the installer
registers a user-level (no admin) protocol handler that opens folders in
Explorer, Finder or your file manager, and only ever *shows* a file there. On
macOS and Linux these links are printed once the click handler is installed;
without it (WSL, or a machine with no desktop) folder links are plain
`file://` links, and copy, new-session and VS Code clicks are left out.

The handler accepts five verbs and nothing else (anything else exits quietly):
`open` shows an existing local path in the file manager (read-only; on Windows
drive-letter paths only);
`vsexplorer` takes the same paths to VS Code through its `code` launcher,
adding a folder to the current window or opening a file in a tab of it (on
Windows a path with `%` is refused, because `code` is a batch file and cmd
would expand it; with no `code` on PATH a dialog says so);
`copy` puts up to 4096 characters of text on the clipboard; `spawn` starts a
new Claude session in an existing local directory, optionally with a prompt,
after a Yes/No confirmation that shows the directory and the whole prompt.
`spawn` refuses a prompt containing `;`, `&`, `|`, a backtick or a line
break, a prompt starting with `-` (it would be read as a `claude` flag), a
prompt over 500 characters, and a directory containing `;` (Windows Terminal
splits its command line there). The prompt needs at least two words, because
`claude` would run a single one such as `purge` as a subcommand; a slash command
such as `/security-review` is allowed, and runs as soon as you confirm. `tip` is a hover target that does nothing on
click, unless its address ends in `/do/<action>`: an `open`, `vsexplorer`,
`copy` or `spawn` action then runs after a confirmation dialog naming it, and an
`https://` address opens in your browser without one (a web page can already
open web pages), once it parses as https with a host and no `user:password@`.
It never deletes, writes files or runs attacker-chosen command lines. UNC
paths (`\\host\share`) are rejected before any filesystem probe, because a
registered scheme is invocable by any web page and probing a UNC path would
auto-send NTLM credentials.

The macOS and Linux handler (`claudectl-handler.js`) keeps the same rules. It
starts every program with a list of arguments, never a shell line, refuses
network automount folders such as `/net` before touching them, and shows an
app or a `.desktop` file in its folder instead of launching it.

### Which actions may be links

A manifest can come from anyone, so `statusline-contract.js` only turns a
widget's action into a link when it is one of: a `claudectl://` link to a
verb the handler implements (Windows, or macOS/Linux with the click handler
installed), a `file:///` path that stays on this machine (macOS/Linux; no host,
second slash, drive letter, or network folder such as `/net`), or an `https://`
URL with a host. With the click handler, a file link only shows the file; without
it, your system decides, so check a stranger's bar for `file:///` links. Any other scheme (`search-ms:`, `vscode://`, `http://`, …) is
dropped: the widget still prints, it just doesn't click, and the webapp names
each such widget when you import a manifest.

## The bar as buttons

A first version, tried in a real session on Linux only so far.

On Claude Code 2.1.287 or later the plugin also draws your bar as a band above
the prompt, and every mark that carries an action is a real button. It is the
same manifest and the same engine: the band asks `statusline.js --layout` for
the bar as data and draws it, wrapped to the width it has.

| Press | What happens |
|-------|--------------|
| the medal | a row of models opens; pick one and Claude Code runs `/model` |
| the effort dial | a row of levels opens; pick one and it runs `/effort` |
| the context gauge | a row asks first; `compact now` compacts the conversation |
| the session name | copies the session id |
| 📁 `[📒]` `[📜]` | opens the folder, or shows the file in its folder |
| a PR or CI mark | a web link |

**How to press.** On the fullscreen screen, click. On the classic screen the
mouse is off: press Ctrl+X then Tab to give the band the keyboard, Tab or the
arrow keys to move, Enter to press, Esc to return to the prompt.

**In your own bar.** Three actions only the band can run:
`claudectl://model/pick`, `claudectl://effort/pick` and `claudectl://compact/`.
An atom may carry its own `action`, so one widget can hold two buttons; a
widget's `action` covers every atom that has none. Both are provisional. The
status line never prints the three as links and ignores an atom's own action,
so it prints what it printed before.

**The same rule as for links.** A manifest can come from anyone, so the band
runs only the actions on the list above and the ones the click handler already
implements, and it checks each one again before it runs. A bar cannot name a
model or a level itself: you choose from the row. Folders, VS Code and new
sessions go through the handler program with its confirmations and refusals;
the band starts it directly, so nothing has to be registered.

**What is different from the status line.** With both switched on, the bar
shows twice. The effort dial shows `·` until the first reply. Claude Code gives
a mod no reading for vim mode, thinking, fast mode, the agent, the output style
or lines changed, so those marks stay blank in the band. Tooltips are not shown.

## Requirements

- **Node.js** (the statusline is a dependency-free CommonJS script)
- A **hyperlink-aware terminal**: Windows Terminal, VS Code integrated
  terminal, iTerm2, WezTerm
- For clicks on **Linux**: a desktop session with `xdg-utils` or `gio`.
  Copying needs `xclip`, `xsel` or `wl-copy`. New sessions, and tooltips with
  an action, need `zenity` or `kdialog`. The installer lists what is missing
- For clicks on **macOS**: nothing extra. The installer adds a small app,
  `~/Applications/claudectl.app`, and the first new-session click asks for
  permission to control Terminal

## Install

```
/plugin marketplace add jagp/interface-layer
/plugin install claude-tui-dashboard@interface-layer
/claude-tui-dashboard:activate-dashboard
```

The install skill:

1. Backs up your current `statusLine` setting and statusline script (once —
   re-installing never overwrites the original backup)
2. On Windows, registers `claudectl://` (HKCU, no admin) and adds a
   **Settings > Apps** entry ("Claude Control Protocol (claudectl)") so the
   OS-standard uninstall flow works too. On macOS and Linux, registers the same
   links for your user with `claudectl-setup.js`
3. Deploys `statusline.js`, `statusline-contract.js` and `dashboard.default.json`
   to `~/.claude/` and points `settings.json > statusLine` at it (your own
   `~/.claude/dashboard.json` is never touched)
4. Verifies by piping a sample payload through the deployed script

### Manual install

Copy `statusline/statusline.js`, `statusline/statusline-contract.js` and
`statusline/dashboard.default.json` into `~/.claude/` (the first loads the
other two from its own folder), then add to
`~/.claude/settings.json`:

```json
{
  "statusLine": {
    "type": "command",
    "command": "node \"/absolute/path/to/home/.claude/statusline.js\""
  }
}
```

On Windows, additionally run
`powershell -NoProfile -ExecutionPolicy Bypass -File statusline/claudectl-register.ps1`.
On macOS and Linux, run `node statusline/claudectl-setup.js install`.

## Uninstall

```
/claude-tui-dashboard:deactivate-dashboard
```

Restores the statusline and `statusLine` setting that were live before
install, removes the protocol registration and deployed files. On Windows,
**Settings > Apps > "Claude Control Protocol (claudectl)" > Uninstall** does
the same. Then `/plugin uninstall claude-tui-dashboard` removes the plugin.

## Troubleshooting

```
/claude-tui-dashboard:diagnose
```

Links dead? Clicks landing in Quick Open / workspace search? Five independent
gates must all be open for a link to work, and each fails silently with the
same symptom. The diagnose skill bisects the chain with probes (raw-link test,
hover-tooltip triage, handler dry-run) instead of guessing. Notably: on Windows
+ VS Code, `terminal.integrated.windowsUseConptyDll` defaults to true and the
bundled conpty.dll strips OSC 8 hyperlinks entirely — set it to `false`.

## Customizing the glyphs

The badges and gauges are glyph sets: named lists of glyphs that a reading
picks from (`medal`, `effort`, `gauge` and so on). Copy
`statusline/dashboard.default.json` to `~/.claude/dashboard.json` to change
which set an atom uses, or to write your own set inline.
`docs/customizing-glyphs.md` explains both, and catalogs ready-made
alternative scales (psychology 😴🙂🤔🧐🤯, caffeine, spiciness, creature-size,
gemstones, …) with terminal-rendering caveats (avoid ZWJ sequences; text-glyph
scales are the width-safe choice).

## Files

```
statusline/statusline.js           the statusline (deployed to ~/.claude)
statusline/statusline-contract.js  the manifest rules and glyph catalog, shared with the webapp (deployed beside it)
statusline/dashboard.default.json  the shipped two-row bar: a v2 manifest (deployed beside it)
statusline/claudectl-register.ps1  Windows protocol installer (idempotent, HKCU)
statusline/claudectl-handler.ps1   Windows protocol handler (open, vsexplorer, copy, spawn, tip)
statusline/claudectl-unregister.ps1  full reversal incl. statusline restore
statusline/claudectl.vbs           windowless launcher (no console flash)
statusline/claudectl-handler.js    macOS and Linux protocol handler, same verbs and refusals
statusline/claudectl-setup.js      macOS and Linux installer: install, uninstall, status
hooks/register.tsx                 the band of buttons (a mod: Claude Code 2.1.287 or later), with its helpers and tests
types/index.d.ts                   what the band keeps in session state
tests/live/                        a real Claude Code session in a pseudo-terminal, pressed and checked
skills/activate-dashboard, skills/deactivate-dashboard, skills/diagnose   the /claude-tui-dashboard:* skills
skills/diagnose                    gate-by-gate link troubleshooting
docs/customizing-glyphs.md         glyph sets, inline sets, alternative scales + caveats
```
