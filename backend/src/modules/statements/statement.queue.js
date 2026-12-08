import { config } from "../../config/env.js";
import { logger } from "../../config/logger.js";
import { StatementImport } from "../../db/models/index.js";
import { processStatementImport } from "./statement.processor.js";

const inFlight = new Set();

async function run({ importId, userId }) {
  const key = `${userId}:${importId}`;
  if (inFlight.has(key)) return;
  inFlight.add(key);
  try {
    await processStatementImport({ importId, userId });
  } catch (error) {
    logger.error(
      {
        importId,
        userId,
        err: { name: error?.name, code: error?.code },
      },
      "Background statement job failed",
    );
  } finally {
    inFlight.delete(key);
  }
}

/**
 * The importer runs in the backend process. It is deliberately not part of the
 * agent orchestration and never enqueues passwords. A password-protected PDF is
 * processed synchronously while the password exists only in memory.
 */
export function scheduleStatementProcessing({ importId, userId }) {
  if (config.statement.processingMode === "inline") {
    return run({ importId, userId });
  }
  setImmediate(() => {
    void run({ importId, userId });
  });
  return Promise.resolve();
}

export async function processStatementNow({ importId, userId, password }) {
  const key = `${userId}:${importId}`;
  if (inFlight.has(key)) {
    return processStatementImport({ importId, userId, password });
  }
  inFlight.add(key);
  try {
    return await processStatementImport({ importId, userId, password });
  } finally {
    inFlight.delete(key);
  }
}

export async function resumeInterruptedStatementImports() {
  const interrupted = await StatementImport.findAll({
    where: { status: ["uploaded", "processing"] },
    attributes: ["id", "userId"],
    limit: 100,
  });
  for (const statementImport of interrupted) {
    logger.info(
      { importId: statementImport.id, userId: statementImport.userId },
      "Resuming interrupted statement import",
    );
    scheduleStatementProcessing({
      importId: statementImport.id,
      userId: statementImport.userId,
    });
  }
  return interrupted.length;
}

export async function waitForStatementJobs() {
  const pending = [...inFlight];
  if (pending.length === 0) return;
  await new Promise((resolve) => setImmediate(resolve));
}
