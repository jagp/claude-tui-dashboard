# Installs the claudectl:// protocol (idempotent; user-level, no admin).
# 1. Caches the currently-live statusline (once) so uninstall can restore it,
#    unless that statusline is the dashboard's own (Test-DashboardStatusline)
# 2. Copies claudectl-handler.ps1 + claudectl.vbs + claudectl-unregister.ps1
#    next to ~/.claude/statusline.js
# 3. Registers HKCU:\Software\Classes\claudectl → wscript claudectl.vbs "%1"
# 4. Registers a Windows Apps & Features entry, so the OS-standard uninstall
#    flow (Settings > Apps > "Claude Control Protocol" > Uninstall) triggers
#    claudectl-unregister.ps1
# Uninstall: run claudectl-unregister.ps1, or use Settings > Apps.

$src = $PSScriptRoot
$dest = Join-Path $env:USERPROFILE '.claude'
# Without this, Copy-Item to a missing folder silently creates a FILE named
# ".claude" and the registration points at a nonexistent script.
New-Item -ItemType Directory -Force -Path $dest | Out-Null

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

# Cache whatever statusline is live BEFORE claudectl links land. Written only
# once — re-running the installer never overwrites an existing cache, so the
# restore point stays the genuine pre-claudectl statusline. The dashboard's
# own statusline is never cached: activating again (the normal upgrade) finds
# it live, and with no earlier statusline there must stay no cache at all.
# Takes the folder as a parameter so tests/handler.tests.ps1 can run it on a
# fixture folder. Returns $true when it wrote the cache.
function Save-PreviousStatusline {
  param([string]$Dest)
  $statusline = Join-Path $Dest 'statusline.js'
  $backup = Join-Path $Dest 'statusline.js.pre-claudectl.bak'
  if ((Test-Path -LiteralPath $statusline) -and -not (Test-Path -LiteralPath $backup) -and -not (Test-DashboardStatusline $statusline)) {
    Copy-Item -LiteralPath $statusline -Destination $backup
    return $true
  }
  return $false
}
[void](Save-PreviousStatusline $dest)
$backup = Join-Path $dest 'statusline.js.pre-claudectl.bak'   # named again for the report at the end

Copy-Item (Join-Path $src 'claudectl-handler.ps1'), (Join-Path $src 'claudectl.vbs'), (Join-Path $src 'claudectl-unregister.ps1') -Destination $dest -Force
$vbs = Join-Path $dest 'claudectl.vbs'

$key = 'HKCU:\Software\Classes\claudectl'
New-Item -Path "$key\shell\open\command" -Force | Out-Null
Set-ItemProperty -Path $key -Name '(default)' -Value 'URL:Claude Control (claudectl)'
New-ItemProperty -Path $key -Name 'URL Protocol' -Value '' -PropertyType String -Force | Out-Null
Set-ItemProperty -Path "$key\shell\open\command" -Name '(default)' -Value ('"{0}" "{1}" "%1"' -f (Join-Path $env:SystemRoot 'System32\wscript.exe'), $vbs)

# Apps & Features entry — the OS-standard deregistration hook. HKCU uninstall
# entries need no admin and appear in Settings > Apps > Installed apps.
$un = 'HKCU:\Software\Microsoft\Windows\CurrentVersion\Uninstall\claudectl'
New-Item -Path $un -Force | Out-Null
Set-ItemProperty -Path $un -Name 'DisplayName' -Value 'Claude Control Protocol (claudectl)'
Set-ItemProperty -Path $un -Name 'Publisher' -Value 'claude-tui-dashboard (local)'
Set-ItemProperty -Path $un -Name 'DisplayVersion' -Value '2.0.0'
Set-ItemProperty -Path $un -Name 'InstallLocation' -Value $dest
Set-ItemProperty -Path $un -Name 'UninstallString' -Value ('"{0}" -NoProfile -ExecutionPolicy Bypass -File "{1}"' -f (Join-Path $env:SystemRoot 'System32\WindowsPowerShell\v1.0\powershell.exe'), (Join-Path $dest 'claudectl-unregister.ps1'))
New-ItemProperty -Path $un -Name 'NoModify' -Value 1 -PropertyType DWord -Force | Out-Null
New-ItemProperty -Path $un -Name 'NoRepair' -Value 1 -PropertyType DWord -Force | Out-Null

Write-Output "claudectl:// registered:"
Write-Output ("  handler   : {0}" -f (Join-Path $dest 'claudectl-handler.ps1'))
Write-Output ("  command   : {0}" -f (Get-ItemProperty "$key\shell\open\command").'(default)')
Write-Output ("  uninstall : Settings > Apps > 'Claude Control Protocol (claudectl)', or {0}" -f (Join-Path $dest 'claudectl-unregister.ps1'))
if (Test-Path $backup) { Write-Output ("  statusline cache: {0}" -f $backup) }
