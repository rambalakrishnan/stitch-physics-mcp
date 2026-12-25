import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { formatUnknownError } from "./core/result.js";
import { createStitchPhysicsMcpServer } from "./server.js";

const DEFAULT_PORT = 8787;
const LOOPBACK_HOST = "127.0.0.1";
const SERVICE_NAME = "stitch-physics-mcp";

function parsePort(raw: string | undefined): number {
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_PORT;
  }
  const parsed = Number.parseInt(raw, 10);
  if (!Number.isInteger(parsed) || parsed < 1 || parsed > 65535) {
    throw new Error(`Invalid PORT environment variable: "${raw}"`);
  }
  return parsed;
}

function sendText(res: ServerResponse, status: number, body: string): void {
  res.statusCode = status;
  res.setHeader("Content-Type", "text/plain; charset=utf-8");
  res.end(body);
}

function main(): void {
  const port = parsePort(process.env["PORT"]);
  const bearerToken = process.env["MCP_BEARER_TOKEN"]?.trim() ?? "";

  const mcpHandler = createMcpHandler(createStitchPhysicsMcpServer);
  const mcpNodeHandler = toNodeHandler(mcpHandler);
  const validateHost = localhostHostValidation();
  const validateOrigin = localhostOriginValidation();

  const httpServer = createServer((req: IncomingMessage, res: ServerResponse) => {
    void (async () => {
      try {
        const pathname = new URL(req.url ?? "/", `http://${req.headers.host ?? `${LOOPBACK_HOST}:${port}`}`).pathname;

        if (pathname === "/health") {
          res.statusCode = 200;
          res.setHeader("Content-Type", "application/json; charset=utf-8");
          res.end(JSON.stringify({ status: "ok", service: SERVICE_NAME }));
          return;
        }

        if (pathname !== "/mcp") {
          sendText(res, 404, "Not Found");
          return;
        }

        if (bearerToken !== "") {
          const authHeader = req.headers.authorization ?? "";
          if (authHeader !== `Bearer ${bearerToken}`) {
            res.setHeader("WWW-Authenticate", `Bearer realm="${SERVICE_NAME}"`);
            sendText(res, 401, "Unauthorized");
            return;
          }
        }

        if (!validateHost(req, res)) {
          return;
        }
        if (!validateOrigin(req, res)) {
          return;
        }

        // `toNodeHandler` is typed structurally. Under exactOptionalPropertyTypes,
        // Node's `method: string | undefined` is not assignable to its optional
        // `method?: string`, so omit the fields when Node leaves them undefined.
        const nodeMcpRequest = {
          headers: req.headers,
          [Symbol.asyncIterator]: (): AsyncIterator<unknown> => req[Symbol.asyncIterator](),
          ...(req.method !== undefined ? { method: req.method } : {}),
          ...(req.url !== undefined ? { url: req.url } : {}),
        };

        await mcpNodeHandler(nodeMcpRequest, res);
      } catch (error: unknown) {
        if (!res.headersSent) {
          sendText(res, 500, JSON.stringify({ error: formatUnknownError(error) }));
        } else {
          res.end();
        }
      }
    })();
  });

  httpServer.listen(port, LOOPBACK_HOST, () => {
    process.stdout.write(
      `${SERVICE_NAME} local HTTP MCP listening on http://${LOOPBACK_HOST}:${port}/mcp\n`,
    );
  });
}

main();
