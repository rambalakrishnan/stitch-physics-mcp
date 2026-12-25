import {
  AuthorizationError,
  CimdFetchError,
  OAuthProvider,
} from "@cloudflare/workers-oauth-provider";
import type { AuthRequest, ConsentDescription } from "@cloudflare/workers-oauth-provider";
import { createMcpHandler } from "agents/mcp/server";
import { env } from "cloudflare:workers";
import { signConsentToken, verifyConsentToken } from "./consent-csrf.js";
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

const ERROR_RESPONSE_PARAMETERS: ReadonlyArray<string> = [
  "error",
  "error_description",
  "error_uri",
  "state",
  "iss",
];

function accessDeniedRedirect(request: AuthRequest): string {
  const redirect = new URL(request.redirectUri);
  for (const key of ERROR_RESPONSE_PARAMETERS) {
    redirect.searchParams.delete(key);
  }
  redirect.searchParams.set("error", "access_denied");
  if (request.state) {
    redirect.searchParams.set("state", request.state);
  }
  if (request.issuer) {
    redirect.searchParams.set("iss", request.issuer);
  }
  return redirect.href;
}

function renderConsentPage(details: ConsentDescription, csrf: string): string {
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
<input type="hidden" name="csrf" value="${escapeHtml(csrf)}">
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
      const csrf = await signConsentToken(authRequest, env.CONSENT_HMAC_SECRET);
      // Browsers enforce form-action on the 302 that follows the form POST.
      // Allow 'self' for the POST target and the validated client redirect origin.
      const redirectOrigin = new URL(authRequest.redirectUri).origin;
      const headers = new Headers({
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
        "Content-Security-Policy": `default-src 'none'; style-src 'unsafe-inline'; form-action 'self' ${redirectOrigin}; base-uri 'none'; frame-ancestors 'none'`,
        "X-Frame-Options": "DENY",
        "Referrer-Policy": "no-referrer",
      });
      return new Response(renderConsentPage(details, csrf), { status: 200, headers });
    }

    if (request.method === "POST") {
      const form = await request.formData();
      const csrf = form.get("csrf");
      const decision = form.get("decision");
      if (typeof csrf !== "string" || csrf.length === 0) {
        return textResponse("Missing authorization token. Start again from the app.", 400);
      }
      if (decision !== "approve" && decision !== "deny") {
        return textResponse("Missing authorization decision.", 400);
      }
      const authRequest = await verifyConsentToken(csrf, env.CONSENT_HMAC_SECRET);
      if (authRequest === null) {
        return textResponse(
          "This authorization expired or is invalid. Start again from the app.",
          400,
        );
      }
      if (decision === "deny") {
        return new Response(null, {
          status: 302,
          headers: {
            Location: accessDeniedRedirect(authRequest),
            "Cache-Control": "no-store",
          },
        });
      }
      const { redirectTo } = await helpers.completeAuthorization({
        request: authRequest,
        userId: PUBLIC_USER_ID,
        metadata: {},
        scope: authRequest.scope,
        props: { userId: PUBLIC_USER_ID },
      });
      return new Response(null, {
        status: 302,
        headers: { Location: redirectTo, "Cache-Control": "no-store" },
      });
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

if (
  typeof env.CONSENT_HMAC_SECRET !== "string" ||
  env.CONSENT_HMAC_SECRET.length < 32
) {
  throw new Error(
    "CONSENT_HMAC_SECRET secret is required and must be at least 32 characters to sign consent forms.",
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
