import { Queue } from "bullmq";
import { createBullConnection } from "./connection.js";

export const AGENT_QUEUE_NAME = "agent-jobs";
export const AGENT_TURN_COMPLETED_JOB = "agent.turn.completed";

let queue;
let queueConnection;

export function getAgentQueue() {
  if (!queue) {
    queueConnection = createBullConnection("agent-queue");
    queue = new Queue(AGENT_QUEUE_NAME, {
      connection: queueConnection,
      defaultJobOptions: {
        attempts: 3,
        backoff: { type: "exponential", delay: 1000 },
        removeOnComplete: { count: 100 },
        removeOnFail: { count: 500 },
      },
    });
  }
  return queue;
}

/**
 * Audit events contain identifiers and metadata only, never message content.
 * Enqueueing is intentionally non-fatal for the synchronous chat path.
 */
export async function enqueueAgentTurnCompleted(data) {
  await getAgentQueue().add(AGENT_TURN_COMPLETED_JOB, data, {
    jobId: `turn_${data.turnId}`,
  });
}

export async function closeAgentQueue() {
  if (queue) {
    await queue.close().catch(() => {});
    queue = undefined;
  }
  if (queueConnection) {
    await queueConnection.quit().catch(() => queueConnection.disconnect());
    queueConnection = undefined;
  }
}
