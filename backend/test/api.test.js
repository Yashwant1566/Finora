import request from "supertest";
import { describe, expect, it } from "vitest";
import { healthResponseSchema, errorResponseSchema } from "@finora/contracts";
import { createApp } from "../src/app.js";

const app = createApp();

describe("health", () => {
  it("returns a contract-valid liveness response without auth", async () => {
    const response = await request(app).get("/health").expect(200);

    const parsed = healthResponseSchema.safeParse(response.body);
    expect(parsed.success).toBe(true);
    expect(response.body.service).toBe("finora-backend");
    expect(response.headers["x-request-id"]).toBeTruthy();
  });

  it("returns a structured 404 error", async () => {
    const response = await request(app).get("/does-not-exist").expect(404);

    expect(response.body.error.code).toBe("NOT_FOUND");
    expect(errorResponseSchema.safeParse(response.body).success).toBe(true);
  });
});

describe("public authentication boundary", () => {
  it("rejects conversation access without a session", async () => {
    const response = await request(app).get("/v1/conversations").expect(401);

    expect(response.body.error.code).toBe("AUTH_REQUIRED");
  });

  it("does not accept a user id from the request body", async () => {
    const response = await request(app)
      .post("/v1/conversations")
      .send({ user_id: "00000000-0000-4000-8000-000000000001" })
      .expect(401);

    expect(response.body.error.code).toBe("AUTH_REQUIRED");
  });
});

describe("internal tool boundary", () => {
  const token = process.env.INTERNAL_SERVICE_TOKEN;

  it("rejects requests without the internal service token", async () => {
    const response = await request(app)
      .get("/internal/v1/financial/accounts")
      .expect(401);

    expect(response.body.error.code).toBe("INTERNAL_AUTH_FAILED");
  });

  it("protects the internal AI health boundary", async () => {
    const response = await request(app)
      .get("/internal/v1/ai/health")
      .expect(401);

    expect(response.body.error.code).toBe("INTERNAL_AUTH_FAILED");
  });

  it("rejects a valid token without the financial scope", async () => {
    const response = await request(app)
      .get("/internal/v1/financial/accounts")
      .set("x-internal-service-token", token)
      .set("x-finora-user-id", "00000000-0000-4000-8000-000000000001")
      .expect(403);

    expect(response.body.error.code).toBe("INTERNAL_SCOPE_DENIED");
  });

  it("validates the internal user context before touching financial data", async () => {
    const response = await request(app)
      .get("/internal/v1/financial/accounts")
      .set("x-internal-service-token", token)
      .set("x-finora-scopes", "financial:read")
      .set("x-finora-user-id", "not-a-uuid")
      .expect(400);

    expect(response.body.error.code).toBe("INTERNAL_USER_REQUIRED");
  });
});
