#!/bin/zsh
# Launch the built eve agent with local credentials.
#
# Values live in .env.local (gitignored); varlock resolves and validates them
# against .env.schema on the way in. Nothing here prints them.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -f .env.local ]]; then
  echo "missing .env.local — copy .env.example and fill it in (names/types: .env.schema)" >&2
  exit 1
fi
exec pnpm exec varlock run -- eve start --host 127.0.0.1 --port "${AGENT_PORT:-2000}"
