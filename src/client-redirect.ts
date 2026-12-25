import { escapeHtml } from "./html.js";

/**
 * Gemini Apps dynamically registers redirect URIs on Google's OAuth relay hosts.
 * After our consent POST, the relay answers with a second redirect to another
 * Google origin. Chrome and Edge check every hop of a form submission's redirect
 * chain against the consent page's CSP form-action, so a direct 302 from the
 * form POST gets blocked at the second hop. Returning a 200 page that navigates
 * with <meta http-equiv="refresh"> (plus a link fallback) leaves form-action
 * behind: the meta refresh is a normal navigation, not a form submission.
 */
const GOOGLE_OAUTH_RELAY_HOSTNAMES: ReadonlySet<string> = new Set([
  "oauth-redirect.googleusercontent.com",
  "oauth-redirect-sandbox.googleusercontent.com",
  "oauth-redirect-test.googleusercontent.com",
]);

function renderRedirectInterstitial(location: string): string {
  const safeLocation = escapeHtml(location);
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="robots" content="noindex">
<meta http-equiv="refresh" content="0;url=${safeLocation}">
<title>Redirecting</title>
</head>
<body>
<p>Authorization complete. <a href="${safeLocation}">Continue</a>.</p>
</body>
</html>`;
}

/**
 * Redirects the browser to the OAuth client's redirect URI. Normal clients get a
 * standard 302; Google's OAuth relay gets an interstitial page so the browser
 * does not enforce the consent page's form-action CSP on the relay's next hop.
 */
export function clientRedirect(location: string): Response {
  const url = new URL(location);
  if (!GOOGLE_OAUTH_RELAY_HOSTNAMES.has(url.hostname)) {
    return new Response(null, {
      status: 302,
      headers: { Location: location, "Cache-Control": "no-store" },
    });
  }
  return new Response(renderRedirectInterstitial(location), {
    status: 200,
    headers: {
      "Content-Type": "text/html; charset=utf-8",
      "Cache-Control": "no-store",
      "Content-Security-Policy": "default-src 'none'; base-uri 'none'; frame-ancestors 'none'",
      "X-Frame-Options": "DENY",
      "Referrer-Policy": "no-referrer",
    },
  });
}
