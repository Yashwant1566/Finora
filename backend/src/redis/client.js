import Redis from "ioredis";
import { config } from "../config/env.js";
import { logger } from "../config/logger.js";

let redisClient;
let errorListenerAttached = false;

/**
 * Shared Redis client for health checks and lightweight application needs.
 * BullMQ uses its own connection because it requires maxRetriesPerRequest=null.
 */
export function getRedisClient() {
  if (!redisClient) {
    redisClient = new Redis(config.redisUrl, {
      connectTimeout: 3000,
      maxRetriesPerRequest: 1,
      enableOfflineQueue: false,
      retryStrategy(times) {
        return Math.min(times * 250, 2000);
      },
    });

    if (!errorListenerAttached) {
      errorListenerAttached = true;
      redisClient.on("error", (error) => {
        logger.debug(
          { err: { name: error.name, message: error.message } },
          "Redis client error",
        );
      });
    }
  }
  return redisClient;
}

export async function pingRedis(timeoutMs = 2500) {
  const client = getRedisClient();
  await waitForReady(client, timeoutMs);
  return client.ping();
}

/**
 * The first readiness probe can run while ioredis is still connecting. With
 * offline queueing disabled, commands fail in that window, so explicitly wait
 * for the ready state before pinging.
 */
function waitForReady(client, timeoutMs) {
  if (client.status === "ready") return Promise.resolve();

  return new Promise((resolve, reject) => {
    const cleanup = () => {
      clearTimeout(timer);
      client.off("ready", onReady);
      client.off("error", onError);
      client.off("end", onEnd);
    };
    const onReady = () => {
      cleanup();
      resolve();
    };
    const onError = (error) => {
      cleanup();
      reject(error);
    };
    const onEnd = () => {
      cleanup();
      reject(new Error("Redis connection ended before becoming ready"));
    };
    const timer = setTimeout(() => {
      cleanup();
      reject(new Error("Redis client did not become ready in time"));
    }, timeoutMs);

    client.once("ready", onReady);
    client.once("error", onError);
    client.once("end", onEnd);
  });
}

export async function closeRedisClient() {
  if (!redisClient) return;
  const client = redisClient;
  redisClient = undefined;
  errorListenerAttached = false;
  await client.quit().catch(() => client.disconnect());
}
