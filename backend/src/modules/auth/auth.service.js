import { randomUUID } from "node:crypto";
import { config } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { sequelize } from "../../db/sequelize.js";
import {
  RefreshSession,
  User,
  UserPreference,
} from "../../db/models/index.js";
import { ApiError } from "../../middleware/error.js";
import {
  hashPassword,
  verifyPassword,
  verifyPasswordAgainstDummy,
} from "../../security/password.js";
import {
  generateOpaqueToken,
  hashToken,
} from "../../security/tokens.js";
import { issueAccessToken } from "./auth.tokens.js";
import { deleteAllUserStatements } from "../statements/storage.js";

function invalidCredentials() {
  return new ApiError(
    401,
    "INVALID_CREDENTIALS",
    "Email or password is incorrect.",
  );
}

function invalidRefreshToken() {
  return new ApiError(
    401,
    "INVALID_REFRESH_TOKEN",
    "A valid refresh session is required. Please sign in again.",
  );
}

function defaultDisplayName(email) {
  const localPart = email.split("@")[0]?.trim();
  return (localPart || "Finora user").slice(0, 80);
}

function refreshExpiry() {
  return new Date(
    Date.now() + config.refreshTokenTtlDays * 24 * 60 * 60 * 1000,
  );
}

/**
 * Creates a refresh session and the matching short-lived access token. The
 * refresh token is returned as plaintext exactly once; only its SHA-256 hash
 * is stored.
 */
async function issueSession(user, transaction) {
  const refreshToken = generateOpaqueToken();
  const csrfToken = generateOpaqueToken(32);
  const expiresAt = refreshExpiry();

  const session = await RefreshSession.create(
    {
      id: randomUUID(),
      userId: user.id,
      tokenHash: hashToken(refreshToken),
      expiresAt,
      revokedAt: null,
    },
    { transaction },
  );

  const access = issueAccessToken({
    userId: user.id,
    sessionId: session.id,
  });

  return {
    sessionId: session.id,
    user,
    refreshToken,
    refreshTokenExpiresAt: expiresAt,
    csrfToken,
    accessToken: access.token,
    accessTokenExpiresAt: access.expiresAt,
  };
}

export async function registerUser({ email, password, displayName }) {
  const normalizedEmail = email.toLowerCase();

  const existing = await User.findOne({ where: { email: normalizedEmail } });
  if (existing) {
    throw new ApiError(
      409,
      "EMAIL_IN_USE",
      "An account with that email already exists.",
    );
  }

  const passwordHash = await hashPassword(password);

  let user;
  try {
    user = await sequelize.transaction(async (transaction) => {
      const created = await User.create(
        {
          id: randomUUID(),
          email: normalizedEmail,
          passwordHash,
          displayName: displayName ?? defaultDisplayName(normalizedEmail),
          status: "active",
        },
        { transaction },
      );

      await UserPreference.create(
        {
          id: randomUUID(),
          userId: created.id,
          currency: "INR",
          locale: "en-IN",
          preferences: {},
        },
        { transaction },
      );

      return created;
    });
  } catch (error) {
    if (error?.name === "SequelizeUniqueConstraintError") {
      throw new ApiError(
        409,
        "EMAIL_IN_USE",
        "An account with that email already exists.",
      );
    }
    throw error;
  }

  return issueSession(user);
}

export async function loginUser({ email, password }) {
  const user = await User.findOne({
    where: { email: email.toLowerCase() },
  });

  if (!user || !user.passwordHash) {
    // Equalize timing so unknown emails are not distinguishable from wrong
    // passwords by response time.
    await verifyPasswordAgainstDummy(password);
    throw invalidCredentials();
  }

  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) throw invalidCredentials();

  if (user.status !== "active") {
    throw new ApiError(
      403,
      "ACCOUNT_DISABLED",
      "This account is not permitted to sign in.",
    );
  }

  return issueSession(user);
}

/**
 * Rotates a refresh token. Revoked-token reuse is treated as theft: every
 * active session for the user is revoked before the error is returned. State
 * changes are committed by returning an outcome from the transaction instead
 * of throwing inside it.
 */
export async function rotateRefreshSession(refreshToken) {
  if (!refreshToken) throw invalidRefreshToken();

  const tokenHash = hashToken(refreshToken);

  const outcome = await sequelize.transaction(async (transaction) => {
    // Lock only the session row. Joining the nullable user relation into a
    // SELECT ... FOR UPDATE is rejected by PostgreSQL, so the user is loaded
    // separately inside the same transaction.
    const session = await RefreshSession.findOne({
      where: { tokenHash },
      transaction,
      lock: transaction.LOCK.UPDATE,
    });

    if (!session) return { kind: "invalid" };

    if (session.revokedAt) {
      await RefreshSession.update(
        { revokedAt: new Date() },
        {
          where: { userId: session.userId, revokedAt: null },
          transaction,
        },
      );
      return {
        kind: "reuse",
        userId: session.userId,
        sessionId: session.id,
      };
    }

    if (session.expiresAt.getTime() <= Date.now()) {
      session.revokedAt = new Date();
      await session.save({ transaction });
      return { kind: "expired" };
    }

    const user = await User.findByPk(session.userId, { transaction });
    if (!user || user.status !== "active") {
      return { kind: "inactive" };
    }

    const nextSession = await issueSession(user, transaction);

    session.revokedAt = new Date();
    session.replacedById = nextSession.sessionId;
    await session.save({ transaction });

    return { kind: "rotated", result: nextSession };
  });

  if (outcome.kind === "reuse") {
    logger.warn(
      {
        userId: outcome.userId,
        sessionId: outcome.sessionId,
      },
      "Revoked refresh token reuse detected; all active sessions revoked",
    );
    throw new ApiError(
      401,
      "REFRESH_TOKEN_REUSED",
      "Your session is no longer valid. Please sign in again.",
    );
  }

  if (outcome.kind === "expired") {
    throw new ApiError(
      401,
      "REFRESH_TOKEN_EXPIRED",
      "Your session has expired. Please sign in again.",
    );
  }

  if (outcome.kind === "inactive") {
    throw new ApiError(
      401,
      "ACCOUNT_DISABLED",
      "This account is not permitted to sign in.",
    );
  }

  if (outcome.kind !== "rotated") throw invalidRefreshToken();

  return outcome.result;
}

export async function revokeRefreshSession(refreshToken) {
  if (!refreshToken) return false;

  const [count] = await RefreshSession.update(
    { revokedAt: new Date() },
    {
      where: {
        tokenHash: hashToken(refreshToken),
        revokedAt: null,
      },
    },
  );

  return count > 0;
}

export async function changePassword({
  userId,
  currentPassword,
  newPassword,
}) {
  const user = await User.findByPk(userId);
  if (!user || !user.passwordHash) throw invalidCredentials();

  const valid = await verifyPassword(user.passwordHash, currentPassword);
  if (!valid) throw invalidCredentials();

  const samePassword = await verifyPassword(user.passwordHash, newPassword);
  if (samePassword) {
    throw new ApiError(
      400,
      "PASSWORD_UNCHANGED",
      "The new password must be different from the current password.",
    );
  }

  const nextHash = await hashPassword(newPassword);

  return sequelize.transaction(async (transaction) => {
    user.passwordHash = nextHash;
    await user.save({ transaction });

    await RefreshSession.update(
      { revokedAt: new Date() },
      {
        where: { userId: user.id, revokedAt: null },
        transaction,
      },
    );

    return issueSession(user, transaction);
  });
}

export async function deleteAccount({ userId, password }) {
  const user = await User.findByPk(userId);
  if (!user || !user.passwordHash) throw invalidCredentials();

  const valid = await verifyPassword(user.passwordHash, password);
  if (!valid) throw invalidCredentials();

  await sequelize.transaction(async (transaction) => {
    await RefreshSession.update(
      { revokedAt: new Date() },
      {
        where: { userId: user.id, revokedAt: null },
        transaction,
      },
    );

    // Cascades remove conversations, messages, preferences and any remaining
    // refresh sessions.
    await user.destroy({ transaction });
  });

  // Statement files live outside Postgres, so they are removed explicitly. A
  // failure here must not resurrect the deleted account; it is logged for the
  // retention job to retry.
  try {
    await deleteAllUserStatements(user.id);
  } catch (error) {
    logger.warn(
      { userId: user.id, err: { name: error?.name } },
      "Deleted account statement files could not be removed",
    );
  }
}
