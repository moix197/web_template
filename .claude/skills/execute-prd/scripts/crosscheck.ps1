<#
.SYNOPSIS
  execute-prd cross-check: an independent, read-only second opinion on a unit that passed the review gate,
  from a non-Claude model (OpenCode). Advisory only. Prints ONE line (or the summary) and always exits 0.

.EXAMPLE
  # sequential phase: the unit's commit range
  crosscheck.ps1 -Worktree H:\wt -Range "<base>..<head>" -CriteriaFile C:\tmp\p3.txt -Claim "..." -Tests "..." -Unit "Phase 3" -LogFile C:\tmp\slug.jsonl
  # issues card in a shared worktree: only that card's commits, only its touches
  crosscheck.ps1 -Worktree H:\wt -Commits abc123,def456 -Paths src/a.ts,src/b.ts -CriteriaFile ... -Unit C12 -LogFile ...
  # arbitration found a DISAGREE to be a false alarm: record it (replaces the unit's latest result)
  crosscheck.ps1 -Overrule -Unit "Phase 3" -Reason "criterion 2 is covered by the e2e spec" -LogFile C:\tmp\slug.jsonl
  # closeout: latest result per unit, disagreements and overrules listed
  crosscheck.ps1 -Summary -LogFile C:\tmp\slug.jsonl

  Env: EXECUTE_PRD_CROSSCHECK=off        disable ("Cross-check: skipped (disabled)")
       EXECUTE_PRD_CROSSCHECK_MODEL=...  default opencode/deepseek-v4.1-flash-free

  Secrets: files named .env* never reach the reviewer. The diff excludes them (git pathspec), a rename/copy
  from a .env file skips the check, and the reviewer agent has no tools except read, with read denied for
  .env* (mirrors Claude's deny rules Read/Edit(**/.env*)). OpenCode does NOT apply read permissions to
  --file attachments, so this script only ever attaches the files it writes itself.
#>
param(
  [string]$Worktree,
  [string]$Range,
  [string[]]$Commits,
  [string[]]$Paths,
  [string]$CriteriaFile,
  [string]$Claim = "",
  [string]$Tests = "",
  [string]$Unit = "unit",
  [int]$TimeoutSec = 90,
  [int]$MaxDiffBytes = 200000,
  [string]$LogFile = (Join-Path $env:TEMP "execute-prd-crosscheck\log.jsonl"),
  [switch]$Summary,
  [switch]$Overrule,
  [string]$Reason = ""
)
$ErrorActionPreference = 'Stop'
# powershell -File passes "a,b" as ONE string, so split list params ourselves.
$Commits = @($Commits | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$Paths = @($Paths | ForEach-Object { $_ -split ',' } | ForEach-Object { $_.Trim() } | Where-Object { $_ })
$box = $null
$model = if ($env:EXECUTE_PRD_CROSSCHECK_MODEL) { $env:EXECUTE_PRD_CROSSCHECK_MODEL } else { 'opencode/deepseek-v4.1-flash-free' }

function Write-Log($entry) {
  try {
    New-Item -ItemType Directory -Force (Split-Path $LogFile) | Out-Null
    $e = [ordered]@{ ts = (Get-Date).ToString('s'); unit = $Unit; model = $model }
    foreach ($k in $entry.Keys) { $e[$k] = $entry[$k] }
    Add-Content -LiteralPath $LogFile -Value ($e | ConvertTo-Json -Depth 6 -Compress) -Encoding UTF8
  } catch { }
}
# A child node process can still hold the redirect files after the wrapper exits: read with shared access.
function Read-Shared([string]$path) {
  $fs = [IO.File]::Open($path, 'Open', 'Read', 'ReadWrite, Delete')
  try { (New-Object IO.StreamReader($fs)).ReadToEnd() } finally { $fs.Dispose() }
}
function Skip([string]$why) { Write-Log @{ status = 'skipped'; reason = $why }; "Cross-check: skipped ($why)"; exit 0 }

function Show-Summary {
  if (-not (Test-Path -LiteralPath $LogFile)) { "Cross-check: no runs logged"; return }
  $latest = [ordered]@{}
  foreach ($l in Get-Content -LiteralPath $LogFile) { try { $e = $l | ConvertFrom-Json; $latest[$e.unit] = $e } catch { } }
  $all = @($latest.Values)
  $dis = @($all | Where-Object { $_.status -eq 'disagree' })
  $ovr = @($all | Where-Object { $_.status -eq 'overruled' })
  $skp = @($all | Where-Object { $_.status -eq 'skipped' })
  "Cross-check: $($all.Count) units - $(@($all | Where-Object { $_.status -eq 'agree' }).Count) agree, $($dis.Count) DISAGREE, $($ovr.Count) overruled, $($skp.Count) skipped"
  foreach ($e in $dis) {
    $bad = @($e.result.criteria | Where-Object { $_.pass -ne $true })
    $why = ($bad | ForEach-Object { "#$($_.id) $($_.reason)" }) -join '; '
    if (-not $bad) { $why = 'claim overstated' }
    $line = "- $($e.unit): $why"
    if ($line.Length -gt 220) { $line = $line.Substring(0, 217) + '...' }
    $line
  }
  foreach ($e in $ovr) { "- $($e.unit): overruled by reviewer - $($e.reason)" }
  if ($skp) { "- skipped: " + (($skp | ForEach-Object { "$($_.unit) ($($_.reason))" }) -join ', ') }
}

try {
  if ($Summary) { Show-Summary; exit 0 }
  if ($Overrule) {
    Write-Log @{ status = 'overruled'; reason = ($Reason -replace '\s+', ' ') }
    "Cross-check (deepseek): DISAGREE - overruled ($Reason)"; exit 0
  }
  if ($env:EXECUTE_PRD_CROSSCHECK -eq 'off') { Skip 'disabled' }
  $oc = (Get-Command opencode.cmd, opencode -ErrorAction SilentlyContinue | Select-Object -First 1).Source
  if (-not $oc) { Skip 'opencode not found' }
  if (-not $Worktree -or -not (Test-Path -LiteralPath $Worktree)) { Skip 'worktree missing' }
  if (-not $CriteriaFile -or -not (Test-Path -LiteralPath $CriteriaFile)) { Skip 'criteria file missing' }
  if (-not $Range -and -not $Commits) { Skip 'no commits given' }

  # ---- 1. Diff with .env files excluded: ':(exclude,glob)**/.env*' = any path whose name starts with .env ----
  $spec = @('--') + $(if ($Paths) { $Paths } else { @('.') }) + @(':(exclude,glob)**/.env*')
  $gitBase = @('-C', $Worktree, '-c', 'core.quotepath=off')
  # $LASTEXITCODE only holds the last git call, so record a failure of ANY commit.
  $gitFailed = $false
  $diff = if ($Range) {
    & git @gitBase diff --no-color --no-ext-diff --no-textconv --find-renames $Range @spec 2>$null
    if ($LASTEXITCODE -ne 0) { $gitFailed = $true }
  } else {
    foreach ($c in $Commits) {
      & git @gitBase show --no-color --no-ext-diff --no-textconv --find-renames --format='commit %H%n%s%n' $c @spec 2>$null
      if ($LASTEXITCODE -ne 0) { $gitFailed = $true }
    }
  }
  if ($gitFailed) { Skip 'git diff failed' }
  $diff = ($diff -join "`n")
  if ($diff -notmatch '(?m)^diff --git ') { Skip 'empty diff' }   # git show prints commit headers even with no file changes
  # A rename/copy FROM a .env file defeats the exclusion (the target shows up as a new file holding the
  # secret). Check name-status over the WHOLE change (no path filter, rename+copy detection) and refuse.
  # --find-copies-harder: also detect copies of a .env file the change did NOT modify.
  $ns = if ($Range) {
    & git @gitBase diff --name-status --find-renames --find-copies-harder $Range 2>$null
    if ($LASTEXITCODE -ne 0) { $gitFailed = $true }
  } else {
    foreach ($c in $Commits) {
      & git @gitBase show --name-status --find-renames --find-copies-harder --format= $c 2>$null
      if ($LASTEXITCODE -ne 0) { $gitFailed = $true }
    }
  }
  if ($gitFailed) { Skip 'git diff failed' }
  foreach ($line in @($ns)) {
    $f = $line -split "`t"
    if ($f[0] -match '^[RC]' -and (@($f[1..($f.Count - 1)]) | Where-Object { (Split-Path $_ -Leaf) -like '.env*' })) { Skip 'env file renamed or copied' }
  }
  if ($diff -match '(?m)^(diff --git|---|\+\+\+|rename from|rename to|copy from|copy to) .*(^|[/\s])\.env[^/\s]*\s*$') { Skip 'env file in diff' }
  if ([Text.Encoding]::UTF8.GetByteCount($diff) -gt $MaxDiffBytes) { Skip 'diff too large' }

  # ---- 2. Inputs go into an EMPTY scratch dir; the reviewer gets nothing else ----
  $box = Join-Path $env:TEMP ("execute-prd-crosscheck\" + [guid]::NewGuid().ToString('N'))
  New-Item -ItemType Directory -Force $box | Out-Null
  $utf8 = New-Object Text.UTF8Encoding($false)
  [IO.File]::WriteAllText("$box\unit.diff", $diff, $utf8)
  Copy-Item -LiteralPath $CriteriaFile "$box\criteria.txt"
  [IO.File]::WriteAllText("$box\claim.txt", "Implementer claim:`n$Claim`n`nTest output summary:`n$Tests`n", $utf8)
  # Instructions live in a file: the prompt goes through cmd.exe (opencode.cmd), where quotes, < > | & ^ break.
  [IO.File]::WriteAllText("$box\instructions.txt", @'
You are an independent code reviewer. Use ONLY the attached files: unit.diff (the change), criteria.txt
(acceptance criteria), claim.txt (what the implementer claims and the test summary). Do not use tools.
For each numbered criterion decide whether the diff really satisfies it; tests may be wrong or missing.
Set claim_true to false if the implementer's claim overstates what the diff does.
Reply with ONLY this JSON, no prose, no code fences, reason at most 20 words:
{"criteria":[{"id":1,"pass":true,"reason":"..."}],"claim_true":true}
'@, $utf8)
  $attach = @("$box\instructions.txt", "$box\unit.diff", "$box\criteria.txt", "$box\claim.txt")
  if ($attach | Where-Object { (Split-Path $_ -Leaf) -like '.env*' }) { Skip 'refusing to attach env file' }

  # ---- 3. Reviewer agent: no tools except read; read denied for .env* ----
  # OpenCode: last matching rule wins, so the allow comes first; "*" matches path separators.
  # "*":"deny" alone hangs (--file attachments need read).
  $env:OPENCODE_CONFIG_CONTENT = @'
{"agent":{"xcheck":{"mode":"primary","description":"execute-prd read-only cross-check reviewer",
 "permission":{"*":"deny",
  "read":{"*":"allow",".env*":"deny","*/.env*":"deny","*\\.env*":"deny"},
  "edit":"deny","bash":"deny","external_directory":"deny","webfetch":"deny","websearch":"deny","task":"deny"}}}}
'@
  $prompt = 'Follow the instructions in the attached instructions.txt and reply with only the JSON it asks for.'
  $q = { param($s) '"' + $s + '"' }
  # OpenCode 2.x: flags first, message last; no --dir (cwd = $box). --standalone = private server that reads
  # OPENCODE_CONFIG_CONTENT; the default background service would not know the xcheck agent.
  $a = @('run', '--standalone', '--agent', 'xcheck', '--model', $model)
  foreach ($f in $attach) { $a += @('--file', (& $q $f)) }
  $a += (& $q $prompt)

  # ---- 4. Run with a HARD timeout (opencode can hang forever, and retries instead of exiting on quota errors) ----
  $p = Start-Process -FilePath $oc -ArgumentList ($a -join ' ') -WorkingDirectory $box -NoNewWindow -PassThru `
         -RedirectStandardOutput "$box\out.txt" -RedirectStandardError "$box\err.txt"
  $null = $p.Handle
  $deadline = (Get-Date).AddSeconds($TimeoutSec); $why = $null
  while (-not $p.WaitForExit(1000)) {
    $err = Read-Shared "$box\err.txt"
    if ($err -match 'usage limit reached') { $why = 'free quota exhausted'; break }
    if ($err -match 'AI_APICallError|AI_RetryError|ProviderModelNotFound|model not found') { $why = 'provider error'; break }
    if ((Get-Date) -gt $deadline) { $why = "timeout ${TimeoutSec}s"; break }
  }
  if ($why) { & taskkill /T /F /PID $p.Id 2>$null | Out-Null; Skip $why }

  # ---- 5. Parse ----
  $raw = Read-Shared "$box\out.txt"
  $i = $raw.IndexOf('{'); $j = $raw.LastIndexOf('}')
  if ($i -lt 0 -or $j -le $i) {
    if ((Read-Shared "$box\err.txt") -match 'usage limit reached') { Skip 'free quota exhausted' }
    Skip 'no JSON in output'
  }
  try { $r = $raw.Substring($i, $j - $i + 1) | ConvertFrom-Json } catch { Skip 'invalid JSON' }
  if ($null -eq $r.criteria -or $null -eq $r.claim_true) { Skip 'JSON missing fields' }

  $failed = @($r.criteria | Where-Object { $_.pass -ne $true } | ForEach-Object { $_.id })
  $agree = ($r.claim_true -eq $true) -and ($failed.Count -eq 0)
  Write-Log @{ status = $(if ($agree) { 'agree' } else { 'disagree' }); result = $r }

  if ($agree) { "Cross-check (deepseek): agree" }
  elseif ($failed.Count) { "Cross-check (deepseek): DISAGREE - criteria $($failed -join ',')" }
  else { "Cross-check (deepseek): DISAGREE - claim" }
}
catch { Skip ("error: " + ($_.Exception.Message -replace '\s+', ' ')) }
finally { if ($box -and (Test-Path $box)) { Remove-Item -Recurse -Force $box -ErrorAction SilentlyContinue } }
exit 0
