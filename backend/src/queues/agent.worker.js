import { Worker } from "bullmq";
import { z } from "zod";
import { logger } from "../config/logger.js";
import { createBullConnection } from "./connection.js";
import {
  AGENT_QUEUE_NAME,
  AGENT_TURN_COMPLETED_JOB,
} from "./agent.queue.js";

const turnCompletedDataSchema = z.object({
  turnId: z.uuid(),
  conversationId: z.uuid(),
  provider: z.string().min(1),
  toolExecutionCount: z.number().int().nonnegative(),
  completedAt: z.iso.datetime(),
});

let worker;
let workerConnection;

export function startAgentWorker() {
  if (worker) return worker;

  workerConnection = createBullConnection("agent-worker");
  worker = new Worker(
    AGENT_QUEUE_NAME,
    async (job) => {
      if (job.name !== AGENT_TURN_COMPLETED_JOB) {
        throw new Error(`Unsupported agent job: ${job.name}`);
      }

      const data = turnCompletedDataSchema.parse(job.data);
      logger.info(
        {
          jobId: job.id,
          conversationId: data.conversationId,
          provider: data.provider,
          toolExecutionCount: data.toolExecutionCount,
        },
        "Agent turn audit event recorded",
      );
    },
    {
      connection: workerConnection,
      concurrency: 2,
    },
  );

  worker.on("failed", (job, error) => {
    logger.error(
      {
        jobId: job?.id,
        name: job?.name,
        err: { name: error.name, message: error.message },
      },
      "Agent background job failed",
    );
  });

  worker.on("error", (error) => {
    logger.debug(
      { err: { name: error.name, message: error.message } },
      "Agent worker connection error",
    );
  });

  logger.info({ queue: AGENT_QUEUE_NAME }, "Agent background worker started");
  return worker;
}

export async function stopAgentWorker() {
  if (worker) {
    await worker.close().catch(() => {});
    worker = undefined;
  }
  if (workerConnection) {
    await workerConnection.quit().catch(() => workerConnection.disconnect());
    workerConnection = undefined;
  }
}
