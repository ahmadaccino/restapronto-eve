#!/bin/zsh
# Launch the built Next.js app with the public agent URL.
set -euo pipefail
cd "$(dirname "$0")/.."
if [[ -f .env.local ]]; then
  set -a
  source ./.env.local
  set +a
fi
exec pnpm exec next start --port "${WEB_PORT:-3100}"
