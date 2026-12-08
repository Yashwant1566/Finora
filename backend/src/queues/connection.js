import Redis from "ioredis";
import { config } from "../config/env.js";
import { logger } from "../config/logger.js";

/**
 * BullMQ requires maxRetriesPerRequest=null. Each queue/worker gets its own
 * connection so BullMQ can manage blocking commands independently.
 */
export function createBullConnection(label) {
  const connection = new Redis(config.redisUrl, {
    maxRetriesPerRequest: null,
    enableReadyCheck: true,
    retryStrategy(times) {
      return Math.min(times * 500, 5000);
    },
  });

  connection.on("error", (error) => {
    logger.debug(
      { err: { name: error.name, message: error.message }, label },
      "BullMQ Redis connection error",
    );
  });

  return connection;
}
