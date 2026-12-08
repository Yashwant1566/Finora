import { randomUUID } from "node:crypto";
import request from "supertest";

export const TEST_PASSWORD = "Finora-Test-Password-1";

export async function registerTestUser(
  app,
  { email = `user-${randomUUID()}@example.com`, password = TEST_PASSWORD, displayName = "Test User" } = {},
) {
  const agent = request.agent(app);
  const response = await agent
    .post("/v1/auth/register")
    .send({ email, password, displayName });

  if (response.status !== 201) {
    throw new Error(
      `Test registration failed (${response.status}): ${JSON.stringify(response.body)}`,
    );
  }

  return {
    agent,
    response,
    email,
    password,
    user: response.body.user,
    accessToken: response.body.accessToken,
    csrfToken: response.body.csrfToken,
  };
}

export function bearer(accessToken) {
  return `Bearer ${accessToken}`;
}

export function cookieValue(response, name) {
  const cookies = response.headers["set-cookie"] ?? [];
  const match = cookies.find((cookie) => cookie.startsWith(`${name}=`));
  if (!match) return null;
  return match.split(";")[0].slice(name.length + 1);
}

export function cookieHeader(response, names) {
  return names
    .map((name) => `${name}=${cookieValue(response, name)}`)
    .join("; ");
}

export function refreshWithCookie(app, { refreshToken, csrfToken }) {
  return request(app)
    .post("/v1/auth/refresh")
    .set("Cookie", [
      `finora_refresh=${refreshToken}`,
      `finora_csrf=${csrfToken}`,
    ])
    .set("x-csrf-token", csrfToken)
    .send({});
}
