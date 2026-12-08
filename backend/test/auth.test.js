import request from "supertest";
import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import {
  Conversation,
  Message,
  RefreshSession,
  User,
  UserPreference,
} from "../src/db/models/index.js";
import { useTestDatabase } from "./helpers/db.js";
import {
  bearer,
  cookieHeader,
  cookieValue,
  registerTestUser,
  refreshWithCookie,
  TEST_PASSWORD,
} from "./helpers/auth.js";

const app = createApp();
useTestDatabase();

describe("registration", () => {
  it("registers an account, hashes the password and sets secure cookies", async () => {
    const response = await request(app).post("/v1/auth/register").send({
      email: "Alice@Example.com",
      password: TEST_PASSWORD,
      displayName: "Alice",
    });

    expect(response.status).toBe(201);
    expect(response.body.user.email).toBe("alice@example.com");
    expect(response.body.user.status).toBe("active");
    expect(response.body.user).not.toHaveProperty("passwordHash");
    expect(response.body.accessToken).toBeTruthy();
    expect(response.body.csrfToken).toBeTruthy();

    const cookies = response.headers["set-cookie"].join("\n");
    expect(cookies).toContain("finora_refresh=");
    expect(cookies).toContain("HttpOnly");
    expect(cookies).toContain("SameSite=Strict");
    expect(cookies).toContain("Path=/v1/auth");
    expect(cookies).toContain("finora_csrf=");

    const stored = await User.findOne({ where: { email: "alice@example.com" } });
    expect(stored.passwordHash).toMatch(/^\$argon2id\$/);
    expect(stored.passwordHash).not.toContain(TEST_PASSWORD);
  });

  it("rejects duplicate email addresses case-insensitively", async () => {
    await registerTestUser(app, { email: "duplicate@example.com" });

    const response = await request(app).post("/v1/auth/register").send({
      email: "DUPLICATE@example.com",
      password: TEST_PASSWORD,
    });

    expect(response.status).toBe(409);
    expect(response.body.error.code).toBe("EMAIL_IN_USE");
    expect(
      await User.count({ where: { email: "duplicate@example.com" } }),
    ).toBe(1);
  });

  it("validates registration payloads and ignores client-supplied status", async () => {
    const invalidEmail = await request(app)
      .post("/v1/auth/register")
      .send({ email: "not-an-email", password: TEST_PASSWORD });
    expect(invalidEmail.status).toBe(422);
    expect(invalidEmail.body.error.code).toBe("VALIDATION_ERROR");

    const shortPassword = await request(app)
      .post("/v1/auth/register")
      .send({ email: "short@example.com", password: "too-short" });
    expect(shortPassword.status).toBe(422);

    const ignoredStatus = await request(app).post("/v1/auth/register").send({
      email: "active@example.com",
      password: TEST_PASSWORD,
      status: "disabled",
    });
    expect(ignoredStatus.status).toBe(201);
    expect(ignoredStatus.body.user.status).toBe("active");
  });
});

describe("login", () => {
  it("logs in with valid credentials and rejects invalid credentials generically", async () => {
    const user = await registerTestUser(app);

    const valid = await request(app)
      .post("/v1/auth/login")
      .send({ email: user.email, password: user.password });
    expect(valid.status).toBe(200);
    expect(valid.body.user.id).toBe(user.user.id);
    expect(valid.body.accessToken).toBeTruthy();

    const wrongPassword = await request(app)
      .post("/v1/auth/login")
      .send({ email: user.email, password: "Definitely-Wrong-Password" });
    expect(wrongPassword.status).toBe(401);

    const unknownEmail = await request(app)
      .post("/v1/auth/login")
      .send({ email: "missing@example.com", password: "Definitely-Wrong-Password" });
    expect(unknownEmail.status).toBe(401);

    expect(wrongPassword.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(unknownEmail.body.error.code).toBe("INVALID_CREDENTIALS");
    expect(wrongPassword.body.error.message).toBe(
      unknownEmail.body.error.message,
    );
  });

  it("rejects untrusted browser origins", async () => {
    const response = await request(app)
      .post("/v1/auth/login")
      .set("Origin", "https://evil.example")
      .send({ email: "a@example.com", password: TEST_PASSWORD });

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("ORIGIN_NOT_ALLOWED");
  });
});

describe("access tokens", () => {
  it("protects user and conversation routes and accepts a valid bearer token", async () => {
    const user = await registerTestUser(app);

    const anonymous = await request(app).get("/v1/users/me");
    expect(anonymous.status).toBe(401);
    expect(anonymous.body.error.code).toBe("AUTH_REQUIRED");

    const malformed = await request(app)
      .get("/v1/users/me")
      .set("Authorization", "Bearer not-a-jwt");
    expect(malformed.status).toBe(401);

    const profile = await request(app)
      .get("/v1/users/me")
      .set("Authorization", bearer(user.accessToken));
    expect(profile.status).toBe(200);
    expect(profile.body.user.email).toBe(user.email);

    const conversations = await request(app)
      .get("/v1/conversations")
      .set("Authorization", bearer(user.accessToken));
    expect(conversations.status).toBe(200);
  });

  it("rejects a user id supplied in a body instead of a bearer token", async () => {
    const user = await registerTestUser(app);

    const response = await request(app)
      .post("/v1/conversations")
      .send({ userId: user.user.id });

    expect(response.status).toBe(401);
  });
});

describe("refresh rotation", () => {
  it("rotates refresh tokens and detects reuse of a revoked token", async () => {
    const user = await registerTestUser(app);
    const oldRefresh = cookieValue(user.response, "finora_refresh");
    const oldCsrf = cookieValue(user.response, "finora_csrf");

    const rotated = await refreshWithCookie(app, {
      refreshToken: oldRefresh,
      csrfToken: oldCsrf,
    });

    expect(rotated.status).toBe(200);
    expect(rotated.body.accessToken).not.toBe(user.accessToken);
    expect(rotated.body.csrfToken).not.toBe(oldCsrf);
    expect(cookieValue(rotated, "finora_refresh")).not.toBe(oldRefresh);

    // The rotated session's access token works.
    const current = await request(app)
      .get("/v1/users/me")
      .set("Authorization", bearer(rotated.body.accessToken));
    expect(current.status).toBe(200);

    // Reusing the old, rotated token is treated as theft and revokes the new
    // session as well.
    const reused = await refreshWithCookie(app, {
      refreshToken: oldRefresh,
      csrfToken: oldCsrf,
    });
    expect(reused.status).toBe(401);
    expect(reused.body.error.code).toBe("REFRESH_TOKEN_REUSED");

    const afterReuse = await request(app)
      .get("/v1/users/me")
      .set("Authorization", bearer(rotated.body.accessToken));
    expect(afterReuse.status).toBe(401);

    const activeSessions = await RefreshSession.count({
      where: { revokedAt: null },
    });
    expect(activeSessions).toBe(0);
  });

  it("requires the CSRF double-submit token", async () => {
    const user = await registerTestUser(app);
    const refreshToken = cookieValue(user.response, "finora_refresh");

    const response = await request(app)
      .post("/v1/auth/refresh")
      .set("Cookie", `finora_refresh=${refreshToken}`)
      .send({});

    expect(response.status).toBe(403);
    expect(response.body.error.code).toBe("CSRF_VALIDATION_FAILED");
  });

  it("refuses refresh without a refresh cookie", async () => {
    const response = await request(app)
      .post("/v1/auth/refresh")
      .set("Cookie", "finora_csrf=some-csrf-token")
      .set("x-csrf-token", "some-csrf-token")
      .send({});

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("INVALID_REFRESH_TOKEN");
  });

  it("returns 401 for a signed-out first load with no cookies at all", async () => {
    const response = await request(app).post("/v1/auth/refresh").send({});

    expect(response.status).toBe(401);
    expect(response.body.error.code).toBe("INVALID_REFRESH_TOKEN");
  });
});

describe("logout", () => {
  it("revokes the refresh session and clears cookies", async () => {
    const user = await registerTestUser(app);
    const refreshToken = cookieValue(user.response, "finora_refresh");
    const csrfToken = cookieValue(user.response, "finora_csrf");

    const logout = await request(app)
      .post("/v1/auth/logout")
      .set(
        "Cookie",
        cookieHeader(user.response, ["finora_refresh", "finora_csrf"]),
      )
      .set("x-csrf-token", csrfToken)
      .send({});

    expect(logout.status).toBe(204);
    expect(logout.headers["set-cookie"].join("\n")).toContain("finora_refresh=;");

    const refresh = await refreshWithCookie(app, {
      refreshToken,
      csrfToken,
    });
    expect(refresh.status).toBe(401);

    const access = await request(app)
      .get("/v1/users/me")
      .set("Authorization", bearer(user.accessToken));
    expect(access.status).toBe(401);
  });
});

describe("password change", () => {
  it("verifies the current password, revokes old sessions and issues new credentials", async () => {
    const user = await registerTestUser(app);
    const newPassword = "Finora-Brand-New-Password-2";

    const wrongCurrent = await request(app)
      .put("/v1/users/me/password")
      .set("Authorization", bearer(user.accessToken))
      .send({
        currentPassword: "not-the-current-password",
        newPassword,
      });
    expect(wrongCurrent.status).toBe(401);

    const changed = await request(app)
      .put("/v1/users/me/password")
      .set("Authorization", bearer(user.accessToken))
      .send({ currentPassword: user.password, newPassword });

    expect(changed.status).toBe(200);
    expect(changed.body.accessToken).toBeTruthy();
    expect(changed.body.accessToken).not.toBe(user.accessToken);

    const oldAccess = await request(app)
      .get("/v1/users/me")
      .set("Authorization", bearer(user.accessToken));
    expect(oldAccess.status).toBe(401);

    const oldLogin = await request(app)
      .post("/v1/auth/login")
      .send({ email: user.email, password: user.password });
    expect(oldLogin.status).toBe(401);

    const newLogin = await request(app)
      .post("/v1/auth/login")
      .send({ email: user.email, password: newPassword });
    expect(newLogin.status).toBe(200);

    const newAccess = await request(app)
      .get("/v1/users/me")
      .set("Authorization", bearer(changed.body.accessToken));
    expect(newAccess.status).toBe(200);
  });

  it("rejects an unchanged password", async () => {
    const user = await registerTestUser(app);

    const response = await request(app)
      .put("/v1/users/me/password")
      .set("Authorization", bearer(user.accessToken))
      .send({
        currentPassword: user.password,
        newPassword: user.password,
      });

    expect(response.status).toBe(400);
    expect(response.body.error.code).toBe("PASSWORD_UNCHANGED");
  });
});

describe("account deletion", () => {
  it("requires the password, deletes owned data and invalidates credentials", async () => {
    const user = await registerTestUser(app);

    const conversation = await request(app)
      .post("/v1/conversations")
      .set("Authorization", bearer(user.accessToken))
      .send({ title: "Delete me" });
    await request(app)
      .post(`/v1/conversations/${conversation.body.conversation.id}/messages`)
      .set("Authorization", bearer(user.accessToken))
      .send({ content: "personal message" });

    const wrongPassword = await request(app)
      .delete("/v1/users/me")
      .set("Authorization", bearer(user.accessToken))
      .send({ password: "wrong-password" });
    expect(wrongPassword.status).toBe(401);
    expect(await User.findByPk(user.user.id)).not.toBeNull();

    const deleted = await request(app)
      .delete("/v1/users/me")
      .set("Authorization", bearer(user.accessToken))
      .send({ password: user.password });

    expect(deleted.status).toBe(204);
    expect(await User.findByPk(user.user.id)).toBeNull();
    expect(await Conversation.count()).toBe(0);
    expect(await Message.count()).toBe(0);
    expect(await RefreshSession.count()).toBe(0);
    expect(await UserPreference.count()).toBe(0);

    const login = await request(app)
      .post("/v1/auth/login")
      .send({ email: user.email, password: user.password });
    expect(login.status).toBe(401);
  });
});
