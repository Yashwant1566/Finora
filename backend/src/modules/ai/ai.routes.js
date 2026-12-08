import { Router } from "express";
import { aiHealthResponseSchema } from "@finora/contracts";
import { serviceName } from "../../config/env.js";
import { requireInternalService } from "../../middleware/internal-auth.js";
import { checkAiHealth } from "./ai-health.client.js";

export const internalAiRouter = Router();

internalAiRouter.use(requireInternalService);

internalAiRouter.get("/health", async (_req, res) => {
  const { health } = await checkAiHealth();

  res.json(
    aiHealthResponseSchema.parse({
      status: "ok",
      service: serviceName,
      ai: health,
      timestamp: new Date().toISOString(),
    }),
  );
});
