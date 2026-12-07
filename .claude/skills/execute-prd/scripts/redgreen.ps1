<#
.SYNOPSIS
  execute-prd red/green proof: shows a unit's tests really depend on its change, from real test output.
  Reverts the unit's NON-test files to -Base (tests stay), runs the test command (must FAIL = red),
  restores them, runs again (must PASS = green). Prints ONE line and always exits 0.

.EXAMPLE
  redgreen.ps1 -Worktree H:\wt -Base abc123 -Paths src/a.ts,src/b.ts -Command "npx vitest run a.int.test.ts" -Mode red-green -Unit "Phase 3"
  # refactor: tests must pass before and after the change
  redgreen.ps1 -Worktree H:\wt -Base abc123 -Paths src/a.ts -Command "npm run test:e2e x.spec.ts" -Mode green-green -Unit C12
  # no revert, run once; optional regex on the output
  redgreen.ps1 -Worktree H:\wt -Command "npm run test:integration" -Mode check -Expect "\d+ passed" -Unit "Phase 3"
  # a previous call was killed mid-run (caller's tool timeout): put the reverted files back
  redgreen.ps1 -Recover -Worktree H:\wt

  Env: EXECUTE_PRD_REDGREEN=off   disable ("Red/green: skipped (disabled)")

  Time: -TimeoutSec caps each test run (default 150), -BudgetSec the whole call (default 480). A retry
  (flaky pass / unexpected pass) only happens when the remaining budget still covers a full run.

  Safety: never runs on a dirty worktree (would clobber uncommitted work), never touches .env*, test files,
  absolute or ".." paths; all path arguments are literal (no globs). Before reverting it writes a marker
  (%TEMP%\execute-prd-redgreen\pending-<sha1 of worktree>.json); the marker is deleted only after a
  verified restore. Restore runs in finally (timeout, exception, Ctrl-C), but a hard kill skips finally:
  then -Recover (or the next normal call, which recovers first) restores from the marker. A failed
  restore prints "Red/green: ERROR - worktree not restored (...)". Raw test output only goes to
  <LogDir>\<unit>-<red|green|before|check>.log.
#>
param(
  [string]$Worktree,
  [string]$Base,
  [string[]]$Paths,
  [string]$Command,
  [string]$Mode,
  [string]$Expect = "",
  [string]$Unit = "unit",
  [int]$TimeoutSec = 150,
  [int]$BudgetSec = 480,
  [switch]$Recover,
  [string]$LogDir = (Join-Path $env:TEMP "execute-prd-redgreen")
)
$ErrorActionPreference = 'Stop'
$clock = [Diagnostics.Stopwatch]::StartNew()
$reserveSec = 20   # kill wait + restore after the last run
$markerDir = Join-Path $env:TEMP "execute-prd-redgreen"
# powershell -File passes "a,b" as ONE string, so split list params ourselves.
$Paths = @($Paths | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() -replace '\\', '/' } | Where-Object { $_ })
$Mode = ($Mode -replace '\s*\(.*\)\s*$', '').Trim()   # plan mode "red-green (e2e)" -> red-green
$prefix = if ($Mode -eq 'check') { 'Check' } else { 'Red/green' }
$safeUnit = ($Unit -replace '[^A-Za-z0-9._-]', '_')
$script:proc = $null
$script:entries = @()
$script:recovered = $null
$reverted = $false
$result = $null

function Skip([string]$why) { throw "SKIP:$why" }
function Get-NotRestored([string[]]$list) { "Red/green: ERROR - worktree not restored ($($list -join ', '))" }

# git with stdout only; stderr ("Updated 1 path...", CRLF warnings) must neither throw nor pollute output.
# --literal-pathspecs: "app/[id]/page.tsx" must never match other files as a glob.
function Invoke-Git {
  $ErrorActionPreference = 'Continue'
  $out = & git.exe --literal-pathspecs -C $Worktree -c core.quotepath=off @args 2>$null
  $script:gitExit = $LASTEXITCODE
  $out
}
function Get-Dirt { @(Invoke-Git status --porcelain) | Where-Object { $_ } }
function Test-AtRev([string]$rev, [string]$path) {
  $t = Invoke-Git cat-file -t "${rev}:./$path"
  ($script:gitExit -eq 0) -and ($t -eq 'blob')
}
# A child process can still hold the redirect files after the wrapper exits: read with shared access.
function Read-Shared([string]$path) {
  if (-not (Test-Path -LiteralPath $path)) { return '' }
  $fs = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite, Delete')
  try { (New-Object IO.StreamReader($fs)).ReadToEnd() } finally { $fs.Dispose() }
}
function Stop-TestProcess {
  if ($script:proc -and -not $script:proc.HasExited) { & taskkill /T /F /PID $script:proc.Id 2>$null | Out-Null }
}

# ---- Recovery marker: survives a hard kill of this script ----
function Get-MarkerFile {
  $key = ([IO.Path]::GetFullPath($Worktree).TrimEnd('\', '/') -replace '\\', '/').ToLowerInvariant()
  $sha1 = [Security.Cryptography.SHA1]::Create()
  $hash = -join ($sha1.ComputeHash([Text.Encoding]::UTF8.GetBytes($key)) | ForEach-Object { $_.ToString('x2') })
  Join-Path $markerDir "pending-$hash.json"
}
function Write-Marker {
  New-Item -ItemType Directory -Force $markerDir | Out-Null
  $json = [ordered]@{ worktree = $Worktree; base = $script:baseSha; created = (Get-Date).ToString('s'); paths = @($script:entries) } |
    ConvertTo-Json -Depth 4
  [IO.File]::WriteAllText((Get-MarkerFile), $json, (New-Object Text.UTF8Encoding($false)))
}
function Remove-Marker { Remove-Item -LiteralPath (Get-MarkerFile) -Force -ErrorAction SilentlyContinue }

# entries: @{ path; atHead } - atHead $false = the unit deleted the file, restore = delete it again.
function Get-Entries { @($Paths | ForEach-Object { [pscustomobject]@{ path = $_; atHead = (Test-AtRev 'HEAD' $_) } }) }
function Restore-Entries($entries) {
  $atHead = @($entries | Where-Object { $_.atHead } | ForEach-Object { $_.path })
  if ($atHead) { $null = Invoke-Git checkout HEAD -- @atHead }
  foreach ($e in @($entries | Where-Object { -not $_.atHead })) {
    $null = Invoke-Git rm -q -f --cached --ignore-unmatch -- $e.path
    $full = Join-Path $Worktree $e.path
    if (Test-Path -LiteralPath $full) { Remove-Item -LiteralPath $full -Force }
  }
}
# Only the unit's paths: the Proof command may legitimately leave untracked output (test-results/ etc.).
function Test-Restored($entries) {
  $all = @($entries | ForEach-Object { $_.path })
  if (@(Invoke-Git status --porcelain --untracked-files=all -- @all | Where-Object { $_ })) { return $false }
  foreach ($e in @($entries | Where-Object { -not $_.atHead })) {
    if (Test-Path -LiteralPath (Join-Path $Worktree $e.path)) { return $false }
  }
  $true
}
function Restore-Verified($entries) {
  Restore-Entries $entries
  if (-not (Test-Restored $entries)) { Restore-Entries $entries }
  Test-Restored $entries
}
# Leftover marker from a killed call: restore from it before anything else. Returns the paths or $null.
function Invoke-PendingRecovery {
  if (-not $Worktree -or -not (Test-Path -LiteralPath $Worktree -PathType Container)) { return $null }
  $file = Get-MarkerFile
  if (-not (Test-Path -LiteralPath $file)) { return $null }
  $entries = @(([IO.File]::ReadAllText($file) | ConvertFrom-Json).paths)
  $list = @($entries | ForEach-Object { $_.path })
  if (-not (Restore-Verified $entries)) { throw "NOTRESTORED:$($list -join ', ')" }
  Remove-Item -LiteralPath $file -Force
  $list -join ', '
}

function Test-PathSafety {
  foreach ($p in $Paths) {
    $leaf = ($p -split '/')[-1]
    if ($p -match '(^|/)\.\.(/|$)' -or $p -match '^/' -or $p -match ':' -or [IO.Path]::IsPathRooted($p) -or $leaf -like '.env*') { Skip "env/unsafe path: $p" }
    if ($leaf -like '*.test.*' -or $leaf -like '*.spec.*' -or $p -match '(^|/)(e2e|__tests__)/') { Skip "test file in -Paths: $p" }
    if (-not (Test-AtRev 'HEAD' $p) -and -not (Test-AtRev $script:baseSha $p)) { Skip "path not tracked: $p" }
  }
}
function Assert-Preconditions {
  if ($Mode -notin @('red-green', 'green-green', 'check')) { Skip "bad -Mode '$Mode'" }
  if (-not $Command) { Skip 'no -Command' }
  if (-not $Worktree -or -not (Test-Path -LiteralPath $Worktree -PathType Container)) { Skip 'worktree missing' }
  if ((Invoke-Git rev-parse --is-inside-work-tree) -ne 'true') { Skip 'not a git repo' }
  if ($Mode -eq 'check') { return }
  if (-not $Base) { Skip 'no -Base' }
  $script:baseSha = Invoke-Git rev-parse --verify --quiet "$Base^{commit}"
  if ($script:gitExit -ne 0 -or -not $script:baseSha) { Skip "base not found: $Base" }
  if (-not $Paths) { Skip 'no -Paths' }
  Test-PathSafety
  if (Get-Dirt) { Skip 'worktree dirty' }   # strict whole-worktree check, only before reverting
}

function Invoke-Revert {
  $script:entries = Get-Entries
  Write-Marker
  $script:reverted = $true
  foreach ($p in $Paths) {
    if (Test-AtRev $script:baseSha $p) {
      $null = Invoke-Git checkout $script:baseSha -- $p
      if ($script:gitExit -ne 0) { throw "git checkout base failed: $p" }
    } else {
      $full = Join-Path $Worktree $p
      if (Test-Path -LiteralPath $full) { Remove-Item -LiteralPath $full -Force }
    }
  }
}
function Invoke-Restore {
  if (-not (Restore-Verified $script:entries)) { return $false }
  Remove-Marker
  $script:reverted = $false
  $true
}

function Get-RemainingSec { $BudgetSec - [int]$clock.Elapsed.TotalSeconds - $reserveSec }
# Runs -Command via cmd /c in the worktree with a hard timeout; stdout+stderr go to the log only.
function Invoke-TestRun([string]$tag) {
  $limit = [Math]::Min($TimeoutSec, (Get-RemainingSec))
  if ($limit -lt 1) { Skip "budget ${BudgetSec}s exhausted" }
  New-Item -ItemType Directory -Force $LogDir | Out-Null
  $log = Join-Path $LogDir "$safeUnit-$tag.log"
  $o = "$log.out"; $e = "$log.err"
  $script:proc = Start-Process -FilePath "$env:SystemRoot\System32\cmd.exe" -ArgumentList "/d /s /c `"$Command`"" `
    -WorkingDirectory $Worktree -NoNewWindow -PassThru -RedirectStandardOutput $o -RedirectStandardError $e
  $null = $script:proc.Handle
  $timedOut = -not $script:proc.WaitForExit($limit * 1000)
  if ($timedOut) { Stop-TestProcess; $null = $script:proc.WaitForExit(10000) }
  $text = (Read-Shared $o) + "`n" + (Read-Shared $e)
  $code = if ($timedOut) { -1 } else { $script:proc.ExitCode }
  $script:proc = $null
  [IO.File]::WriteAllText($log, $text, (New-Object Text.UTF8Encoding($false)))
  Remove-Item -LiteralPath $o, $e -Force -ErrorAction SilentlyContinue
  if ($timedOut) { Skip "timeout ${limit}s" }
  [pscustomobject]@{ Exit = $code; Text = ($text -replace '\x1b\[[0-9;]*[A-Za-z]', ''); Log = $log }
}
# Unexpected result gets one retry (flaky), but only if the remaining budget covers a full run.
function Invoke-Expecting([string]$tag, [bool]$wantPass) {
  $r = Invoke-TestRun $tag
  if ((($r.Exit -eq 0) -ne $wantPass) -and (Get-RemainingSec) -ge $TimeoutSec) { $r = Invoke-TestRun $tag }
  $r
}

# vitest "Tests  3 failed | 9 passed (12)", playwright "  3 failed" / "  12 passed (1.2m)".
function Get-Count($run, [string]$kind) {
  $v = [regex]::Matches($run.Text, '(?m)^\s*Tests\s+(.+)$')
  if ($v.Count) {
    $m = [regex]::Match($v[$v.Count - 1].Groups[1].Value, "(\d+) $kind")
    if ($m.Success) { return [int]$m.Groups[1].Value }
    return $null
  }
  $m = [regex]::Matches($run.Text, "(?m)^\s*(\d+) $kind\b")
  if ($m.Count) { return [int]$m[$m.Count - 1].Groups[1].Value }
  $null
}
function Format-Pass($run) { $n = Get-Count $run 'passed'; if ($null -ne $n) { "$n passed" } else { "exit $($run.Exit)" } }
function Format-Fail($run) { $n = Get-Count $run 'failed'; if ($null -ne $n) { "$n failed" } else { "exit $($run.Exit)" } }
function Test-LoadError($run) {
  $load = 'Failed to load|Cannot find module|Failed to resolve import|does not provide an export|SyntaxError|is not a function'
  $assert = 'AssertionError|expect\(|Expected:|Received:|toBe|toEqual|toMatch|toHave'
  ($run.Text -match $load) -and ($run.Text -notmatch $assert)
}

function Invoke-RedGreen {
  Invoke-Revert
  $red = Invoke-Expecting 'red' $false
  if (-not (Invoke-Restore)) { return Get-NotRestored $Paths }
  if ($red.Exit -eq 0) { return "Red/green: FAIL - tests pass without the change (log: $($red.Log))" }
  $green = Invoke-Expecting 'green' $true
  if ($green.Exit -ne 0) { return "Red/green: FAIL - green run failed: $(Format-Fail $green) (log: $($green.Log))" }
  $redLabel = if (Test-LoadError $red) { 'red via load error' } else { "red: $(Format-Fail $red)" }
  "Red/green: ok ($redLabel -> green: $(Format-Pass $green))"
}
function Invoke-GreenGreen {
  Invoke-Revert
  $before = Invoke-Expecting 'before' $true
  if (-not (Invoke-Restore)) { return Get-NotRestored $Paths }
  if ($before.Exit -ne 0) { return "Red/green: FAIL - green-green before-run failed: $(Format-Fail $before) (log: $($before.Log))" }
  $after = Invoke-Expecting 'green' $true
  if ($after.Exit -ne 0) { return "Red/green: FAIL - green-green after-run failed: $(Format-Fail $after) (log: $($after.Log))" }
  $b = Get-Count $before 'passed'; $a = Get-Count $after 'passed'
  if ($null -ne $b -and $null -ne $a) { "Red/green: ok (green-green: $b -> $a passed)" }
  else { "Red/green: ok (green-green: $(Format-Pass $before) -> $(Format-Pass $after))" }
}
function Invoke-Check {
  $r = Invoke-TestRun 'check'
  if ($r.Exit -ne 0) { return "Check: FAIL - exit $($r.Exit) (log: $($r.Log))" }
  if ($Expect -and $r.Text -notmatch $Expect) { return "Check: FAIL - output did not match $Expect (log: $($r.Log))" }
  "Check: ok"
}

try {
  if ($Recover) { $prefix = 'Red/green' }
  $script:recovered = Invoke-PendingRecovery
  if ($Recover) {
    $result = if ($script:recovered) { "Red/green: recovered ($($script:recovered))" } else { 'Red/green: nothing to recover' }
  } else {
    if ($env:EXECUTE_PRD_REDGREEN -eq 'off') { Skip 'disabled' }
    Assert-Preconditions
    $result = switch ($Mode) {
      'red-green' { Invoke-RedGreen }
      'green-green' { Invoke-GreenGreen }
      'check' { Invoke-Check }
    }
  }
}
catch {
  $msg = $_.Exception.Message
  $result = if ($msg -like 'NOTRESTORED:*') { "Red/green: ERROR - worktree not restored ($($msg.Substring(12)))" }
            elseif ($msg -like 'SKIP:*') { "${prefix}: skipped ($($msg.Substring(5)))" }
            else { "${prefix}: skipped (error: $($msg -replace '\s+', ' '))" }
}
finally {
  Stop-TestProcess
  if ($reverted) {
    $ok = $false
    try { $ok = Invoke-Restore } catch { }
    if (-not $ok) { $result = Get-NotRestored $Paths }
  }
  if ($null -eq $result) { $result = "${prefix}: skipped (interrupted)" }
  if ($script:recovered -and -not $Recover) { $result = "$result [recovered leftover revert first: $($script:recovered)]" }
  $result
}
exit 0
