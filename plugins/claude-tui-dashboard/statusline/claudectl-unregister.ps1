# Fully reverses claudectl-register.ps1 (idempotent; user-level, no admin):
# 1. Restores the statusline cached at install time (statusline.js.pre-claudectl.bak)
#    and deletes the dashboard's statusline-contract.js and dashboard.default.json,
#    which it no longer needs (Restore-PreviousStatusline)
# 2. Removes the claudectl:// protocol key
# 3. Removes the Windows Apps & Features uninstall entry
# 4. Deletes the deployed handler files from ~/.claude (including this script's
#    deployed copy — the repo copy is never touched)
# Runs standalone OR via Settings > Apps > "Claude Control Protocol" > Uninstall.

$dest = Join-Path $env:USERPROFILE '.claude'

# Is this statusline file the dashboard's own deployed copy? (grill
# 2026-12-16, Q7) A copy of it must never become the "previous statusline"
# restore point, or deactivate would "restore" the dashboard itself.
#   - the marker line statusline.js carries ("claude-tui-dashboard:deployed-statusline")
#   - or, for copies deployed before the marker existed, any claudectl:// link
#     text: every dashboard release prints them, a hand-written statusline
#     from before activation does not
# The same function is in claudectl-register.ps1 and claudectl-unregister.ps1;
# tests/handler.tests.ps1 checks the two copies match and runs it.
function Test-DashboardStatusline {
  param([string]$File)
  if (-not (Test-Path -LiteralPath $File -PathType Leaf)) { return $false }
  $text = [System.IO.File]::ReadAllText($File)
  return $text.Contains('claude-tui-dashboard:deployed-statusline') -or $text.Contains('claudectl://')
}

# Statusline: put back whatever was live before claudectl links landed.
#   1. a cache that is itself the dashboard (an older activate, run twice on a
#      machine with no statusline, cached its own copy): not a restore point,
#      so it is deleted and treated as no cache
#   2. a genuine cache: moved back over statusline.js; the dashboard's shared
#      rules file and shipped default bar beside it are then dead weight
#   3. no cache: everything is left as it is. This script also runs from
#      Settings > Apps, where nothing edits settings.json, so the statusLine
#      setting may still run statusline.js; the deactivate skill, which does
#      own settings.json, removes the file and the setting together.
# ~/.claude/dashboard.json is the user's own design and is never touched.
# Takes the folder as a parameter so tests/handler.tests.ps1 can run it on a
# fixture folder. Returns which case ran: discarded+restored, restored, none.
function Restore-PreviousStatusline {
  param([string]$Dest)
  $statusline = Join-Path $Dest 'statusline.js'
  $backup = Join-Path $Dest 'statusline.js.pre-claudectl.bak'
  $outcome = @()
  if ((Test-Path -LiteralPath $backup) -and (Test-DashboardStatusline $backup)) {
    Remove-Item -Force -LiteralPath $backup
    $outcome += 'discarded'
  }
  if (Test-Path -LiteralPath $backup) {
    Move-Item -Force -LiteralPath $backup -Destination $statusline
    foreach ($name in @('statusline-contract.js', 'dashboard.default.json')) {
      $file = Join-Path $Dest $name
      if (Test-Path -LiteralPath $file) { Remove-Item -Force -LiteralPath $file }
    }
    $outcome += 'restored'
  } else {
    $outcome += 'none'
  }
  return ($outcome -join '+')
}

switch (Restore-PreviousStatusline $dest) {
  'restored'           { Write-Output 'statusline.js restored from pre-claudectl cache' }
  'discarded+restored' { Write-Output 'statusline.js restored from pre-claudectl cache' }
  'discarded+none'     { Write-Output 'statusline cache was a copy of the dashboard: discarded; statusline.js left as-is' }
  default              { Write-Output 'no statusline cache found; statusline.js left as-is' }
}

foreach ($key in @(
  'HKCU:\Software\Classes\claudectl',
  'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\claudectl'
)) {
  if (Test-Path $key) { Remove-Item -Recurse -Force $key }
}

foreach ($f in @('claudectl-handler.ps1', 'claudectl.vbs')) {
  $p = Join-Path $dest $f
  if (Test-Path $p) { Remove-Item -Force $p }
}

Write-Output 'claudectl:// unregistered'

# Self-delete the DEPLOYED copy last (safe in PS 5.1 — the script is fully
# read before execution). Guarded so running from the repo never deletes
# repo files.
$deployedSelf = Join-Path $dest 'claudectl-unregister.ps1'
if (Test-Path $deployedSelf) { Remove-Item -Force $deployedSelf }
