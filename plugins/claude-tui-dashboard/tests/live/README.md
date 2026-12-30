# Live tests: a real Claude Code session, pressed like a person would

This folder starts a **real interactive `claude`** inside a pseudo-terminal, loads a mod with
`--plugin-dir`, presses the mod's Buttons with keys and with mouse clicks, and checks the
session's state after each press. No account and no model are used: the session talks to a
stand-in model server on `127.0.0.1`, and every other host is refused and recorded.

## Run

```
cd plugins/claude-tui-dashboard/tests/live
npm ci
node spike.live.js          # the harness's own proof on two small mods, about 40 s
node spike.live.js A E      # only the scenarios named (A B C D E)
node bar.live.js            # the REAL mod (this plugin), about 11 minutes
node bar.live.js F G        # only the groups named (F G H I J K), or one scenario (FA FD FM FE FS FH KN KX KL)
```

Needs Node 20 or later and `claude` on `PATH` (or `CLAUDE_BIN=<full path>`). One line is printed
per step: `PASS`, `FAIL` (exit code 1; the screen, the end of the debug log and the request log
go to `artefacts/`), `FINDING` (something the product or the mod does that its author must know;
never a failure), `NOT RUN` (the step cannot be made on this machine, with the reason) or `INFO`. `node-pty` ships prebuilt binaries for Windows and macOS; on Linux `npm ci`
compiles it (needs python, make and a C++ compiler). If that fails, `@lydell/node-pty` is the
same API with Linux binaries; it was not needed here.

## Files

| File | What it does |
| -- | -- |
| `model-server.js` | Stand-in for the Messages API. `start()` gives `{ url, requests, close }` plus `mainTurns()`, `lastMainTurn()`, `compactions()`, `paths()`, `blocked()`, `waitFor(predicate)`. Each record holds the path, `model`, `effort`, `thinking`, `outputConfig`, message and tool counts, `isMainLoop`, `isCompaction`, `carriesSummary`, `carriesReplies`, and which header carried a credential (never its value). |
| `session.js` | `Session`: `start({ baseUrl, pluginDir, cols, rows, fullscreen, cwd })`, `screen()`, `waitFor()`, `waitForPrompt()`, `type()`, `submit()`, `key()`, `click(col, row)`, `clickOn(text)`, `find(text, { row })`, `highlighted()` (where the focus ring is), `modes()` (which screen), `clipboardWrites()` (OSC 52), `watch(ms)`, `resize()`, `dump()`, `stop()`. Options `prepare(dirs)`, `preparePlugin(copy)`, `settings` and `env` (each may be a function of the run's folders) set the run up before the child starts. Columns and rows count from 1. |
| `runner.js` | What the two test files share: the result lines, one server and one session per scenario, the failure dump. |
| `standins.js` | Stand-in programs for what a press starts on a desktop (file-manager opener, dialog tool, terminal, clipboard tool, `claude`). Installed in the run's `bin` folder, the first folder of the child's `PATH`; each only writes down how it was started. Of use on Linux only: that is where the plugin's handler looks its helpers up on `PATH`. |
| `spike.live.js` | The harness's own proof: scenarios A to E, on the two fixture mods. |
| `bar.live.js` | The live test of the real mod: scenarios F to K, described at the top of the file. |
| `fixtures/spike-band` | The example mod: one row with a `Hide` Button after the first turn. |
| `fixtures/probe-band` | A band of eleven one-glyph Buttons that records each press, and whose M N E F K Buttons ask the engine to switch model, change effort and compact. |

`pluginDir` is **copied** into the run folder before it is loaded, because the engine writes
`.claude-plugin/types/` into a folder it loads. `stop()` sends `/exit`, kills only its own child
if that fails, and removes the run folder.

## The child's environment (built from nothing, never copied)

| Variable | Why |
| -- | -- |
| `PATH`, `SHELL` (Windows: `SystemRoot`, `ComSpec`, `PATHEXT` and the like) | the only ones taken from the parent: to find git, node and a shell. `PATH` begins with the run's own `bin` folder (stand-in programs) and leaves out any folder inside the real `~/.claude` |
| `HOME`, `USERPROFILE`, `APPDATA`, `LOCALAPPDATA`, `TMPDIR`/`TEMP`/`TMP` | a temporary home: the real `~/.claude` is never read or written |
| `CLAUDE_CONFIG_DIR` | a temporary configuration folder, pre-seeded (below) |
| `ANTHROPIC_BASE_URL`, `ANTHROPIC_API_KEY` | the stand-in server, and a key of no account |
| `NO_PROXY`, `HTTPS_PROXY`, `HTTP_PROXY` (both spellings) | `127.0.0.1` goes direct; every other host is sent to the stand-in as to a proxy, which records the host and refuses it |
| `DISABLE_TELEMETRY`, `DISABLE_ERROR_REPORTING`, `DISABLE_AUTOUPDATER`, `DISABLE_BUG_COMMAND`, `CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC`, `CLAUDE_CODE_DISABLE_OFFICIAL_MARKETPLACE_AUTOINSTALL` | no background traffic (without the last one the first start tries to clone the official marketplace from github.com) |
| `CLAUDE_CODE_DISABLE_TERMINAL_TITLE` | no title sequences in the stream |
| `TERM=xterm-256color`, `COLORTERM`, `LANG`, `LC_ALL` | the terminal the screen model emulates; English text to match on |
| `CLAUDE_CODE_NO_FLICKER` | only when `fullscreen` is given: `1` fullscreen, `0` main screen |

## Pre-seeded configuration

**Where the run folder is made.** A session reads `CLAUDE.md`, rules and skills from every
folder above its project, so a run folder inside your home would bring your own `~/.claude`
into the test. On Windows `%TEMP%` is inside the profile: the first run there stopped at "Allow
external CLAUDE.md file imports?" and had loaded the owner's skills. The run folder is therefore
made in the system temp folder only when that is outside your home; otherwise in `%PUBLIC%\ctd-live`
or `%ProgramData%\ctd-live` (Windows) or `/var/tmp/ctd-live`. `CTD_LIVE_TMP=<folder>` names
another one. It is removed after each run.

`<config>/.claude.json`, without which the prompt is behind dialogs:

- `hasCompletedOnboarding: true`, `theme: "dark"`: no welcome screen and theme picker (seen without it).
- `customApiKeyResponses.approved: [<last 20 characters of the key>]`: no "use this API key?" question.
- `projects[<project folder>].hasTrustDialogAccepted: true`: no "trust this folder?" question.

`<config>/settings.json` is written empty (or with the test's `settings`). Nothing had to be
seeded for the permission mode: the session starts in "auto mode" with a notice, not a dialog.

## Findings (Claude Code 2.1.358, Linux, each shown by a run of `spike.live.js`)

**Keys.** `ctrl+x` then `tab` gives the band the keyboard, on the FIRST Button (drawn inverse).
`tab`, `→` and `↓` go to the next Button; `shift+tab`, `←` and `↑` to the previous; the ring
wraps at both ends; `Home` and `End` do nothing; the engine's `[-]` mark is not in the ring.
`Enter` and `Space` press the focused Button and the ring stays (when the Button itself goes away, the
ring moves to the next one). A Button's `hotkey` presses it
while the band has the keyboard. `Esc` returns to the prompt. Any other printable key also
returns to the prompt **and is typed into it**. After a lone `Esc`, wait about 300 ms before the
next key: sent straight after, the two are read as one chord and the key is lost.

**Screens.** With no switch set this build starts **fullscreen**. Selected by
`CLAUDE_CODE_NO_FLICKER=1` / `=0` (also tried by hand: the setting `"tui": "default"` and
`CLAUDE_CODE_DISABLE_ALTERNATE_SCREEN=1` each give the main screen). Detected from the stream: fullscreen sets
`?1049h` (alternate screen) and `?1000h ?1002h ?1003h ?1006h` (mouse); the main screen sets none
of them (`session.modes()`); inside a mod `e.viewport.isFullscreen` was `true` and `false` to match.
- Fullscreen: a plain left click (SGR press and release) on a Button presses it, one-glyph and
  two-cell emoji Buttons included, and gives the band the keyboard. Two clicks on one Button
  about 0.25 s apart are a double click and press it ONCE; `click()` therefore keeps two clicks
  on one cell 0.7 s apart.
- Main screen: **no clicks**. The product asks for no mouse reports, and a report sent anyway is
  ignored. `ctrl+x tab` then `Enter` works the same as in fullscreen.
- `CLAUDE_CODE_DISABLE_MOUSE_CLICKS=1`: fullscreen with wheel reports only (`?1000h ?1006h`);
  clicks press nothing (tried by hand, not a spike step).

**State checks.** The session starts on `claude-opus-5-6` with `output_config.effort: "medium"`
and `thinking: { type: "adaptive" }`. `/model sonnet` makes the next request name
`claude-sonnet-5-6`; `/effort high` makes it carry `output_config.effort: "high"`; `/compact`
sends one more `POST /v1/messages` with the main loop's own system prompt and tools and a last
user message that begins `CRITICAL: Respond with TEXT ONLY` and asks to "create a detailed
summary of the conversation"; the next turn carries the summary and, of the earlier replies,
only the last one.

**What the model server had to implement.** Only `POST /v1/messages?beta=true` with a streamed
reply (`message_start`, `content_block_start`, `content_block_delta`, `content_block_stop`,
`message_delta` with `usage`, `message_stop`). With background traffic off the client called
nothing else: no `count_tokens`, no `/v1/models`, no title request (both extra endpoints are
served, unused). Request bodies were not compressed; `gzip` is handled.

**Different from the docs, or not in them.**
- The `SwitchModel` tool is **not registered** in a terminal session: `$.tool.call({ tool:
  "SwitchModel" })` rejects with `no tool named "SwitchModel" in this session`. From a press,
  `$.command.run({ command: "model", args })` and `{ command: "effort", args }` work, and so does
  `$.session.compact()`.
- After a turn, a model switch (typed or from a press) first opens **"Switch model?"** (the
  conversation is cached for the current model) and waits for `Enter`. `/effort` asks nothing.
- `/model` and `/effort` say the choice is "saved as your default for new sessions".
- A fake `TMUX` variable did not move the session to the main screen (the docs say tmux does).
- The debug log masks values after `apiKey=`, which breaks JSON a mod logs with that text in it.
- The debug log is the engine's own record of a mod: `ui.press <plugin>/<key> … settled in N ms`
  for every press, `$.process.run (<plugin>): node exited 0 in N ms`, `$.ui.toast (<plugin>): <text>`,
  `$.ui.copy (<plugin>): … path osc52`. `bar.live.js` waits on these lines instead of sleeping.
- The screen model needs Unicode 11 widths (`@xterm/addon-unicode11`): by default it gives an
  emoji one cell, and every column to its right is then one off the engine's.

**Not proven here.** Anything on macOS; the Desktop app and VS Code; a signed-in
session (feature flags may differ from this API-key session); real tmux; hover.

## The real mod: what `bar.live.js` shows (2.1.358, Linux)

Every mark of the shipped bar that carries an action was pressed in a real session, with the
mouse on the fullscreen screen and with the keyboard on the main screen, and each press was
checked by its effect: the model and effort named by the next request, a compaction request,
the OSC 52 clipboard write, the stand-in opener, dialog, terminal and `claude` being started.
The run's lines say what passed. What a person changing the mod should know:

**The focus ring and the rows a mark opens.**
- With the keyboard, on both screens: `ctrl+x tab`, `Enter` on the medal opens the choices and
  the ring is moved INTO the row, onto the current model (`[ opus ]`); the dial's row gets it on
  the current level, the gauge's on `[ compact now ]`. The debug log says
  `ui.focus AbovePrompt above-prompt (plugin) onto claude-tui-dashboard's pick:model:opus: moved`.
  One `shift+tab` from `[ opus ]` reaches `[ sonnet ]`.
- After a mouse CLICK on the medal, dial or gauge the ring is NOT moved into the row: it is
  nowhere or on the clicked mark, and the debug log has no `ui.focus` line for the mod's call.
  A mouse user clicks the choice, so nothing is lost.
- The gauge is one tab stop; the shipped bar has seven.
- Compacting asks first: the gauge opens `compact: [ compact now ] [ × ]`. While a turn runs,
  `compact now` sends nothing, says "Can't compact while Claude is working. Press again when
  it is idle.", and the row stays open; pressed again when idle it compacts and the row closes.
- After a compaction the gauge is a placeholder until the next reply.

**A bar from a stranger.** Of thirteen hostile marks only two are Buttons:
`claudectl://open/../../etc/passwd`, whose click still goes through the handler to the file
manager on `/etc` (handler log `reveal /etc/passwd`), and a percent-encoded
`spawn/…/prompt/x; rm -rf ~`, which the handler refuses (`reject-spawn`). Plain text, with no
effect when clicked: a mark that would set a model or an effort level by itself, a `tip`,
`compact/now`, a copy with a line break or a right-to-left override, `javascript:`, `file://`
on another host, an address with a password, and a spawn prompt with a raw space. Nothing
reached the clipboard, no address was opened, model and effort stayed as they were.

**Programs the mod starts.** The engine and the handler are both started in the plugin's own
folder. A session whose environment holds `CLAUDECTL_DRYRUN=1` (and `CLAUDECTL_OS`,
`CLAUDECTL_LAUNCHER`, `CLAUDECTL_CODE`, `CLAUDECTL_PLATFORM`) still really opens the folder.
While idle the engine runs every 5 s for the first minute (12 runs), then every 30 s; a click
brings the 5 s pace back.

**When there is no bar.** With no `node` on `PATH` the band is the one line
`dashboard: could not start node`; with a bar past the engine's limit (`--layout` answers
`{"v":1,"error":"bar too large"}`) it is `dashboard: the bar is too large to draw`. The session
stays usable in both. A valid bar of 300 one-glyph Buttons draws whole, in 6 rows, and its
Buttons can be clicked and tabbed.

**Still open.**
- With a `statusLine` command also set, the bar is drawn twice (band above the prompt, status
  line under it: 4 rows), and the two disagree: Claude Code hands the status line
  `used_percentage: 9` and hands the mod `$.session.usage().context.percent` 3 for the same
  34,000 tokens of a 1,000,000 window. The mod's payload also lacks `thinking`, `output_style`,
  `prompt_cache`, `fast_mode`, `exceeds_200k_tokens`, so the band shows fewer marks.
- The effort dial shows "·" until the first turn ends, and a level typed as `/effort` shows only
  after the next turn ends (the level comes from a Stop hook). The level itself is kept in
  `settings.json` as `modelSettings.<model id>.effortLevel`, the model as `model`.
- The refusal toast of the new-session mark is "spawn: not done (exit 1)", with no reason.
- At 60 columns the band takes 6 rows (8 with the model choices open), one row holding only a
  placeholder; at 100 columns 3 rows. Nothing is cut off and clicks in wrapped lines land.
- The placeholder frames (◐ ◓ ◑ ◒) are the same shapes as the effort dial's "medium" (◐).

**Not shown by this test.** macOS; the Desktop app and VS Code; a signed-in
session; the PR and CI link marks (the test folder is no repository); a real dialog, terminal
window or second session (stand-ins took their place).

## Windows and macOS

Nothing in the scripts is Linux-only by design. Windows has run (below); macOS has not.
Where the platform matters, the code is in one place and marked `PLATFORM-SPECIFIC`:
`findClaude()` (looks for `claude.exe`, then `claude.cmd`), `spawnTarget()` (a `.cmd` goes
through `cmd.exe /d /s /c`), `buildEnv()` (the variables Windows needs to start a program) and
`projectSpellings()` (the trust record is seeded under every spelling of the folder, since the
one the child uses on Windows has not been observed). `bar.live.js` adds `openEffect()`: how
"the folder was opened" is checked per system (Linux: a stand-in opener; macOS: Finder's
windows, written but not yet run; Windows: Explorer's windows). The stand-in programs
exist only where the handler looks its helpers up on `PATH`, which is Linux: on Windows and
macOS the dry-run check (F7c), the new-session steps (F8) and the hostile clicks (F9) print
`NOT RUN`, because a real dialog would open and a person would have to answer it. The no-`node`
scenario (K1) prints `NOT RUN` where `claude` is the npm script (`claude.cmd`), which itself
needs node.

**Windows 11, Claude Code 2.1.358 (`claude.exe`), Node 24, under ConPTY.** Every scenario of
both files was run and none failed: `spike.live.js` A to E, 34 passed with the same findings as
on Linux; `bar.live.js` in three runs (F, then G H I, then J K), 19 + 15 + 11 passed, J3 and J4
being counted in each. `NOT RUN`: F7b, F7c, F8b and F9b (F8a and F9a, which only draw, ran).
K1 ran, since `claude` is `claude.exe` there. What the run showed:

- ConPTY passes SGR mouse reports on to the child: clicks press Buttons as on Linux.
- With no switch set the build starts fullscreen there too.
- Run folders were made in `%PUBLIC%\ctd-live` (`%TEMP%` is inside the home folder), no dialog
  stood before the prompt, and the owner's own `settings.json` and `dashboard.json` were the
  same bytes after the runs as before.
- The 📁 press opens a real Explorer window (F7, H2, H4) and nothing closes it: three windows
  are left open after a whole run, on the folder above the removed run folder.
- The PowerShell handler keeps its log under `%LOCALAPPDATA%\claudectl`, not beside itself as
  the Node handler does. The harness points that into the run's home, so the owner's own log
  got no line; `handlerLog()` reads it there (F7: `open  <the run's project folder>`).

On a hosted cloud container the binary may also read a sign-in token of the container's own,
whatever `HOME` says, and show a warning about it. The harness cannot stop the read; it shows
instead that every request carried the dummy key and none a bearer token, and that no other
host was reached. A PC has no such file.
