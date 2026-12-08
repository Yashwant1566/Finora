import { Router } from "express";
import {
  loginRequestSchema,
  registerRequestSchema,
} from "@finora/contracts";
import { validateBody } from "../../middleware/error.js";
import {
  authRateLimiter,
  refreshRateLimiter,
} from "../../middleware/rate-limit.js";
import { sendSession } from "./auth.presenter.js";
import {
  loginUser,
  registerUser,
  revokeRefreshSession,
  rotateRefreshSession,
} from "./auth.service.js";
import { clearAuthCookies, REFRESH_COOKIE } from "./auth.tokens.js";
import {
  requireCsrf,
  requireRefreshCookie,
  requireTrustedOrigin,
} from "./auth.middleware.js";

export const authRouter = Router();

authRouter.use(requireTrustedOrigin);
authRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

authRouter.post(
  "/register",
  authRateLimiter,
  validateBody(registerRequestSchema),
  async (req, res) => {
    const result = await registerUser(req.body);
    sendSession(res, result, 201);
  },
);

authRouter.post(
  "/login",
  authRateLimiter,
  validateBody(loginRequestSchema),
  async (req, res) => {
    const result = await loginUser(req.body);
    sendSession(res, result);
  },
);

authRouter.post(
  "/refresh",
  refreshRateLimiter,
  requireRefreshCookie,
  requireCsrf,
  async (req, res, next) => {
    try {
      const result = await rotateRefreshSession(
        req.cookies?.[REFRESH_COOKIE],
      );
      sendSession(res, result);
    } catch (error) {
      clearAuthCookies(res);
      next(error);
    }
  },
);

authRouter.post(
  "/logout",
  requireCsrf,
  async (req, res) => {
    await revokeRefreshSession(req.cookies?.[REFRESH_COOKIE]);
    clearAuthCookies(res);
    res.status(204).end();
  },
);
