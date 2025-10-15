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
  echo "Environment file $ENV_FILE not found." >&2
fi

if [[ -z "${DOCKER_USERNAME:-}" ]]; then
  echo "DOCKER_USERNAME must be set in $ENV_FILE or the environment." >&2
  exit 1
fi

IMAGE_NAME="${MCP_SERVER_IMAGE:-${DOCKER_USERNAME}/firecrawl-mcp-server}"
IMAGE_TAG="${MCP_SERVER_TAG:-latest}"
FULL_IMAGE="${IMAGE_NAME}:${IMAGE_TAG}"

echo "Pushing MCP server image: $FULL_IMAGE"
docker push "$FULL_IMAGE"

echo "Image pushed successfully."
