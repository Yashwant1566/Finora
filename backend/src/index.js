import { createServer } from "node:http";
import { createApp } from "./app.js";
import { config, serviceName } from "./config/env.js";
import { logger } from "./config/logger.js";
import { closeDatabase, verifyDatabaseConnection } from "./db/sequelize.js";
import { closeRedisClient } from "./redis/client.js";
import { closeAgentQueue } from "./queues/agent.queue.js";
import { purgeExpiredStatementFiles } from "./modules/statements/statement.service.js";
import { resumeInterruptedStatementImports } from "./modules/statements/statement.queue.js";
import { startAgentWorker, stopAgentWorker } from "./queues/agent.worker.js";

const app = createApp();
const server = createServer(app);
let shuttingDown = false;
let statementRetentionTimer = null;

async function maintainStatements() {
  try {
    const purged = await purgeExpiredStatementFiles();
    if (purged > 0) logger.info({ purged }, "Purged expired statement files");
    const resumed = await resumeInterruptedStatementImports();
    if (resumed > 0) {
      logger.info({ resumed }, "Resumed interrupted statement imports");
    }
  } catch (error) {
    logger.warn(
      { err: { name: error?.name, message: error?.message } },
      "Statement maintenance pass failed",
    );
  }
}

async function start() {
  try {
    await verifyDatabaseConnection();
    logger.info("Database connection established");
  } catch (error) {
    logger.error(
      { err: { name: error?.name, message: error?.message } },
      "Database connection failed at startup; readiness will report it as down",
    );
  }

  try {
    startAgentWorker();
  } catch (error) {
    logger.error(
      { err: { name: error?.name, message: error?.message } },
      "Agent worker failed to start",
    );
  }

  await new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(process.env.PORT, config.host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  logger.info(
    {
      host: config.host,
      port: config.port,
      environment: config.nodeEnv,
      aiServiceUrl: config.aiServiceUrl,
      version: config.version,
    },
    `${serviceName} listening`,
  );

  // Resume uploads interrupted by a crash and enforce the statement-file
  // retention policy. The timer is unref'd so it never keeps the process alive.
  void maintainStatements();
  statementRetentionTimer = setInterval(
    () => {
      void maintainStatements();
    },
    6 * 60 * 60 * 1000,
  );
  statementRetentionTimer.unref?.();
}

async function shutdown(signal, exitCode = 0) {
  if (shuttingDown) return;
  shuttingDown = true;
  logger.info({ signal }, "Shutting down");

  const forceExit = setTimeout(() => {
    logger.error("Graceful shutdown timed out");
    process.exit(1);
  }, 10000);
  forceExit.unref();

  if (statementRetentionTimer) {
    clearInterval(statementRetentionTimer);
    statementRetentionTimer = null;
  }

  await new Promise((resolve) => {
    server.close(resolve);
    server.closeIdleConnections?.();
  });

  await Promise.allSettled([
    stopAgentWorker(),
    closeAgentQueue(),
    closeRedisClient(),
    closeDatabase(),
  ]);

  clearTimeout(forceExit);
  logger.info("Shutdown complete");
  process.exit(exitCode);
}

process.on("SIGINT", () => {
  void shutdown("SIGINT");
});
process.on("SIGTERM", () => {
  void shutdown("SIGTERM");
});
process.on("unhandledRejection", (reason) => {
  logger.error(
    { err: { name: reason?.name, message: reason?.message ?? String(reason) } },
    "Unhandled promise rejection",
  );
});
process.on("uncaughtException", (error) => {
  logger.fatal(
    {
      err: { name: error?.name, message: error?.message, stack: error?.stack },
    },
    "Uncaught exception",
  );
  void shutdown("uncaughtException", 1);
});

start().catch((error) => {
  logger.fatal(
    {
      err: { name: error?.name, message: error?.message, stack: error?.stack },
    },
    "Failed to start backend",
  );
  void shutdown("startup-failure", 1);
});
