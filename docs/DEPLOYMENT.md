# Install, Deploy, and Operate Stitch Physics MCP

This guide covers local installation (including the npm stdio package), the one-click Deploy to Cloudflare path for other accounts, the managed Workers Builds deployment path (GitHub push → build → deploy → live verification through the Cloudflare API), OAuth 2.1 for Gemini Apps, npm and MCP Registry publishing, and troubleshooting.

Nothing in this repository contains account IDs, subdomains, email addresses, live Worker URLs, or credentials. Deployment-specific values are stored in Cloudflare and referenced by name from code and configuration.

## 1. Prerequisites

| Requirement | Notes |
| --- | --- |
| Node.js | 22.19+; Node 24 is used by the Workers Builds image (`.nvmrc` pins 24). |
| npm | `package.json` pins `packageManager: "npm@10.9.2"` to match the Workers Builds image and keep the lockfile reproducible. |
| GitHub repository | Connected to the `stitch-physics-mcp` Worker through Cloudflare Workers Builds. |
| Cloudflare account | Access to Workers, Workers KV, and Workers Builds for the account that owns the Worker. |
| Cloudflare API token (automation) | User-owned token for Workers Builds API calls, plus the scopes listed below. |

### Cloudflare API token permissions

| Permission (dashboard group) | API scope | Needed for |
| --- | --- | --- |
| Workers Scripts: Edit | `workers-scripts.write` | Reading deployments/versions, setting Worker secrets, attaching Custom Domains, toggling the `workers.dev` route. |
| Workers KV Storage: Edit | `workers-kv-storage.write` | Inspecting or administering the auto-provisioned `OAUTH_KV` namespace. |
| Workers Builds Configuration: Edit | `workers-ci.write` (Read alone is `workers-ci.read`) | Reading build configuration, build history, and build logs, and updating the production deploy command. |
| Workers Routes: Edit | `workers-routes.write` | Attaching Custom Domains and zone routes. |
| Account Settings: Read, User Details: Read | — | Token and account introspection. |

Important Workers Builds API caveat: the Builds API **requires a user-owned API token** (an OAuth user session or a token created under *My Profile → API Tokens*). Account-owned tokens are rejected. Workers Builds endpoints accept a user-owned token carrying **Workers CI Read / Write** (`workers-ci.read` / `workers-ci.write`); some read endpoints also accept **Workers Metadata Read-Only** (`workers-scripts.metadata_read`).

If the token can read scripts/deployments but returns `403` for `/builds/*`, the missing permission is *Workers Builds Configuration*. If KV calls return `401`, the missing permission is *Workers KV Storage*.

## 2. Local installation

```sh
npm install
npm run typecheck
npm test
npm run check        # typecheck + tests
npm run build        # compile dist/ for the npm bin
```

### Published npm package (stdio)

```sh
npx -y stitch-physics-mcp
```

The package exposes the `stitch-physics-mcp` binary (`dist/index.js`), built by `npm run build` / `prepack` from `src/index.ts`. It needs only Node.js 22.19+ and the two runtime dependencies (`@modelcontextprotocol/server`, `zod`).

### Local stdio

```sh
npm run start:stdio
```

The process speaks MCP over stdin/stdout; do not print logs to stdout in this mode. Point a local MCP client at `npx tsx /absolute/path/to/stitch-physics-mcp/src/index.ts`.

### Local Node HTTP

```sh
# Optional bearer gate:
MCP_BEARER_TOKEN="dev-secret" PORT=8787 npm run start:http
```

- Serves `http://127.0.0.1:8787/mcp` and `http://127.0.0.1:8787/health`.
- Binds loopback only; validates `Host` and `Origin` against localhost (`localhostHostValidation`, `localhostOriginValidation` from `@modelcontextprotocol/node`).
- Uses the upstream SDK v2 `createMcpHandler` + `toNodeHandler` adapter. This is a separate code path from the Worker (which uses `agents/mcp/server`).

### Local Worker with real OAuth

```sh
cp .dev.vars.example .dev.vars
# .dev.vars is gitignored and must contain:
# MCP_SERVER_URL="http://localhost:8787/mcp"
# AUTH_SECRET="<at least 32 characters; generate with openssl rand -hex 32>"
npm run dev
```

`wrangler dev` runs the Worker in the same `workerd` runtime used in production. The library accepts plain `http` only on loopback hosts for local development.

Consent does not use cookies: `/authorize` embeds an HMAC-signed hidden `csrf` token (10-minute TTL, `AUTH_SECRET`) in the form, so it works in every browser over plain loopback HTTP and in cross-origin OAuth popups where third-party cookies are blocked. Both `MCP_SERVER_URL` and `AUTH_SECRET` must be present in `.dev.vars`.

## 3. How the Cloudflare deployment works

```text
git push origin main
        │
        ▼
GitHub ──► Cloudflare Workers Builds
             1. Clone repo (production branch main)
             2. Automatic dependency install (package-lock.json)
             3. Build command (empty for this repo — no bundling step required)
             4. Deploy command: npx wrangler deploy --env custom-domain
        │
        ▼
wrangler reads wrangler.jsonc:
  name: stitch-physics-mcp
  main: src/worker.ts
  compatibility_date: 2026-12-25
  compatibility_flags: ["global_fetch_strictly_public"]
  secrets.required: ["MCP_SERVER_URL", "AUTH_SECRET"]
  kv_namespaces: [{ binding: "OAUTH_KV" }]
  env.custom-domain: { name, workers_dev: false, kv_namespaces, secrets.required }
        │
        ▼
New Worker version + active deployment
```

Key facts and quirks:

- **Worker name must match.** Workers Builds fails if the Worker name in the Cloudflare dashboard does not equal `name` in `wrangler.jsonc` (`stitch-physics-mcp`).
- **Builds settings live in Cloudflare, not in the repo.** Build command, deploy command, root directory, production branch, and build-time variables are stored by Workers Builds. The canonical production deploy command is `npx wrangler deploy --env custom-domain`; this selects the `custom-domain` environment with `workers_dev: false`. This project has no Worker build step, so an empty build command is correct. Autoconfiguration only runs when no Wrangler configuration file exists.
- **Dependencies are installed automatically** during Workers Builds. `package.json` pins `packageManager` to an exact npm version so the lockfile stays in sync with the build image. Do not add an `engines.npm` pin expecting it to change npm; only `packageManager` does.
- **`secrets.required` is validated by `wrangler deploy`.** If `MCP_SERVER_URL` or `AUTH_SECRET` is not set on the Worker before the build deploys, the build fails with a missing-secret error. Set both secrets first.
- **Secrets persist across code deploys.** `MCP_SERVER_URL` and `AUTH_SECRET` are not in `wrangler.jsonc`; they live in Cloudflare and are read as `env.MCP_SERVER_URL` and `env.AUTH_SECRET`.
- **Hostname configuration is split by environment.** The top-level environment sets `workers_dev: true` so a fresh repository cloned by the one-click **Deploy to Cloudflare** button gets a live `*.workers.dev` URL. The `custom-domain` environment sets `workers_dev: false`; production traffic for this Worker reaches a Cloudflare **Custom Domain** attached to the Worker (`PUT /accounts/{account_id}/workers/domains`), and the production build command selects that environment with `npx wrangler deploy --env custom-domain`. A Worker Route alone requires an existing proxied DNS record. `MCP_SERVER_URL` must match the public URL clients call, and the MCP handler derives its allowed `Host` and browser `Origin` hostnames from that URL.
- **No Durable Objects, D1, or SQL.** All four tools are pure and stateless. The MCP handler builds a fresh `McpServer` for every request using `createMcpHandler` from `agents/mcp/server`; it serves MCP 2026-07-28 and 2025-era stateless clients. `McpAgent` is deprecated and not used. The only storage is the OAuth provider's KV namespace.
- **`node:http` does not exist on Workers.** `src/http.ts` is Node-only. The Worker entry (`src/worker.ts`) uses the Workers `fetch` request/response model and the `agents/mcp/server` handler. `node:async_hooks` (used by the Agents handler for auth context) is available because compatibility dates on or after `2026-08-04` enable Node.js compatibility by default; do not add redundant `nodejs_compat` flags to new configs.
- **`global_fetch_strictly_public` is required** because `clientIdMetadataDocumentEnabled: true` causes the OAuth provider to fetch client-supplied HTTPS metadata URLs (CIMD). The flag stops those fetches from using same-zone origin routing (SSRF protection). Without it, CIMD is silently not advertised.
- **Build logs are retained for 90 days**; build timeout is 20 minutes. Failed builds can be retried from the dashboard.
- **Previews**: pushes to non-production branches run `npx wrangler preview` by default. Previews use separate Preview settings for bindings/secrets; configure `OAUTH_KV`, `MCP_SERVER_URL`, and `AUTH_SECRET` for Previews if you rely on them.
- **KV namespace IDs are not committed.** `wrangler.jsonc` declares `{ "binding": "OAUTH_KV" }` without an `id`. On a new account (the one-click Deploy to Cloudflare path), Wrangler/Cloudflare auto-provisions the namespace and links it. On this existing Worker, Wrangler reads the Worker's current settings and inherits the existing `OAUTH_KV` binding by name, so OAuth clients and grants survive code deploys. Everything sensitive or identifying (public URL, custom domain, account ID, subdomain, email) stays out of the repo.

## 4. One-time Cloudflare setup

You can do these in the dashboard or with the Cloudflare API. Examples below use `curl` with a user-owned `CLOUDFLARE_API_TOKEN`; `jq` is assumed.

```sh
export CLOUDFLARE_API_TOKEN="<user-owned token>"
export ACCOUNT_ID="<cloudflare account id>"
API="https://api.cloudflare.com/client/v4"
AUTH="Authorization: Bearer ${CLOUDFLARE_API_TOKEN}"
```

### 4.1 KV namespace for OAuth (automatic provisioning)

No manual creation or namespace ID is required. `wrangler.jsonc` declares the binding without an `id` in both the top-level and `custom-domain` environments:

```jsonc
"kv_namespaces": [
  { "binding": "OAUTH_KV" }
]
```

On a new account — for example, one created by a visitor using the **Deploy to Cloudflare** button — Cloudflare/Wrangler auto-provisions a KV namespace and links it. On the existing Worker, Wrangler reads the Worker's current settings and inherits the existing `OAUTH_KV` binding by matching binding name, so existing OAuth clients, codes, grants, and refresh tokens keep working. Do not hardcode an account-specific namespace ID in `wrangler.jsonc`; that breaks the one-click path for every other account.

To list namespaces (requires Workers KV Storage Read/Edit):

```sh
curl -s -H "$AUTH" "$API/accounts/$ACCOUNT_ID/storage/kv/namespaces" \
  | jq '.result[] | {id, title}'
```

The `OAUTH_KV` binding stores OAuth clients, authorization codes, grants, refresh tokens, and hashed access tokens. Access tokens, refresh tokens, codes, and client secrets are stored only as hashes; props are AES-GCM encrypted with key material wrapped by the token.

### 4.2 Required Worker secret: `MCP_SERVER_URL`

Set the exact canonical URL clients use for the MCP endpoint (include the `/mcp` path). For a Custom Domain attached to the Worker, that is:

```text
https://<your-domain>/mcp
```

Set it without putting it in the repo:

```sh
curl -s -X PUT -H "$AUTH" -H "Content-Type: application/json" \
  --data '{"name":"MCP_SERVER_URL","text":"https://<your-domain>/mcp","type":"secret_text"}' \
  "$API/accounts/$ACCOUNT_ID/workers/scripts/stitch-physics-mcp/secrets" | jq '{success, result}'
```

The URL must be canonical: lowercase scheme and host, `https` in production, no fragment, no userinfo, no default port. In local development `http://localhost:8787/mcp` is allowed.

The MCP handler derives its allowed `Host` and browser `Origin` hostnames from this URL (loopback URLs keep the SDK localhost defaults). If you attach a different hostname later, update this secret at the same time; OAuth tokens are audience-bound to `MCP_SERVER_URL`.

Why this is a secret and not a plain `vars` entry: the repository is public and the Worker hostname is deployment-specific. `secrets.required: ["MCP_SERVER_URL", "AUTH_SECRET"]` in `wrangler.jsonc` makes Wrangler fail the deploy when a required runtime value is missing. The same pattern works for any future non-sensitive deployment detail you prefer to keep out of git.

To change it later, repeat the `PUT` and redeploy (or changing the secret creates a new version). Changing the URL changes the OAuth token audience; existing clients must re-authorize against the new resource URL.

### 4.3 Required Worker secret: `AUTH_SECRET`

A random string of at least 32 characters that HMAC-SHA-256-signs the hidden CSRF token on `/authorize` consent forms (10-minute TTL). The Worker fails at startup if it is missing or shorter than 32 characters. `wrangler.jsonc` declares both required secrets: `secrets.required: ["MCP_SERVER_URL", "AUTH_SECRET"]`.

```sh
SECRET=$(openssl rand -base64 32)
curl -s -X PUT -H "$AUTH" -H "Content-Type: application/json" \
  --data "$(jq -nc --arg text "$SECRET" '{name:"AUTH_SECRET", text:$text, type:"secret_text"}')" \
  "$API/accounts/$ACCOUNT_ID/workers/scripts/stitch-physics-mcp/secrets" | jq '{success, result}'
```

Rotating the secret invalidates consent pages that are already open (their POST fails with 400 and the authorization must be restarted). Issued tokens and refresh tokens are unaffected.

### 4.4 Public hostname: Custom Domain or `workers.dev`

A Worker **Route** only forwards traffic for a hostname that already resolves through a proxied DNS record. A Route alone does not create DNS; without a DNS record the hostname returns NXDOMAIN (`Status: 3`). Use a Cloudflare **Custom Domain** when the Worker is the origin: Cloudflare creates the proxied DNS record and TLS certificate and routes every path to the Worker.

Attach a Custom Domain (requires Workers Scripts Edit/Workers Admin and Workers Routes Write for the zone):

```sh
curl -s -X PUT -H "$AUTH" -H "Content-Type: application/json" \
  --data '{"hostname":"<your-domain>","service":"stitch-physics-mcp","zone_id":"<zone id>"}' \
  "$API/accounts/$ACCOUNT_ID/workers/domains" | jq '.result | {id, hostname, service, cert_id}'
```

- The endpoint is `PUT /accounts/{account_id}/workers/domains` (Attach Worker Domain). `POST` on that path returns `10405 Method not allowed for this authentication scheme`.
- Cloudflare creates the DNS record automatically. Verify DNS resolves, then allow a moment for certificate provisioning before expecting HTTPS to complete.
- Update `MCP_SERVER_URL` to `https://<your-domain>/mcp` when the hostname changes. If the public hostname and `MCP_SERVER_URL` disagree, discovery advertises the wrong `resource` and `/mcp` returns `401` after linking.
- The top-level `wrangler.jsonc` environment sets `workers_dev: true` for one-click Deploy to Cloudflare clones. This Worker's canonical `custom-domain` environment sets `workers_dev: false`, and the production Workers Builds deploy command is `npx wrangler deploy --env custom-domain`, so builds do not re-enable the `workers.dev` route. If you want `workers.dev` active on this Worker instead, switch the production deploy command to `npx wrangler deploy` (top-level) and enable the route:

```sh
curl -s -X POST -H "$AUTH" -H "Content-Type: application/json" \
  --data '{"enabled":true,"previews_enabled":true}' \
  "$API/accounts/$ACCOUNT_ID/workers/scripts/stitch-physics-mcp/subdomain" | jq '.result'
```

A disabled `workers.dev` route returns `404` with Cloudflare error `1042` even though the Worker exists.

The `createMcpHandler` wrapper derives `allowedHostnames` and `allowedOriginHostnames` from `MCP_SERVER_URL` for non-loopback hosts, so a Custom Domain works without hardcoding the hostname in the repo. Browser clients must send an `Origin` matching that hostname; non-browser MCP clients send no `Origin` and remain valid. Loopback URLs keep the SDK's localhost validation defaults.

### 4.5 GitHub → Workers Builds linkage

In the Cloudflare dashboard: Worker `stitch-physics-mcp` → **Settings → Builds** → connect the GitHub repository, production branch `main`, root `/`, deploy command `npx wrangler deploy --env custom-domain`, build command empty. Build settings are retained in Cloudflare.

Confirm the linkage through the API (requires Workers CI Read):

```sh
WORKER_TAG=$(curl -s -H "$AUTH" "$API/accounts/$ACCOUNT_ID/workers/scripts" \
  | jq -r '.result[] | select(.id=="stitch-physics-mcp") | .tag')
echo "$WORKER_TAG"

curl -s -H "$AUTH" "$API/accounts/$ACCOUNT_ID/builds/workers/$WORKER_TAG" \
  | jq '.result | {git_repository, production_settings, auto_build_enabled, previews_enabled}'
```

Expected shape: `git_repository.branch == "main"`, `production_settings.deploy_command == "npx wrangler deploy --env custom-domain"`, `build_command == ""`.

### 4.6 Publishing to npm and the MCP Registry

The npm package and MCP Registry manifest are checked in:

- `package.json`: `name: "stitch-physics-mcp"`, `bin: { "stitch-physics-mcp": "./dist/index.js" }`, `mcpName: "io.github.rambalakrishnan/stitch-physics-mcp"`, `files: ["dist", "docs", "skills"]`, and a `prepack` script that runs `npm run build`.
- `server.json`: official MCP Registry schema `2025-12-11`, matching `name`, `package.json` version, npm identifier, and `stdio` transport.

```sh
npm login                               # or configure NPM_TOKEN / granular token
npm run check
npm pack --dry-run                      # inspect tarball contents
npm publish --access public             # publishes stitch-physics-mcp@1.0.0

# After the npm version is publicly resolvable:
mcp-publisher validate                  # validates server.json against the official registry
mcp-publisher login github
mcp-publisher publish
```

The MCP Registry is an explicit publish step, not an automatic git hook. Keep the version in `package.json`, `server.json`, and the npm package in lockstep for each release. `mcpName` in `package.json` must equal `name` in `server.json`; that is how the registry verifies npm package ownership.

## 5. Deploy by pushing

Do **not** run `wrangler deploy` from a laptop for the managed deployment. Commit and push to `main`; Workers Builds deploys:

```sh
git push origin main
```

If a push changes only build settings stored in Cloudflare (not repo files), trigger a production build with a Deploy Hook or the Builds API instead.

## 6. Verify a deployment with the Cloudflare API

Workers Builds identifies Workers by `script_tag` (an immutable hex tag), not by name. Builds and logs are kept for 90 days.

### 6.1 Get the Worker tag

```sh
WORKER_TAG=$(curl -s -H "$AUTH" "$API/accounts/$ACCOUNT_ID/workers/scripts" \
  | jq -r '.result[] | select(.id=="stitch-physics-mcp") | .tag')
```

### 6.2 List builds for the Worker

```sh
curl -s -H "$AUTH" "$API/accounts/$ACCOUNT_ID/builds/workers/$WORKER_TAG/builds" \
  | jq '.result[] | {build_uuid, status, build_outcome, created_on, stopped_on, branch: .build_trigger_metadata.branch}' | head -40
```

`status` moves through initialization/running to stopped; `build_outcome` is `success` or `fail`. The response lists newest builds first.

### 6.3 Get a build's status and logs

```sh
BUILD_UUID="<build uuid>"

curl -s -H "$AUTH" "$API/accounts/$ACCOUNT_ID/builds/builds/$BUILD_UUID" \
  | jq '.result | {status, build_outcome, created_on, stopped_on, build_trigger_metadata}'

curl -s -H "$AUTH" "$API/accounts/$ACCOUNT_ID/builds/builds/$BUILD_UUID/logs" \
  | jq '{truncated, cursor, lines: [.result.lines[] | {t: .[0], message: .[1]}]}'
```

The logs payload contains `lines` as `[timestampMilliseconds, text]` pairs, plus `cursor` for pagination and `truncated`. To page, call the same endpoint with `?cursor=<cursor>` while `truncated` is true.

### 6.4 Confirm the live deployment and trace it to a build

The newest successful build is not always what serves traffic (for example after a rollback or gradual deploy). Read the active deployment, take its version IDs, and look up the builds by version ID:

```sh
LIVE_VERSIONS=$(curl -s -H "$AUTH" \
  "$API/accounts/$ACCOUNT_ID/workers/scripts/stitch-physics-mcp/deployments" \
  | jq -c '.result.deployments[0].versions')
echo "$LIVE_VERSIONS"

VERSION_IDS=$(echo "$LIVE_VERSIONS" | jq -r '[.[].version_id] | join(",")')
curl -s -H "$AUTH" "$API/accounts/$ACCOUNT_ID/builds/builds?version_ids=$VERSION_IDS" \
  | jq '.result.builds'
```

A Workers Builds deploy shows up as a `wrangler`-sourced deployment (the initial dashboard template deployment used `dash_template`). The reliable way to tie the live version to the triggering commit and build is the `GET /builds/builds?version_ids=...` lookup above; each build record carries `build_trigger_metadata.commit_hash` and `commit_message`.

### 6.5 Live endpoint checks

```sh
MCP_URL="https://<your-domain>"

curl -s "$MCP_URL/health" | jq
# {"status":"ok","service":"stitch-physics-mcp"}

curl -si -X POST "$MCP_URL/mcp" \
  -H "Content-Type: application/json" \
  -H "Accept: application/json, text/event-stream" \
  --data '{"jsonrpc":"2.0","id":1,"method":"tools/list","params":{}}' \
  | head -20
# HTTP/2 401 with WWW-Authenticate: Bearer realm="OAuth", resource_metadata="...", scope="mcp:read"

curl -s "$MCP_URL/.well-known/oauth-authorization-server" | jq
curl -s "$MCP_URL/.well-known/oauth-protected-resource/mcp" | jq
curl -s "$MCP_URL/.well-known/oauth-protected-resource/mcp" \
  | jq -e --arg resource "$MCP_URL/mcp" '.resource == $resource'
```

## 7. OAuth and Gemini Apps

### 7.1 Topology

This repository uses one Worker with the combined `OAuthProvider` from `@cloudflare/workers-oauth-provider` (1.5.0):

- The Worker is both the **authorization server** (discovery, DCR, `/authorize`, `/oauth/token`, revocation) and the **resource server** (`/mcp`).
- `apiRoute: "/mcp"` is protected; `apiHandler` forwards authenticated requests to the stateless MCP `createMcpHandler` with `ctx.props` and `ctx.auth` populated.
- Everything else goes to `defaultHandler`, which owns `/authorize` and `/health`.
- Configuration:
  - `resourceMetadata.resource = env.MCP_SERVER_URL` (exact canonical `/mcp` URL; becomes every token's audience).
  - `resourceMetadata.authorization_servers = [new URL(env.MCP_SERVER_URL).origin]`.
  - The MCP handler derives `allowedHostnames` and `allowedOriginHostnames` from the `MCP_SERVER_URL` hostname (loopback keeps localhost defaults).
  - `/authorize` CSRF tokens are HMAC-SHA-256-signed with `AUTH_SECRET` and carry a 10-minute timestamp; no consent cookie or KV transaction is used.
  - Google OAuth relay redirect URIs get a `200` meta-refresh interstitial on `POST /authorize`; other clients get `302`.
  - `authorization_endpoint = /authorize`, `token_endpoint = /oauth/token`, `registration_endpoint = /oauth/register`, `revocation_endpoint = /oauth/token` (RFC 7009).
  - `scopesSupported: ["mcp:read"]`, `requiredScopes: ["mcp:read"]`.
  - `clientIdMetadataDocumentEnabled: true` (requires `global_fetch_strictly_public`).
  - `refreshTokenIdleTTL: 2,592,000` (30 days idle) with the default 30-day grant lifetime; each refresh returns a rotated refresh token.
  - Auth server issuer is derived per request from the origin of the configured token endpoint.

Why a single Worker instead of the split `OAuthAuthorizationServer` + `OAuthResourceServer` shape? The library documents the split shape as recommended for multiple Workers/resources; `OAuthProvider` remains fully supported for one Worker that is both authorization server and its only resource. One repo, one Worker, one deploy, and one KV binding is the simplest safe topology here. There is no Service Binding, no second Worker to deploy, and token validation never leaves the Worker.

The MCP handler is stateless, so no MCP protocol session, Durable Object, or SQL storage is involved. The only durable state is in `OAUTH_KV`.

### 7.2 Discovery flow

```mermaid
sequenceDiagram
    participant C as MCP client (Gemini)
    participant W as Worker (OAuthProvider + MCP)
    C->>W: POST /mcp (no token)
    W-->>C: 401 + WWW-Authenticate: Bearer resource_metadata=".../.well-known/oauth-protected-resource/mcp", scope="mcp:read"
    C->>W: GET /.well-known/oauth-protected-resource/mcp
    W-->>C: resource, authorization_servers=[origin], scopes_supported=["mcp:read"]
    C->>W: GET /.well-known/oauth-authorization-server
    W-->>C: issuer, authorization_endpoint, token_endpoint, registration_endpoint, revocation_endpoint, code_challenge_methods_supported=["S256"], ...
    C->>W: POST /oauth/register (RFC 7591, or CIMD URL client_id)
    W-->>C: client_id (+ client_secret if confidential)
    C->>W: Browser: GET /authorize?client_id&redirect_uri&response_type=code&code_challenge&code_challenge_method=S256&state&resource
    W-->>C: Consent page (client name, publisher domain if CIMD, redirect host, scope mcp:read)
    C->>W: Browser: POST /authorize decision=approve
    W-->>C: 302 redirect_uri?code=...&state=...&iss=...
    C->>W: POST /oauth/token (authorization_code + code_verifier)
    W-->>C: access_token, refresh_token, expires_in, scope, resource
    C->>W: POST /mcp with Authorization: Bearer access_token
    W-->>C: MCP result (2026-07-28 or 2025 stateless lane)
```

Notes:

- **PKCE S256 is mandatory for public clients.** Plain PKCE and implicit flow are rejected by the provider.
- **DCR is enabled at `/oauth/register`** because Gemini currently requires a `registration_endpoint` in the discovery JSON even when CIMD is supported. DCR clients expire after 90 days (default) and renew while in use.
- **CIMD** lets modern clients use an HTTPS URL with a path as `client_id`; the provider fetches and validates the document (5 KB / 10 s limit, HTTPS or loopback redirect URIs, exact redirect matching, cached in KV for resilience).
- **Redirect URIs** must be HTTPS or loopback HTTP. Gemini's redirect URIs under `https://oauth-redirect.googleusercontent.com/r/*` (and the sandbox/test `/r/*` and `/a/*` variants) are accepted once registered by DCR.
-- **Refresh tokens rotate on use** (the response always includes a new `refresh_token`). The previous token stays valid until its replacement is first used, and a client that keeps presenting the same original refresh token is accepted while the grant is alive; clients should still store the newest token. The grant itself has a 30-day lifetime with a 30-day sliding idle window (`refreshTokenIdleTTL`).
- **Tokens are resource-bound**: the `resource` value in the authorization and token requests must resolve to `MCP_SERVER_URL`; tokens for other resources are rejected.

### 7.3 Consent page and identity model

`GET /authorize` calls `parseAuthRequest()` (validates client, exact redirect URI, response type, resource, PKCE) and `describeConsent()`. It then builds a **stateless CSRF token** implemented in `src/consent-csrf.ts`: `base64url(JSON { request, issuedAt }) + "." + base64url(HMAC-SHA-256(payload, AUTH_SECRET))` with a 10-minute TTL, rendered as `<input type="hidden" name="csrf">`. No cookie is set and nothing is written to KV. The page:

- escapes every client-supplied value (`clientName`, `clientDomain`, redirect host, scopes);
- displays the client name, a warning that registration names are self-asserted unless a verified CIMD domain is present, the redirect hostname, a stronger warning for loopback redirects, and the `mcp:read` scope;
- binds the form to the exact validated authorization request (`client_id`, `redirect_uri`, `response_type`, `scope`, `state`, PKCE challenge/method, `resource`, `issuer`) plus a timestamp; tampering any field breaks the HMAC, and posts after 10 minutes are rejected;
- sends no `Set-Cookie`, so cross-origin OAuth popups/iframes work even when the browser blocks third-party cookies (the library's cookie-bound `beginConsent()` / `approveConsent()` helpers are not used);
- forbids framing (`Content-Security-Policy` with `frame-ancestors 'none'` and `X-Frame-Options: DENY`) and sends `Referrer-Policy: no-referrer`; a cross-site page cannot read the token or submit a valid form;
- has a strict CSP (`default-src 'none'; style-src 'unsafe-inline'; form-action 'self' <validated client redirect origin>; base-uri 'none'; frame-ancestors 'none'`). The redirect origin is taken from the validated `redirectUri`.

**Why Google's OAuth relay gets an interstitial instead of a 302:** Chromium and Edge enforce `form-action` on every hop of a form submission's redirect chain. Gemini's redirect URI is Google's relay (`https://oauth-redirect.googleusercontent.com/r/...`), and the relay answers with a *second* redirect to another Google origin. A direct `302` from the consent POST is therefore blocked at the second hop (DevTools shows a CSP `form-action` violation; the server log shows the POST answered `302` and `/oauth/token` is never called). `src/client-redirect.ts` detects the relay hosts (`oauth-redirect.googleusercontent.com`, `-sandbox`, `-test`), returns `200` with a `Cache-Control: no-store` page that continues via `<meta http-equiv="refresh" content="0;url=...">` plus a fallback `<a>` link, and uses a plain `302` for every other client. The meta refresh is a normal navigation, not a form submission, so `form-action` no longer applies to the relay's next hop. Deny redirects and `AuthorizationError` redirects go through the same helper.

`POST /authorize` accepts `csrf` and `decision=approve|deny`. It verifies the HMAC and timestamp (allowing 60 seconds of future clock skew), recovers the original `AuthRequest`, then:

- **deny** returns a `302` to the client redirect URI with `error=access_denied`, the client's `state`, and `iss` (RFC 9207), or the `200` meta-refresh interstitial for Google relay URIs;
- **approve** calls `completeAuthorization()` directly with fixed `userId: "public"`, the requested scope list, and `props: { userId: "public" }` (encrypted at rest; available to tools via `getMcpAuthContext()` if ever needed), then returns the `302` or Google relay interstitial.

Missing, tampered, or expired tokens return `400 This authorization expired or is invalid. Start again from the app.`; a missing token or decision returns a `400 Missing authorization token/decision`.

There is **no login and no user account**: the four tools compute results from input only and never read personal data. OAuth here satisfies client requirements and gives a revocable, resource-bound credential, not access control over private data. Anyone who can reach `/authorize` and click Allow can grant themselves access. If you need an allowlist or real sign-in, either:

- put Cloudflare Access in front of `/authorize` (browser login; keep `/mcp` reachable by the OAuth Bearer flow), or
- switch the consent handler to `beginUpstream()` / `finishUpstream()` with GitHub, Google, or another identity provider and store the identity in `props` (requires provider OAuth client credentials as Worker secrets).

Scope enforcement is intentionally trivial: `requiredScopes` advertises `mcp:read`; the handler does not perform per-tool scope checks because every tool has the same baseline access. The library advertises scopes but leaves enforcement to handler code.

### 7.4 Gemini Apps setup

Gemini Apps custom connectors require HTTPS, OAuth 2.1 authorization code + PKCE, and a `registration_endpoint` in authorization-server metadata; they support Dynamic Client Registration. Steps:

1. Ensure the Worker has deployed with `MCP_SERVER_URL` set to the public HTTPS `/mcp` URL and that `/health` responds.
2. In Gemini, enable **Gemini Apps Developer Mode** (or open Connected Apps / custom apps).
3. Create a custom app, enter the `MCP_SERVER_URL` (`https://<host>/mcp`), leave manual client ID/secret blank, and connect.
4. Choose **Dynamic Client Registration** if asked for a client authentication mode.
5. Gemini performs discovery, registers a client at `/oauth/register`, opens `/authorize` in a browser, and completes the consent page. Click **Allow**.
6. Verify the four tools appear in the available actions / schemas list and run a read-only test prompt.

Common Gemini-specific failures:

| Symptom | Likely cause |
| --- | --- |
| "Missing registration endpoint" / metadata rejected | `clientRegistrationEndpoint` not configured; it must be `/oauth/register` and visible in `/.well-known/oauth-authorization-server`. |
| Authorization opens and immediately errors `invalid_scope` | Client requested a scope not in `scopesSupported`; use only `mcp:read` (advertised in the `401` challenge and protected-resource metadata). |
| `invalid_redirect_uri` | Client's `redirect_uri` does not exactly match its DCR-registered list (loopback port rules apply; remote http is never accepted). |
| 401 on every `/mcp` call after linking | `MCP_SERVER_URL` does not exactly match the URL Gemini calls (host/path/trailing slash matter), or the token was issued for another resource. |
| Consent POST returns 400 "expired or is invalid" | The hidden form token is older than 10 minutes, was tampered with, or `AUTH_SECRET` rotated between GET and POST; restart the consent flow. |
| Allow appears to do nothing; logs show `POST /authorize` answered `302`, repeated `GET /authorize` from Gemini, and no `/oauth/token` request | Chromium blocked the Google relay's second redirect hop because the consent page's `form-action` applied to the whole chain. The Worker must return the `200` meta-refresh interstitial for Google relay redirect URIs (`src/client-redirect.ts`), not a direct `302`. |
| Token refresh fails after a while with `invalid_grant` | The grant expired (30-day lifetime) or its idle window elapsed; the client must re-run the authorization flow. |

### 7.5 Revocation and cleanup

- Clients can revoke at `POST /oauth/token` with `token=<access-or-refresh-token>` and their client authentication (RFC 7009).
- Disconnecting the app in Gemini/Google Account connections revokes from the client side.
- To revoke everything, delete the KV keys in `OAUTH_KV` (prefixes include `client:`, `grant:`, `token:`) or recreate the namespace and bind it explicitly in Cloudflare. With the API and `Workers KV Storage: Edit`, use `GET/POST /accounts/{account_id}/storage/kv/namespaces/{namespace_id}/keys` and the bulk delete endpoint.
- Optionally add a Cron Trigger calling `provider.purgeExpiredData(env)` to sweep expired/orphaned records; KV TTLs already remove expiring records.

## 8. Local end-to-end OAuth verification (curl outline)

Use the local Worker (`npm run dev`, `MCP_SERVER_URL=http://localhost:8787/mcp`) and a throwaway loopback client redirect (for example `http://localhost:9999/cb`):

1. `POST /oauth/register` with `client_name`, `redirect_uris`, `grant_types: ["authorization_code","refresh_token"]`, `response_types: ["code"]`, `token_endpoint_auth_method: "none"`. Save `client_id`.
2. Generate a PKCE verifier/challenge (`S256` base64url SHA-256).
3. `GET /authorize?client_id=...&redirect_uri=http://localhost:9999/cb&response_type=code&state=...&code_challenge=...&code_challenge_method=S256&resource=http://localhost:8787/mcp`. Expect `200` HTML with a hidden `name="csrf"` input and **no `Set-Cookie`** — the consent flow is cookie-free.
4. Extract the hidden `csrf` value from the HTML. `POST /authorize` with form `csrf=...&decision=approve` and **no cookies**. For a loopback redirect URI, expect `302` to the redirect URI with `code`, `state`, `iss`. (On a fresh GET, `decision=deny` returns `302` with `error=access_denied`; tampering `csrf` returns `400`.) For a Google relay redirect URI (`https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-test`), expect `200` HTML with `Cache-Control: no-store`, a `<meta http-equiv="refresh">` whose URL is the relay callback with `code`, `state`, `iss`, and a fallback `<a href>` link.
5. `POST /oauth/token` form-encoded with `grant_type=authorization_code`, `code`, `redirect_uri`, `client_id`, `code_verifier`. Expect `access_token`, `refresh_token`, `expires_in`, `scope`, `resource`.
6. Call `POST /mcp` with `Authorization: Bearer <access_token>` (MCP JSON-RPC: `initialize`, `notifications/initialized`, `tools/list`, `tools/call`). Expect JSON or SSE depending on request/response mode.
7. `POST /oauth/token` with `grant_type=refresh_token&refresh_token=...&client_id=...`. Expect a new access token and rotated refresh token.
8. `POST /oauth/token` with `token=...` to revoke; confirm the access token now gets `401`.

## 9. Local Node HTTP / stdio hardening notes

- `src/http.ts` uses the localhost Host/Origin guards from `@modelcontextprotocol/node`. `MCP_BEARER_TOKEN` is a plain shared secret for local use; it is not used by the Worker (which uses OAuth).
- The stdio entry (`src/index.ts`) performs no authentication; it inherits the local process's trust boundary.
- Both local entries reuse `createStitchPhysicsMcpServer()` from `src/server.ts`, so tool registration is identical across transports.

## 10. Troubleshooting matrix

| Error | Where | Fix |
| --- | --- | --- |
| `MCP_SERVER_URL secret is required` at Worker startup | Worker module init | Set the Worker secret `MCP_SERVER_URL` to the exact public `/mcp` URL, then redeploy/refresh. |
| `AUTH_SECRET secret is required...` at Worker startup | Worker module init | Set a random Worker secret `AUTH_SECRET` of at least 32 characters, then redeploy/refresh. |
| Deploy fails: required secret missing | Workers Builds log | `secrets.required` validation failed; set both `MCP_SERVER_URL` and `AUTH_SECRET` before pushing. |
| Build fails: `The name in your Wrangler configuration file ... must match` | Workers Builds log | Keep `name` in `wrangler.jsonc` equal to the dashboard Worker name. |
| Build fails: `Missing entry-point` | Workers Builds log | Ensure `main` is `src/worker.ts` and the repo root is `/`. |
| `404` / Cloudflare error `1042` on `*.workers.dev` | Live URL | The `workers.dev` route is disabled. The canonical Worker deploys with `--env custom-domain`, whose `workers_dev: false` intentionally leaves it off; use the configured Custom Domain. For a `workers.dev` deployment (including one-click clones), deploy the top-level environment and enable the route (`POST .../subdomain` with `{"enabled":true}`). |
| `NXDOMAIN` / hostname does not resolve | Custom domain | Only a Worker Route was created; attach a Cloudflare Custom Domain (`PUT /accounts/{id}/workers/domains`) or add a proxied DNS record for the route. |
| `403` from `/mcp` on the custom domain | Host/Origin validation | `MCP_SERVER_URL` does not match the public hostname; set the secret to `https://<your-domain>/mcp` and redeploy. |
| `401` on `/builds/*` even with Workers Scripts Edit | CF API | Builds endpoints require Workers CI Read/Write and a user-owned token. |
| `401` on KV endpoints | CF API | Add Workers KV Storage Edit/Read. The `OAUTH_KV` namespace is auto-provisioned on deploy; no namespace ID is committed to `wrangler.jsonc`. |
| `Invalid redirect URI` with Gemini | `/authorize` | Confirm DCR registered Gemini's exact redirect URI; HTTPS only for non-loopback. |
| `invalid_target` | `/authorize` or `/oauth/token` | The `resource` parameter must match `MCP_SERVER_URL` exactly (or be omitted). |
| `invalid_token` on `/mcp` | Live requests | Token expired/revoked, wrong resource audience (`MCP_SERVER_URL` mismatch), or missing `Authorization: Bearer`. |
| CIMD clients rejected while DCR works | Metadata | Ensure `compatibility_flags` includes `global_fetch_strictly_public` and `clientIdMetadataDocumentEnabled: true`. |
| Consent POST returns 400 "expired or is invalid" | `/authorize` | Form token older than 10 minutes, tampered, or `AUTH_SECRET` rotated between GET and POST; restart the app's sign-in flow. |
| Clicking Allow leaves the same consent page on screen for a normal client | `/authorize` | Browser blocked the post-form 302 because CSP `form-action` lacks the client redirect origin; ensure `form-action 'self' <redirect origin>` is emitted from the validated `redirectUri`. |
| Clicking Allow leaves the consent page / loops for Gemini | `/authorize` | Google's relay redirects again to another Google origin, and Chromium enforces `form-action` on every form-submission redirect hop. Ensure Google relay redirect URIs receive the `200` meta-refresh interstitial from `src/client-redirect.ts` rather than a direct `302`. |
| `node:http` import error on Workers | Build/bundle | Never import `src/http.ts` from the Worker; it is Node-only. |
| Preview deploy fails on bindings/secrets | Preview build | Configure Preview settings with `OAUTH_KV`, `MCP_SERVER_URL`, and `AUTH_SECRET`, or disable previews. |
| Tests fail after schema change | Local | Run `npm run check`; update `tests/tools.test.ts` expectations if the contract changed intentionally. |
