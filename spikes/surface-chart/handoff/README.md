# Hand-off probes: where does a status line or a band show up, and who drew it?

THROWAWAY SPIKE. Two probes for one question: when a session started in a
terminal is handed off with `/rc`, or resumed on another surface, what of the
bar reaches that surface, and which program put it there?

| Probe | What it is | What it tells you |
| -- | -- | -- |
| `statusline-probe.js` | a `statusLine` command | prints `PROBE #<count> <time> run by <chain of programs> · session <id>` and a small test card (colours, a link, emoji, a spinner frame); logs every run to `%TEMP%\ctd-statusline-probe.log` (`$CTD_PROBE_LOG` names another file) |
| `band-probe/` | a mod (plugin code inside Claude Code) | draws a band whose first line says which surface it was drawn FOR, a `press me` button whose notice says which surface the press came FROM, and pins a status text that counts |

Neither changes a setting by itself. The log holds no prompt, no transcript and
no paths of your project: the time, the chain of programs above the command
(names and program paths), the names of `CLAUDE*`, `VSCODE*`, `TERM*`, `WT_*`
variables (values for a short harmless list only), and the key names of the
input Claude Code piped in.

Checked on Linux in a real terminal session (`node check.live.js`): both draw,
the press reports `terminal`, the pinned status text sits one row above the
status line, and the status line site is raised for `terminal`.

## Run it (Windows, PowerShell)

Use a scratch folder, so your own project and settings stay out of it.

```powershell
mkdir $env:USERPROFILE\ctd-probe-scratch; cd $env:USERPROFILE\ctd-probe-scratch
$probe = "<full path to this folder>"          # ...\spikes\surface-chart\handoff
'{ "statusLine": { "type": "command", "command": "node \"' + ($probe -replace '\\','/') + '/statusline-probe.js\"" } }' | Out-File -Encoding utf8 probe-settings.json
claude --settings probe-settings.json --plugin-dir "$probe\band-probe"
```

Then go through the cases. Keep the terminal window visible beside the other
surface, so you can compare the two counts.

| # | Do this | Look at |
| -- | -- | -- |
| 1 | nothing more: the terminal session as started | the terminal |
| 2 | in that session type `/rc`, then open the session in the Desktop app | the Desktop app |
| 3 | the same session from claude.ai/code in a browser, and from the phone app | browser, phone |
| 4 | leave the terminal session (`/exit`), then resume that session from the Desktop app | the Desktop app |
| 5 | resume it in a terminal again: `claude --resume` with the same two flags | the terminal |
| 6 | start a NEW session in the Desktop app in the scratch folder | the Desktop app |
| 7 | in VS Code: the Claude Code panel in the scratch folder, and `claude` with the two flags in its integrated terminal | VS Code |

For cases 6 and 7 (panel) there are no flags to give. To offer the probe status
line there, copy `probe-settings.json` to `.claude\settings.local.json` inside
the scratch folder. Whether a project's own settings may name a status line is
part of what this shows. The band probe is left out of those two cases: loading
a folder as a plugin without a flag means editing your own settings.

## What to write down for each case

1. **Status line probe.** Is a line starting `PROBE #` visible? Does its count
   keep going up there, or is it frozen while the terminal's goes on? Are `red`
   and `green` coloured, is `link` a link, are `🥇◐ ▅` drawn?
2. **Band probe.** Is the band there? Its first line says `drawn for <surface>`:
   which surface does it name? Press `press me`: the notice says `pressed from
   <surface>`; which, and where did the notice appear?
3. **Pinned status text.** Is `status probe <n> (a mod's pinned status text)`
   visible, and counting?

## Reading the log

One line of JSON per run of the status line command. The telling fields:

- `ancestors`: the programs above the command, nearest first, with paths. A
  chain through the terminal's `claude.exe` means the terminal's Claude Code
  ran it. A chain through the Desktop app's or VS Code's own program means
  that surface ran it itself.
- `env.CLAUDE_CODE_ENTRYPOINT` and the other variable names: how that Claude
  Code was started (`cli` in a terminal).
- `input_keys`: the shape of what the command was given; compare it between
  chains.
- `session_id`: whether two surfaces ran it for the same session.

What each outcome would mean:

| You see | The log shows | Then |
| -- | -- | -- |
| the `PROBE` line in the Desktop app, counting | only the terminal's chain | the terminal's Claude Code runs the command and the app is shown its text |
| the `PROBE` line in the Desktop app, counting | a second chain, through the app's program | the app's own Claude Code runs the command for that session |
| the `PROBE` line in the Desktop app, frozen | no new lines while you look | the app shows a copy of text it was sent once |
| no `PROBE` line, but the band says `drawn for desktop` | anything | a mod's band reaches the app as a drawing; the status line does not |
| the band in the app says `drawn for terminal` | anything | the app is showing the terminal's own screen |

Send the log and what you wrote down, or let the session read the log.

## Clean up

Delete the scratch folder and `%TEMP%\ctd-statusline-probe.log*`. Nothing else
was written.
