import express, { Request, Response } from "express";
import dotenv from "dotenv";
import axios, { AxiosInstance } from "axios";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import {
  JSONRPC_VERSION,
  LATEST_PROTOCOL_VERSION,
  SUPPORTED_PROTOCOL_VERSIONS,
  RequestSchema,
  CallToolRequestSchema,
} from "@modelcontextprotocol/sdk/types.js";
import packageJson from "../package.json" assert { type: "json" };

dotenv.config({ path: process.env.ENV_FILE ?? ".env" });

const app = express();
app.use(express.json({ limit: "1mb" }));

const port = Number.parseInt(process.env.MCP_SERVER_PORT ?? "8080", 10);
const basePath = process.env.MCP_SERVER_BASE_PATH ?? "/mcp";
const firecrawlBaseUrl = process.env.FIRECRAWL_API_BASE_URL ?? "http://localhost:3000";
const firecrawlApiKey = process.env.FIRECRAWL_API_KEY ?? "";
const firecrawlFreeMode = (process.env.FIRECRAWL_FREE_MODE ?? "true").toLowerCase() === "true";

const negotiatedProtocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(LATEST_PROTOCOL_VERSION)
  ? LATEST_PROTOCOL_VERSION
  : SUPPORTED_PROTOCOL_VERSIONS[SUPPORTED_PROTOCOL_VERSIONS.length - 1];

const currentFile = fileURLToPath(import.meta.url);
const currentDir = path.dirname(currentFile);
const openApiSpecPath = process.env.OPENAPI_SPEC_PATH
  ? path.resolve(process.env.OPENAPI_SPEC_PATH)
  : path.resolve(currentDir, "..", "..", "api", "openapi.json");

const axiosClient: AxiosInstance = axios.create({
  baseURL: firecrawlBaseUrl,
  timeout: 60_000,
  headers: firecrawlApiKey
    ? {
        Authorization: `Bearer ${firecrawlApiKey}`,
        "Content-Type": "application/json",
      }
    : { "Content-Type": "application/json" },
});

const ToolCallArgsSchema = z.object({
  name: z.string(),
  arguments: z.record(z.unknown()).optional(),
});

const CrawlArgumentsSchema = z
  .object({
    url: z.string().url().optional(),
    urls: z.array(z.string()).optional(),
    crawlerOptions: z.record(z.unknown()).optional(),
    waitForCompletion: z.boolean().default(false),
    pollIntervalMs: z.number().int().positive().max(60_000).default(2_000),
    maxPollCount: z.number().int().positive().max(300).default(30),
  })
  .refine((value) => Boolean(value.url) || (value.urls && value.urls.length > 0), {
    message: "At least one URL must be provided via `url` or `urls`.",
    path: ["urls"],
  });

const ScrapeArgumentsSchema = z.object({
  url: z.string().url(),
  formats: z.array(z.enum(["markdown", "html", "raw", "screenshot", "json"])).optional(),
  pageOptions: z.record(z.unknown()).optional(),
  extractorOptions: z.record(z.unknown()).optional(),
});

const SearchArgumentsSchema = z.object({
  query: z.string().min(1),
  limit: z.number().int().positive().max(20).optional(),
});

const toolDefinitions = [
  {
    name: "firecrawl.crawl",
    description: "Kick off a Firecrawl crawl job for one or more URLs.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", format: "uri", description: "Single URL to crawl." },
        urls: {
          type: "array",
          items: { type: "string", format: "uri" },
          description: "List of URLs or glob patterns to crawl.",
        },
        crawlerOptions: {
          type: "object",
          additionalProperties: true,
          description: "Advanced crawler configuration forwarded to Firecrawl.",
        },
        waitForCompletion: {
          type: "boolean",
          description: "If true, the server polls until the crawl completes before responding.",
        },
        pollIntervalMs: {
          type: "integer",
          description: "How frequently to poll the crawl status when waiting for completion.",
          minimum: 250,
          maximum: 60000,
        },
        maxPollCount: {
          type: "integer",
          description: "Maximum number of polling attempts before timing out.",
          minimum: 1,
          maximum: 300,
        },
      },
    },
  },
  {
    name: "firecrawl.scrape",
    description: "Scrape a single URL using Firecrawl's scraping pipeline.",
    inputSchema: {
      type: "object",
      properties: {
        url: { type: "string", format: "uri" },
        formats: {
          type: "array",
          items: {
            type: "string",
            enum: ["markdown", "html", "raw", "screenshot", "json"],
          },
        },
        pageOptions: {
          type: "object",
          additionalProperties: true,
          description: "Page-level overrides forwarded to Firecrawl.",
        },
        extractorOptions: {
          type: "object",
          additionalProperties: true,
          description: "Extractor overrides forwarded to Firecrawl.",
        },
      },
      required: ["url"],
    },
  },
  {
    name: "firecrawl.search",
    description: "Execute Firecrawl Search across indexed sources.",
    inputSchema: {
      type: "object",
      properties: {
        query: { type: "string" },
        limit: { type: "integer", minimum: 1, maximum: 20 },
      },
      required: ["query"],
    },
  },
  {
    name: "firecrawl.health",
    description: "Check the upstream Firecrawl API health endpoint.",
    inputSchema: {
      type: "object",
      properties: {},
    },
  },
];

async function callFirecrawlCrawl(args: z.infer<typeof CrawlArgumentsSchema>) {
  const payload: Record<string, unknown> = {
    crawlerOptions: args.crawlerOptions ?? {},
  };

  if (args.urls && args.urls.length > 0) {
    payload.urls = args.urls;
  } else if (args.url) {
    payload.urls = [args.url];
  }

  const { data } = await axiosClient.post("/v1/crawl", payload);

  if (!args.waitForCompletion) {
    return data;
  }

  const crawlId = data?.id ?? data?.jobId ?? data?.crawlId;
  if (!crawlId) {
    return {
      warning: "No crawl identifier returned from Firecrawl. Unable to poll for completion.",
      response: data,
    };
  }

  let remaining = args.maxPollCount;
  while (remaining > 0) {
    await new Promise((resolve) => setTimeout(resolve, args.pollIntervalMs));
    const statusResponse = await axiosClient.get(`/v1/crawl/${encodeURIComponent(crawlId)}`);
    if (statusResponse.data?.status && statusResponse.data.status !== "processing" && statusResponse.data.status !== "pending") {
      return statusResponse.data;
    }
    remaining -= 1;
  }

  return {
    warning: "Timed out while waiting for crawl completion.",
    crawlId,
    lastKnownStatus: await axiosClient
      .get(`/v1/crawl/${encodeURIComponent(crawlId)}`)
      .then((res) => res.data)
      .catch((error) => ({ error: error.message })),
  };
}

async function callFirecrawlScrape(args: z.infer<typeof ScrapeArgumentsSchema>) {
  const payload: Record<string, unknown> = {
    url: args.url,
  };
  if (args.formats) {
    payload.formats = args.formats;
  }
  if (args.pageOptions) {
    payload.pageOptions = args.pageOptions;
  }
  if (args.extractorOptions) {
    payload.extractorOptions = args.extractorOptions;
  }
  const { data } = await axiosClient.post("/v1/scrape", payload);
  return data;
}

async function callFirecrawlSearch(args: z.infer<typeof SearchArgumentsSchema>) {
  const payload: Record<string, unknown> = {
    query: args.query,
  };
  if (typeof args.limit === "number") {
    payload.limit = args.limit;
  }
  const { data } = await axiosClient.post("/v1/search", payload);
  return data;
}

async function callFirecrawlHealth() {
  const { data } = await axiosClient.get("/v1/health").catch((error) => {
    if (error.response) {
      return { data: { status: error.response.status, body: error.response.data } };
    }
    return { data: { status: "unreachable", message: error.message } };
  });
  return data;
}

function buildToolCallResponse(id: string | number | null | undefined, result: unknown) {
  return {
    jsonrpc: JSONRPC_VERSION,
    id: id ?? null,
    result: {
      content: [
        {
          type: "application/json",
          text: JSON.stringify(result, null, 2),
        },
      ],
    },
  };
}

function buildErrorResponse(id: string | number | null | undefined, code: number, message: string, data?: unknown) {
  return {
    jsonrpc: JSONRPC_VERSION,
    id: id ?? null,
    error: {
      code,
      message,
      data,
    },
  };
}

app.get("/.well-known/mcp.json", (_req: Request, res: Response) => {
  res.json({
    name: packageJson.name,
    version: packageJson.version,
    description: packageJson.description,
    protocol: negotiatedProtocolVersion,
    transport: {
      type: "http",
      endpoint: `${basePath}/rpc`,
    },
    capabilities: {
      tools: toolDefinitions.map((tool) => ({ name: tool.name })),
    },
    freeMode: firecrawlFreeMode,
  });
});

app.get(`${basePath}/health`, async (_req: Request, res: Response) => {
  const upstream = await callFirecrawlHealth();
  res.json({
    status: "ok",
    upstream,
    timestamp: new Date().toISOString(),
  });
});

app.get(`${basePath}/resources/openapi`, async (_req: Request, res: Response) => {
  const spec = await loadOpenApiSpec();
  res.json(spec);
});

app.post(`${basePath}/rpc`, async (req: Request, res: Response) => {
  const incomingVersion = typeof req.body?.jsonrpc === "string" ? req.body.jsonrpc : JSONRPC_VERSION;
  if (incomingVersion !== JSONRPC_VERSION) {
    res
      .status(400)
      .json(buildErrorResponse(null, -32600, `Unsupported JSON-RPC version: ${incomingVersion}`));
    return;
  }

  const parsed = RequestSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json(
      buildErrorResponse(null, -32600, "Invalid MCP request payload", parsed.error.flatten()),
    );
    return;
  }

  const request = parsed.data;
  const id = (request as { id?: string | number | null }).id ?? null;

  try {
    switch (request.method) {
      case "initialize": {
        const response = {
          jsonrpc: JSONRPC_VERSION,
          id,
          result: {
            protocolVersion: negotiatedProtocolVersion,
            capabilities: {
              tools: {},
            },
            serverInfo: {
              name: packageJson.name,
              version: packageJson.version,
              description: packageJson.description,
            },
            configuration: {
              firecrawlBaseUrl,
              requiresApiKey: !firecrawlFreeMode,
              freeMode: firecrawlFreeMode,
            },
          },
        };
        res.json(response);
        return;
      }
      case "tools/list": {
        res.json({
          jsonrpc: JSONRPC_VERSION,
          id,
          result: {
            tools: toolDefinitions,
          },
        });
        return;
      }
      case "tools/call": {
        const callParsed = CallToolRequestSchema.safeParse(req.body);
        if (!callParsed.success) {
          res.status(400).json(
            buildErrorResponse(id, -32602, "Invalid tool call payload", callParsed.error.flatten()),
          );
          return;
        }

        const callArgs = ToolCallArgsSchema.safeParse(callParsed.data.params);
        if (!callArgs.success) {
          res
            .status(400)
            .json(buildErrorResponse(id, -32602, "Missing tool name", callArgs.error.flatten()));
          return;
        }

        const { name, arguments: args } = callArgs.data;

        switch (name) {
          case "firecrawl.crawl": {
            const parsedArgs = CrawlArgumentsSchema.safeParse(args ?? {});
            if (!parsedArgs.success) {
              res.status(400).json(
                buildErrorResponse(id, -32602, "Invalid crawl arguments", parsedArgs.error.flatten()),
              );
              return;
            }
            const result = await callFirecrawlCrawl(parsedArgs.data);
            res.json(buildToolCallResponse(id, result));
            return;
          }
          case "firecrawl.scrape": {
            const parsedArgs = ScrapeArgumentsSchema.safeParse(args ?? {});
            if (!parsedArgs.success) {
              res.status(400).json(
                buildErrorResponse(id, -32602, "Invalid scrape arguments", parsedArgs.error.flatten()),
              );
              return;
            }
            const result = await callFirecrawlScrape(parsedArgs.data);
            res.json(buildToolCallResponse(id, result));
            return;
          }
          case "firecrawl.search": {
            const parsedArgs = SearchArgumentsSchema.safeParse(args ?? {});
            if (!parsedArgs.success) {
              res.status(400).json(
                buildErrorResponse(id, -32602, "Invalid search arguments", parsedArgs.error.flatten()),
              );
              return;
            }
            const result = await callFirecrawlSearch(parsedArgs.data);
            res.json(buildToolCallResponse(id, result));
            return;
          }
          case "firecrawl.health": {
            const result = await callFirecrawlHealth();
            res.json(buildToolCallResponse(id, result));
            return;
          }
          default: {
            res.status(404).json(
              buildErrorResponse(id, -32601, `Unknown tool: ${name}`, {
                availableTools: toolDefinitions.map((tool) => tool.name),
              }),
            );
            return;
          }
        }
      }
      case "resources/list": {
        res.json({
          jsonrpc: JSONRPC_VERSION,
          id,
          result: {
            resources: [
              {
                name: "Firecrawl API reference",
                uri: `${basePath}/resources/openapi`,
                description: "OpenAPI specification served by the Firecrawl MCP server.",
                mimeType: "application/json",
              },
            ],
          },
        });
        return;
      }
      case "resources/read": {
        const uri = (req.body?.params as { uri?: string })?.uri;
        if (uri === `${basePath}/resources/openapi`) {
          res.json({
            jsonrpc: JSONRPC_VERSION,
            id,
            result: {
              contents: [
                {
                  uri,
                  mimeType: "application/json",
                  text: JSON.stringify(await loadOpenApiSpec(), null, 2),
                },
              ],
            },
          });
        } else {
          res.status(404).json(
            buildErrorResponse(id, -32601, "Resource not found", {
              requested: uri,
            }),
          );
        }
        return;
      }
      default: {
        res.status(400).json(
          buildErrorResponse(id, -32601, `Unsupported MCP method: ${request.method}`),
        );
      }
    }
  } catch (error) {
    if (axios.isAxiosError(error)) {
      res.status(error.response?.status ?? 500).json(
        buildErrorResponse(id, -32000, error.message, {
          status: error.response?.status,
          data: error.response?.data,
        }),
      );
      return;
    }

    res.status(500).json(buildErrorResponse(id, -32000, (error as Error).message));
  }
});

let cachedOpenApi: unknown | null = null;
async function loadOpenApiSpec() {
  if (cachedOpenApi) {
    return cachedOpenApi;
  }

  try {
    const file = await fs.readFile(openApiSpecPath, "utf-8");
    cachedOpenApi = JSON.parse(file);
  } catch (error) {
    cachedOpenApi = {
      error: "Unable to load OpenAPI specification.",
      details: (error as Error).message,
    };
  }

  return cachedOpenApi;
}

const server = app.listen(port, () => {
  console.log(`Firecrawl MCP server listening on port ${port}`);
  console.log(`Base path: ${basePath}`);
  if (firecrawlApiKey) {
    console.log("Using API key authentication for Firecrawl API.");
  } else if (firecrawlFreeMode) {
    console.log("Running in free mode without an upstream API key.");
    console.log("Ensure the Firecrawl API is reachable without authentication.");
  } else {
    console.log("No API key detected; requests may fail if the upstream Firecrawl API requires authentication.");
  }
});

process.on("SIGINT", () => {
  server.close(() => {
    console.log("Firecrawl MCP server stopped.");
    process.exit(0);
  });
});

process.on("SIGTERM", () => {
  server.close(() => {
    console.log("Firecrawl MCP server stopped.");
    process.exit(0);
  });
});
