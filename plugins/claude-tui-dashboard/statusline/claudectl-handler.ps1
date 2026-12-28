# claudectl:// protocol handler — actuator verbs for statusline links.
# Invoked by the OS (via claudectl.vbs, see claudectl-register.ps1) when a
# claudectl:// link is clicked in any terminal, including VS Code's integrated
# terminal (which intercepts file:// links itself but must hand unknown
# schemes to the OS).
#
# URI shapes (produced by statusline.js from dashboard.json):
#   claudectl://open/C:/Users/jared/Some%20Dir        → Explorer window on the folder
#   claudectl://open/C:/Users/jared/Some%20Dir/f.txt  → Explorer with the file selected
#   claudectl://vsexplorer/C:/Users/you/Some%20Dir    → add the folder to the current VS Code window
#   claudectl://vsexplorer/C:/…/f.txt                 → open the file in a tab of the current VS Code window
#   claudectl://tip/<prose>                           → informational hover target, no-op
#   claudectl://tip/<prose>/do/<encoded-action>       → confirm, then re-dispatch <encoded-action>
#   claudectl://copy/<encoded-text>                   → put decoded text on the clipboard
#   claudectl://spawn/<encoded-dir>                   → confirm, then new Claude session in <dir>
#   claudectl://spawn/<encoded-dir>/prompt/<encoded>  → same, with an initial prompt
#
# SECURITY POSTURE (sacred): a registered scheme is invocable by ANY web page,
# so every verb must be safe against a drive-by click:
#   open  : shows an existing local path in Explorer. Read-only, no execution.
#           Drive-letter paths ONLY — a UNC target (\\host\share) would make
#           Test-Path open an outbound SMB/WebDAV connection that auto-sends
#           the user's NTLM credentials (a drive-by hash-leak primitive), so
#           UNC is rejected BEFORE any filesystem probe.
#   vsexplorer : the same path guard as open (drive letter only, UNC refused
#           before any probe; a nonexistent path does nothing), then the VS
#           Code launcher (`code`): `code -a "<dir>"` adds a folder to the last
#           active window, `code -r "<file>"` opens a file in it (grill
#           2026-12-16, Q4-D, Q6). `code` is code.cmd, a batch file, so cmd
#           reads the line: the path is double-quoted (cmd leaves & | < > ^
#           alone inside quotes; a drive-letter path cannot start with "-" or
#           hold a quote) and a path with "%" is refused, since cmd expands
#           %NAME% even inside quotes. No `code` on PATH: the one dialog this
#           handler shows for a failure, an OK box saying so (Q4 asked for it;
#           a click on a real folder deserves an answer).
#   tip   : inert by design — the link exists to carry a hover tooltip; a
#           click exits 0 silently. If the tail carries "/do/<encoded-action>"
#           the decoded action is one of two kinds:
#             - claudectl://(open|vsexplorer|copy|spawn)/ : a Yes/No dialog naming the
#               EXACT action gates the re-dispatch, which goes back through
#               this same allowlist (never a shell);
#             - https://<host>… : opened in the default browser with no
#               dialog (a web page can already open web pages), only after
#               [uri] parses it as https with a host and no user:password,
#               and only as the parsed AbsoluteUri (grill 2026-12-16, Q5).
#           Anything else is refused.
#   copy  : clipboard-only, capped at 4096 decoded chars (no clipboard bombs).
#           Writes text to the clipboard and nothing else — no UI, no exec.
#   spawn : launches a NEW interactive Claude session, so it is confirm-gated:
#           the target must be an existing drive-letter directory and a Yes/No
#           dialog naming the directory AND the whole prompt must be
#           accepted. Refused outright (grill 2026-12-16, Q2): a folder with
#           ";" (Windows Terminal splits on it), a prompt with ; & | ` or a
#           line break, a prompt starting with "-" (it would be a claude
#           flag), a prompt over $script:SpawnPromptMax chars (the dialog
#           could not show it all), and a prompt of one plain word: claude
#           runs its subcommand of that name instead of starting a session
#           (purge deletes a project's data), "--" does not stop it, and
#           later versions may add more names. "mcp list" is one argument
#           with a space in it, which claude takes as a prompt; so is text
#           after "!". A prompt that starts with "/" does run that slash
#           command, on purpose: the dialog shows it.
#           What is left of the prompt is stripped of
#           quotes (ASCII and curly) and control chars, and Get-SpawnLaunch
#           builds the one argument string Start-Process gets: for wt every
#           argument is double-quoted by ConvertTo-QuotedArg (Windows argv
#           rules, a trailing backslash run doubled); for the PowerShell
#           fallback the prompt is one single-quoted string, quotes doubled.
#           The dryrun prints that exact string (launch=…), and
#           CLAUDECTL_LAUNCHER=wt|powershell forces a launcher for tests.
#   The verb list itself ($script:ClaudectlVerbs) is shared with
#   statusline-contract.js, which never prints a link to any other verb.
# Nothing here may ever delete, write files, or execute attacker-controlled
# command lines (see the security notes in README.md). Rejects exit nonzero
# but never surface error UI — a stray click must be invisible, not scary.
#
# Every real (non-dryrun) invocation appends one line (timestamp, action,
# first 120 chars of the argument) to %LOCALAPPDATA%\claudectl\invocations.log;
# logging failures are swallowed.
#
# Set CLAUDECTL_DRYRUN=1 to print the resolved action (including what a
# tip//do/ WOULD dispatch) instead of doing it — no UI, no side effects.

param([Parameter(Mandatory = $true)][string]$Uri)

$script:DryRun = [bool]$env:CLAUDECTL_DRYRUN

# The verbs this handler implements. statusline-contract.js
# keeps the same list (CLAUDECTL_VERBS) and drops any manifest action naming
# another verb before it becomes a link; tests/engine.tests.js reads this line
# and the switch below and fails if the three disagree. Add a verb here, in
# its switch branch and in the contract, in one commit.
$script:ClaudectlVerbs = @('open', 'vsexplorer', 'copy', 'spawn', 'tip')

# A spawn prompt longer than this is refused, so the confirm dialog always
# shows the whole of what will be typed into the new session (grill Q2).
$script:SpawnPromptMax = 500

# Dryrun prints go straight to stdout via [Console]::Out — Write-Output inside
# Invoke-Claudectl would land in the function's return pipeline (the caller
# captures it as the exit code) and never reach the terminal.
function Write-HandlerOut {
  param([string]$Text)
  [Console]::Out.WriteLine($Text)
}

# Append one line to %LOCALAPPDATA%\claudectl\invocations.log. Best-effort:
# creates the directory, truncates the arg to 120 chars, swallows all failures
# (a click handler must never die or show UI because a log write failed).
function Write-InvocationLog {
  param([string]$Action, [string]$Arg)
  if ($script:DryRun) { return }
  try {
    $logDir = Join-Path $env:LOCALAPPDATA 'claudectl'
    if (-not (Test-Path -LiteralPath $logDir)) {
      New-Item -ItemType Directory -Force -Path $logDir | Out-Null
    }
    if ($null -eq $Arg) { $Arg = '' }
    $snippet = $Arg
    if ($snippet.Length -gt 120) { $snippet = $snippet.Substring(0, 120) }
    $line = '{0}  {1}  {2}' -f (Get-Date -Format 'yyyy-MM-dd HH:mm:ss'), $Action, $snippet
    Add-Content -LiteralPath (Join-Path $logDir 'invocations.log') -Value $line -Encoding UTF8
  } catch { }
}

# Yes/No confirm dialog. Returns $true only on an explicit Yes; any failure to
# show the dialog counts as No (never proceed unconfirmed, never surface errors).
function Show-ClaudectlConfirm {
  param([string]$Message)
  try {
    Add-Type -AssemblyName System.Windows.Forms
    $answer = [System.Windows.Forms.MessageBox]::Show(
      $Message, 'claudectl',
      [System.Windows.Forms.MessageBoxButtons]::YesNo,
      [System.Windows.Forms.MessageBoxIcon]::Question)
    return ($answer -eq [System.Windows.Forms.DialogResult]::Yes)
  } catch { return $false }
}

# One-button notice (vsexplorer with no `code` on PATH). Any failure to show
# it is swallowed: the click then just does nothing.
function Show-ClaudectlNotice {
  param([string]$Message)
  try {
    Add-Type -AssemblyName System.Windows.Forms
    [void][System.Windows.Forms.MessageBox]::Show(
      $Message, 'claudectl',
      [System.Windows.Forms.MessageBoxButtons]::OK,
      [System.Windows.Forms.MessageBoxIcon]::Information)
  } catch { }
}

# The VS Code launcher vsexplorer runs: the first `code` on PATH (code.cmd on
# Windows), or $null when there is none. Under CLAUDECTL_DRYRUN only,
# $env:CLAUDECTL_CODE replaces it (tests point it at a stand-in, or at a
# missing file to act out "not installed"); a real click never honours it,
# since it names an arbitrary program.
function Get-CodeLauncher {
  if ($script:DryRun -and $env:CLAUDECTL_CODE) {
    if (Test-Path -LiteralPath $env:CLAUDECTL_CODE -PathType Leaf) { return $env:CLAUDECTL_CODE }
    return $null
  }
  $found = Get-Command code -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($found) { return $found.Source }
  return $null
}

# Decode a percent-encoded path segment into a local filesystem path, or $null
# if it fails the drive-letter guard. The guard runs BEFORE any filesystem
# probe (see the UNC/NTLM rationale in the header).
function ConvertTo-LocalPath {
  param([string]$Raw)
  $p = [uri]::UnescapeDataString($Raw) -replace '/', '\'
  $p = $p.TrimEnd('\')
  if ($p -match '^[A-Za-z]:$') { $p += '\' }  # bare drive letter → its root
  if ($p -notmatch '^[A-Za-z]:\\') { return $null }
  return $p
}

# Wrap one argument in double quotes for a Windows command line, following
# the CommandLineToArgvW rules: a run of backslashes is literal unless it
# comes right before a quote, so the run before the closing quote is doubled
# ("C:\" would otherwise escape its own closing quote and swallow the rest of
# the line). The text never contains a quote: spawn strips them first.
function ConvertTo-QuotedArg {
  param([string]$Text)
  $trailing = [regex]::Match($Text, '\\*$').Value
  return '"' + $Text + $trailing + '"'
}

# Build what spawn will start, as one launcher + one argument string, so the
# dryrun can print exactly what a real click runs (tests/handler.tests.ps1
# splits it again and checks every argument).
#   wt          : wt.exe -w 0 nt -d "<dir>" claude ["<prompt>"]
#   powershell  : powershell.exe -NoExit -Command claude ['<prompt>'], where
#                 the prompt is a single-quoted PowerShell string with its
#                 single quotes doubled, so nothing in it is interpolated.
# CLAUDECTL_LAUNCHER=wt|powershell forces one (tests); otherwise wt when
# Windows Terminal is installed.
function Get-SpawnLaunch {
  param([string]$Dir, [string]$Prompt)
  $launcher = $env:CLAUDECTL_LAUNCHER
  if ($launcher -ne 'wt' -and $launcher -ne 'powershell') {
    $launcher = 'powershell'
    if (Get-Command wt.exe -ErrorAction SilentlyContinue) { $launcher = 'wt' }
  }
  if ($launcher -eq 'wt') {
    $arguments = '-w 0 nt -d ' + (ConvertTo-QuotedArg $Dir) + ' claude'
    if ($Prompt) { $arguments += ' ' + (ConvertTo-QuotedArg $Prompt) }
    return @{ Launcher = 'wt'; File = 'wt.exe'; Arguments = $arguments }
  }
  $command = 'claude'
  if ($Prompt) { $command = "claude '{0}'" -f ($Prompt -replace "'", "''") }
  return @{ Launcher = 'powershell'; File = 'powershell.exe'; Arguments = '-NoExit -Command ' + $command }
}

# Parse and dispatch one claudectl:// URI. Returns the process exit code.
# tip//do/ re-dispatches by recursing here, so the allowlist and every guard
# apply to the inner action exactly as they would to a directly clicked link.
function Invoke-Claudectl {
  param([string]$Uri, [int]$Depth = 0)

  if ($Depth -gt 1) { return 1 }  # tip/do targets cannot themselves recurse

  # Tolerate 0-3 slashes after the colon (URI normalizers vary) and a
  # percent-encoded drive colon (C%3A) — UnescapeDataString restores it.
  $m = [regex]::Match($Uri, '^claudectl:/{0,3}(?<action>[A-Za-z]+)/(?<rest>.+)$')
  if (-not $m.Success) {
    if ($script:DryRun) { Write-HandlerOut "rejected malformed uri=$Uri" }
    return 1
  }
  $action = $m.Groups['action'].Value.ToLower()
  $rest = $m.Groups['rest'].Value

  switch ($action) {

    'open' {
      $path = ConvertTo-LocalPath $rest
      if (-not $path) {
        if ($script:DryRun) { Write-HandlerOut "rejected action=open path=$([uri]::UnescapeDataString($rest) -replace '/', '\')" }
        Write-InvocationLog 'reject-open' $rest
        return 1
      }
      $isDir = Test-Path -LiteralPath $path -PathType Container
      $isFile = Test-Path -LiteralPath $path -PathType Leaf
      if ($script:DryRun) {
        Write-HandlerOut "action=open path=$path dir=$isDir file=$isFile"
        return 0
      }
      Write-InvocationLog 'open' $path
      if ($isDir) {
        Start-Process explorer.exe -ArgumentList "`"$path`""
      } elseif ($isFile) {
        Start-Process explorer.exe -ArgumentList "/select,`"$path`""
      }
      # Nonexistent path: do nothing (never surface an error UI from a click).
      return 0
    }

    'vsexplorer' {
      # 1. the open verb's guard: a drive-letter path, decoded, or nothing
      $path = ConvertTo-LocalPath $rest
      if (-not $path) {
        if ($script:DryRun) { Write-HandlerOut "rejected action=vsexplorer path=$([uri]::UnescapeDataString($rest) -replace '/', '\')" }
        Write-InvocationLog 'reject-vsexplorer' $rest
        return 1
      }
      # 2. code.cmd goes through cmd, which expands %NAME% even in quotes
      if ($path.Contains('%')) {
        if ($script:DryRun) { Write-HandlerOut "rejected action=vsexplorer reason=unsafe-path path=$path" }
        Write-InvocationLog 'reject-vsexplorer' $rest
        return 1
      }
      # 3. a nonexistent path does nothing, exactly as open
      $isDir = Test-Path -LiteralPath $path -PathType Container
      $isFile = Test-Path -LiteralPath $path -PathType Leaf
      if (-not ($isDir -or $isFile)) {
        if ($script:DryRun) { Write-HandlerOut "action=vsexplorer path=$path dir=False file=False" }
        return 0
      }
      # 4. find the launcher; without one, say so (the one failure dialog)
      $code = Get-CodeLauncher
      if (-not $code) {
        if ($script:DryRun) { Write-HandlerOut "rejected action=vsexplorer reason=no-code path=$path"; return 1 }
        Write-InvocationLog 'reject-vsexplorer-no-code' $path
        Show-ClaudectlNotice "VS Code's ``code`` command is not on PATH, so this link cannot open:`n`n$path`n`nIn VS Code, run ""Shell Command: Install 'code' command in PATH"" from the Command Palette, or reinstall VS Code with the PATH option."
        return 1
      }
      # 5. a folder is added to the window, a file opens in it (Q6)
      $flag = if ($isDir) { '-a' } else { '-r' }
      $arguments = "$flag $(ConvertTo-QuotedArg $path)"
      if ($script:DryRun) {
        Write-HandlerOut "action=vsexplorer path=$path dir=$isDir file=$isFile"
        Write-HandlerOut "launch=$code $arguments"
        return 0
      }
      Write-InvocationLog 'vsexplorer' $path
      Start-Process -FilePath $code -ArgumentList $arguments -WindowStyle Hidden
      return 0
    }

    'tip' {
      $doIdx = $rest.LastIndexOf('/do/')
      if ($doIdx -lt 0) {
        # Pure hover target — the tooltip is the payload; a click is a no-op.
        if ($script:DryRun) { Write-HandlerOut "action=tip tooltip=$rest" }
        Write-InvocationLog 'tip' $rest
        return 0
      }
      # The encoded action is encodeURIComponent output (contains no raw "/"),
      # so the segment after the LAST "/do/" is exactly the action even when
      # the prose itself contains "/do/".
      $target = [uri]::UnescapeDataString($rest.Substring($doIdx + 4))

      # An https target (grill Q5): opened in the default browser with NO
      # confirm, because opening a web page is nothing a web page cannot
      # already do. It never recurses into this handler. The safety is in the
      # parse: [uri] must call it an absolute https URI with a host and no
      # user:password part, and what is launched is the parsed AbsoluteUri
      # (spaces and quotes percent-encoded), never the raw text, so
      # Start-Process can only ever see an https URL, not a program path.
      if ($target -match '^https:') {
        $parsed = $null
        $isWeb = [uri]::TryCreate($target, [UriKind]::Absolute, [ref]$parsed) -and
          $parsed.Scheme -eq 'https' -and $parsed.Host -and -not $parsed.UserInfo -and
          $target -match '^https://[^/?#\s@]+([/?#]|$)'
        if (-not $isWeb) {
          if ($script:DryRun) { Write-HandlerOut "rejected action=tip do=$target reason=bad-https" }
          Write-InvocationLog 'reject-tip' $rest
          return 1
        }
        if ($script:DryRun) {
          Write-HandlerOut "action=tip do=$target"
          Write-HandlerOut "action=browse url=$($parsed.AbsoluteUri)"
          return 0
        }
        Write-InvocationLog 'browse' $parsed.AbsoluteUri
        Start-Process -FilePath $parsed.AbsoluteUri
        return 0
      }

      # Anything else must be one of this handler's own verbs, except tip
      # itself (a tip inside a tip would only nest confirms).
      $doVerbs = ($script:ClaudectlVerbs | Where-Object { $_ -ne 'tip' }) -join '|'
      if ($target -notmatch "^claudectl://($doVerbs)/") {
        if ($script:DryRun) { Write-HandlerOut "rejected action=tip do=$target" }
        Write-InvocationLog 'reject-tip' $rest
        return 1
      }
      if ($script:DryRun) {
        Write-HandlerOut "action=tip do=$target"
        return (Invoke-Claudectl -Uri $target -Depth ($Depth + 1))
      }
      Write-InvocationLog 'tip' $rest
      $msg = "Run this action?`n`n$target"
      if (Show-ClaudectlConfirm $msg) {
        return (Invoke-Claudectl -Uri $target -Depth ($Depth + 1))
      }
      return 0  # declined is not an error
    }

    'copy' {
      $text = [uri]::UnescapeDataString($rest)
      if ($text.Length -gt 4096) {
        if ($script:DryRun) { Write-HandlerOut "rejected action=copy reason=too-long chars=$($text.Length)" }
        Write-InvocationLog 'reject-copy' $rest
        return 1
      }
      if ($script:DryRun) {
        Write-HandlerOut "action=copy chars=$($text.Length)"
        return 0
      }
      Write-InvocationLog 'copy' $text
      try { Set-Clipboard -Value $text } catch { return 1 }
      return 0  # no UI on success
    }

    'spawn' {
      # Optional trailing "/prompt/<encoded-prompt>". The encoded prompt is
      # encodeURIComponent output (no raw "/"), so a slash after the last
      # "/prompt/" means that segment was part of the directory path.
      $encDir = $rest
      $prompt = $null
      $pIdx = $rest.LastIndexOf('/prompt/')
      if ($pIdx -ge 0) {
        $tail = $rest.Substring($pIdx + 8)
        if ($tail -notmatch '/') {
          $encDir = $rest.Substring(0, $pIdx)
          $prompt = [uri]::UnescapeDataString($tail)
        }
      }
      $dir = ConvertTo-LocalPath $encDir
      if (-not $dir) {
        if ($script:DryRun) { Write-HandlerOut "rejected action=spawn path=$([uri]::UnescapeDataString($encDir) -replace '/', '\')" }
        Write-InvocationLog 'reject-spawn' $rest
        return 1
      }
      # Refusals (grill Q2). A refusal fails closed: nothing runs and nothing
      # is shown. Two passes, because cleanup changes the text:
      #   1. on the decoded text, BEFORE cleanup (cleanup would turn a line
      #      break into a space and hide it):
      #      - the folder may not contain ";": wt.exe splits its own command
      #        line on ";" into separate subcommands, quoted or not, so
      #        C:\a;nt cmd would open a second tab running something else.
      #      - the prompt may not contain ; & | ` or a line break (the first
      #        three are command breaks for wt or a shell, the backtick is
      #        PowerShell's escape).
      #   2. on the cleaned prompt, AFTER cleanup (cleanup trims, so a
      #      leading quote or control char must not hide a "-"):
      #      - it may not start with "-": claude would read it as a flag,
      #        e.g. --dangerously-skip-permissions.
      #      - it may not be longer than $script:SpawnPromptMax, so the
      #        dialog shows all of it.
      #      - it may not be one plain word: claude would run the subcommand
      #        of that name (purge, update, ...).
      $refusal = $null
      if ($dir.Contains(';')) { $refusal = 'unsafe-dir' }
      elseif ($null -ne $prompt -and $prompt -match '[;&|`\r\n]') { $refusal = 'unsafe-prompt' }
      # Cleanup: quotes (ASCII and the curly ones PowerShell also treats as
      # quotes) and the remaining control chars become spaces, so the prompt
      # can never close the quoted argument it rides in.
      if ($prompt) { $prompt = ($prompt -replace '[\x00-\x1f\x7f"\u2018-\u201F]', ' ').Trim() }
      if (-not $refusal -and $prompt) {
        if ($prompt.StartsWith('-')) { $refusal = 'prompt-flag' }
        elseif ($prompt.Length -gt $script:SpawnPromptMax) { $refusal = 'prompt-too-long' }
        elseif ($prompt -match '^[a-z][a-z0-9_-]*$') { $refusal = 'prompt-is-command' }
      }
      if ($refusal) {
        if ($script:DryRun) { Write-HandlerOut "rejected action=spawn reason=$refusal" }
        Write-InvocationLog 'reject-spawn' $rest
        return 1
      }
      if (-not (Test-Path -LiteralPath $dir -PathType Container)) {
        if ($script:DryRun) { Write-HandlerOut "rejected action=spawn reason=no-such-dir path=$dir" }
        Write-InvocationLog 'reject-spawn' $rest
        return 1
      }
      # The dialog names the folder AND the whole prompt (grill Q2): a click
      # never starts a session with text the person did not see.
      $confirm = "Start a new Claude session in $dir`?"
      if ($prompt) { $confirm += "`n`nIt will start with this prompt:`n`n$prompt" }
      $launch = Get-SpawnLaunch -Dir $dir -Prompt $prompt
      if ($script:DryRun) {
        $pShown = '(none)'
        if ($prompt) { $pShown = $prompt }
        Write-HandlerOut "action=spawn dir=$dir prompt=$pShown launcher=$($launch.Launcher)"
        Write-HandlerOut ("confirm=" + ($confirm -replace "`n", '\n'))
        Write-HandlerOut "launch=$($launch.File) $($launch.Arguments)"
        return 0
      }
      if (-not (Show-ClaudectlConfirm $confirm)) {
        return 0  # declined is not an error
      }
      Write-InvocationLog 'spawn' $dir
      # One prebuilt argument string, so what runs is exactly what the
      # dryrun prints (Start-Process would otherwise join an array itself).
      if ($launch.Launcher -eq 'wt') {
        Start-Process -FilePath $launch.File -ArgumentList $launch.Arguments
      } else {
        Start-Process -FilePath $launch.File -WorkingDirectory $dir -ArgumentList $launch.Arguments
      }
      return 0
    }

    default {
      if ($script:DryRun) { Write-HandlerOut "rejected action=$action" }
      Write-InvocationLog "reject-$action" $rest
      return 1
    }
  }
}

# Top-level: never let an exception surface UI from a stray click.
try {
  $code = Invoke-Claudectl -Uri $Uri
} catch {
  $code = 1
}
exit $code
