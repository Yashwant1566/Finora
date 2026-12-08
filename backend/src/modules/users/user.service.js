import { randomUUID } from "node:crypto";
import { User, UserPreference } from "../../db/models/index.js";
import { ApiError } from "../../middleware/error.js";

function notFound() {
  return new ApiError(401, "AUTH_REQUIRED", "A valid account is required.");
}

async function ensurePreferences(userId) {
  const [preferences] = await UserPreference.findOrCreate({
    where: { userId },
    defaults: {
      id: randomUUID(),
      userId,
      currency: "INR",
      locale: "en-IN",
      preferences: {},
    },
  });
  return preferences;
}

export async function getProfile(userId) {
  const user = await User.findByPk(userId);
  if (!user) throw notFound();

  const preferences = await ensurePreferences(userId);
  return { user, preferences };
}

export async function updateProfile(userId, { displayName }) {
  const user = await User.findByPk(userId);
  if (!user) throw notFound();

  user.displayName = displayName;
  await user.save();
  return user;
}

export async function updatePreferences(userId, patch) {
  const preferences = await ensurePreferences(userId);

  if (patch.currency !== undefined) {
    preferences.currency = patch.currency;
  }
  if (patch.locale !== undefined) {
    preferences.locale = patch.locale;
  }
  if (patch.preferences !== undefined) {
    preferences.preferences = {
      ...(preferences.preferences ?? {}),
      ...patch.preferences,
    };
  }

  await preferences.save();
  return preferences;
}
