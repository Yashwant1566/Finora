import { config } from "../../config/env.js";
import { RefreshSession, User } from "../../db/models/index.js";
import { ApiError } from "../../middleware/error.js";
import { tokensMatch } from "../../security/tokens.js";
import {
  CSRF_COOKIE,
  CSRF_HEADER,
  REFRESH_COOKIE,
  verifyAccessToken,
} from "./auth.tokens.js";

function authRequired() {
  return new ApiError(
    401,
    "AUTH_REQUIRED",
    "A valid access token is required.",
  );
}

/**
 * Authentication middleware. The access token only identifies a refresh
 * session; the session and user are reloaded on every request so logout,
 * password changes, revocation and account deletion take effect immediately.
 */
export async function requireAuth(req, _res, next) {
  try {
    const header = req.get("authorization") ?? "";
    const match = /^Bearer\s+(.+)$/i.exec(header);
    if (!match) throw authRequired();

    const { userId, sessionId } = verifyAccessToken(match[1]);
    const session = await RefreshSession.findOne({
      where: { id: sessionId, userId, revokedAt: null },
      include: [{ model: User, as: "user" }],
    });

    if (
      !session ||
      !session.user ||
      session.expiresAt.getTime() <= Date.now() ||
      session.user.status !== "active"
    ) {
      throw authRequired();
    }

    req.auth = {
      user: session.user,
      userId: session.user.id,
      sessionId: session.id,
    };
    next();
  } catch (error) {
    next(error);
  }
}

/**
 * Authorization gate for routes that require a fully active account. This is
 * deliberately separate from authentication so disabled accounts can still be
 * recognized and rejected with a specific error.
 */
export function requireActiveUser(req, _res, next) {
  if (req.auth?.user?.status !== "active") {
    next(
      new ApiError(
        403,
        "ACCOUNT_DISABLED",
        "This account is not permitted to perform that action.",
      ),
    );
    return;
  }
  next();
}

/**
 * Distinguishes "no session at all" from a cross-site request. Without a
 * refresh cookie there is nothing for CSRF to protect, and the first page load
 * of a signed-out visitor should return 401 so the SPA can show the sign-in
 * screen instead of a boot error.
 */
export function requireRefreshCookie(req, _res, next) {
  if (!req.cookies?.[REFRESH_COOKIE]) {
    next(
      new ApiError(
        401,
        "INVALID_REFRESH_TOKEN",
        "A valid refresh session is required. Please sign in again.",
      ),
    );
    return;
  }
  next();
}

/**
 * Double-submit CSRF check for the cookie-authenticated refresh/logout routes.
 */
export function requireCsrf(req, _res, next) {
  const cookieToken = req.cookies?.[CSRF_COOKIE];
  const headerToken = req.get(CSRF_HEADER);

  if (!tokensMatch(headerToken, cookieToken)) {
    next(
      new ApiError(
        403,
        "CSRF_VALIDATION_FAILED",
        "The request could not be verified. Refresh the page and try again.",
      ),
    );
    return;
  }
  next();
}

/**
 * Rejects browser requests whose Origin is not one of the configured frontend
 * origins. Requests without an Origin header are non-browser clients (tests,
 * server-to-server) and remain allowed; they still need CSRF for cookie routes.
 */
export function requireTrustedOrigin(req, _res, next) {
  const origin = req.get("origin");
  if (origin && !config.corsOrigins.includes(origin)) {
    next(
      new ApiError(
        403,
        "ORIGIN_NOT_ALLOWED",
        "The request origin is not permitted.",
      ),
    );
    return;
  }
  next();
}
