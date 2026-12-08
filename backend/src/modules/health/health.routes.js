import { Router } from "express";
import { healthResponseSchema } from "@finora/contracts";
import { config, serviceName } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { sequelize } from "../../db/sequelize.js";
import { pingRedis } from "../../redis/client.js";
import { checkAiHealth } from "../ai/ai-health.client.js";

export const healthRouter = Router();

healthRouter.get("/", (_req, res) => {
  res.json(
    healthResponseSchema.parse({
      status: "ok",
      service: serviceName,
      version: config.version,
      timestamp: new Date().toISOString(),
    }),
  );
});

healthRouter.get("/ready", async (_req, res) => {
  const [database, redis, aiService] = await Promise.all([
    checkDatabase(),
    checkRedis(),
    checkAiService(),
  ]);

  const checks = { database, redis, aiService };
  const healthy = Object.values(checks).every(
    (check) => check.status === "up",
  );

  res.status(healthy ? 200 : 503).json({
    status: healthy ? "ok" : "degraded",
    service: serviceName,
    version: config.version,
    timestamp: new Date().toISOString(),
    checks,
  });
});

async function checkDatabase() {
  const startedAt = Date.now();
  try {
    await withTimeout(sequelize.query("SELECT 1"), 2500);
    return { status: "up", latencyMs: Date.now() - startedAt };
  } catch (error) {
    logger.debug(
      { err: { name: error?.name, code: error?.original?.code } },
      "Readiness database check failed",
    );
    return {
      status: "down",
      latencyMs: Date.now() - startedAt,
      detail: "Database check failed.",
    };
  }
}

async function checkRedis() {
  const startedAt = Date.now();
  try {
    await pingRedis();
    return { status: "up", latencyMs: Date.now() - startedAt };
  } catch (error) {
    logger.debug(
      { err: { name: error?.name, message: error?.message } },
      "Readiness Redis check failed",
    );
    return {
      status: "down",
      latencyMs: Date.now() - startedAt,
      detail: "Redis check failed.",
    };
  }
}

async function checkAiService() {
  const startedAt = Date.now();
  try {
    // Authenticated internal health check, not the public liveness probe.
    await checkAiHealth();
    return { status: "up", latencyMs: Date.now() - startedAt };
  } catch (error) {
    logger.debug(
      { err: { name: error?.name, message: error?.message } },
      "Readiness AI service check failed",
    );
    return {
      status: "down",
      latencyMs: Date.now() - startedAt,
      detail: "AI service check failed.",
    };
  }
}

function withTimeout(promise, ms) {
  let timer;
  const timeout = new Promise((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error("Timed out")), ms);
  });
  return Promise.race([promise, timeout]).finally(() => clearTimeout(timer));
}
