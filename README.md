# Stitch Physics MCP

Deterministic crochet engineering tools exposed as a Model Context Protocol (MCP) server. The same four pure tool modules run in three transports:

- **Cloudflare Worker** (`src/worker.ts`) — remote Streamable HTTP `/mcp`, wrapped in `@cloudflare/workers-oauth-provider` OAuth 2.1 for clients such as Gemini Apps.
- **Local stdio** (`src/index.ts`) — for Claude Desktop, MCP Inspector, Hermes Agent, and CLI clients.
- **Local Node HTTP** (`src/http.ts`) — loopback Streamable HTTP for development and self-hosting.

No tool reads or writes user data, calls an LLM, or depends on ambient state. Every calculation is a deterministic pure function returning a discriminated `Result<T, ToolError>`.

## Tools

| Tool | What it does |
| --- | --- |
| `crochet_garment_and_sock_calculator` | Toe-up/cuff-down sock math (short-row or heel-flap-and-gusset, crochet negative ease, toe/heel/gusset/foot budgets), top-down raglan sweater math (33/33/17/17 neckline split, yoke rounds, underarm chains, sleeve taper), blanket panel/border/turning-chain math, and exact Bresenham even increase/decrease spacing. |
| `verify_crochet_row_math` | Audits drafted crochet rows using exact `(consumed, produced)` stitch signatures, turning-chain conventions, nested repeats, RS/WS parity, claimed stitch counts, and US/UK terminology mix-ups. |
| `render_crochet_chart` | Validates a rectangular colorwork/mosaic/tapestry/C2C/filet grid and returns a printable, contrast-checked SVG chart plus guaranteed 1:1 matching row-by-row (or C2C diagonal) written instructions and exact per-color cell totals. |
| `check_crochet_yarn_substitution` | Compares an original pattern yarn with a substitute using grist (m/g, yd/g), CYC weight delta, project-specific fiber/elasticity/durability/care warnings, optional gauge scaling multipliers, and skein math. |

Full input/output reference with examples: [`docs/TOOLS.md`](docs/TOOLS.md).

## Architecture

```text
MCP client (Gemini Apps, Inspector, Claude, Android app, ...)
        │
        │  OAuth 2.1 (PKCE S256, DCR + CIMD) / Bearer token
        ▼
Cloudflare Worker  ──  OAuthProvider (combined AS + RS, single resource)
  /mcp              ──  stateless createMcpHandler (fresh McpServer per request)
  /authorize        ──  safe Allow/Deny consent page
  /oauth/token      ──  token exchange + refresh + revocation
  /oauth/register   ──  RFC 7591 dynamic client registration
  /health           ──  unauthenticated health probe
        │
        ▼
src/server.ts  ──  createStitchPhysicsMcpServer() registers 4 tools
        │
        ▼
src/tools/*    ──  pure functions (no transport, no I/O)
src/core/*     ──  Result/ToolError, unit conversions, stitch signatures
```

Key design choices:

- **MCP SDK v2** (`@modelcontextprotocol/server`) with Zod v4 schemas. Cloudflare's `agents/mcp/server` `createMcpHandler` serves MCP 2026-07-28 and 2025-era stateless clients without a Durable Object, protocol session, or SQL database. Each request gets a fresh `McpServer`.
- **Strict TypeScript**: `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals`, `noUnusedParameters`, `verbatimModuleSyntax`. No `any`, no non-null assertions, no unsafe casts. Mutually exclusive inputs use discriminated unions; nullable fields are explicit `null`.
- **OAuth 2.1** via `@cloudflare/workers-oauth-provider` `OAuthProvider` (one Worker acts as authorization server and its only resource server). Grants, codes, clients, and tokens live in the `OAUTH_KV` KV namespace; secrets are stored hashed and props encrypted.
- **Cookie-free consent CSRF**: `/authorize` never sets cookies; it embeds an HMAC-SHA-256 hidden `csrf` token (signed with `AUTH_SECRET`, 10-minute TTL) over the validated authorization request (`client_id`, `redirect_uri`, `code_challenge`, `state`, scope, resource, issuer). Cross-origin OAuth popups work even when third-party cookies are blocked; tampered or expired posts fail with `400`. The library's cookie-bound `beginConsent()` / `approveConsent()` helpers are not used.
- **Gemini redirect relay interstitial**: for Google OAuth relay redirect URIs (`oauth-redirect*.googleusercontent.com`), `POST /authorize` returns a `200` page that continues with `<meta http-equiv="refresh">` (plus a link fallback) instead of a `302`. Chromium enforces `form-action` on every hop of a form-submission redirect chain, and Google's relay redirects to a second Google origin, so a direct `302` is blocked at the second hop and `/oauth/token` is never called. Normal clients still receive a `302`.
- **Deployment-specific values never live in the repo.** The public `/mcp` URL and the consent HMAC key are required Worker secrets `MCP_SERVER_URL` and `AUTH_SECRET` (declared in `wrangler.jsonc` under `secrets.required`). The only account-specific value in `wrangler.jsonc` is the opaque KV namespace ID required to bind `OAUTH_KV`.

## Project layout

```text
.
├── src/
│   ├── core/
│   │   ├── result.ts            # Result<T, E>, ToolError, assertNever
│   │   ├── units.ts             # in/cm, yd/m, CYC weight specs, rounding helpers
│   │   └── crochet-terms.ts     # US/UK labels, stitch (consumed, produced) signatures
│   ├── tools/
│   │   ├── garment-calculator.ts
│   │   ├── row-math-verifier.ts
│   │   ├── chart-renderer.ts
│   │   └── yarn-substitution.ts
│   ├── schemas.ts               # Zod v4 input schemas + inferred types
│   ├── server.ts                # createStitchPhysicsMcpServer(): McpServer + 4 registerTool calls
│   ├── client-redirect.ts       # 302 for normal clients; meta-refresh interstitial for Google's OAuth relay
│   ├── consent-csrf.ts          # HMAC-SHA-256 signed hidden CSRF tokens for /authorize consent
│   ├── html.ts                  # shared HTML escaping helper
│   ├── worker.ts                # Cloudflare Worker: OAuthProvider + MCP handler + consent UI
│   ├── env.d.ts                 # global Env augmentation (OAUTH_PROVIDER helper)
│   ├── index.ts                 # stdio transport entrypoint
│   └── http.ts                  # local Node HTTP transport entrypoint
├── tests/
│   ├── client-redirect.test.ts  # redirect vs Google relay interstitial tests
│   ├── consent-csrf.test.ts     # HMAC consent CSRF token tests
│   └── tools.test.ts            # node:test suite for all four tools
├── docs/
│   ├── DEPLOYMENT.md            # install, Cloudflare Workers Builds, OAuth, Gemini, API runbook
│   └── TOOLS.md                 # tool-by-tool input/output reference
├── wrangler.jsonc               # Worker name, compatibility, secrets.required, OAUTH_KV binding
├── worker-configuration.d.ts    # generated Env bindings (wrangler types --no-include-runtime)
├── .dev.vars.example            # local MCP_SERVER_URL + AUTH_SECRET template
├── package.json
└── tsconfig.json
```

## Quick start (local)

Prerequisites: Node.js 22.19+ (Node 24 recommended) and npm.

```sh
npm install
npm run typecheck
npm test
```

### stdio (local MCP clients)

```sh
npm run start:stdio
```

Example client configuration (Claude Desktop / Claude Code style):

```json
{
  "mcpServers": {
    "stitch-physics-mcp": {
      "command": "npx",
      "args": ["tsx", "/absolute/path/to/stitch-physics-mcp/src/index.ts"]
    }
  }
}
```

### Local Node HTTP

```sh
# Optional: require Authorization: Bearer <token> for /mcp
MCP_BEARER_TOKEN="dev-secret" PORT=8787 npm run start:http
```

- MCP endpoint: `http://127.0.0.1:8787/mcp`
- Health: `http://127.0.0.1:8787/health`
- The server binds `127.0.0.1` only and validates Host and Origin against localhost to prevent DNS rebinding.

### Local Worker with the real OAuth flow

```sh
cp .dev.vars.example .dev.vars   # MCP_SERVER_URL + AUTH_SECRET
npm run dev                      # wrangler dev on http://localhost:8787
```

- MCP endpoint: `http://localhost:8787/mcp`
- OAuth metadata: `http://localhost:8787/.well-known/oauth-authorization-server`
- Protected resource metadata: `http://localhost:8787/.well-known/oauth-protected-resource/mcp`
- Consent page: reached through the OAuth flow (`/authorize`); it shows the client name, redirect host, scope `mcp:read`, and Allow/Deny buttons.

The `/authorize` consent form uses a stateless HMAC-signed hidden CSRF token instead of browser cookies, so it works in cross-origin OAuth popups and over plain HTTP localhost. Production runs on HTTPS.

## Deploy on Cloudflare (GitHub → Workers Builds)

The **Deploy to Cloudflare** flow uses the repository connected to the `stitch-physics-mcp` Worker. Every push to `main` triggers Workers Builds, which runs automatic dependency installation and then the configured deploy command (`npx wrangler deploy`). No local `wrangler deploy` is required.

High-level requirements:

1. **KV namespace**: create a KV namespace and put its ID in `wrangler.jsonc` → `kv_namespaces[0].id` (binding `OAUTH_KV`).
2. **Required secrets**: set `MCP_SERVER_URL` on the Worker to the exact public URL clients call, e.g. `https://<your-domain>/mcp`, and set `AUTH_SECRET` to a random value of at least 32 characters (for example `openssl rand -base64 32`). The repo only commits the secret *names* (`secrets.required` in `wrangler.jsonc`); the values live in Cloudflare. The Worker derives its allowed `Host` and browser `Origin` hostnames from `MCP_SERVER_URL`, and uses `AUTH_SECRET` to HMAC-sign the 10-minute CSRF token in `/authorize` consent forms.
3. **Worker name**: the Cloudflare Worker name must equal `name` in `wrangler.jsonc` (`stitch-physics-mcp`), and the Workers Builds production branch must be `main`.
4. **Public hostname**: attach a Cloudflare Custom Domain to the Worker (`PUT /accounts/{account_id}/workers/domains`, or the dashboard). Cloudflare creates the DNS record and TLS certificate automatically. A Worker Route alone does not create DNS. `wrangler.jsonc` sets `workers_dev: false`; if you prefer the `workers.dev` endpoint instead, enable it in Cloudflare and flip that flag.
5. **Push** to `main`. Watch build status and logs with the Workers Builds API (see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#verify-a-deployment-with-the-cloudflare-api)).

Full step-by-step instructions, API commands, permission requirements, Gemini Apps wiring, and troubleshooting: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Configuration reference

| Name | Kind | Where | Required | Purpose |
| --- | --- | --- | --- | --- |
| `MCP_SERVER_URL` | Secret | Cloudflare Worker secret (or `.dev.vars` locally) | Yes | Canonical public URL of the MCP endpoint (for example `https://<your-domain>/mcp`). Every OAuth grant and access token is bound to this exact audience; the Worker also derives the allowed `Host`/`Origin` hostname from it. |
| `OAUTH_KV` | KV namespace binding | `wrangler.jsonc` | Yes | Stores OAuth clients, codes, grants, and hashed tokens. |
| `AUTH_SECRET` | Secret | Cloudflare Worker secret (or `.dev.vars` locally) | Yes | At least 32 characters. HMAC-SHA-256 key that signs the hidden CSRF token on `/authorize` consent forms (10-minute TTL); no consent cookie or KV transaction is used. |
| `MCP_BEARER_TOKEN` | Env var | Local Node HTTP process only | No | If non-empty, `/mcp` requires `Authorization: Bearer <value>`. |
| `PORT` | Env var | Local Node HTTP process only | No | Listen port, default `8787`. |

The Worker has no other bindings, Durable Objects, D1 databases, or R2 buckets.

## OAuth endpoints served by the Worker

| Path | Method | Auth | Purpose |
| --- | --- | --- | --- |
| `/mcp` | POST (plus legacy MCP semantics) | Bearer access token | Streamable HTTP MCP endpoint. Unauthenticated requests get `401` with `WWW-Authenticate` pointing at protected-resource metadata. |
| `/.well-known/oauth-authorization-server` | GET/HEAD | None | RFC 8414 authorization server metadata (issuer, endpoints, PKCE methods, DCR endpoint, CIMD support). |
| `/.well-known/oauth-protected-resource/mcp` | GET/HEAD | None | RFC 9728 protected resource metadata (`resource`, `authorization_servers`, `scopes_supported`). |
| `/oauth/register` | POST | None | RFC 7591 dynamic client registration (used by Gemini Apps). |
| `/authorize` | GET/POST | Browser consent | OAuth authorization endpoint with a framed-blocking Allow/Deny page whose CSRF token is HMAC-signed into a hidden form input. Google OAuth relay redirect URIs receive a `200` meta-refresh interstitial; other clients receive `302`. |
| `/oauth/token` | POST | Client auth + PKCE | Authorization code exchange, refresh-token rotation, and RFC 7009 token revocation. |
| `/health` | GET/HEAD | None | `{"status":"ok","service":"stitch-physics-mcp"}`. |

Authorization server metadata is derived from the request origin; protected-resource metadata uses `MCP_SERVER_URL`. Scopes: `mcp:read` is advertised as both the supported and required baseline scope. PKCE S256 is mandatory for public clients.

## Connecting Gemini Apps

Gemini Apps custom connectors use remote MCP over HTTPS with OAuth 2.1 (authorization code + PKCE) and dynamic client registration. In Gemini:

1. Open Gemini Apps Developer Mode (or Connected Apps → custom apps).
2. Create a custom app and enter your deployed `MCP_SERVER_URL` (`https://<host>/mcp`).
3. Leave manual OAuth credentials blank; use **Dynamic Client Registration** / automatic OAuth discovery.
4. Connect. Gemini registers itself at `/oauth/register`, opens `/authorize` in a browser, and asks you to click **Allow** on the consent page.
5. Sync/verify that the four tools appear.

The consent page has no login because the tools are pure calculators: any approver receives a grant bound to the fixed user id `public`. Use Cloudflare Access in front of `/authorize` or add an upstream sign-in provider (`beginUpstream`/`finishUpstream`) if you need to restrict who may grant access. See [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#oauth-and-gemini-apps).

## Development commands

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` across `src/` and `tests/`. |
| `npm test` | Unit tests for all four tools via `node --import tsx --test`. |
| `npm run check` | `typecheck` then `test`. |
| `npm run dev` / `npm start` | Local Worker via `wrangler dev`. |
| `npm run start:stdio` | Run stdio MCP server with `tsx`. |
| `npm run start:http` | Run loopback Node HTTP MCP server with `tsx`. |
| `npm run cf-typegen` | Regenerate `worker-configuration.d.ts` from `wrangler.jsonc`. |

## License and status

Private project. Tool calculations are engineering estimates intended to be verified with a blocked gauge swatch; the row-math verifier is exact for the supplied stitch signatures.
