# Stitch Physics MCP

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/rambalakrishnan/stitch-physics-mcp)

**Deterministic crochet engineering for AI agents.** Stitch Physics is a Model Context Protocol (MCP) server that replaces LLM stitch-count guesswork with exact, auditable math: fabric-aware sock and raglan geometry, `(consumed, produced)` row-math verification, 1:1 SVG charts with matching written instructions, and grist-based yarn substitution.

Run it remotely on a free Cloudflare Workers account with OAuth 2.1 for Gemini Apps, or locally over stdio with `npx -y stitch-physics-mcp`.

## How Stitch Physics compares to raw LLMs and other crochet MCPs

| Capability | Raw LLM (No MCP) | MCP_ravelry (gpaul-mcp) | CrochetZen / Loop & Chain | Crochet Engine (dengyu123456) | Stitch Physics (`stitch-physics-mcp`) |
| --- | --- | --- | --- | --- | --- |
| **Primary role** | General chat and guesswork | Ravelry database, stash, queue, and project API | Basic web calculators and reference Q&A | Raster photo-to-PNG pixel chart generator | Deterministic crochet engineering, pattern linting, and SVG charting engine |
| **US ↔ UK terminology and `dc` trap** | Frequently hallucinates or mixes US `dc` (3 ch) with UK `dc` (1 ch) | Passes through raw Ravelry pattern metadata | Basic static conversion tables | None | Explicit `US` / `UK` mode across all tools plus automatic mix-up warnings (`sc` in UK, `htr` in US) |
| **Crochet sock math (negative ease and heels)** | Applies knitting ease or invents broken heel/gusset stitch counts | Searches existing patterns only | None | None | Fabric-aware negative ease (3% dense sc vs. 10% BLO ribbing), short-row and heel-flap-and-gusset geometry, and longitudinal foot budget checks |
| **Top-down raglan sweater blueprints** | Frequently loses neckline sum or balloons upper arms | Searches existing patterns only | None | None | 33/33/17/17 neckline split, automatic plain-yoke row insertion for armhole depth, underarm chain math, and sleeve taper schedule |
| **Even increase / decrease distribution** | Approximates ("increase every ~5 sts") and drifts off target count | None | None | None | Exact Bresenham distribution with guaranteed `consumed === current` and `produced === target` invariants |
| **Row-by-row pattern auditing** | Cannot reliably track stitch drift across repeats or turning chains | None | None | None | Formal `(consumed, produced)` stitch-signature VM auditing nested repeats, counted vs. uncounted turning chains, RS/WS parity, and claimed stitch totals |
| **Colorwork charting and written rows** | Generates mismatched grids and written instructions that do not match | None | Basic photo-to-grid charts | Raster photo/ASCII → PNG and color counts (no written rows) | Contrast-checked vector SVG with starting-edge row numbers, 1:1 run-length written instructions, C2C diagonal passes (↗/↙), aspect-ratio scaling (recommended 0.75–1.43 for tall stitches/sc/C2C), and per-color length estimates (m/yd) |
| **Yarn substitution and grist physics** | Compares CYC weight labels blindly ("both are Worsted") | Fetches yarn listings and user stash/reviews | Basic yardage/skein calculator | None | True grist (m/g and yd/g) delta, crochet fiber stretch/growth/durability alerts (cotton sock cuffs, superwash/alpaca sag, chenille shedding), and gauge scaling multipliers |
| **Deployment and hosting model** | Cloud LLM only | Self-hosted Node + SQLite | Hosted third-party web endpoints | Local Python (Pillow/numpy) stdio only | Strict TypeScript with two runtime dependencies: npm stdio via `npx -y` + stateless Streamable HTTP / Cloudflare Workers OAuth 2.1 |

> Capability comparison reflects publicly documented behavior at the time of writing. Check each project's docs for its latest features.

## What problems it solves

- **The US/UK `dc` trap.** Every tool accepts explicit `US` or `UK` terminology, emits the matching stitch names, and `verify_crochet_row_math` flags common mix-ups such as `sc` used as a UK term or `htr` used as a US term.
- **Sock geometry that fits the fabric.** Crochet socks are not knitted socks. The calculator applies negative ease by fabric type (`elastic_blo_ribbing` 10%, `hdc_or_dc_rounds` 7%, `dense_sc_or_colorwork` 3%), builds either short-row or heel-flap-and-gusset geometry, and checks whether heel + gusset + toe fit the measured foot length.
- **Sweaters that add up.** The top-down raglan blueprint splits the neckline into 33/33/17/17 (back / front / sleeves), inserts plain yoke rounds to hit armhole depth, reports underarm chain counts, and generates a sleeve taper schedule with verified increases.
- **Rows that are checked, not hoped at.** The row-math verifier models each stitch by how many base stitches it consumes and produces. Nested repeats, turning chains counted or skipped, RS/WS parity, and claimed end-of-row totals are audited row by row.
- **Charts and text that agree by construction.** `render_crochet_chart` emits one SVG plus written instructions from the same validated grid, so every row (or C2C diagonal) is run-length encoded 1:1 against the chart, with contrast-checked symbols and per-color totals.
- **Yarn substitution by physics, not labels.** Two "worsted" yarns can have very different grist. The tool compares `m/g` and `yd/g`, CYC category deltas, fiber elasticity, growth, durability, and care, then produces skein math and optional gauge-scaling multipliers.

## Install

### Option A — npm stdio (fastest, no account)

Requires Node.js 22.19 or newer.

```sh
npx -y stitch-physics-mcp
```

Use it from any MCP client that supports stdio. Example configuration:

```json
{
  "mcpServers": {
    "stitch-physics-mcp": {
      "command": "npx",
      "args": ["-y", "stitch-physics-mcp"]
    }
  }
}
```

The process speaks MCP over stdin/stdout and prints logs only to stderr. The npm package exposes the `stitch-physics-mcp` binary (`dist/index.js`) and includes `docs/` and the companion skill.

### Option B — one-click Cloudflare Worker for Gemini Apps and remote MCP clients

Click the badge at the top of this README (or open [Deploy to Cloudflare](https://deploy.workers.cloudflare.com/?url=https://github.com/rambalakrishnan/stitch-physics-mcp)).

1. Cloudflare clones this public repository into your own GitHub or GitLab account and creates a Worker in **your** Cloudflare account.
2. On the setup page, enter two required secrets:
   - `MCP_SERVER_URL`: your deployed endpoint, for example `https://<worker-name>.<your-subdomain>.workers.dev/mcp` or `https://<your-domain>/mcp`.
   - `AUTH_SECRET`: a random HMAC key of at least 32 characters (`openssl rand -hex 32`).
3. Cloudflare automatically provisions the `OAUTH_KV` namespace (the binding in `wrangler.jsonc` has no account-specific ID) and builds/deploys with Workers Builds.
4. Connect Gemini Apps or any MCP client to `MCP_SERVER_URL`; OAuth 2.1 discovery, Dynamic Client Registration, PKCE, and the Allow/Deny consent page are handled by the Worker.

For a custom domain, attach it to the Worker, update `MCP_SERVER_URL`, and deploy with the `custom-domain` Wrangler environment (`npx wrangler deploy --env custom-domain`, which keeps `workers.dev` disabled). Full setup, API verification, and troubleshooting: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Free bonus: the `stitch-physics-crochet` agent skill

This repository also ships a production-grade companion prompt skill:

**[`skills/stitch-physics-crochet/SKILL.md`](skills/stitch-physics-crochet/SKILL.md)**

It is not a thin tool wrapper. It is a crochet technical-editor field manual that makes an MCP-enabled agent load the right behavior at the right moment:

- **Auto-triggers on the whole domain** — crochet, yarn, skeins, gauge, swatches, hooks, socks, heels, gussets, raglans, blankets, graphgans, amigurumi, colorwork, US/UK terms, and troubleshooting words — even when the user never says "crochet".
- **Enforces the non-negotiables**: state US vs. UK terminology up front, never do stitch math in the model's head, call the matching Stitch Physics tool, verify drafted shaping rows with `verify_crochet_row_math`, and check yarn substitutions before recommending them.
- **Ships reference tables for the traps LLMs fall into**: US ↔ UK stitch names and turning-chain heights, the UK `dc` vs. US `dc` height trap, flat-circle increase counts, `invdec` vs. `sc2tog`, chainless starting stitches, and chart aspect-ratio defaults (`0.75` tall stitches, `1.0` square, `1.1` dense sc, `1.43` C2C).
- **Handles real WIP recovery**: reasons over exported multi-turn threads or PDFs, marks unreadable images `IMAGE_UNVERIFIED`, tracks superseded decisions, and ends with a bench-ready recovery plan plus a `project_state.json` snapshot.
- **Pairs with Ravelry**: when a Ravelry MCP is connected, the skill uses it for human-tested pattern search and stash checks while Stitch Physics does the exact math.

Install it for your agent by copying the skill folder into your agent's skills directory:

```sh
# Claude Code
mkdir -p ~/.claude/skills
cp -r skills/stitch-physics-crochet ~/.claude/skills/

# OMP / Codex / other agents that read ~/.agents/skills
mkdir -p ~/.agents/skills
cp -r skills/stitch-physics-crochet ~/.agents/skills/
```

Read the full skill: [`skills/stitch-physics-crochet/SKILL.md`](skills/stitch-physics-crochet/SKILL.md).

## Tools

| Tool | What it does |
| --- | --- |
| `crochet_garment_and_sock_calculator` | Toe-up/cuff-down sock math (short-row or heel-flap-and-gusset, crochet negative ease, toe/heel/gusset/foot budgets), top-down raglan sweater math (33/33/17/17 neckline split, yoke rounds, underarm chains, sleeve taper), blanket panel/border/turning-chain math, and exact Bresenham even increase/decrease spacing. |
| `verify_crochet_row_math` | Audits drafted crochet rows using exact `(consumed, produced)` stitch signatures, turning-chain conventions, nested repeats, RS/WS parity, claimed stitch counts, and US/UK terminology mix-ups. |
| `render_crochet_chart` | Validates a rectangular colorwork/mosaic/tapestry/C2C/filet/striped grid and returns a printable, contrast-checked SVG chart plus guaranteed 1:1 matching row-by-row (or C2C diagonal) written instructions and exact per-color cell/length totals. |
| `check_crochet_yarn_substitution` | Compares an original pattern yarn with a substitute using grist (m/g, yd/g), CYC weight delta, project-specific fiber/elasticity/durability/care warnings, optional gauge scaling multipliers, and skein math. |

Every tool returns either a JSON success payload or `isError: true` with a structured `ToolError` (`INVALID_INPUT`, `IMPOSSIBLE_GEOMETRY`, `UNKNOWN_STITCH`, `INVALID_GRID`, or `FIBER_SUM_INVALID`). Inputs are validated by Zod at the protocol edge. Full field-by-field reference with examples: [`docs/TOOLS.md`](docs/TOOLS.md).

## Design guarantees

- **Deterministic and pure.** No tool reads or writes user data, calls an LLM, uses the clock or randomness, or depends on ambient state. The same inputs always produce the same outputs.
- **Invariants over estimates.** Even shaping guarantees the consumed/produced stitch invariant; charts guarantee `colorSumCheck === width × height`; row auditing propagates exact stitch signatures through repeats and turning chains.
- **Strict TypeScript.** `strict`, `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noUnusedLocals`, `noUnusedParameters`, and `verbatimModuleSyntax`, with no `any`, no non-null assertions, and no unsafe casts. Mutually exclusive inputs use discriminated unions; nullable fields are explicit `null`.
- **No Durable Objects, D1, or SQL.** The Cloudflare transport is stateless and builds a fresh `McpServer` per request; the only durable state is the OAuth provider's KV namespace.
- **Cookie-free OAuth consent.** `/authorize` signs the validated authorization request (`client_id`, `redirect_uri`, `code_challenge`, `state`, scope, resource, issuer) plus a timestamp into a hidden HMAC-SHA-256 `csrf` field with `AUTH_SECRET` and a 10-minute TTL. No consent cookie is set, so cross-origin OAuth popups with third-party cookies blocked still work.
- **Gemini's Google relay works in Chromium.** Browsers enforce CSP `form-action` on every hop of a form submission's redirect chain; Google's OAuth relay makes a second redirect. For Google relay redirect URIs, `POST /authorize` returns a no-store `200` meta-refresh interstitial with a link fallback, so `form-action` no longer blocks the second hop. Other clients receive a normal `302`.
- **Account details stay out of git.** No account IDs, emails, worker URLs, custom domains, or secrets are committed. The public endpoint URL and HMAC key are required Worker secrets (`MCP_SERVER_URL`, `AUTH_SECRET`), declared in `wrangler.jsonc`.

## Architecture

```text
MCP client (Gemini Apps, Inspector, Claude, Codex, ...)
        │
        │  OAuth 2.1 (PKCE S256, DCR + CIMD) / Bearer token
        ▼
Cloudflare Worker  ──  OAuthProvider (combined AS + RS, single resource)
  /mcp              ──  stateless createMcpHandler (fresh McpServer per request)
  /authorize        ──  cookie-free Allow/Deny consent page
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

Three transports run the same pure tool modules:

- **Cloudflare Worker** (`src/worker.ts`): remote Streamable HTTP `/mcp`, OAuth 2.1 for Gemini Apps.
- **Local stdio** (`src/index.ts` → `dist/index.js`): `npx -y stitch-physics-mcp`; used by Claude Desktop, Codex, OMP, MCP Inspector, and CLI clients.
- **Local Node HTTP** (`src/http.ts`): loopback Streamable HTTP for development and self-hosting.

The npm package has two runtime dependencies (`@modelcontextprotocol/server` and `zod`). Worker-only packages (`agents`, `@cloudflare/workers-oauth-provider`) are development dependencies used by `wrangler deploy` and Workers Builds.

## Deploy on Cloudflare (GitHub → Workers Builds)

The **Deploy to Cloudflare** flow uses the repository connected to your Worker. Every push to `main` triggers Workers Builds, which installs dependencies and runs the configured deploy command. No local `wrangler deploy` is required for the hosted flow.

High-level checklist:

1. **Required secrets**: set `MCP_SERVER_URL` to the exact public `/mcp` URL clients call (for example `https://<your-domain>/mcp` or `https://<worker>.<subdomain>.workers.dev/mcp`) and `AUTH_SECRET` to a random value of at least 32 characters (`openssl rand -hex 32`). Both are Worker secrets; only their names are committed in `wrangler.jsonc` (`secrets.required`).
2. **KV namespace**: nothing to paste. `OAUTH_KV` is declared without an account-specific ID, so Cloudflare auto-provisions it on a new account and Wrangler inherits the existing `OAUTH_KV` binding on an existing Worker.
3. **Public hostname**: one-click deployments use `workers.dev` (top-level Wrangler config). The canonical custom-domain deployment uses the `custom-domain` Wrangler environment, which disables `workers.dev`; attach a Cloudflare Custom Domain to the Worker and deploy with `npx wrangler deploy --env custom-domain`.
4. **Push** to `main`. Watch build status and logs with the Workers Builds API (see [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md#verify-a-deployment-with-the-cloudflare-api)).

Full step-by-step instructions, API commands, permission requirements, Gemini Apps wiring, and troubleshooting: [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md).

## Configuration reference

| Name | Kind | Where | Required | Purpose |
| --- | --- | --- | --- | --- |
| `MCP_SERVER_URL` | Secret | Cloudflare Worker secret (or `.dev.vars` locally) | Yes | Canonical public URL of the MCP endpoint (for example `https://<your-domain>/mcp`). Every OAuth grant and access token is bound to this exact audience; the Worker also derives its allowed `Host`/`Origin` hostname from it. |
| `OAUTH_KV` | KV namespace binding | `wrangler.jsonc` (auto-provisioned, no ID committed) | Yes | Stores OAuth clients, codes, grants, and hashed tokens. |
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

## Local development

Prerequisites: Node.js 22.19+ (Node 24 recommended) and npm.

```sh
npm install
npm run typecheck
npm test
npm run build        # emits dist/ for the npm bin
```

### Local stdio

```sh
npm run start:stdio
# or run the built binary:
npm run build && node dist/index.js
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
cp .dev.vars.example .dev.vars
# Edit .dev.vars:
#   MCP_SERVER_URL="http://localhost:8787/mcp"
#   AUTH_SECRET="<output of: openssl rand -hex 32>"
npm run dev
```

- MCP endpoint: `http://localhost:8787/mcp`
- OAuth metadata: `http://localhost:8787/.well-known/oauth-authorization-server`
- Protected resource metadata: `http://localhost:8787/.well-known/oauth-protected-resource/mcp`
- Consent page: reached through the OAuth flow (`/authorize`); it shows the client name, redirect host, scope `mcp:read`, and Allow/Deny buttons.

The `/authorize` consent form uses a stateless HMAC-signed hidden CSRF token instead of browser cookies, so it works in cross-origin OAuth popups and over plain HTTP localhost. Production runs on HTTPS.

## Distribution: npm and the official MCP Registry

- **npm**: `package.json` exposes `"bin": { "stitch-physics-mcp": "./dist/index.js" }` and `prepack` builds `dist/` via `tsc -p tsconfig.build.json`. Run `npm pack` to inspect the tarball; publish with `npm publish --access public` after authenticating.
- **MCP Registry manifest**: [`server.json`](server.json) follows the official schema (`2025-12-11`), with `name` `io.github.rambalakrishnan/stitch-physics-mcp`, npm package `stitch-physics-mcp`, stdio transport, and `mcpName` matching `package.json`. Validate without publishing with `mcp-publisher validate`; after the npm release, publish with `mcp-publisher login github && mcp-publisher publish`. The registry is an explicit publish step, not an automatic git hook.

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
│   ├── index.ts                 # stdio transport entrypoint (dist/index.js bin)
│   └── http.ts                  # local Node HTTP transport entrypoint
├── tests/
│   ├── client-redirect.test.ts  # redirect vs Google relay interstitial tests
│   ├── consent-csrf.test.ts     # HMAC consent CSRF token tests
│   └── tools.test.ts            # node:test suite for all four tools
├── skills/
│   └── stitch-physics-crochet/
│       └── SKILL.md             # companion crochet technical-editor agent skill
├── docs/
│   ├── DEPLOYMENT.md            # install, Cloudflare Workers Builds, OAuth, Gemini, API runbook
│   └── TOOLS.md                 # tool-by-tool input/output reference
├── server.json                  # official MCP Registry manifest (2025-12-11 schema)
├── tsconfig.build.json          # Node build for dist/ (npm bin)
├── wrangler.jsonc               # Worker config, secrets.required, auto-provisioned OAUTH_KV, envs
├── worker-configuration.d.ts    # generated Env bindings (wrangler types --no-include-runtime)
├── .dev.vars.example            # local MCP_SERVER_URL + AUTH_SECRET template
├── package.json
└── tsconfig.json
```

## Development commands

| Command | Purpose |
| --- | --- |
| `npm run typecheck` | `tsc --noEmit` across `src/` and `tests/`. |
| `npm test` | Unit tests for all four tools and consent logic via `node --import tsx --test`. |
| `npm run check` | `typecheck` then `test`. |
| `npm run build` | Compile the stdio server to `dist/` (npm bin artifact). |
| `npm pack` | Run `prepack` build and inspect the publishable tarball. |
| `npm run dev` / `npm start` | Local Worker via `wrangler dev`. |
| `npm run start:stdio` | Run stdio MCP server with `tsx`. |
| `npm run start:http` | Run loopback Node HTTP MCP server with `tsx`. |
| `npm run cf-typegen` | Regenerate `worker-configuration.d.ts` from `wrangler.jsonc`. |
| `npm run deploy` | `wrangler deploy` (for the managed Workers Builds flow, push to `main` instead). |

## Status and caveats

Tool calculations are engineering estimates intended to be verified with a blocked gauge swatch. Grist-based yarn substitution is a physical heuristic, not a guarantee; always swatch. The row-math verifier is exact for the supplied stitch signatures. The chart renderer emits deterministic SVG and written instructions from the same validated grid.
