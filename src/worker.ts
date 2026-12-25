import {
  AuthorizationError,
  CimdFetchError,
  OAuthProvider,
} from "@cloudflare/workers-oauth-provider";
import type { ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { createStitchPhysicsMcpServer } from "./server.js";

const SERVICE_NAME = "stitch-physics-mcp";
const REQUIRED_SCOPE = "mcp:read";
const SUPPORTED_SCOPES: ReadonlyArray<string> = [REQUIRED_SCOPE];
const PUBLIC_USER_ID = "public";
const REFRESH_TOKEN_IDLE_TTL_SECONDS = 60 * 60 * 24 * 30;

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

const LOOPBACK_HOSTNAMES: ReadonlyArray<string> = ["localhost", "127.0.0.1", "[::1]", "::1"];

function textResponse(message: string, status: number): Response {
  return new Response(message, {
    status,
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "no-store",
    },
  });
}

function renderScopeList(scopes: ReadonlyArray<string>): string {
  if (scopes.length === 0) {
    return "<li>Basic access to the Stitch Physics MCP tools</li>";
  }
  return scopes
    .map((scope) => `<li><code>${escapeHtml(scope)}</code></li>`)
    .join("");
}

function renderConsentPage(details: ConsentDescription, handle: string): string {
  const clientName = escapeHtml(details.clientName);
  const redirectHost = escapeHtml(details.redirectHost);
  const publisher = details.clientDomain
    ? `Published by <strong>${escapeHtml(details.clientDomain)}</strong>.`
    : "This app registered itself; its name is not verified.";
  const loopbackWarning = details.redirectIsLoopback
    ? "<p class=\"warning\"><strong>This sends access to an app on this computer.</strong> Continue only if you just started signing in from it.</p>"
    : "";
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Authorize ${clientName} | ${SERVICE_NAME}</title>
<style>
body { font-family: ui-sans-serif, system-ui, sans-serif; max-width: 42rem; margin: 3rem auto; padding: 0 1.25rem; line-height: 1.5; color: #1f2933; }
main { border: 1px solid #d9e2ec; border-radius: 12px; padding: 1.5rem 2rem; }
h1 { font-size: 1.4rem; margin-top: 0; }
code { background: #f0f4f8; border-radius: 4px; padding: 0.1rem 0.3rem; }
.actions { display: flex; gap: 0.75rem; margin-top: 1.5rem; }
button { font: inherit; padding: 0.55rem 1.1rem; border-radius: 6px; border: 1px solid #52606d; cursor: pointer; }
button[value="approve"] { background: #1f6feb; border-color: #1f6feb; color: #ffffff; }
button[value="deny"] { background: #ffffff; color: #1f2933; }
.warning { color: #9c2c13; }
.muted { color: #52606d; font-size: 0.9rem; }
</style>
</head>
<body>
<main>
<h1>Allow ${clientName} to use ${SERVICE_NAME}?</h1>
<p>${publisher} Authorization responses will be sent to <strong>${redirectHost}</strong>.</p>
${loopbackWarning}
<p>This grants the app the following access:</p>
<ul>${renderScopeList(details.scope)}</ul>
<p class="muted">${SERVICE_NAME} exposes deterministic crochet math, row-math verification, chart rendering, and yarn substitution tools. The tools do not read or modify any account data.</p>
<form method="post">
<input type="hidden" name="handle" value="${escapeHtml(handle)}">
<div class="actions">
<button type="submit" name="decision" value="approve">Allow</button>
<button type="submit" name="decision" value="deny">Deny</button>
</div>
</form>
</main>
</body>
</html>`;
}

async function handleAuthorize(request: Request, env: Env): Promise<Response> {
  const helpers = env.OAUTH_PROVIDER;
  try {
    if (request.method === "GET") {
      const authRequest = await helpers.parseAuthRequest(request);
      const details = await helpers.describeConsent(authRequest);
      const consent = await helpers.beginConsent(authRequest);
      const headers = new Headers(consent.headers);
      headers.set("Content-Type", "text/html; charset=utf-8");
      headers.set(
        "Content-Security-Policy",
        "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
      );
      return new Response(renderConsentPage(details, consent.handle), { status: 200, headers });
    }

    if (request.method === "POST") {
      const form = await request.formData();
      const handleValue = form.get("handle");
      const decision = form.get("decision");
      if (typeof handleValue !== "string" || handleValue.length === 0) {
        return textResponse("Missing authorization handle. Start again from the app.", 400);
      }
      if (decision !== "approve" && decision !== "deny") {
        return textResponse("Missing authorization decision.", 400);
      }
      if (decision === "deny") {
        const denied = await helpers.denyConsent(request, handleValue);
        return new Response(null, { status: 302, headers: new Headers(denied.headers) });
      }
      const approved = await helpers.approveConsent(request, handleValue);
      const { redirectTo } = await helpers.completeAuthorization({
        request: approved.request,
        userId: PUBLIC_USER_ID,
        metadata: {},
        scope: approved.request.scope,
        props: { userId: PUBLIC_USER_ID },
      });
      const headers = new Headers(approved.headers);
      headers.set("Location", redirectTo);
      return new Response(null, { status: 302, headers });
    }

    return new Response(null, { status: 405, headers: { Allow: "GET, HEAD, POST" } });
  } catch (error: unknown) {
    if (error instanceof AuthorizationError) {
      if (error.redirectTo !== undefined) {
        return Response.redirect(error.redirectTo, 302);
      }
      return textResponse(escapeHtml(error.description), 400);
    }
    if (error instanceof CimdFetchError) {
      return textResponse("This app could not be verified. Try again later.", 400);
    }
    throw error;
  }
}

function handleDefault(request: Request, env: Env): Response | Promise<Response> {
  const url = new URL(request.url);
  if (url.pathname === "/health") {
    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response(null, { status: 405, headers: { Allow: "GET, HEAD" } });
    }
    const body = JSON.stringify({ status: "ok", service: SERVICE_NAME });
    return new Response(request.method === "HEAD" ? null : body, {
      status: 200,
      headers: {
        "Content-Type": "application/json; charset=utf-8",
        "Cache-Control": "no-store",
      },
    });
  }
  if (url.pathname === "/authorize") {
    return handleAuthorize(request, env);
  }
  return textResponse("Not Found", 404);
}

const resourceUrl = env.MCP_SERVER_URL.trim();
if (resourceUrl.length === 0) {
  throw new Error(
    "MCP_SERVER_URL secret is required: set it to the exact public /mcp URL for this Worker.",
  );
}

const resource = new URL(resourceUrl);
const loopback = LOOPBACK_HOSTNAMES.includes(resource.hostname);
if (resource.protocol !== "https:" && !loopback) {
  throw new Error("MCP_SERVER_URL must use https (http is allowed only on loopback hosts).");
}

const mcpHandler = createMcpHandler(
  createStitchPhysicsMcpServer,
  loopback
    ? {}
    : {
        allowedHostnames: [resource.hostname],
        allowedOriginHostnames: [resource.hostname],
      },
);

const provider = new OAuthProvider<Env>({
  apiRoute: "/mcp",
  apiHandler: {
    fetch(request, requestEnv, ctx) {
      return mcpHandler(request, requestEnv, ctx);
    },
  },
  defaultHandler: {
    fetch(request, requestEnv) {
      return handleDefault(request, requestEnv);
    },
  },
  authorizeEndpoint: "/authorize",
  tokenEndpoint: "/oauth/token",
  clientRegistrationEndpoint: "/oauth/register",
  scopesSupported: [...SUPPORTED_SCOPES],
  requiredScopes: [REQUIRED_SCOPE],
  clientIdMetadataDocumentEnabled: true,
  refreshTokenIdleTTL: REFRESH_TOKEN_IDLE_TTL_SECONDS,
  resourceMetadata: {
    resource: resourceUrl,
    authorization_servers: [resource.origin],
    resource_name: "Stitch Physics MCP",
    bearer_methods_supported: ["header"],
  },
});

export default provider;
