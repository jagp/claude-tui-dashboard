---
name: deactivate-dashboard
description: This skill should be used when the user asks to "deactivate the dashboard", "deactivate dashboard", "uninstall the clickable statusline", "restore my old statusline", "unregister claudectl", or runs /claude-tui-dashboard:deactivate-dashboard. Restores the pre-activation statusline and settings and removes the claudectl:// click handler.
allowed-tools: Read, Write, Edit, Bash
---

# Deactivate the dashboard

Fully reverse `/claude-tui-dashboard:activate-dashboard`: restore whatever
statusline was live before, restore the previous `statusLine` setting, and
remove the `claudectl://` registration and its deployed files.

## Step 1 — Windows: run the unregister script

Prefer the deployed copy (it self-deletes safely); fall back to the plugin's
copy if the deployed one is missing:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File "$env:USERPROFILE\.claude\claudectl-unregister.ps1"
```

The script restores `~/.claude/statusline.js` from
`statusline.js.pre-claudectl.bak` when that cache is a genuine earlier
statusline. A cache that is itself the dashboard (an older activate, run
twice, backed up its own copy; it contains `claude-tui-dashboard:deployed-statusline`
or `claudectl://`) is discarded. After a restore it also deletes `~/.claude/statusline-contract.js`
and `~/.claude/dashboard.default.json`, which only the dashboard uses. With no
genuine cache (it prints `statusline.js left as-is`) it leaves those files,
because it also runs from Settings > Apps, where nothing edits settings.json.
Then there was no statusline before activation: delete `~/.claude/statusline.js`
(only if it contains `claude-tui-dashboard:deployed-statusline` or
`claudectl://`), `~/.claude/statusline-contract.js` and
`~/.claude/dashboard.default.json` yourself; Step 3 removes the setting.
`~/.claude/dashboard.json` is the user's own and is never deleted. It removes
`HKCU:\Software\Classes\claudectl` and the Settings > Apps entry, and deletes
the deployed handler files. It is idempotent — safe to run twice.

## Step 2 — macOS/Linux: run the setup program's uninstall

Prefer the deployed copy; if it is missing, run the plugin's copy
(`${CLAUDE_PLUGIN_ROOT}/statusline/claudectl-setup.js`) the same way:

```bash
node ~/.claude/claudectl-setup.js uninstall
```

It removes the `claudectl://` registration, the handler files and the marker,
and restores `~/.claude/statusline.js` from
`statusline.js.pre-claudectl.bak` by the same rules as on Windows. If it prints
`statusline.js left as-is`, there was no statusline before activation: delete
`~/.claude/statusline.js` (only if it contains
`claude-tui-dashboard:deployed-statusline` or `claudectl://`),
`~/.claude/statusline-contract.js` and `~/.claude/dashboard.default.json`
yourself. `~/.claude/dashboard.json` is the user's own and is never deleted. It
is safe to run twice, and on a machine where the handler was never installed.

## Step 3 — Restore settings.json

1. If `~/.claude/claude-tui-dashboard.prev-settings.json` exists, set the
   `statusLine` key in `~/.claude/settings.json` back to that saved value,
   then delete the backup file. Exception: if the saved command runs
   `~/.claude/statusline.js` and Step 1 or 2 just deleted that file, the
   backup was the dashboard's own setting (saved by an older activate run
   twice): delete the backup and go to 2.
2. Otherwise remove the `statusLine` key entirely (there was none before
   activation).
3. Preserve every other key in settings.json.

## Step 4 — Verify and report

- Windows: confirm `HKCU:\Software\Classes\claudectl` no longer exists
  (`Test-Path 'HKCU:\Software\Classes\claudectl'` → False).
- macOS/Linux: confirm `~/.claude/claudectl-installed.json` is gone.
- Confirm settings.json parses as valid JSON after the edit.
- Tell the user the previous statusline (or no statusline) is back on the next
  refresh, and that the plugin itself can be removed with
  `/plugin uninstall claude-tui-dashboard`.
