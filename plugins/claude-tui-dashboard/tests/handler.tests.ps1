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
    @('leading flag after spaces', '%20%20-p%20x', 'prompt-flag'))) {
  Invoke-Case ('spawn prompt refused: ' + $case[0]) "claudectl://spawn/$dirUri/prompt/$($case[1])" 1 @(
    "^rejected action=spawn reason=$($case[2])$")
}
$long = 'a' * 501
Invoke-Case 'spawn prompt over 500 chars refused' "claudectl://spawn/$dirUri/prompt/$long" 1 @(
  '^rejected action=spawn reason=prompt-too-long$')
Invoke-Case 'spawn prompt of exactly 500 chars allowed' "claudectl://spawn/$dirUri/prompt/$('a' * 500)" 0 @(
  '(?m)^action=spawn ')
Invoke-Case 'spawn folder with ; refused' 'claudectl://spawn/C:/a%3Bnt%20cmd' 1 @(
  '^rejected action=spawn reason=unsafe-dir$')
Invoke-Case 'spawn prompt with a hyphen inside allowed' "claudectl://spawn/$dirUri/prompt/fix%20the%20pre-commit%20hook" 0 @(
  '(?m)^action=spawn .*prompt=fix the pre-commit hook ')
$tipSpawn = [uri]::EscapeDataString("claudectl://spawn/$dirUri/prompt/a%3Bb")
Invoke-Case 'tip /do/ spawn with unsafe prompt refused' "claudectl://tip/go/do/$tipSpawn" 1 @(
  '(?m)^rejected action=spawn reason=unsafe-prompt$')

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

# --- the verb list ------------------------------------------------------
Invoke-Case 'vsexplorer is not a verb yet' 'claudectl://vsexplorer/C:/x' 1 @(
  '^rejected action=vsexplorer$')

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

# --- teardown -----------------------------------------------------------
Remove-Item -LiteralPath $fixtureDir -Recurse -Force -Confirm:$false
Remove-Item Env:\CLAUDECTL_DRYRUN -ErrorAction SilentlyContinue

Write-Output ''
Write-Output ('{0} passed, {1} failed' -f $script:pass, $script:fail)
if ($script:fail -gt 0) { exit 1 }
exit 0
