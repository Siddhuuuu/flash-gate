#!/usr/bin/env sh
set -eu

export UNIFIED_CLOUD_MODE="${UNIFIED_CLOUD_MODE:-true}"

echo "Running Alembic database migrations..."
alembic upgrade head

echo "Starting FlashGate cloud_gateway on port ${PORT:-8000}..."
exec uvicorn cloud_gateway.main:app \
  --app-dir /app \
  --host 0.0.0.0 \
  --port "${PORT:-8000}" \
  --workers 1 \
  --proxy-headers \
  --forwarded-allow-ips='*'
