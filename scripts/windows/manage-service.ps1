param(
  [ValidateSet("start", "stop", "restart", "status", "logs", "help")]
  [string]$Action = "status",

  [ValidateSet("all", "backend", "frontend")]
  [string]$Target = "all",

  [string]$EnvFile = "",

  [int]$Lines = 40
)

$ErrorActionPreference = "Stop"

function Resolve-BunExecutable {
  $cmd = Get-Command bun -ErrorAction SilentlyContinue
  if ($cmd) {
    return $cmd.Source
  }

  $candidates = @()
  if ($env:USERPROFILE) {
    $candidates += (Join-Path (Join-Path $env:USERPROFILE ".bun") "bin\bun.exe")
  }
  if ($env:HOME) {
    $candidates += (Join-Path (Join-Path $env:HOME ".bun") "bin/bun")
  }

  foreach ($candidate in $candidates) {
    if (Test-Path -LiteralPath $candidate) {
      return $candidate
    }
  }

  throw "Bun was not found on PATH. Install Bun 1.4.5+ and try again."
}

$scriptsDir = Split-Path $PSScriptRoot -Parent
$bunExe = Resolve-BunExecutable
$runnerScript = Join-Path $scriptsDir "runner.js"

if ($Action -eq "help") {
  & $bunExe --no-env-file $runnerScript --help
  exit $LASTEXITCODE
}

$runnerArgs = @("--no-env-file", $runnerScript, $Action)
if ($Action -in @("start", "stop", "restart", "logs")) {
  $runnerArgs += $Target
}
if ($EnvFile -and $Action -in @("start", "restart")) {
  $runnerArgs += @("--env-file", $EnvFile)
}
if ($Action -eq "logs") {
  $runnerArgs += @("--lines", "$Lines")
}

& $bunExe @runnerArgs
exit $LASTEXITCODE
