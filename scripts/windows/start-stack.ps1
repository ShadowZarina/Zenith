param(
  [string]$EnvFile = ""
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

$runnerArgs = @("--no-env-file", $runnerScript, "quick-start", "all")
if ($EnvFile) {
  $runnerArgs += @("--env-file", $EnvFile)
}

& $bunExe @runnerArgs
exit $LASTEXITCODE
