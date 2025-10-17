# Firecrawl MCP Server

This package provides an [Model Context Protocol](https://modelcontextprotocol.io/) (MCP) compatible server that exposes Firecrawl crawl, scrape, and search capabilities as MCP tools. The adapter is designed to run alongside an existing Firecrawl deployment and to work in "free" self-hosted environments with no billing enabled.

## Features

- ✅ Implements MCP JSON-RPC endpoints (`initialize`, `tools/list`, `tools/call`, `resources/list`, `resources/read`).
- ✅ Provides tools for crawl, scrape, search, and Firecrawl health checks.
- ✅ Optionally polls crawl jobs until completion.
- ✅ Serves the Firecrawl OpenAPI specification as an MCP resource.
- ✅ Ready-to-use Docker image for portable deployments.

## Getting Started

1. Copy the example environment file and adjust it for your setup:

   ```bash
   cd apps/mcp-server
   cp .env.example .env
   ```

2. Edit `.env` with your Firecrawl API URL and (optionally) API key:

   ```ini
   MCP_SERVER_PORT=8080
   MCP_SERVER_BASE_PATH=/mcp
   FIRECRAWL_API_BASE_URL=http://localhost:3000
   FIRECRAWL_API_KEY=your-api-key-if-required
   FIRECRAWL_FREE_MODE=true
   ```

   - Set `FIRECRAWL_FREE_MODE=true` when connecting to a self-hosted Firecrawl API that does not require billing. When using the hosted SaaS, set `FIRECRAWL_FREE_MODE=false` and provide an API key.

3. Install dependencies and start the server:

   ```bash
   npm install
   npm run build
   npm start
   ```

   The server listens on `http://localhost:8080/mcp/rpc` by default. A discovery manifest is available at `http://localhost:8080/.well-known/mcp.json`.

## Environment Variables

| Variable | Description |
| --- | --- |
| `MCP_SERVER_PORT` | Port to bind the HTTP server. |
| `MCP_SERVER_BASE_PATH` | Base path for MCP endpoints. |
| `FIRECRAWL_API_BASE_URL` | Upstream Firecrawl API endpoint. |
| `FIRECRAWL_API_KEY` | Optional Bearer token for authenticated Firecrawl deployments. Leave empty for free/self-hosted instances. |
| `FIRECRAWL_FREE_MODE` | When `true`, indicates the adapter should run without an API key. |
| `OPENAPI_SPEC_PATH` | Optional override for the OpenAPI specification location. |

## Docker

Build the container image locally:

```bash
docker build -f apps/mcp-server/Dockerfile -t firecrawl-mcp-server .
```

Run the container:

```bash
docker run --rm -p 8080:8080 \
  -e FIRECRAWL_API_BASE_URL="http://host.docker.internal:3000" \
  -e FIRECRAWL_FREE_MODE="true" \
  firecrawl-mcp-server
```

> `host.docker.internal` makes the host machine accessible from Docker on macOS/Windows. On Linux, replace it with the address of your Firecrawl API container or host.

## Scripts for CI/CD

Additional automation scripts are available in the repository `scripts/` directory:

- `scripts/build-mcp-server.sh` – builds the Docker image using the local Docker engine.
- `scripts/push-mcp-server.sh` – pushes the image to Docker Hub using credentials from `.env`.

See the top-level README section "MCP Server" for more details.

## Free Deployment Tips

- Running Firecrawl and this MCP server locally or on your own infrastructure keeps usage free.
- Set `FIRECRAWL_FREE_MODE=true` to surface to clients that no paid billing is required.
- Use Docker Compose (see root-level `docker-compose.yaml`) to orchestrate the MCP server alongside other Firecrawl services.
