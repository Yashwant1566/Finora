import { timingSafeEqual } from "node:crypto";
import { z } from "zod";
import { config } from "../config/env.js";
import { User } from "../db/models/index.js";
import { ApiError } from "./error.js";
import { internalHeaders } from "../internal/headers.js";

function tokensMatch(provided, expected) {
  if (typeof provided !== "string") return false;
  const providedBuffer = Buffer.from(provided);
  const expectedBuffer = Buffer.from(expected);
  if (providedBuffer.length !== expectedBuffer.length) return false;
  return timingSafeEqual(providedBuffer, expectedBuffer);
}

export function requireInternalService(req, _res, next) {
  const token = req.get(internalHeaders.serviceToken);
  if (!tokensMatch(token, config.internalServiceToken)) {
    next(
      new ApiError(
        401,
        "INTERNAL_AUTH_FAILED",
        "Internal service authentication failed.",
      ),
    );
    return;
  }
  next();
}

export function readInternalScopes(req) {
  return (req.get(internalHeaders.scopes) ?? "")
    .split(",")
    .map((scope) => scope.trim())
    .filter(Boolean);
}

export function requireInternalScope(requiredScope) {
  return (req, _res, next) => {
    const scopes = readInternalScopes(req);

    if (!scopes.includes(requiredScope)) {
      next(
        new ApiError(
          403,
          "INTERNAL_SCOPE_DENIED",
          "The internal caller is not permitted to perform this operation.",
        ),
      );
      return;
    }
    next();
  };
}

/**
 * The user id on the internal boundary is supplied only by the authenticated
 * backend process, never by a browser or request body. The user is loaded from
 * the database so internal tool calls cannot reference arbitrary ids.
 */
export async function resolveInternalUser(req, _res, next) {
  try {
    const rawUserId = req.get(internalHeaders.userId);
    const parsed = z.uuid().safeParse(rawUserId);
    if (!parsed.success) {
      throw new ApiError(
        400,
        "INTERNAL_USER_REQUIRED",
        "A valid internal user context is required.",
      );
    }

    const user = await User.findByPk(parsed.data);
    if (!user) {
      throw new ApiError(
        404,
        "INTERNAL_USER_NOT_FOUND",
        "The internal user context does not exist.",
      );
    }

    req.internal = { userId: user.id };
    next();
  } catch (error) {
    next(error);
  }
}
