# syntax=docker/dockerfile:1.6

FROM node:20-alpine AS deps
WORKDIR /app
COPY apps/mcp-server/package.json apps/mcp-server/package-lock.json ./
RUN npm ci

FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY apps/mcp-server/tsconfig.json ./tsconfig.json
COPY apps/mcp-server/src ./src
COPY apps/mcp-server/package.json ./package.json
RUN npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV MCP_SERVER_PORT=8080
ENV MCP_SERVER_BASE_PATH=/mcp
ENV FIRECRAWL_API_BASE_URL=http://host.docker.internal:3000
ENV FIRECRAWL_FREE_MODE=true
ENV OPENAPI_SPEC_PATH=/app/openapi.json
COPY --from=builder /app/dist ./dist
COPY --from=deps /app/node_modules ./node_modules
COPY apps/mcp-server/package.json ./package.json
COPY apps/mcp-server/.env.example ./.env.example
COPY apps/api/openapi.json ./openapi.json
EXPOSE 8080
CMD ["node", "dist/index.js"]
