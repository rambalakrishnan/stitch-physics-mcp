import type { OAuthHelpers } from "@cloudflare/workers-oauth-provider";

declare global {
  interface Env {
    /**
     * Injected by `OAuthProvider` before it invokes the default or API handler.
     * It is not a Wrangler binding and must not be declared in wrangler.jsonc.
     */
    OAUTH_PROVIDER: OAuthHelpers;
  }
}

export {};
