import { createHash, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Refresh tokens and CSRF tokens are opaque, high-entropy random strings.
 * Only the SHA-256 digest of a refresh token is persisted; the plaintext is
 * returned to the browser once inside an HttpOnly cookie.
 */
export function generateOpaqueToken(byteLength = 48) {
  return randomBytes(byteLength).toString("base64url");
}

export function hashToken(token) {
  return createHash("sha256").update(token, "utf8").digest("hex");
}

export function tokensMatch(provided, expected) {
  if (typeof provided !== "string" || typeof expected !== "string") {
    return false;
  }
  const providedBuffer = Buffer.from(provided, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (providedBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(providedBuffer, expectedBuffer);
}
