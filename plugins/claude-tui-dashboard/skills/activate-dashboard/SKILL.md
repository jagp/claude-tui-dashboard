---
name: activate-dashboard
description: This skill should be used when the user asks to "activate the dashboard", "activate dashboard", "install the clickable statusline", "set up the statusline", "register claudectl", or runs /claude-tui-dashboard:activate-dashboard. Deploys the dashboard statusline into ~/.claude/statusline.js, wires settings.json, and registers the claudectl:// click handler for the current user. With a JSON object argument it only validates and echoes the dashboard config — no deployment.
allowed-tools: Read, Write, Edit, Bash, AskUserQuestion
---

# Activate the dashboard

Deploy the plugin's statusline to `~/.claude/statusline.js`, point the user's
`statusLine` setting at it, and register the `claudectl://` click handler so
links open the file manager, copy text or start a session instead of being
hijacked by VS Code's terminal. All steps are idempotent and reversible via
`/claude-tui-dashboard:deactivate-dashboard`.

## Step 0 — Refuse to run outside an active plugin install

Activation must only work when this plugin is installed and enabled through
Claude Code's plugin system — never from a bare repo checkout.

Resolve this skill's base directory and require that it lives under the
user's plugin cache (a path containing `.claude/plugins/`, e.g.
`~/.claude/plugins/cache/<marketplace>/claude-tui-dashboard/...`). If it
resolves anywhere else (a git checkout, a worktree, a downloaded folder),
STOP without deploying anything and tell the user to install the plugin
first:

```
/plugin marketplace add jagp/interface-layer
/plugin install claude-tui-dashboard@interface-layer
```

Then re-run `/claude-tui-dashboard:activate-dashboard`.

Below, `${CLAUDE_PLUGIN_ROOT}` means the plugin root resolved from this
skill's base directory (two levels above `skills/activate-dashboard/`) —
substitute it literally in every command. The files used:

- `${CLAUDE_PLUGIN_ROOT}/statusline/statusline.js` — the statusline itself
- `${CLAUDE_PLUGIN_ROOT}/statusline/statusline-contract.js` — the widget-engine rules it loads (shared with the webapp); always deployed beside it
- `${CLAUDE_PLUGIN_ROOT}/statusline/dashboard.default.json` — the shipped bar (a v2 manifest), used whenever `~/.claude/dashboard.json` is missing or invalid; always deployed beside it
- `${CLAUDE_PLUGIN_ROOT}/statusline/claudectl-register.ps1` — Windows protocol installer
- `${CLAUDE_PLUGIN_ROOT}/statusline/claudectl-unregister.ps1`, `claudectl-handler.ps1`, `claudectl.vbs` — deployed by the register script
- `${CLAUDE_PLUGIN_ROOT}/statusline/claudectl-setup.js` — macOS and Linux installer; it deploys `claudectl-handler.js` and itself

## Config mode — optional object argument (extensibility seam)

If the invocation carries an argument that parses as a JSON object, do NOT
deploy anything. This is the seam for the future state where activation
consumes a dashboard config (the web editor's exported artifact):

1. Validate the object as a `version: 2` atom manifest (`rows[].items`, each
   item a widget with `atoms`, or a `{ "sep": … }` separator; the shape is in the
   repo's `docs/superpowers/specs/2026-11-22-widget-engine-lean.md` §3, and
   `${CLAUDE_PLUGIN_ROOT}/statusline/dashboard.default.json` is a full
   example) with the engine's own check, so the reasons match what the
   statusline would do. Run this in bash exactly as written, pasting the
   object in place of `<the object>` on its own lines. The quoted heredoc
   passes it as data on stdin, so no character in it can reach the shell;
   keep the closing `MANIFEST_EOF` at the start of its line:

```bash
node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{let r;try{r=require(process.argv[1]).validateManifest(JSON.parse(s))}catch(e){r={ok:false,reason:"not valid JSON"}}console.log(JSON.stringify(r))})' "${CLAUDE_PLUGIN_ROOT}/statusline/statusline-contract.js" <<'MANIFEST_EOF'
<the object>
MANIFEST_EOF
```

   It prints `{"ok":true}` or `{"ok":false,"reason":"…"}` (for example
   `version must be 2`, `widget "a" atom 0 needs a positive integer width`,
   `duplicate widget id "a"`, `this manifest uses widgets[]; it predates atoms
   and must be rebuilt in the webapp`, `not valid JSON`).
2. Output ONLY the object itself — one fenced code block, no prose
   before or after, no file writes, no settings changes.
3. Unknown keys pass through untouched (forward compatibility). If the check
   fails, output `{"error": "<the reason>"}` instead — still JSON only.

Future versions will act on the object (write `~/.claude/dashboard.json`,
then deploy); today it is echo-only by design.

## Prerequisites

1. Verify Node.js is available: `node --version`. If missing, stop and tell the
   user Node.js is required (the statusline is a Node script).
2. Determine the platform (`process.platform` / `$env:OS`): Windows uses
   `claudectl-register.ps1`, macOS and Linux use `claudectl-setup.js`.

## Step 1 — Preserve what the user already has

A statusline file is **the dashboard's own** when it contains the line
`claude-tui-dashboard:deployed-statusline` or the text `claudectl://` (copies
deployed before that marker existed). The dashboard's own statusline is never
backed up as "what the user had": activating again is the normal upgrade, and
backing it up would make deactivate "restore" the dashboard.

1. Read `~/.claude/settings.json`. If it contains a `statusLine` key, save the
   exact current value to `~/.claude/claude-tui-dashboard.prev-settings.json`
   (create the file with the JSON value). Skip this if that backup file
   already exists (never overwrite an existing backup on re-activation), and
   skip it if the command runs `~/.claude/statusline.js` and that file is the
   dashboard's own.
2. **Windows:** run the register script BEFORE copying the statusline — it
   caches the currently-live `~/.claude/statusline.js` (once) as
   `statusline.js.pre-claudectl.bak`, which is the deactivation restore point:

   ```powershell
   powershell -NoProfile -ExecutionPolicy Bypass -File "${CLAUDE_PLUGIN_ROOT}/statusline/claudectl-register.ps1"
   ```

   This registers `HKCU:\Software\Classes\claudectl` (user-level, no admin),
   deploys the handler files to `~/.claude`, and adds a Settings > Apps
   uninstall entry. The handler's mutating verbs are deliberately gated: paths
   are local fixed-drive only with UNC rejected before any filesystem probe
   (drive-by NTLM-leak protection), and process-spawning verbs confirm first.
3. **macOS/Linux:** run the setup program BEFORE copying the statusline. It
   saves the live statusline by the same rule as on Windows, registers
   `claudectl://` for this user only (no admin), and writes
   `~/.claude/claudectl-installed.json`, which tells the statusline that
   clicks have a handler:

   ```bash
   node "${CLAUDE_PLUGIN_ROOT}/statusline/claudectl-setup.js" install
   ```

   - Exit 0: installed. Pass on what it lists as missing: on Linux, copying
     needs `xclip`, `xsel` or `wl-copy`, and new sessions and tooltips with an
     action need `zenity` or `kdialog`. On macOS it adds a small app,
     `~/Applications/claudectl.app`, and the first new-session click asks for
     permission to control Terminal.
   - Exit 3: this machine cannot use the click handler (WSL, or no desktop).
     Continue: folder links are then plain `file://` links.
   - Any other code: show its message and continue without the handler.

## Step 2 — Deploy the statusline

Copy all three files to `~/.claude/`, overwriting:

- `${CLAUDE_PLUGIN_ROOT}/statusline/statusline.js` → `~/.claude/statusline.js`
- `${CLAUDE_PLUGIN_ROOT}/statusline/statusline-contract.js` → `~/.claude/statusline-contract.js`
- `${CLAUDE_PLUGIN_ROOT}/statusline/dashboard.default.json` → `~/.claude/dashboard.default.json`

`statusline.js` loads the other two from its own folder. Without the
contract file the bar is one line saying so; without the default manifest
(and no valid `~/.claude/dashboard.json`) it prints `status`. Never write or
overwrite `~/.claude/dashboard.json`: that file is the user's own design.

## Step 3 — Wire up settings.json

Merge into `~/.claude/settings.json` (preserve all other keys):

```json
{
  "statusLine": {
    "type": "command",
    "command": "node \"<absolute home path>/.claude/statusline.js\""
  }
}
```

Write the user's real absolute home path — `${CLAUDE_PLUGIN_ROOT}` must NOT be
used here (settings.json does not expand it), and `~` expansion inside quoted
Windows commands is unreliable.

## Step 4 — Verify

Pipe a sample payload through the deployed script and confirm the default
bar's rows render (the model badge first on row 1), and that the output is not the one-line
"statusline-contract.js missing" message. (If the user already has their own
`~/.claude/dashboard.json`, the bar is theirs instead: check that it renders
its rows, which may have no links at all.)

```bash
echo '{"model":{"id":"claude-opus-5"},"effort":{"level":"high"},"rate_limits":{"five_hour":{"used_percentage":20,"resets_at":1753500000}},"context_window":{"total_input_tokens":1200,"total_output_tokens":345},"workspace":{"current_dir":"'$HOME'"},"transcript_path":"'$HOME'/.claude/t.jsonl"}' | node ~/.claude/statusline.js
```

On Windows, optionally verify the protocol without launching anything:

```powershell
$env:CLAUDECTL_DRYRUN=1; powershell -NoProfile -File "$env:USERPROFILE\.claude\claudectl-handler.ps1" "claudectl://open/C:/Users"
```

Expect `action=open path=C:\Users dir=True file=False`.

On macOS and Linux, check the handler (this opens nothing):

```bash
node ~/.claude/claudectl-setup.js status
```

## Step 5 — Report

Tell the user: the dashboard is active on the next statusline refresh (or
restart of Claude Code); links are Ctrl/Alt+click in hyperlink-aware terminals
(Windows Terminal, VS Code, iTerm2, WezTerm); deactivate via
`/claude-tui-dashboard:deactivate-dashboard` or (Windows) Settings > Apps >
"Claude Control Protocol (claudectl)".
