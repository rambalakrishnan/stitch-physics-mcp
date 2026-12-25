#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { formatUnknownError } from "./core/result.js";
import { createStitchPhysicsMcpServer } from "./server.js";

async function main(): Promise<void> {
  const server = createStitchPhysicsMcpServer();
  const transport = new StdioServerTransport();
  await server.connect(transport);
}

main().catch((error: unknown) => {
  process.stderr.write(`Fatal MCP server error: ${formatUnknownError(error)}\n`);
  process.exit(1);
});
