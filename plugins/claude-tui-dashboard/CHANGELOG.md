# Changelog

All notable changes to the claude-tui-dashboard plugin.

## 2.0.0 — 2027-01-01

### The bar as buttons (first version)

- **A band of real buttons above the prompt.** On Claude Code 2.1.287 or later
  the plugin also draws your bar above the prompt, and every mark with an action
  is a button. Click it on the fullscreen screen, or press Ctrl+X then Tab, move
  with Tab, and press Enter.
- **Three presses that act on the session:** the medal opens a row of models,
  the effort dial a row of levels, and the context gauge asks, then compacts.
- **Your existing actions run from the band** with no `claudectl://` handler
  registered: copy the session id, open a folder, open in VS Code, start a new
  session, and web links.
- **The format grows in two ways, both provisional.** Three actions that only
  the band can run: `claudectl://model/pick`, `claudectl://effort/pick` and
  `claudectl://compact/`. And an atom may carry its own `action`, so one widget
  can hold two buttons. The webapp does not edit either yet.
- **The status line is unchanged.** It never prints the three new actions as
  links, and it ignores an atom's own action. With both switched on, your bar
  shows twice.
- Tried in a real session on Linux only so far. See
  [The bar as buttons](README.md#the-bar-as-buttons).

### Clicks work on macOS and Linux

- **A click handler for macOS and Linux.** Activate now registers
  `claudectl://` there too, for your user only and without admin rights. Open a
  folder, copy the session id, start a new session and open in VS Code work as
  they do on Windows, with the same confirmations and refusals. A file is only
  ever shown in its folder, never opened, and an app or `.desktop` file is never
  launched. Deactivate removes it all.
- In WSL, or on a machine with no desktop, the handler is not installed and
  folder links stay plain `file://` links. There, a widget with a tooltip and an
  action now opens the action, and the session tooltip no longer promises to
  copy. In your own dashboard.json, replace the words `click`, `copies`, `id`
  with `{session.copyHint}`.
- **New actions:** open the folder in VS Code, and start a new Claude session
  there.

### Fixes

- The git widget works in any subfolder of a repository, in worktrees and
  submodules, and with thousands of changed files. A slow `git status` no longer
  holds up every refresh: the bar waits once, 1.5 seconds at most, then updates
  in the background.
- Burn rate now appears with a fast `refreshInterval`, such as 1 second.
- State files untouched for 7 days are removed once a day.
- Each refresh is about 8 ms faster (measured on Linux).

### The webapp is a public web page

- You build your bar at <https://claude-tui-dashboard.jagp.me/>, with nothing to
  download or run. It shows the plugin version it matches, and your bar never
  leaves your browser.
- The preview prints the terminal's colors, and each rate-limit window shows its
  own number. You can start from the default bar, undo and redo, import from a
  file, and choose which system's links to preview. On a phone the preview stays
  in view while you edit.

### Activating twice no longer breaks deactivate

- Activate recognises its own deployed statusline (a marker line, or the
  `claudectl://` links every older copy has) and never backs it up as your
  previous statusline. Before, activating twice on a machine with no earlier
  statusline made deactivate "restore" the dashboard. Deactivate now discards
  such a backup, removes the dashboard's `statusline.js` when there was no
  statusline before, and then removes the `statusLine` setting.

### New handler verb: `vsexplorer`

- `claudectl://vsexplorer/<path>` opens a local path in VS Code's current
  window: a folder is added to its Explorer, a file opens in a tab. It uses
  the same path checks as `open`, needs VS Code's `code` command on PATH (a
  dialog says so when it is missing), and refuses a path containing `%`. A
  manifest can use it instead of a `vscode://` link, which is not allowed.

### ⚠ when your dashboard.json is ignored

- When `~/.claude/dashboard.json` exists but is an old shape or invalid, the
  bar falls back to the default as before, and now starts with a yellow ⚠.
  Hover it for the reason ("old shape" or "invalid"); the diagnose skill
  prints the full one. A missing file shows no mark.

### Security: only allowed links, safer spawn and tip links

- **Only allowed links.** A widget's action becomes a link only when it is a
  `claudectl://` link to a verb the handler implements (Windows, or macOS/Linux
  with the click handler installed), a `file:///` path with no host
  (macOS/Linux), or an `https://` URL with a host. Anything
  else prints but doesn't click. The contract's verb list is tested against
  the handler's, so the two can't drift. The webapp names every such widget
  when you import a manifest.
- **`spawn` shows the whole prompt** in its confirmation, and refuses a
  prompt containing `;`, `&`, `|`, a backtick or a line break, one starting
  with `-`, one over 500 characters, and a directory containing `;`. It also
  refuses a prompt that is one plain word: Claude Code would have run a
  subcommand of that name, such as `purge` or `update`, instead of starting a
  session.
- **Tip links can open web pages.** A widget with a tooltip and an `https://`
  action now opens in the browser (no confirmation) instead of doing nothing.
- **File links stay on this machine.** On macOS and Linux, a `file:///` link is
  refused when its path could reach another computer (a second slash, a drive
  letter, or `/net`, `/Network`, `/afs`). With the click handler installed, a
  file link shows the file instead of opening it.
- **The bar's own `git status`** no longer runs a repository's
  `core.fsmonitor` command or contacts a remote. Clean filters, such as Git
  LFS, still run.
- **Size limits.** A `dashboard.json` is refused when an atom, a separator or a
  row is wider than 1000 cells, or when it has more than 50 rows or 200,000
  characters.

### Widget engine v2: the bar is a manifest of atoms

- **The bar is a manifest.** `statusline.js` is now an engine plus sensors.
  Every row comes from `~/.claude/dashboard.json` (`version: 2`) when it is
  valid, else from the shipped `dashboard.default.json`. Spec:
  `docs/superpowers/specs/2026-11-22-widget-engine-lean.md`.
- **Widgets are strings of atoms.** A widget is a list of atoms, each a label
  (fixed text), a value (a sensor reading, printed with its unit: `%`, `%/h`)
  or a glyph (one glyph picked by a reading). A row is its widgets and
  separators in the order written; there are no row or slot numbers.
  Separators are items you place yourself, and nothing adds one at render time.
- **Every atom states its width.** The engine never works one out, and it
  prints exactly what the webapp previews. Text too long for its width is cut
  and ends in `…`; shorter text is padded, so nothing shifts between renders.
- **New default bar.** The shipped bar is now a two-row showcase (rows of 150
  and 141 cells): vitals on row 1, modes and links on row 2. It shows what the
  manifest can do; it is not a limit, and nothing caps a width. A widget
  whose sensors have no data shows a dim spinning ◐ at its full width. Set
  `hideAbsent` on the bar or on one widget to show blank cells instead; the
  shipped bar keeps the placeholder.
- **New readings.** `stale.hm` (the render time as hours and minutes) beside
  `stale.stamp`, and `ci.tally` (checks passed over total, such as `5/5`)
  beside `ci.pass` and `ci.total`.
- **Action needed if you have your own `~/.claude/dashboard.json`.** A file in
  the earlier shape (a top-level `widgets` list with `row` and `slot`) is not
  valid now, and the statusline uses the shipped default instead, starting with
  a yellow ⚠. To see why a file is ignored, import it in the webapp, or
  run `/claude-tui-dashboard:activate-dashboard` with the file's JSON as its
  argument (config mode: it only validates and names the reason, and deploys
  nothing); `/claude-tui-dashboard:diagnose` runs the same check. Then rebuild
  your bar in the webapp (it now builds widgets from atoms), or rewrite the
  file by hand; see the plugin README.
- **Action needed on upgrade: run the activate skill again.** Updating the
  plugin does not touch the copies in `~/.claude`. Run
  `/claude-tui-dashboard:activate-dashboard` to deploy the three files the new
  statusline needs side by side: `statusline.js`, `statusline-contract.js` and
  `dashboard.default.json`.
- **Breaking: v1 retired.** The old `dashboard.json` row-3 format
  (`version: 1`) is no longer read; such a file falls back to the default
  bar. The "line 2 always shows two links" padding is gone.
- **One set of rules, two users.** Cell width, fitting, layout, atoms, the
  glyph catalog and validation live in `statusline/statusline-contract.js`,
  which the statusline and the webapp both load. Activation now deploys three
  files: `statusline.js`, `statusline-contract.js` and
  `dashboard.default.json`. The deactivate skill removes them again.
- **Glyph sets.** The badge glyphs, gauge blocks, thresholds and colors are
  catalog glyph sets you name by id, or inline sets you write in an atom (see
  `docs/customizing-glyphs.md`).
- Without `statusline-contract.js` beside it, the statusline prints one line
  naming the missing file and the fix.

## 1.1.0 — 2026-11-14

### Fixes

- **Install from InterfaceLayer.** The plugin is now listed in the central
  marketplace (`/plugin marketplace add jagp/interface-layer`, then
  `/plugin install claude-tui-dashboard@interface-layer`). The repo no longer
  ships its own `marketplace.json`.

- **Merged/closed PRs hide from line 2.** Claude Code can keep a session's
  `pr` field pinned to a long-merged PR (anthropics/claude-code#100360). The
  `--ci-refresh` child now also runs `gh pr view --json state`, and a
  MERGED or CLOSED state hides both 🔗 and 🚦. It queries by PR URL, so a PR
  from another repo than the cwd resolves correctly.

### Rebrand to claude-tui-dashboard (2026-08-24)

Renamed the plugin and its marketplace from `cc-statusline-dashboard` and
`claude-dashboard` to a single name, `claude-tui-dashboard`. Historical
entries below keep the command names they shipped under.

- Plugin directory `plugins/cc-statusline-dashboard/` →
  `plugins/claude-tui-dashboard/`
- Marketplace renamed `claude-dashboard` → `claude-tui-dashboard`; the
  install line is now
  `/plugin install claude-tui-dashboard@claude-tui-dashboard`
- Skills are invoked as `/claude-tui-dashboard:activate-dashboard`,
  `/claude-tui-dashboard:deactivate-dashboard`,
  `/claude-tui-dashboard:diagnose`
- **Breaking** — kill-switch env vars renamed: `CC_STATUSLINE_NO_PET` →
  `CLAUDE_TUI_DASHBOARD_NO_PET`, `CC_STATUSLINE_NO_SPAWN` →
  `CLAUDE_TUI_DASHBOARD_NO_SPAWN`. The old names are no longer read.
- Windows uninstall-entry Publisher string is now `claude-tui-dashboard
  (local)`

### Goal-state density (2026-08-04)

The full T0 "wire-up-now" shelf from the possibility-space catalog
(`docs/superpowers/specs/2026-08-01-dashboard-possibility-space.md`), on top
of the tooltip paradigm. No new handler verbs — every click is still
tip / copy / open / spawn or https.

- **Threshold colors everywhere**: context gauge colored by the honest
  autocompact-aware usable % (window − 33k reserve, exact math in the hover);
  rate-window remaining % green/yellow/red; burn rate colored, with a red 🪫
  swap when the projection runs dry _before_ the reset; max-effort ★ in
  yellow; vim chip colored by mode; dim `|` separators
- **New line-1 meters**: 💸 spend rate ($/h, after 10 min), ⏱ session clock
  (hover: API share / thinking ratio), 🔥/🧊 prompt-cache warmth countdown
  (TTL tier + anchor sensed from the transcript tail), ±churn badge
  (lines added/removed, hidden at zero), Σ hover gains the cache hit rate
- **New line-1 chips**: 📂+n added workspace dirs (hover lists them), 👤
  account (best-effort ~/.claude.json read, 6h cache), 🥚→🐉 session buddy
  (growth = lines+minutes+ktokens; kaomoji mood in the hover reads real
  context/quota pressure; `CC_STATUSLINE_NO_PET=1` to hide), and a staleness
  clock (dim hh:mm:ss render stamp; yellow `*` once the payload has been
  frozen >2.5 min — the long-turn stall detector)
- **Line-2 git intel**: ↑ahead ↓behind ●staged ✚modified …untracked
  ✖conflicts ⚑stash + red MERGE/REBASE/CHERRY-PICK/BISECT in-progress flag;
  green ✔ when clean. One `git --no-optional-locks status --porcelain=v2`
  cached under ~/.claude/dashboard-state/, invalidated by .git HEAD/index
  mtimes or 15s TTL; op flags and stash depth are free fs peeks; worktree
  `gitdir:` pointers resolved
- **Line-2 CI rollup**: 🚦 passed/total colored by state, click opens the
  PR checks page. Stale-while-revalidate: renders only read the cache; a
  detached `--ci-refresh` child re-runs `gh pr checks` (lock-file guarded,
  TTL 90s pending / 5m settled / 15m after failure);
  `CC_STATUSLINE_NO_SPAWN=1` disables the child
- Burn-rate hover now carries the 7d window and a RUNS-DRY-BEFORE-RESET
  warning when applicable
- Test suite: 50 → 80 checks (churn, clock, spend, usable %, colors, cache
  warm/cold, scratch-repo git intel incl. MERGE flag, canned CI cache,
  added-dirs, account, pet + kill switch, staleness stamp, and an
  everything-on URI physics sweep)

### Diagnose skill

- New `/cc-statusline-dashboard:diagnose` skill: gate-by-gate troubleshooting
  for dead statusline links (raw-link probe, hover-tooltip triage, the three
  VS Code settings that gate OSC 8 delivery on Windows, per-terminal/per-OS
  pain points, upstream issue references)

## 1.0.0 — 2026-07-25

Initial release.

- Two-line statusline (dependency-free Node script):
  - Model badge as a self-ordering medal ladder (🥉 haiku · 🥈 sonnet ·
    🥇 opus · 🏆 fable, 🎖️ unknown)
  - Reasoning-effort dial (○ ◐ ● ◉ ★), mirroring the model-picker UI
  - Rate-limit windows as **remaining** % with absolute reset stamps
    (⌛ 5-hour, 📅 7-day, unknown windows render generically)
  - Exact session token count (Σ, raw digits — never abbreviated)
  - OSC 8 clickable navigation: branch/worktree folder, PR, and
    repo/issues/cwd fallbacks so line 2 always has at least two links
  - Emoji control buttons: [📒] logs folder, [📜] transcript, [🌳] base branch
  - Compact gitflow branch display (`feature/a-b-c-d` → `f/a-b-c`)
- Windows `claudectl://` protocol suite (user-level, no admin):
  - Handler opens folders in Explorer and reveals files with `/select`;
    strictly read-only, rejects UNC paths before any filesystem probe
    (drive-by NTLM-leak protection)
  - Windowless VBS launcher (no console flash; quote-stripping hardening)
  - Idempotent register/unregister with a once-only statusline backup and a
    Windows Settings > Apps uninstall entry
- Cross-platform links: `claudectl://` on Windows, plain `file://` on
  macOS/Linux (where VS Code's terminal does not hijack them)
- `/cc-statusline-dashboard:install` and `/cc-statusline-dashboard:uninstall` skills
  (deploy + wire `settings.json > statusLine`, fully reversible)
- Glyph-ramp customization catalog (`docs/customizing-glyphs.md`)
