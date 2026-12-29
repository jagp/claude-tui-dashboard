# handler.tests.ps1 — dryrun contract tests for claudectl-handler.ps1.
# Run:  powershell -NoProfile -ExecutionPolicy Bypass -File handler.tests.ps1
# Each case invokes the handler in a child powershell.exe with
# CLAUDECTL_DRYRUN=1 (no UI, no side effects) and asserts stdout patterns and
# the exit code. Prints PASS/FAIL per case; exits 0 only if every case passed.

$ErrorActionPreference = 'Stop'
$handler = Join-Path (Split-Path $PSScriptRoot -Parent) 'statusline\claudectl-handler.ps1'
if (-not (Test-Path -LiteralPath $handler)) {
  Write-Output "FATAL handler not found: $handler"
  exit 2
}

# Fixture: a real directory + a file with a space in its name (exercises %20).
$fixtureDir = Join-Path $env:TEMP ('claudectl-tests-' + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory -Force -Path $fixtureDir | Out-Null
$fixtureFile = Join-Path $fixtureDir 'hello world.txt'
Set-Content -LiteralPath $fixtureFile -Value 'x' -Encoding ASCII
$dirUri = $fixtureDir -replace '\\', '/'
$fileUri = ($fixtureFile -replace '\\', '/') -replace ' ', '%20'

$script:pass = 0
$script:fail = 0

function Invoke-Case {
  param([string]$Name, [string]$CaseUri, [int]$ExpectExit, [string[]]$ExpectPatterns)
  $env:CLAUDECTL_DRYRUN = '1'
  $out = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $handler $CaseUri
  $code = $LASTEXITCODE
  $stdout = (($out | Out-String) -replace "`r", '').Trim()   # LF only, so (?m)^...$ patterns see line ends
  $ok = ($code -eq $ExpectExit)
  foreach ($p in $ExpectPatterns) {
    if ($stdout -notmatch $p) { $ok = $false }
  }
  if ($ok) {
    $script:pass++
    Write-Output ('PASS  {0}' -f $Name)
  } else {
    $script:fail++
    Write-Output ('FAIL  {0}' -f $Name)
    Write-Output ('      uri     : {0}' -f $CaseUri)
    Write-Output ('      exit    : got {0}, want {1}' -f $code, $ExpectExit)
    Write-Output ('      stdout  : {0}' -f ($stdout -replace "`n", ' | '))
    Write-Output ('      patterns: {0}' -f ($ExpectPatterns -join '  AND  '))
  }
}

$escDir = [regex]::Escape($fixtureDir)
$escFile = [regex]::Escape($fixtureFile)

# --- open ---------------------------------------------------------------
Invoke-Case 'open dir' "claudectl://open/$dirUri" 0 @(
  "^action=open path=$escDir dir=True file=False$")

Invoke-Case 'open file' "claudectl://open/$fileUri" 0 @(
  "^action=open path=$escFile dir=False file=True$")

# --- tip ----------------------------------------------------------------
Invoke-Case 'tip plain (inert)' 'claudectl://tip/cache+hot+4:12+left' 0 @(
  '^action=tip tooltip=cache\+hot\+4:12\+left$')

$doTarget = "claudectl://open/$dirUri"
$doEnc = [uri]::EscapeDataString($doTarget)
Invoke-Case 'tip with /do/ (would dispatch open)' "claudectl://tip/open+this+project/do/$doEnc" 0 @(
  ('action=tip do=' + [regex]::Escape($doTarget)),
  "action=open path=$escDir dir=True file=False")

$badTarget = 'claudectl://delete/C:/x'
$badEnc = [uri]::EscapeDataString($badTarget)
Invoke-Case 'tip /do/ target outside allowlist rejected' "claudectl://tip/nice+try/do/$badEnc" 1 @(
  ('rejected action=tip do=' + [regex]::Escape($badTarget)))

# --- copy ---------------------------------------------------------------
Invoke-Case 'copy decodes and reports length' 'claudectl://copy/hello%20world' 0 @(
  '^action=copy chars=11$')

$big = 'a' * 4097
Invoke-Case 'copy over 4096-char cap rejected' "claudectl://copy/$big" 1 @(
  '^rejected action=copy reason=too-long chars=4097$')

# --- spawn --------------------------------------------------------------
Invoke-Case 'spawn dir (no prompt)' "claudectl://spawn/$dirUri" 0 @(
  "(?m)^action=spawn dir=$escDir prompt=\(none\) launcher=(wt|powershell)$",
  "(?m)^confirm=Start a new Claude session in $escDir\?$")

Invoke-Case 'spawn dir with prompt' "claudectl://spawn/$dirUri/prompt/fix%20the%20bug" 0 @(
  "(?m)^action=spawn dir=$escDir prompt=fix the bug launcher=(wt|powershell)$",
  "(?m)^confirm=Start a new Claude session in $escDir\?\\n\\nIt will start with this prompt:\\n\\nfix the bug$")

Invoke-Case 'spawn nonexistent dir rejected' 'claudectl://spawn/C:/claudectl-no-such-dir-a1b2c3' 1 @(
  '^rejected action=spawn reason=no-such-dir')

# --- spawn refusals (grill 2026-12-16, Q2) ------------------------------
# Each is refused BEFORE the folder is probed or anything is shown.
foreach ($case in @(
    @('semicolon', 'a%3B%20nt%20cmd', 'unsafe-prompt'),
    @('ampersand', 'a%20%26%20b', 'unsafe-prompt'),
    @('pipe', 'a%20%7C%20b', 'unsafe-prompt'),
    @('backtick', 'a%60b', 'unsafe-prompt'),
    @('newline', 'a%0Ab', 'unsafe-prompt'),
    @('carriage return', 'a%0Db', 'unsafe-prompt'),
    @('leading flag', '--dangerously-skip-permissions', 'prompt-flag'),
    @('leading flag after spaces', '%20%20-p%20x', 'prompt-flag'),
    @('leading flag behind a quote', '%22--dangerously-skip-permissions', 'prompt-flag'),
    @('leading flag behind a control char', '%01-p%20x', 'prompt-flag'),
    @('leading flag behind a curly quote', '%E2%80%9C-p%20x', 'prompt-flag'),
    @('the subcommand purge', 'purge', 'prompt-is-command'),
    @('the subcommand setup-token', 'setup-token', 'prompt-is-command'),
    @('a subcommand in capitals', 'MCP', 'prompt-is-command'),
    @('a subcommand in quotes and spaces', '%20%22update%22%20', 'prompt-is-command'),
    @('any one word', 'some_word-2', 'prompt-is-command'))) {
  Invoke-Case ('spawn prompt refused: ' + $case[0]) "claudectl://spawn/$dirUri/prompt/$($case[1])" 1 @(
    "^rejected action=spawn reason=$($case[2])$")
}
$long = 'a' * 501
Invoke-Case 'spawn prompt over 500 chars refused' "claudectl://spawn/$dirUri/prompt/$long" 1 @(
  '^rejected action=spawn reason=prompt-too-long$')
Invoke-Case 'spawn prompt of exactly 500 chars allowed' "claudectl://spawn/$dirUri/prompt/a%20$('a' * 498)" 0 @(
  '(?m)^action=spawn ')
# claude takes a subcommand only when its whole first argument is the name
Invoke-Case 'spawn prompt of two words that starts with a subcommand allowed' "claudectl://spawn/$dirUri/prompt/mcp%20list" 0 @(
  '(?m)^action=spawn .*prompt=mcp list ')
Invoke-Case 'spawn slash-command prompt allowed' "claudectl://spawn/$dirUri/prompt/%2Fhelp" 0 @(
  '(?m)^action=spawn .*prompt=/help ')
Invoke-Case 'spawn folder with ; refused' 'claudectl://spawn/C:/a%3Bnt%20cmd' 1 @(
  '^rejected action=spawn reason=unsafe-dir$')
Invoke-Case 'spawn prompt with a hyphen inside allowed' "claudectl://spawn/$dirUri/prompt/fix%20the%20pre-commit%20hook" 0 @(
  '(?m)^action=spawn .*prompt=fix the pre-commit hook ')
$tipSpawn = [uri]::EscapeDataString("claudectl://spawn/$dirUri/prompt/a%3Bb")
Invoke-Case 'tip /do/ spawn with unsafe prompt refused' "claudectl://tip/go/do/$tipSpawn" 1 @(
  '(?m)^rejected action=spawn reason=unsafe-prompt$')

# --- spawn: the exact command line (advisor review 2026-12-16) -------------
# The dryrun prints launch=<file> <arguments>, the one string a real click
# hands to Start-Process. Each launcher is forced in turn with
# CLAUDECTL_LAUNCHER, and the string is split the way its receiver splits it:
#   wt          CommandLineToArgvW (the Windows argv rules wt.exe uses)
#   powershell  PSParser, on the text after -Command
# The argument list must be exactly what we meant, for every hostile prompt.
Add-Type -Namespace Claudectl -Name Argv -MemberDefinition @'
[System.Runtime.InteropServices.DllImport("shell32.dll", SetLastError = true)]
static extern System.IntPtr CommandLineToArgvW([System.Runtime.InteropServices.MarshalAs(System.Runtime.InteropServices.UnmanagedType.LPWStr)] string cmdLine, out int numArgs);
[System.Runtime.InteropServices.DllImport("kernel32.dll")]
static extern System.IntPtr LocalFree(System.IntPtr mem);
public static string[] Split(string cmdLine) {
  int count;
  System.IntPtr argv = CommandLineToArgvW(cmdLine, out count);
  string[] result = new string[count];
  for (int i = 0; i < count; i++) result[i] = System.Runtime.InteropServices.Marshal.PtrToStringUni(System.Runtime.InteropServices.Marshal.ReadIntPtr(argv, i * System.IntPtr.Size));
  LocalFree(argv);
  return result;
}
'@

function Get-Launch {
  param([string]$CaseUri, [string]$Launcher)
  $env:CLAUDECTL_DRYRUN = '1'
  $env:CLAUDECTL_LAUNCHER = $Launcher
  $out = & powershell.exe -NoProfile -NonInteractive -ExecutionPolicy Bypass -File $handler $CaseUri
  Remove-Item Env:\CLAUDECTL_LAUNCHER -ErrorAction SilentlyContinue
  $line = ($out | Where-Object { $_ -like 'launch=*' } | Select-Object -First 1)
  if ($null -eq $line) { return $null }
  return $line.Substring(7)
}

function Assert-Launch {
  param([string]$Name, [string]$CaseUri, [string]$Dir, [string]$Prompt)
  # wt: argv[0] is the program, then exactly these
  $wt = Get-Launch $CaseUri 'wt'
  $want = @('wt.exe', '-w', '0', 'nt', '-d', $Dir, 'claude')
  if ($Prompt) { $want += $Prompt }
  $got = if ($wt) { [Claudectl.Argv]::Split($wt) } else { @() }
  $okWt = ($got.Count -eq $want.Count) -and (-not (Compare-Object $got $want -SyncWindow 0 -CaseSensitive))
  # powershell: after -Command, the command `claude` and at most one string
  $ps = Get-Launch $CaseUri 'powershell'
  $okPs = $false
  if ($ps -and $ps.StartsWith('powershell.exe -NoExit -Command ')) {
    $code = $ps.Substring('powershell.exe -NoExit -Command '.Length)
    $errors = $null
    $tokens = [System.Management.Automation.PSParser]::Tokenize($code, [ref]$errors)
    $tokens = @($tokens | Where-Object { $_.Type -ne 'NewLine' })
    if ($Prompt) {
      $okPs = ($errors.Count -eq 0) -and ($tokens.Count -eq 2) -and ($tokens[0].Type -eq 'Command') -and
        ($tokens[0].Content -eq 'claude') -and ($tokens[1].Type -eq 'String') -and ($tokens[1].Content -ceq $Prompt)
    } else {
      $okPs = ($errors.Count -eq 0) -and ($tokens.Count -eq 1) -and ($tokens[0].Content -eq 'claude')
    }
  }
  if ($okWt -and $okPs) {
    $script:pass++
    Write-Output ('PASS  {0}' -f $Name)
  } else {
    $script:fail++
    Write-Output ('FAIL  {0}' -f $Name)
    Write-Output ('      wt  : {0}  ->  [{1}]' -f $wt, ($got -join '] ['))
    Write-Output ('      want: [{0}]' -f ($want -join '] ['))
    Write-Output ('      ps  : {0}' -f $ps)
  }
}

Assert-Launch 'launch: plain prompt' "claudectl://spawn/$dirUri/prompt/fix%20the%20bug" $fixtureDir 'fix the bug'
Assert-Launch 'launch: no prompt' "claudectl://spawn/$dirUri" $fixtureDir $null
Assert-Launch 'launch: drive root keeps its quote' 'claudectl://spawn/C:/prompt/x%20cmd%20%2Fc%20calc' 'C:\' 'x cmd /c calc'
Assert-Launch 'launch: prompt ending in a backslash' "claudectl://spawn/$dirUri/prompt/path%20C%3A%5C" $fixtureDir 'path C:\'
Assert-Launch 'launch: backslashes before a removed quote' "claudectl://spawn/$dirUri/prompt/a%5C%5C%22b" $fixtureDir 'a\\ b'
Assert-Launch 'launch: ASCII single quote and subexpression' "claudectl://spawn/$dirUri/prompt/x'%20%24(calc)%20'" $fixtureDir "x' `$(calc) '"
Assert-Launch 'launch: curly quotes cannot close the string' "claudectl://spawn/$dirUri/prompt/x%E2%80%99%20%24(calc)%20%E2%80%98" $fixtureDir 'x  $(calc)'
Assert-Launch 'launch: dollar and percent stay literal' "claudectl://spawn/$dirUri/prompt/cost%20%24HOME%20%25PATH%25" $fixtureDir 'cost $HOME %PATH%'

# --- tip /do/ https (grill 2026-12-16, Q5) ------------------------------
$web = 'https://github.com/o/r/pull/12'
Invoke-Case 'tip /do/ https opens the parsed URL, no confirm' "claudectl://tip/PR+12/do/$([uri]::EscapeDataString($web))" 0 @(
  ('(?m)^action=tip do=' + [regex]::Escape($web) + '$'),
  ('(?m)^action=browse url=' + [regex]::Escape($web) + '$'))
foreach ($bad in @('http://example.com/x', 'https://', 'https:///x', 'https:example.com',
    'https://good.com@evil.com/x', 'https://user:pw@evil.com/', 'file:///C:/x.bat',
    'https:\\evil\share', 'search-ms:query=x', 'claudectl://tip/x', 'claudectl://delete/C:/x')) {
  Invoke-Case ('tip /do/ refused: ' + $bad) "claudectl://tip/t/do/$([uri]::EscapeDataString($bad))" 1 @(
    '^rejected action=tip do=')
}
$spacey = 'https://example.com/a b"c'
Invoke-Case 'tip /do/ https with space and quote is launched encoded' "claudectl://tip/t/do/$([uri]::EscapeDataString($spacey))" 0 @(
  '(?m)^action=browse url=https://example\.com/a%20b%22c$')

# --- vsexplorer (grill Q4-D, Q6) -----------------------------------------
# CLAUDECTL_CODE points the handler at a stand-in launcher, so the printed
# launch= line is the same on every machine; a missing file acts out "VS Code
# is not installed".
$fakeCode = Join-Path $fixtureDir 'code.cmd'
Set-Content -LiteralPath $fakeCode -Value '@exit /b 0' -Encoding ASCII
$escCode = [regex]::Escape($fakeCode)
$env:CLAUDECTL_CODE = $fakeCode

Invoke-Case 'vsexplorer dir: added to the window (-a)' "claudectl://vsexplorer/$dirUri" 0 @(
  "(?m)^action=vsexplorer path=$escDir dir=True file=False$",
  "(?m)^launch=$escCode -a `"$escDir`"$")

Invoke-Case 'vsexplorer file: opened in the window (-r)' "claudectl://vsexplorer/$fileUri" 0 @(
  "(?m)^action=vsexplorer path=$escFile dir=False file=True$",
  "(?m)^launch=$escCode -r `"$escFile`"$")

Invoke-Case 'vsexplorer drive root: trailing backslash doubled' 'claudectl://vsexplorer/C:/' 0 @(
  "(?m)^launch=$escCode -a `"C:\\\\`"$")

Invoke-Case 'vsexplorer nonexistent path does nothing' "claudectl://vsexplorer/$dirUri/no-such-thing" 0 @(
  '(?m)dir=False file=False$')
Invoke-Case 'vsexplorer nonexistent path prints no launch' "claudectl://vsexplorer/$dirUri/no-such-thing" 0 @(
  '^(?![\s\S]*launch=)')

Invoke-Case 'vsexplorer UNC rejected' 'claudectl://vsexplorer/%5C%5Cevil%5Cshare' 1 @(
  '^rejected action=vsexplorer path=\\\\evil\\share$')

Invoke-Case 'vsexplorer path with % refused (cmd would expand it)' 'claudectl://vsexplorer/C:/x%25PATH%25y' 1 @(
  '^rejected action=vsexplorer reason=unsafe-path')

Invoke-Case 'tip /do/ vsexplorer dispatches' "claudectl://tip/open+in+VS+Code/do/$([uri]::EscapeDataString("claudectl://vsexplorer/$dirUri"))" 0 @(
  "(?m)^action=tip do=claudectl://vsexplorer/",
  "(?m)^launch=$escCode -a ")

$env:CLAUDECTL_CODE = Join-Path $fixtureDir 'not-installed.cmd'
Invoke-Case 'vsexplorer with no code launcher says so' "claudectl://vsexplorer/$dirUri" 1 @(
  '^rejected action=vsexplorer reason=no-code')
Remove-Item Env:\CLAUDECTL_CODE -ErrorAction SilentlyContinue

# --- guards -------------------------------------------------------------
Invoke-Case 'UNC path rejected (encoded backslashes)' 'claudectl://open/%5C%5Cevil%5Cshare' 1 @(
  '^rejected action=open path=\\\\evil\\share$')

Invoke-Case 'UNC path rejected (slash form)' 'claudectl://open//evil/share' 1 @(
  '^rejected action=open')

Invoke-Case 'spawn UNC rejected' 'claudectl://spawn/%5C%5Cevil%5Cshare' 1 @(
  '^rejected action=spawn')

Invoke-Case 'unknown verb rejected' 'claudectl://delete/C:/Windows' 1 @(
  '^rejected action=delete$')

Invoke-Case 'malformed URI (no rest) rejected' 'claudectl://open' 1 @(
  '^rejected malformed')

Invoke-Case 'malformed URI (wrong scheme) rejected' 'https://evil.example/x' 1 @(
  '^rejected malformed')

# --- Test-DashboardStatusline (grill Q7) ---------------------------------
# register and unregister each carry the function that tells the dashboard's
# own statusline from the user's earlier one. Never run those scripts here
# (they write the registry and the real ~/.claude): read the function out of
# each with the PowerShell parser, check the copies match, then run it on
# stand-in files.
function Get-FunctionText {
  param([string]$File, [string]$Name)
  $ast = [System.Management.Automation.Language.Parser]::ParseFile($File, [ref]$null, [ref]$null)
  $found = $ast.FindAll({ param($node) $node -is [System.Management.Automation.Language.FunctionDefinitionAst] -and $node.Name -eq $Name }, $true)
  return ($found | Select-Object -First 1).Extent.Text
}
function Test-Check {
  param([string]$Name, [bool]$Ok)
  if ($Ok) { $script:pass++; Write-Output ('PASS  {0}' -f $Name) } else { $script:fail++; Write-Output ('FAIL  {0}' -f $Name) }
}
$statuslineDir = Split-Path $handler -Parent
$registerFn = Get-FunctionText (Join-Path $statuslineDir 'claudectl-register.ps1') 'Test-DashboardStatusline'
$unregisterFn = Get-FunctionText (Join-Path $statuslineDir 'claudectl-unregister.ps1') 'Test-DashboardStatusline'
Test-Check 'register and unregister share one Test-DashboardStatusline' ($registerFn -and ($registerFn -eq $unregisterFn))
Invoke-Expression $registerFn
$ownDashboard = Join-Path $statuslineDir 'statusline.js'
$preMarker = Join-Path $fixtureDir 'pre-marker.js'          # an older dashboard: claudectl links, no marker
Set-Content -LiteralPath $preMarker -Value "// Claude Code status line`nconst u = 'claudectl://open/' + p;" -Encoding UTF8
$usersOwn = Join-Path $fixtureDir 'users-own.js'            # the same first lines, no claudectl at all
Set-Content -LiteralPath $usersOwn -Value "#!/usr/bin/env node`n// Claude Code status line - reads live session JSON from stdin and prints two lines." -Encoding UTF8
Test-Check 'the shipped statusline.js is the dashboard''s own' (Test-DashboardStatusline $ownDashboard)
Test-Check 'a pre-marker dashboard copy is the dashboard''s own' (Test-DashboardStatusline $preMarker)
Test-Check 'a hand-written statusline is not' (-not (Test-DashboardStatusline $usersOwn))
Test-Check 'a missing file is not' (-not (Test-DashboardStatusline (Join-Path $fixtureDir 'nothing.js')))

# The decisions that move or delete files, each run on a fresh fake ~/.claude.
Invoke-Expression (Get-FunctionText (Join-Path $statuslineDir 'claudectl-register.ps1') 'Save-PreviousStatusline')
Invoke-Expression (Get-FunctionText (Join-Path $statuslineDir 'claudectl-unregister.ps1') 'Restore-PreviousStatusline')
function New-FakeHome {
  param([string]$Live, [string]$Cache)   # each: a file to copy in, or '' for none
  $fakeHome = Join-Path $fixtureDir ('home-' + [guid]::NewGuid().ToString('N').Substring(0, 6))
  New-Item -ItemType Directory -Path $fakeHome | Out-Null
  if ($Live) { Copy-Item -LiteralPath $Live -Destination (Join-Path $fakeHome 'statusline.js') }
  if ($Cache) { Copy-Item -LiteralPath $Cache -Destination (Join-Path $fakeHome 'statusline.js.pre-claudectl.bak') }
  foreach ($name in 'statusline-contract.js', 'dashboard.default.json') { Set-Content -LiteralPath (Join-Path $fakeHome $name) -Value 'x' }
  return $fakeHome
}
function Test-Same { param([string]$A, [string]$B) return ([System.IO.File]::ReadAllText($A) -eq [System.IO.File]::ReadAllText($B)) }

$h = New-FakeHome -Live $usersOwn -Cache ''
Test-Check 'register caches a hand-written statusline' ((Save-PreviousStatusline $h) -and (Test-Same (Join-Path $h 'statusline.js.pre-claudectl.bak') $usersOwn))
$h = New-FakeHome -Live $ownDashboard -Cache ''
Test-Check 'register never caches the dashboard (activating twice)' ((-not (Save-PreviousStatusline $h)) -and -not (Test-Path (Join-Path $h 'statusline.js.pre-claudectl.bak')))
$h = New-FakeHome -Live $preMarker -Cache ''
Test-Check 'register never caches a pre-marker dashboard' (-not (Save-PreviousStatusline $h))
$h = New-FakeHome -Live $usersOwn -Cache $preMarker
Test-Check 'register never overwrites an existing cache' ((-not (Save-PreviousStatusline $h)) -and (Test-Same (Join-Path $h 'statusline.js.pre-claudectl.bak') $preMarker))

$h = New-FakeHome -Live $ownDashboard -Cache $usersOwn
Test-Check 'unregister restores a genuine cache' (((Restore-PreviousStatusline $h) -eq 'restored') -and (Test-Same (Join-Path $h 'statusline.js') $usersOwn) -and
  -not (Test-Path (Join-Path $h 'statusline.js.pre-claudectl.bak')) -and -not (Test-Path (Join-Path $h 'statusline-contract.js')) -and -not (Test-Path (Join-Path $h 'dashboard.default.json')))
$h = New-FakeHome -Live $ownDashboard -Cache $preMarker
Test-Check 'unregister discards a cache that is the dashboard, keeps the live bar' (((Restore-PreviousStatusline $h) -eq 'discarded+none') -and
  (Test-Same (Join-Path $h 'statusline.js') $ownDashboard) -and -not (Test-Path (Join-Path $h 'statusline.js.pre-claudectl.bak')) -and (Test-Path (Join-Path $h 'statusline-contract.js')))
$h = New-FakeHome -Live $ownDashboard -Cache ''
Test-Check 'unregister with no cache leaves the dashboard and its files' (((Restore-PreviousStatusline $h) -eq 'none') -and
  (Test-Same (Join-Path $h 'statusline.js') $ownDashboard) -and (Test-Path (Join-Path $h 'dashboard.default.json')))
$h = New-FakeHome -Live $usersOwn -Cache ''
Test-Check 'unregister with no cache leaves a foreign statusline alone' (((Restore-PreviousStatusline $h) -eq 'none') -and (Test-Same (Join-Path $h 'statusline.js') $usersOwn))

# --- teardown -----------------------------------------------------------
Remove-Item -LiteralPath $fixtureDir -Recurse -Force -Confirm:$false
Remove-Item Env:\CLAUDECTL_DRYRUN -ErrorAction SilentlyContinue

Write-Output ''
Write-Output ('{0} passed, {1} failed' -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }
exit 0
