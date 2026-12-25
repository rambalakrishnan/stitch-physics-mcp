import type { AuthRequest } from "@cloudflare/workers-oauth-provider";

/**
 * Lifetime of the hidden CSRF token embedded in the /authorize consent form.
 * It is stateless: no cookie or KV record is needed between GET and POST.
 */
export const CONSENT_TOKEN_TTL_SECONDS = 10 * 60;
const CONSENT_TOKEN_CLOCK_SKEW_SECONDS = 60;
const TEXT_ENCODER = new TextEncoder();
const TEXT_DECODER = new TextDecoder();

interface ConsentTokenPayload {
  request: AuthRequest;
  issuedAt: number;
}

function encodeBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const byte of bytes) {
    binary += String.fromCharCode(byte);
  }
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/u, "");
}

function decodeBase64Url(value: string): Uint8Array | null {
  if (value.length === 0 || !/^[A-Za-z0-9_-]+$/u.test(value)) {
    return null;
  }
  const paddingLength = (4 - (value.length % 4)) % 4;
  const base64 =
    value.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat(paddingLength);
  let binary: string;
  try {
    binary = atob(base64);
  } catch {
    return null;
  }
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes;
}

function isStringArray(value: unknown): value is string[] {
  return (
    Array.isArray(value) && value.every((entry: unknown) => typeof entry === "string")
  );
}

function isAuthRequest(value: unknown): value is AuthRequest {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  if (!("responseType" in value) || typeof value.responseType !== "string") {
    return false;
  }
  if (!("clientId" in value) || typeof value.clientId !== "string") {
    return false;
  }
  if (!("redirectUri" in value) || typeof value.redirectUri !== "string") {
    return false;
  }
  if (!("scope" in value) || !isStringArray(value.scope)) {
    return false;
  }
  if (!("state" in value) || typeof value.state !== "string") {
    return false;
  }
  if (
    "codeChallenge" in value &&
    value.codeChallenge !== undefined &&
    typeof value.codeChallenge !== "string"
  ) {
    return false;
  }
  if (
    "codeChallengeMethod" in value &&
    value.codeChallengeMethod !== undefined &&
    typeof value.codeChallengeMethod !== "string"
  ) {
    return false;
  }
  if ("resource" in value && value.resource !== undefined && typeof value.resource !== "string") {
    return false;
  }
  if ("issuer" in value && value.issuer !== undefined && typeof value.issuer !== "string") {
    return false;
  }
  return true;
}

function isConsentTokenPayload(value: unknown): value is ConsentTokenPayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  if (!("request" in value) || !isAuthRequest(value.request)) {
    return false;
  }
  if (
    !("issuedAt" in value) ||
    typeof value.issuedAt !== "number" ||
    !Number.isInteger(value.issuedAt)
  ) {
    return false;
  }
  return true;
}

/**
 * Signs the full validated AuthRequest plus a timestamp as
 * `base64url(JSON payload).base64url(HMAC-SHA-256)`.
 */
export async function signConsentToken(
  request: AuthRequest,
  secret: string,
  nowMs: number = Date.now(),
): Promise<string> {
  const payload: ConsentTokenPayload = {
    request,
    issuedAt: Math.floor(nowMs / 1000),
  };
  const body = encodeBase64Url(TEXT_ENCODER.encode(JSON.stringify(payload)));
  const key = await crypto.subtle.importKey(
    "raw",
    TEXT_ENCODER.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signature = await crypto.subtle.sign("HMAC", key, TEXT_ENCODER.encode(body));
  return `${body}.${encodeBase64Url(new Uint8Array(signature))}`;
}

/**
 * Verifies the HMAC, payload shape, and TTL, returning the original
 * AuthRequest or null for any malformed, tampered, or expired token.
 */
export async function verifyConsentToken(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): Promise<AuthRequest | null> {
  const parts = token.split(".");
  if (parts.length !== 2) {
    return null;
  }
  const [body, signaturePart] = parts;
  if (body === undefined || signaturePart === undefined) {
    return null;
  }
  const signature = decodeBase64Url(signaturePart);
  if (signature === null) {
    return null;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    TEXT_ENCODER.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const valid = await crypto.subtle.verify(
    "HMAC",
    key,
    signature,
    TEXT_ENCODER.encode(body),
  );
  if (!valid) {
    return null;
  }
  const payloadBytes = decodeBase64Url(body);
  if (payloadBytes === null) {
    return null;
  }
  let payload: unknown;
  try {
    payload = JSON.parse(TEXT_DECODER.decode(payloadBytes));
  } catch {
    return null;
  }
  if (!isConsentTokenPayload(payload)) {
    return null;
  }
  const nowSeconds = Math.floor(nowMs / 1000);
  if (payload.issuedAt > nowSeconds + CONSENT_TOKEN_CLOCK_SKEW_SECONDS) {
    return null;
  }
  if (nowSeconds - payload.issuedAt > CONSENT_TOKEN_TTL_SECONDS) {
    return null;
  }
  return payload.request;
}
