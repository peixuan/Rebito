#!/usr/bin/env bash
set -eu

# Compose owns the version and digest. Only the registry changes between pulls.
for registry in public.ecr.aws/docker/library docker.io/library; do
  if POSTGRES_IMAGE_REGISTRY="$registry" docker compose -f "$1" pull database >&2; then
    printf '%s\n' "$registry"
    exit 0
  fi
done
echo "Neither registry supplied the pinned PostgreSQL image." >&2
exit 1
