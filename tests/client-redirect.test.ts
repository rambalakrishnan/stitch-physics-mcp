import assert from "node:assert/strict";
import { describe, test } from "node:test";
import { clientRedirect } from "../src/client-redirect.js";

const CODE_LOCATION =
  "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-3d9f113000a95b800017a896?code=public%3Aabc%3Adef&state=st%22ate%3Cx%3E&iss=https%3A%2F%2Fstitch-physics.5900209.xyz";

describe("clientRedirect", () => {
  test("returns a location 302 for ordinary redirect URIs", () => {
    const location = "http://localhost:9999/cb?code=abc&state=xyz";
    const response = clientRedirect(location);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), location);
    assert.equal(response.headers.get("cache-control"), "no-store");
    assert.equal(response.headers.get("content-type"), null);
  });

  test("returns a 200 meta-refresh interstitial for Google relay hosts", () => {
    for (const host of [
      "oauth-redirect.googleusercontent.com",
      "oauth-redirect-sandbox.googleusercontent.com",
      "oauth-redirect-test.googleusercontent.com",
    ]) {
      const location = `https://${host}/r/user_bound_custom-mcp-abc?code=public%3Aabc%3Adef&state=xyz&iss=https%3A%2F%2Fstitch-physics.5900209.xyz`;
      const response = clientRedirect(location);
      assert.equal(response.status, 200, host);
      assert.equal(response.headers.get("location"), null, host);
      assert.equal(response.headers.get("cache-control"), "no-store", host);
      assert.equal(response.headers.get("x-frame-options"), "DENY", host);
    }
  });

  test("HTML-escapes the refresh target and fallback link", async () => {
    const response = clientRedirect(CODE_LOCATION);
    assert.ok(response.headers.get("content-type")?.startsWith("text/html"));
    const body = await response.text();
    const safe =
      "https://oauth-redirect.googleusercontent.com/r/user_bound_custom-mcp-3d9f113000a95b800017a896?code=public%3Aabc%3Adef&amp;state=st%22ate%3Cx%3E&amp;iss=https%3A%2F%2Fstitch-physics.5900209.xyz";
    assert.ok(body.includes(`<meta http-equiv="refresh" content="0;url=${safe}">`));
    assert.ok(body.includes(`<a href="${safe}">Continue</a>`));
    assert.ok(!body.includes('state=st"ate<x>'));
  });

  test("does not treat lookalike relay hostnames as Google relays", () => {
    const location = "https://oauth-redirect.googleusercontent.com.evil.example/r/cb?code=abc";
    const response = clientRedirect(location);
    assert.equal(response.status, 302);
    assert.equal(response.headers.get("location"), location);
  });
});
