import { Router } from "express";
import {
  changePasswordRequestSchema,
  deleteAccountRequestSchema,
  updatePreferencesRequestSchema,
  updateProfileRequestSchema,
} from "@finora/contracts";
import { validateBody } from "../../middleware/error.js";
import { toPreferencesDto, toUserDto } from "../../utils/serializers.js";
import { sendSession } from "../auth/auth.presenter.js";
import {
  requireActiveUser,
  requireAuth,
} from "../auth/auth.middleware.js";
import { changePassword, deleteAccount } from "../auth/auth.service.js";
import { clearAuthCookies } from "../auth/auth.tokens.js";
import {
  getProfile,
  updatePreferences,
  updateProfile,
} from "./user.service.js";

export const userRouter = Router();

userRouter.use(requireAuth);
userRouter.use(requireActiveUser);
userRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

userRouter.get("/me", async (req, res) => {
  const { user, preferences } = await getProfile(req.auth.userId);
  res.json({
    user: toUserDto(user),
    preferences: toPreferencesDto(preferences),
  });
});

userRouter.patch(
  "/me",
  validateBody(updateProfileRequestSchema),
  async (req, res) => {
    const user = await updateProfile(req.auth.userId, req.body);
    res.json({ user: toUserDto(user) });
  },
);

userRouter.patch(
  "/me/preferences",
  validateBody(updatePreferencesRequestSchema),
  async (req, res) => {
    const preferences = await updatePreferences(req.auth.userId, req.body);
    res.json({ preferences: toPreferencesDto(preferences) });
  },
);

userRouter.put(
  "/me/password",
  validateBody(changePasswordRequestSchema),
  async (req, res) => {
    const result = await changePassword({
      userId: req.auth.userId,
      currentPassword: req.body.currentPassword,
      newPassword: req.body.newPassword,
    });
    sendSession(res, result);
  },
);

userRouter.delete(
  "/me",
  validateBody(deleteAccountRequestSchema),
  async (req, res) => {
    await deleteAccount({
      userId: req.auth.userId,
      password: req.body.password,
    });
    clearAuthCookies(res);
    res.status(204).end();
  },
);
