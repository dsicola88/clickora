#!/usr/bin/env sh
# Worker dedicado: NÃO arranca a API HTTP nem o start-production.sh (JWT/Prisma P3005).
set -e
if [ -d /app/backend ]; then
  cd /app/backend
elif [ -d /app ] && [ -f /app/dist/workers/complianceWorker.js ]; then
  cd /app
fi

if [ -z "$DATABASE_URL" ]; then
  echo "ERROR: DATABASE_URL is not set on the compliance worker."
  exit 1
fi

echo "=== node dist/workers/complianceWorker.js ==="
exec node dist/workers/complianceWorker.js
