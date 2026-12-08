import { toUserDto } from "../../utils/serializers.js";
import { setAuthCookies } from "./auth.tokens.js";

/**
 * Sends the public authentication payload and sets the refresh + CSRF cookies.
 * Refresh tokens and password hashes never appear in the JSON body.
 */
export function sendSession(res, result, statusCode = 200) {
  setAuthCookies(res, {
    refreshToken: result.refreshToken,
    csrfToken: result.csrfToken,
    expiresAt: result.refreshTokenExpiresAt,
  });

  res.status(statusCode).json({
    user: toUserDto(result.user),
    accessToken: result.accessToken,
    accessTokenExpiresAt: result.accessTokenExpiresAt,
    csrfToken: result.csrfToken,
  });
}
