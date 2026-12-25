import assert from "node:assert/strict";
import { describe, test } from "node:test";
import type { AuthRequest } from "@cloudflare/workers-oauth-provider";
import {
  CONSENT_TOKEN_TTL_SECONDS,
  signConsentToken,
  verifyConsentToken,
} from "../src/consent-csrf.js";

const SECRET = "test-consent-hmac-secret-0123456789abcdef";
const OTHER_SECRET = "different-consent-hmac-secret-0123456789abcdef";
const NOW_MS = 1_800_000_000_000;

function sampleRequest(): AuthRequest {
  return {
    responseType: "code",
    clientId: "client-123",
    redirectUri: "https://client.example/callback",
    scope: ["mcp:read"],
    state: "state-abc",
    codeChallenge: "challenge-xyz",
    codeChallengeMethod: "S256",
    resource: "https://mcp.example.com/mcp",
    issuer: "https://mcp.example.com",
  };
}

function flipLastCharacter(value: string): string {
  const last = value.at(-1);
  assert.ok(last !== undefined);
  return value.slice(0, -1) + (last === "A" ? "B" : "A");
}

describe("signed consent CSRF token", () => {
  test("round-trips a validated AuthRequest without exposing the secret", async () => {
    const request = sampleRequest();
    const token = await signConsentToken(request, SECRET, NOW_MS);
    assert.ok(!token.includes(SECRET));
    assert.deepEqual(await verifyConsentToken(token, SECRET, NOW_MS + 30_000), request);
  });

  test("round-trips a minimal request without optional PKCE/resource/issuer fields", async () => {
    const request: AuthRequest = {
      responseType: "code",
      clientId: "minimal-client",
      redirectUri: "http://localhost:9999/cb",
      scope: ["mcp:read"],
      state: "",
    };
    const token = await signConsentToken(request, SECRET, NOW_MS);
    assert.deepEqual(await verifyConsentToken(token, SECRET, NOW_MS), request);
  });

  test("rejects a tampered payload or signature", async () => {
    const token = await signConsentToken(sampleRequest(), SECRET, NOW_MS);
    const [body, signature] = token.split(".");
    assert.ok(body !== undefined && signature !== undefined);
    assert.equal(
      await verifyConsentToken(`${flipLastCharacter(body)}.${signature}`, SECRET, NOW_MS),
      null,
    );
    assert.equal(
      await verifyConsentToken(`${body}.${flipLastCharacter(signature)}`, SECRET, NOW_MS),
      null,
    );
  });

  test("rejects a token signed with another secret", async () => {
    const token = await signConsentToken(sampleRequest(), SECRET, NOW_MS);
    assert.equal(await verifyConsentToken(token, OTHER_SECRET, NOW_MS), null);
  });

  test("accepts at the TTL boundary and rejects after it", async () => {
    const token = await signConsentToken(sampleRequest(), SECRET, NOW_MS);
    assert.notEqual(
      await verifyConsentToken(token, SECRET, NOW_MS + CONSENT_TOKEN_TTL_SECONDS * 1000),
      null,
    );
    assert.equal(
      await verifyConsentToken(token, SECRET, NOW_MS + (CONSENT_TOKEN_TTL_SECONDS + 1) * 1000),
      null,
    );
  });

  test("tolerates small future clock skew and rejects large future skew", async () => {
    const slightlyFuture = await signConsentToken(sampleRequest(), SECRET, NOW_MS + 30_000);
    assert.notEqual(await verifyConsentToken(slightlyFuture, SECRET, NOW_MS), null);
    const tooFuture = await signConsentToken(sampleRequest(), SECRET, NOW_MS + 61_000);
    assert.equal(await verifyConsentToken(tooFuture, SECRET, NOW_MS), null);
  });

  test("rejects malformed tokens without throwing", async () => {
    for (const malformed of [
      "",
      "not-a-token",
      "one.two.three",
      ".signature",
      "body.",
      "!!!.???",
      "a.b",
    ]) {
      assert.equal(await verifyConsentToken(malformed, SECRET, NOW_MS), null);
    }
  });
});
