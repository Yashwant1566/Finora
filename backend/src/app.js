import express from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import { config, serviceName } from "./config/env.js";
import { logger } from "./config/logger.js";
import { requestLogger } from "./middleware/request-logger.js";
import { errorHandler, notFoundHandler } from "./middleware/error.js";
import { healthRouter } from "./modules/health/health.routes.js";
import { authRouter } from "./modules/auth/auth.routes.js";
import { userRouter } from "./modules/users/user.routes.js";
import { conversationRouter } from "./modules/conversations/conversation.routes.js";
import { internalFinancialRouter } from "./modules/financial/financial.routes.js";
import { financialRouter } from "./modules/financial/financial.public.routes.js";
import { internalToolRouter } from "./modules/tools/tool.routes.js";
import { toolApprovalRouter } from "./modules/tools/tool-approval.routes.js";
import { internalAiRouter } from "./modules/ai/ai.routes.js";
import { statementRouter } from "./modules/statements/statement.routes.js";

export function createApp() {
  const app = express();

  app.disable("x-powered-by");
  if (config.trustProxy !== false) {
    app.set("trust proxy", config.trustProxy);
  }
  app.locals.logger = logger;

  app.use(requestLogger());
  app.use(helmet());
  app.use(
    cors({
      origin: config.corsOrigins,
      credentials: true,
    }),
  );
  app.use(express.json({ limit: "32kb" }));
  app.use(cookieParser());

  app.get("/", (_req, res) => {
    res.json({
      name: serviceName,
      version: config.version,
      status: "ok",
    });
  });

  app.use("/health", healthRouter);
  app.use("/v1/auth", authRouter);
  app.use("/v1/users", userRouter);
  app.use("/v1/conversations", conversationRouter);
  app.use("/v1/statements", statementRouter);
  app.use("/v1/financial", financialRouter);
  app.use("/v1/tool-approvals", toolApprovalRouter);
  app.use("/internal/v1/financial", internalFinancialRouter);
  app.use("/internal/v1/tools", internalToolRouter);
  app.use("/internal/v1/ai", internalAiRouter);

  app.use(notFoundHandler);
  app.use(errorHandler);

  return app;
}
