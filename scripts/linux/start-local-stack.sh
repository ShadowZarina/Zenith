#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPTS_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
REPO_ROOT="$(cd "$SCRIPTS_DIR/.." && pwd)"
DEFAULT_LOCAL_ENV="$REPO_ROOT/Zenith/backend/.env.b1-test"
SELECTED_ENV_FILE="$DEFAULT_LOCAL_ENV"
CUSTOM_PORT=""
CUSTOM_ALLOWED_ORIGINS=""

while [[ $# -gt 0 ]]; do
  case "$1" in
    --env-file)
      if [[ $# -lt 2 ]]; then
        echo "--env-file requires a file path." >&2
        exit 1
      fi
      SELECTED_ENV_FILE="$2"
      shift 2
      ;;
    --env-file=*)
      SELECTED_ENV_FILE="${1#--env-file=}"
      shift 1
      ;;
    --port)
      if [[ $# -lt 2 ]]; then
        echo "--port requires a value." >&2
        exit 1
      fi
      CUSTOM_PORT="$2"
      shift 2
      ;;
    --port=*)
      CUSTOM_PORT="${1#--port=}"
      shift 1
      ;;
    --allowed-origins)
      if [[ $# -lt 2 ]]; then
        echo "--allowed-origins requires a value." >&2
        exit 1
      fi
      CUSTOM_ALLOWED_ORIGINS="$2"
      shift 2
      ;;
    --allowed-origins=*)
      CUSTOM_ALLOWED_ORIGINS="${1#--allowed-origins=}"
      shift 1
      ;;
    *)
      break
      ;;
  esac
done

if [[ ! -f "$SELECTED_ENV_FILE" ]]; then
  echo "Local test env file not found: $SELECTED_ENV_FILE. This launcher is strictly for local test mode (never staging/production)." >&2
  exit 1
fi

if command -v bun >/dev/null 2>&1; then
  BUN_BIN="$(command -v bun)"
elif [[ -x "$HOME/.bun/bin/bun" ]]; then
  BUN_BIN="$HOME/.bun/bin/bun"
else
  echo "Bun was not found on PATH. Install Bun 1.4.5+ and try again." >&2
  exit 1
fi

# Supply loopback defaults dynamically so .env.b1-test stays purely for DB/test config.
if [[ -n "$CUSTOM_PORT" ]]; then
  export ZENITH_PORT="$CUSTOM_PORT"
else
  export ZENITH_PORT="${ZENITH_PORT:-4300}"
fi

if [[ -n "$CUSTOM_ALLOWED_ORIGINS" ]]; then
  export ZENITH_ALLOWED_ORIGINS="$CUSTOM_ALLOWED_ORIGINS"
else
  export ZENITH_ALLOWED_ORIGINS="${ZENITH_ALLOWED_ORIGINS:-http://127.0.0.1:3000}"
fi

echo "[local-test] Using env file: $SELECTED_ENV_FILE (requires ZENITH_ENV=test)"
echo "[local-test] Defaults -> ZENITH_PORT=$ZENITH_PORT, ZENITH_ALLOWED_ORIGINS=$ZENITH_ALLOWED_ORIGINS"

exec "$BUN_BIN" --no-env-file "$SCRIPTS_DIR/runner.js" quick-start all --env-file "$SELECTED_ENV_FILE" --expect-env test "$@"
