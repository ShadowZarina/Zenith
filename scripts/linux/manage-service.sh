#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
SCRIPTS_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"

if command -v bun >/dev/null 2>&1; then
  BUN_BIN="$(command -v bun)"
elif [[ -x "$HOME/.bun/bin/bun" ]]; then
  BUN_BIN="$HOME/.bun/bin/bun"
else
  echo "Bun was not found on PATH. Install Bun 1.4.5+ and try again." >&2
  exit 1
fi

if [[ $# -eq 0 ]]; then
  exec "$BUN_BIN" --no-env-file "$SCRIPTS_DIR/runner.js" status
fi

exec "$BUN_BIN" --no-env-file "$SCRIPTS_DIR/runner.js" "$@"
