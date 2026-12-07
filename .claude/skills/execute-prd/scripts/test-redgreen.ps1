# Tests for redgreen.ps1 (run: powershell -NoProfile -ExecutionPolicy Bypass -File test-redgreen.ps1)
# Builds throwaway git repos under %TEMP% and uses a fake test command (a tiny PowerShell script outside the
# repo) instead of vitest/playwright. No network, no node. Every case calls redgreen.ps1 through
# powershell -File (as SKILL.md does) and then checks the worktree is clean and equal to HEAD.
$ErrorActionPreference = 'Stop'
$here = Split-Path -Parent $MyInvocation.MyCommand.Path
$rg = Join-Path $here 'redgreen.ps1'
$root = Join-Path $env:TEMP ("redgreen-test-" + [guid]::NewGuid().ToString('N').Substring(0, 8))
New-Item -ItemType Directory $root | Out-Null
$logDir = "$root\logs"
$results = @()
function Check($name, $ok, $detail) { $script:results += [pscustomobject]@{ Test = $name; Result = $(if ($ok) { 'PASS' } else { 'FAIL' }); Detail = $detail } }
function G { $ErrorActionPreference = 'Continue'; & git.exe @args 2>$null }

# Fake test runner. -Need: files that must contain -Pattern. Styles: vitest | load | pass | fail | sleep |
# slowpass (5 s, counts runs in runs.txt) | writer (leaves untracked test-results/, then vitest) | absent (pass if -Need files are gone).
$fake = "$root\fake.ps1"
Set-Content $fake @'
param([string]$Style = 'vitest', [string[]]$Need = @(), [string]$Pattern = 'new')
$Need = @($Need | ForEach-Object { $_ -split ',' } | Where-Object { $_ })
switch ($Style) {
  'pass'  { 'Tests  12 passed (12)'; exit 0 }
  'fail'  { 'Tests  2 failed | 10 passed (12)'; 'AssertionError: expected 1 to be 2'; exit 1 }
  'sleep' { Start-Sleep 60; exit 0 }
  'slowpass' { Add-Content "$PSScriptRoot\runs.txt" 'run'; Start-Sleep 5; 'Tests  1 passed (1)'; exit 0 }
  'writer' { New-Item -ItemType Directory -Force 'test-results' | Out-Null; Set-Content 'test-results\out.txt' 'x' }
  'absent' { if (@($Need | Where-Object { Test-Path -LiteralPath $_ })) { 'Tests  1 failed (1)'; exit 1 }; 'Tests  1 passed (1)'; exit 0 }
}
$ok = $true
foreach ($f in $Need) { if (-not (Test-Path $f) -or (Get-Content $f -Raw) -notmatch $Pattern) { $ok = $false } }
if ($ok) { 'Tests  1 passed (1)'; exit 0 }
if ($Style -eq 'load') { [Console]::Error.WriteLine("Error: Cannot find module './a' imported from x.int.test.ts"); exit 1 }
'Tests  1 failed (1)'; 'AssertionError: expected old to match new'; exit 1
'@
function Cmd([string]$style, [string]$need = '') {
  $c = "powershell -NoProfile -ExecutionPolicy Bypass -File $fake -Style $style"
  if ($need) { $c += " -Need $need" }
  $c
}

function Set-File([string]$path, [string]$text) {
  $null = [IO.Directory]::CreateDirectory((Split-Path $path))
  Set-Content -LiteralPath $path $text
}
# Same key as redgreen.ps1: sha1 of the lower-cased full worktree path with forward slashes.
function Get-MarkerFile([string]$wt) {
  $key = ([IO.Path]::GetFullPath($wt).TrimEnd('\', '/') -replace '\\', '/').ToLowerInvariant()
  $hash = -join ([Security.Cryptography.SHA1]::Create().ComputeHash([Text.Encoding]::UTF8.GetBytes($key)) | ForEach-Object { $_.ToString('x2') })
  Join-Path $env:TEMP "execute-prd-redgreen\pending-$hash.json"
}
function Stop-Tree($id) { $ErrorActionPreference = 'Continue'; & taskkill /T /F /PID $id 2>$null | Out-Null }
# Repo: base commit has src\a.txt = old (+ extra files), head commit changes/creates files to "new".
$n = 0
function New-Repo([hashtable]$baseFiles, [hashtable]$headFiles) {
  $script:n++
  $dir = "$root\repo$script:n"
  New-Item -ItemType Directory "$dir\src" -Force | Out-Null
  G -C $dir init -q; G -C $dir config user.email t@t; G -C $dir config user.name t; G -C $dir config core.autocrlf false
  foreach ($k in $baseFiles.Keys) { Set-File (Join-Path $dir $k) $baseFiles[$k] }
  G -C $dir add -A; G -C $dir commit -qm base
  $base = G -C $dir rev-parse HEAD
  foreach ($k in $headFiles.Keys) { Set-File (Join-Path $dir $k) $headFiles[$k] }
  G -C $dir add -A; G -C $dir commit -qm change
  [pscustomobject]@{ Dir = $dir; Base = $base }
}
function Std { New-Repo @{ 'src\a.txt' = 'old'; 'src\a.test.ts' = 'test' } @{ 'src\a.txt' = 'new' } }

function Run($repo, [string]$mode, [string]$paths, [string]$command, [string[]]$extra = @()) {
  $a = @('-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', $rg, '-Worktree', $repo.Dir, '-Base', $repo.Base,
         '-Mode', $mode, '-Unit', "Case $script:n", '-LogDir', $logDir)
  if ($paths) { $a += @('-Paths', $paths) }
  $a += @('-Command', $command) + $extra
  $out = @(& powershell.exe @a)
  if ($out.Count -ne 1) { return "NOT ONE LINE ($($out.Count)): " + ($out -join ' | ') }
  $out[0]
}
function RunRaw([string[]]$a) {
  $out = @(& powershell.exe -NoProfile -ExecutionPolicy Bypass -File $rg @a)
  if ($out.Count -ne 1) { return "NOT ONE LINE ($($out.Count)): " + ($out -join ' | ') }
  $out[0]
}
# Worktree clean and every tracked file equal to HEAD.
function Test-Clean($repo) {
  $dirt = @(G -C $repo.Dir status --porcelain | Where-Object { $_ })
  if ($dirt) { return $false }
  foreach ($f in @(G -C $repo.Dir ls-files)) {
    $head = (G -C $repo.Dir show "HEAD:$f") -join "`n"
    $disk = (Get-Content -LiteralPath (Join-Path $repo.Dir $f)) -join "`n"
    if ($head -ne $disk) { return $false }
  }
  $true
}
function Case($name, $repo, $out, [string]$pattern, [bool]$checkClean = $true) {
  Check $name ($out -match $pattern) $out
  if ($checkClean) { Check "$name - clean" (Test-Clean $repo) '' }
}
$logRx = [regex]::Escape($logDir)

try {
  # 1. modified file
  $r = Std
  $o = Run $r 'red-green' 'src/a.txt' (Cmd vitest 'src\a.txt')
  Case '1 red-green ok (modified)' $r $o '^Red/green: ok \(red: 1 failed -> green: 1 passed\)$'
  Check '1 red log written' (Test-Path "$logDir\Case_1-red.log") ''

  # 2. impl file created by the unit
  $r = New-Repo @{ 'src\a.txt' = 'x' } @{ 'src\created.txt' = 'new' }
  $o = Run $r 'red-green' 'src/created.txt' (Cmd vitest 'src\created.txt')
  Case '2 red-green ok (created file)' $r $o '^Red/green: ok \(red: 1 failed -> green: 1 passed\)$'
  Check '2 created file restored' ((Get-Content "$($r.Dir)\src\created.txt") -eq 'new') ''

  # 3. tests do not depend on the change
  $r = Std
  $o = Run $r 'red-green' 'src/a.txt' (Cmd pass)
  Case '3 FAIL tests pass without change' $r $o "^Red/green: FAIL - tests pass without the change \(log: $logRx\\Case_3-red\.log\)$"

  # 4. green fails
  $r = Std
  $o = Run $r 'red-green' 'src/a.txt' (Cmd fail)
  Case '4 FAIL green fails' $r $o "^Red/green: FAIL - green run failed: 2 failed \(log: $logRx\\Case_4-green\.log\)$"

  # 5. load error on red (stderr)
  $r = Std
  $o = Run $r 'red-green' 'src/a.txt' (Cmd load 'src\a.txt')
  Case '5 load-error label' $r $o '^Red/green: ok \(red via load error -> green: 1 passed\)$'

  # 6. green-green
  $r = Std
  $o = Run $r 'green-green' 'src/a.txt' (Cmd pass)
  Case '6a green-green ok' $r $o '^Red/green: ok \(green-green: 12 -> 12 passed\)$'
  $r = Std
  $o = Run $r 'green-green' 'src/a.txt' (Cmd vitest 'src\a.txt')
  Case '6b green-green FAIL' $r $o "^Red/green: FAIL - green-green before-run failed: 1 failed \(log: $logRx\\Case_7-before\.log\)$"

  # 7. check
  $r = Std
  $o = Run $r 'check' '' (Cmd pass) @('-Expect', '12 passed')
  Case '7a check ok' $r $o '^Check: ok$'
  $o = Run $r 'check' '' (Cmd fail)
  Case '7b check FAIL exit' $r $o '^Check: FAIL - exit 1 \(log: .*\)$'
  $o = Run $r 'check' '' (Cmd pass) @('-Expect', '999 passed')
  Case '7c check FAIL expect' $r $o '^Check: FAIL - output did not match 999 passed \(log: .*\)$'

  # 8. dirty worktree: untouched
  $r = Std
  Set-Content "$($r.Dir)\src\a.txt" 'dirty work'
  $o = Run $r 'red-green' 'src/a.txt' (Cmd vitest 'src\a.txt')
  Case '8 dirty -> skipped' $r $o '^Red/green: skipped \(worktree dirty\)$' $false
  Check '8 dirty content untouched' ((Get-Content "$($r.Dir)\src\a.txt") -eq 'dirty work') ''
  $u = Std; Set-Content "$($u.Dir)\scratch.txt" 'untracked'
  $o = Run $u 'red-green' 'src/a.txt' (Cmd vitest 'src\a.txt')
  Check '8b untracked file -> skipped' ($o -eq 'Red/green: skipped (worktree dirty)') $o
  Check '8b untracked file untouched' ((Get-Content "$($u.Dir)\scratch.txt") -eq 'untracked') ''

  # 9. unsafe paths
  $r = Std
  foreach ($c in @(
      @('.env', 'env/unsafe path: .env'), @('src/.env.local', 'env/unsafe path: src/.env.local'),
      @('../x.txt', 'env/unsafe path: ../x.txt'), @('C:/x.txt', 'env/unsafe path: C:/x.txt'),
      @('src/a.test.ts', 'test file in -Paths: src/a.test.ts'), @('e2e/x.ts', 'test file in -Paths: e2e/x.ts'),
      @('src/a.txt,src/nope.txt', 'path not tracked: src/nope.txt'))) {
    $o = Run $r 'red-green' $c[0] (Cmd vitest 'src\a.txt')
    Case "9 $($c[0]) -> skipped" $r $o ('^' + [regex]::Escape("Red/green: skipped ($($c[1]))") + '$')
  }

  # 10. timeout: process killed, restored, clean
  $r = Std
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $o = Run $r 'red-green' 'src/a.txt' (Cmd sleep) @('-TimeoutSec', '3')
  Case '10 timeout -> skipped' $r $o '^Red/green: skipped \(timeout 3s\)$'
  Check '10 timeout fast' ($sw.Elapsed.TotalSeconds -lt 30) "$([int]$sw.Elapsed.TotalSeconds)s"
  Check '10 a.txt back to new' ((Get-Content "$($r.Dir)\src\a.txt") -eq 'new') ''

  # 11. disabled
  $r = Std
  $env:EXECUTE_PRD_REDGREEN = 'off'
  try { $o = Run $r 'red-green' 'src/a.txt' (Cmd vitest 'src\a.txt') } finally { Remove-Item Env:EXECUTE_PRD_REDGREEN }
  Case '11 disabled' $r $o '^Red/green: skipped \(disabled\)$'

  # 12. comma list through powershell -File (two files, one modified + one created)
  $r = New-Repo @{ 'src\a.txt' = 'old' } @{ 'src\a.txt' = 'new'; 'src\b.txt' = 'new' }
  $o = Run $r 'red-green' 'src/a.txt,src/b.txt' (Cmd vitest 'src\a.txt,src\b.txt')
  Case '12 comma list (2 files)' $r $o '^Red/green: ok \(red: 1 failed -> green: 1 passed\)$'
  Check '12 created b.txt restored' ((Get-Content "$($r.Dir)\src\b.txt") -eq 'new') ''

  # 13. file deleted by the unit (at Base, not at HEAD): back for red, deleted again after
  $r = Std
  G -C $r.Dir rm -q src/a.txt; G -C $r.Dir commit -qm delete
  $r = [pscustomobject]@{ Dir = $r.Dir; Base = (G -C $r.Dir rev-parse HEAD~1) }
  $o = Run $r 'red-green' 'src/a.txt' (Cmd absent 'src\a.txt')
  Case '13 deleted file' $r $o '^Red/green: ok \(red: 1 failed -> green: 1 passed\)$'
  Check '13 deleted file stays deleted' (-not (Test-Path "$($r.Dir)\src\a.txt")) ''

  # 14. Proof command leaves untracked output (test-results/): not an ERROR
  $r = Std
  $o = Run $r 'red-green' 'src/a.txt' (Cmd writer 'src\a.txt')
  Case '14 untracked test output' $r $o '^Red/green: ok \(red: 1 failed -> green: 1 passed\)$' $false
  Check '14 a.txt back to new' ((Get-Content "$($r.Dir)\src\a.txt") -eq 'new') ''

  # 15. literal path: src/[id]/a.txt must not glob-match src/i/a.txt (before-run needs i/a.txt = new)
  $r = New-Repo @{ 'src\[id]\a.txt' = 'old'; 'src\i\a.txt' = 'old' } @{ 'src\[id]\a.txt' = 'new'; 'src\i\a.txt' = 'new' }
  $o = Run $r 'green-green' 'src/[id]/a.txt' (Cmd vitest 'src\i\a.txt')
  Case '15 literal [id] path' $r $o '^Red/green: ok \(green-green: 1 -> 1 passed\)$'

  # 16. budget: no retry when the rest of the budget can't cover a run; a run is capped by the budget
  $r = Std
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $o = Run $r 'red-green' 'src/a.txt' (Cmd slowpass) @('-TimeoutSec', '15', '-BudgetSec', '35')
  Case '16a budget: no retry' $r $o '^Red/green: FAIL - tests pass without the change'
  Check '16a one run only' (@(Get-Content "$root\runs.txt").Count -eq 1) "$(@(Get-Content "$root\runs.txt").Count) runs"
  Check '16a under budget' ($sw.Elapsed.TotalSeconds -lt 35) "$([int]$sw.Elapsed.TotalSeconds)s"
  $r = Std
  $sw = [Diagnostics.Stopwatch]::StartNew()
  $o = Run $r 'red-green' 'src/a.txt' (Cmd sleep) @('-TimeoutSec', '60', '-BudgetSec', '26')
  Case '16b run capped by budget' $r $o '^Red/green: skipped \(timeout [1-6]s\)$'
  Check '16b under budget' ($sw.Elapsed.TotalSeconds -lt 26) "$([int]$sw.Elapsed.TotalSeconds)s"

  # 17. caller kills the whole process tree mid red-run: marker + reverted file stay, -Recover fixes it
  $r = Std
  $marker = Get-MarkerFile $r.Dir
  $argLine = "-NoProfile -ExecutionPolicy Bypass -File `"$rg`" -Worktree `"$($r.Dir)`" -Base $($r.Base) -Paths src/a.txt " +
    "-Mode red-green -Unit kill -LogDir `"$logDir`" -TimeoutSec 120 -Command `"$(Cmd sleep)`""
  $p = Start-Process powershell.exe -ArgumentList $argLine -NoNewWindow -PassThru -RedirectStandardOutput "$root\kill.out"
  $deadline = (Get-Date).AddSeconds(30)
  while (-not (Test-Path "$logDir\kill-red.log.out") -and (Get-Date) -lt $deadline) { Start-Sleep -Milliseconds 200 }
  Start-Sleep 1
  Stop-Tree $p.Id
  $null = $p.WaitForExit(10000)
  Check '17 killed run left marker' (Test-Path -LiteralPath $marker) $marker
  Check '17 killed run left a.txt reverted' ((Get-Content "$($r.Dir)\src\a.txt") -eq 'old') ''
  $o = RunRaw @('-Recover', '-Worktree', $r.Dir)
  Case '17 -Recover' $r $o '^Red/green: recovered \(src/a\.txt\)$'
  Check '17 marker gone' (-not (Test-Path -LiteralPath $marker)) ''
  $o = RunRaw @('-Recover', '-Worktree', $r.Dir)
  Check '17 nothing to recover' ($o -eq 'Red/green: nothing to recover') $o

  # 18. a normal call recovers a leftover marker first and says so
  $r = Std
  $marker = Get-MarkerFile $r.Dir
  G -C $r.Dir checkout $r.Base -- src/a.txt
  $json = @{ worktree = $r.Dir; base = $r.Base; paths = @(@{ path = 'src/a.txt'; atHead = $true }) } | ConvertTo-Json -Depth 4
  $null = [IO.Directory]::CreateDirectory((Split-Path $marker))
  [IO.File]::WriteAllText($marker, $json)
  $o = Run $r 'red-green' 'src/a.txt' (Cmd vitest 'src\a.txt')
  Case '18 auto-recover first' $r $o '^Red/green: ok \(red: 1 failed -> green: 1 passed\) \[recovered leftover revert first: src/a\.txt\]$'
  Check '18 marker gone' (-not (Test-Path -LiteralPath $marker)) ''
}
catch { Check 'harness' $false ($_.Exception.Message) }
finally {
  foreach ($i in 1..$n) { Remove-Item -LiteralPath (Get-MarkerFile "$root\repo$i") -Force -ErrorAction SilentlyContinue }
  Remove-Item -Recurse -Force $root -ErrorAction SilentlyContinue
}

$results | Format-Table -AutoSize -Wrap | Out-String -Width 220 | Write-Host
$fail = @($results | Where-Object { $_.Result -eq 'FAIL' }).Count
Write-Host "$($results.Count - $fail)/$($results.Count) passed"
if ($fail) { exit 1 } else { exit 0 }
