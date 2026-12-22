param(
  [string]$EnvFile = "",
  [string]$Port = "",
  [string]$AllowedOrigins = ""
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
$repoRoot = Split-Path $scriptsDir -Parent
$defaultLocalEnv = Join-Path (Join-Path (Join-Path $repoRoot "Zenith") "backend") ".env.b1-test"
$selectedEnvFile = if ($EnvFile) { $EnvFile } else { $defaultLocalEnv }

if (-not (Test-Path -LiteralPath $selectedEnvFile)) {
  throw "Local test env file not found: $selectedEnvFile. This launcher is strictly for local test mode (never staging/production)."
}

# Supply loopback defaults dynamically so .env.b1-test stays purely for DB/test config.
# Explicit flags override the current shell env; an env file value still takes precedence if set.
if ($Port) {
  $env:ZENITH_PORT = $Port
} elseif (-not $env:ZENITH_PORT) {
  $env:ZENITH_PORT = "4300"
}

if ($AllowedOrigins) {
  $env:ZENITH_ALLOWED_ORIGINS = $AllowedOrigins
} elseif (-not $env:ZENITH_ALLOWED_ORIGINS) {
  $env:ZENITH_ALLOWED_ORIGINS = "http://127.0.0.1:3000"
}

Write-Host "[local-test] Using env file: $selectedEnvFile (requires ZENITH_ENV=test)"
Write-Host "[local-test] Defaults -> ZENITH_PORT=$($env:ZENITH_PORT), ZENITH_ALLOWED_ORIGINS=$($env:ZENITH_ALLOWED_ORIGINS)"

$bunExe = Resolve-BunExecutable
$runnerScript = Join-Path $scriptsDir "runner.js"

& $bunExe --no-env-file $runnerScript quick-start all --env-file $selectedEnvFile --expect-env test
exit $LASTEXITCODE
