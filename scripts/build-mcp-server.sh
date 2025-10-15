#!/usr/bin/env bash
set -euo pipefail

ROOT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ENV_FILE="${1:-$ROOT_DIR/.env}"

if [[ -f "$ENV_FILE" ]]; then
  echo "Loading environment from $ENV_FILE"
  set -a
  # shellcheck disable=SC1090
  source "$ENV_FILE"
  set +a
else
  echo "No environment file found at $ENV_FILE. Using default values." >&2
fi

if [[ -n "${DOCKER_USERNAME:-}" ]]; then
  DEFAULT_IMAGE="${DOCKER_USERNAME}/firecrawl-mcp-server"
else
  DEFAULT_IMAGE="firecrawl-mcp-server"
fi

IMAGE_NAME="${MCP_SERVER_IMAGE:-$DEFAULT_IMAGE}"
IMAGE_TAG="${MCP_SERVER_TAG:-latest}"
FULL_IMAGE="${IMAGE_NAME}:${IMAGE_TAG}"

echo "Building MCP server image: $FULL_IMAGE"
docker build \
  -f "$ROOT_DIR/apps/mcp-server/Dockerfile" \
  -t "$FULL_IMAGE" \
  "$ROOT_DIR"

echo "Image built successfully."
