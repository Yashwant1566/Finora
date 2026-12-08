import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { useTestDatabase } from "./helpers/db.js";
import { bearer, registerTestUser } from "./helpers/auth.js";

const app = createApp();
useTestDatabase();

describe("user profile", () => {
  it("returns the authenticated profile with default preferences and no secrets", async () => {
    const user = await registerTestUser(app);

    const response = await request(app)
      .get("/v1/users/me")
      .set("Authorization", bearer(user.accessToken));

    expect(response.status).toBe(200);
    expect(response.body.user.email).toBe(user.email);
    expect(response.body.preferences).toMatchObject({
      currency: "INR",
      locale: "en-IN",
      preferences: {},
    });

    const serialized = JSON.stringify(response.body);
    expect(serialized).not.toContain("passwordHash");
    expect(serialized).not.toContain("password_hash");
    expect(serialized).not.toContain("argon2");
    expect(serialized).not.toContain("tokenHash");
  });

  it("updates only permitted profile fields", async () => {
    const user = await registerTestUser(app);

    const updated = await request(app)
      .patch("/v1/users/me")
      .set("Authorization", bearer(user.accessToken))
      .send({ displayName: "Alice Updated" });
    expect(updated.status).toBe(200);
    expect(updated.body.user.displayName).toBe("Alice Updated");

    const emailAttempt = await request(app)
      .patch("/v1/users/me")
      .set("Authorization", bearer(user.accessToken))
      .send({ email: "attacker@example.com" });
    expect(emailAttempt.status).toBe(422);

    const profile = await request(app)
      .get("/v1/users/me")
      .set("Authorization", bearer(user.accessToken));
    expect(profile.body.user.email).toBe(user.email);
    expect(profile.body.user.displayName).toBe("Alice Updated");
  });
});

describe("user preferences", () => {
  it("updates currency, locale and JSON preferences for the authenticated user", async () => {
    const user = await registerTestUser(app);

    const first = await request(app)
      .patch("/v1/users/me/preferences")
      .set("Authorization", bearer(user.accessToken))
      .send({
        currency: "usd",
        locale: "en-US",
        preferences: { theme: "dark", notifications: { weekly: true } },
      });

    expect(first.status).toBe(200);
    expect(first.body.preferences.currency).toBe("USD");
    expect(first.body.preferences.locale).toBe("en-US");
    expect(first.body.preferences.preferences.theme).toBe("dark");

    const second = await request(app)
      .patch("/v1/users/me/preferences")
      .set("Authorization", bearer(user.accessToken))
      .send({ locale: "en-GB" });

    expect(second.status).toBe(200);
    expect(second.body.preferences.currency).toBe("USD");
    expect(second.body.preferences.locale).toBe("en-GB");
    expect(second.body.preferences.preferences).toMatchObject({
      theme: "dark",
      notifications: { weekly: true },
    });
  });

  it("keeps each user's preferences isolated and ignores supplied ownership", async () => {
    const alice = await registerTestUser(app);
    const bob = await registerTestUser(app);

    await request(app)
      .patch("/v1/users/me/preferences")
      .set("Authorization", bearer(alice.accessToken))
      .send({
        currency: "EUR",
        preferences: { theme: "light" },
      });

    const bobUpdate = await request(app)
      .patch("/v1/users/me/preferences")
      .set("Authorization", bearer(bob.accessToken))
      .send({
        currency: "GBP",
        userId: alice.user.id,
        user_id: alice.user.id,
      });
    expect(bobUpdate.status).toBe(200);
    expect(bobUpdate.body.preferences.currency).toBe("GBP");

    const aliceProfile = await request(app)
      .get("/v1/users/me")
      .set("Authorization", bearer(alice.accessToken));
    expect(aliceProfile.body.preferences.currency).toBe("EUR");
    expect(aliceProfile.body.preferences.preferences.theme).toBe("light");

    const bobProfile = await request(app)
      .get("/v1/users/me")
      .set("Authorization", bearer(bob.accessToken));
    expect(bobProfile.body.preferences.currency).toBe("GBP");
    expect(bobProfile.body.preferences.preferences.theme).toBeUndefined();
  });

  it("validates preference payloads", async () => {
    const user = await registerTestUser(app);

    const empty = await request(app)
      .patch("/v1/users/me/preferences")
      .set("Authorization", bearer(user.accessToken))
      .send({});
    expect(empty.status).toBe(422);

    const badCurrency = await request(app)
      .patch("/v1/users/me/preferences")
      .set("Authorization", bearer(user.accessToken))
      .send({ currency: "US" });
    expect(badCurrency.status).toBe(422);

    const badLocale = await request(app)
      .patch("/v1/users/me/preferences")
      .set("Authorization", bearer(user.accessToken))
      .send({ locale: "!!" });
    expect(badLocale.status).toBe(422);

    const badPreferences = await request(app)
      .patch("/v1/users/me/preferences")
      .set("Authorization", bearer(user.accessToken))
      .send({ preferences: "not-an-object" });
    expect(badPreferences.status).toBe(422);
  });

  it("requires authentication for user routes", async () => {
    const response = await request(app).patch("/v1/users/me/preferences").send({
      currency: "USD",
    });
    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("AUTH_REQUIRED");
  });
});
