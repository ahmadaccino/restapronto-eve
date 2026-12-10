#!/bin/zsh
# Launch the built eve agent with local credentials.
#
# Values live in .env.local (gitignored). Nothing here prints them.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ ! -f .env.local ]]; then
  echo "missing .env.local — copy .env.example and fill it in" >&2
  exit 1
fi
set -a
source ./.env.local
set +a
exec pnpm exec eve start --host 127.0.0.1 --port "${AGENT_PORT:-2000}"
