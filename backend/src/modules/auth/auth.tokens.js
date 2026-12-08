import jwt from "jsonwebtoken";
import { config } from "../../config/env.js";
import { ApiError } from "../../middleware/error.js";

export const ACCESS_TOKEN_ISSUER = "finora-backend";
export const ACCESS_TOKEN_AUDIENCE = "finora-api";
export const REFRESH_COOKIE = "finora_refresh";
export const CSRF_COOKIE = "finora_csrf";
export const CSRF_HEADER = "x-csrf-token";
export const REFRESH_COOKIE_PATH = "/v1/auth";

export function issueAccessToken({ userId, sessionId }) {
  const expiresInSeconds = config.accessTokenTtlMinutes * 60;
  const token = jwt.sign(
    { sub: userId, sid: sessionId, typ: "access" },
    config.accessTokenSecret,
    {
      algorithm: "HS256",
      expiresIn: expiresInSeconds,
      issuer: ACCESS_TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
    },
  );

  return {
    token,
    expiresAt: new Date(Date.now() + expiresInSeconds * 1000).toISOString(),
  };
}

export function verifyAccessToken(rawToken) {
  let payload;
  try {
    payload = jwt.verify(rawToken, config.accessTokenSecret, {
      algorithms: ["HS256"],
      issuer: ACCESS_TOKEN_ISSUER,
      audience: ACCESS_TOKEN_AUDIENCE,
    });
  } catch {
    throw new ApiError(
      401,
      "AUTH_REQUIRED",
      "A valid access token is required.",
    );
  }

  if (
    typeof payload !== "object" ||
    payload.typ !== "access" ||
    typeof payload.sub !== "string" ||
    typeof payload.sid !== "string"
  ) {
    throw new ApiError(
      401,
      "AUTH_REQUIRED",
      "A valid access token is required.",
    );
  }

  return { userId: payload.sub, sessionId: payload.sid };
}

function baseCookieOptions() {
  return {
    httpOnly: true,
    secure: config.cookieSecure,
    sameSite: config.cookieSameSite,
  };
}

export function setAuthCookies(res, { refreshToken, csrfToken, expiresAt }) {
  res.cookie(REFRESH_COOKIE, refreshToken, {
    ...baseCookieOptions(),
    path: REFRESH_COOKIE_PATH,
    expires: expiresAt,
  });

  // Double-submit CSRF token. Readable by the SPA, but useless without the
  // matching HttpOnly refresh cookie.
  res.cookie(CSRF_COOKIE, csrfToken, {
    ...baseCookieOptions(),
    httpOnly: false,
    path: "/",
    expires: expiresAt,
  });
}

export function clearAuthCookies(res) {
  res.clearCookie(REFRESH_COOKIE, {
    ...baseCookieOptions(),
    path: REFRESH_COOKIE_PATH,
  });
  res.clearCookie(CSRF_COOKIE, {
    ...baseCookieOptions(),
    httpOnly: false,
    path: "/",
  });
}
