# Fully reverses claudectl-register.ps1 (idempotent; user-level, no admin):
# 1. Restores the statusline cached at install time (statusline.js.pre-claudectl.bak);
#    with no genuine cache (there was no statusline before), deletes the
#    dashboard's statusline.js. Either way statusline-contract.js and
#    dashboard.default.json go too, as nothing else uses them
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
#   2. a genuine cache: moved back over statusline.js
#   3. no cache: there was no statusline before, so the dashboard's own
#      statusline.js is deleted (only when it IS the dashboard's)
# Then the dashboard's shared rules file and shipped default bar are dead
# weight either way. ~/.claude/dashboard.json is the user's own design and is
# never touched. The deactivate skill removes the statusLine setting when no
# statusline is left.
$statusline = Join-Path $dest 'statusline.js'
$backup = Join-Path $dest 'statusline.js.pre-claudectl.bak'
if ((Test-Path $backup) -and (Test-DashboardStatusline $backup)) {
  Remove-Item -Force $backup
  Write-Output 'statusline cache was a copy of the dashboard; discarded'
}
if (Test-Path $backup) {
  Move-Item -Force $backup $statusline
  Write-Output 'statusline.js restored from pre-claudectl cache'
} elseif (Test-DashboardStatusline $statusline) {
  Remove-Item -Force $statusline
  Write-Output 'no statusline before activation; the dashboard statusline.js removed'
} else {
  Write-Output 'no statusline cache found; statusline.js left as-is'
}
if (-not (Test-DashboardStatusline $statusline)) {
  foreach ($name in @('statusline-contract.js', 'dashboard.default.json')) {
    $file = Join-Path $dest $name
    if (Test-Path $file) { Remove-Item -Force $file }
  }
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
