import { Router } from "express";
import {
  statementFileParamsSchema,
  statementListQuerySchema,
  statementPasswordRequestSchema,
  statementTransactionParamsSchema,
  statementTransactionUpdateSchema,
} from "@finora/contracts";
import { requireActiveUser, requireAuth } from "../auth/auth.middleware.js";
import { parse, validateBody } from "../../middleware/error.js";
import { statementUploadRateLimiter } from "../../middleware/rate-limit.js";
import { listUserCategories } from "./category.service.js";
import {
  confirmStatementImport,
  createStatementImport,
  deleteStatementImport,
  getStatementDetail,
  listStatements,
  readStatementFile,
  submitStatementPassword,
  updateStatementTransaction,
} from "./statement.service.js";
import { uploadStatementFile } from "./statement.upload.js";

export const statementRouter = Router();

statementRouter.use(requireAuth);
statementRouter.use(requireActiveUser);
statementRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  next();
});

statementRouter.get("/categories", async (req, res) => {
  const categories = await listUserCategories(req.auth.userId);
  res.json({ categories });
});

statementRouter.get("/", async (req, res) => {
  const query = parse(statementListQuerySchema, req.query);
  const statements = await listStatements(req.auth.userId, query);
  res.json({ statements });
});

statementRouter.post(
  "/",
  statementUploadRateLimiter,
  uploadStatementFile,
  async (req, res) => {
    const password =
      typeof req.body?.password === "string" ? req.body.password : undefined;
    const statement = await createStatementImport({
      userId: req.auth.userId,
      file: req.file,
      password,
    });
    res.status(201).json({ statement });
  },
);

statementRouter.get("/:statementId", async (req, res) => {
  const { statementId } = parse(statementFileParamsSchema, req.params);
  const statement = await getStatementDetail(req.auth.userId, statementId);
  res.json({ statement });
});

statementRouter.get("/:statementId/file", async (req, res) => {
  const { statementId } = parse(statementFileParamsSchema, req.params);
  const { buffer, fileName } = await readStatementFile({
    userId: req.auth.userId,
    statementId,
  });
  res.setHeader("Content-Type", "application/pdf");
  res.setHeader("Content-Disposition", `attachment; filename="${fileName.replace(/"/g, "")}"`);
  res.setHeader("Content-Length", buffer.length);
  res.setHeader("Cache-Control", "no-store");
  res.send(buffer);
});

statementRouter.post(
  "/:statementId/password",
  statementUploadRateLimiter,
  validateBody(statementPasswordRequestSchema),
  async (req, res) => {
    const { statementId } = parse(statementFileParamsSchema, req.params);
    const statement = await submitStatementPassword({
      userId: req.auth.userId,
      statementId,
      password: req.body.password,
    });
    res.json({ statement });
  },
);

statementRouter.patch(
  "/:statementId/transactions/:transactionId",
  validateBody(statementTransactionUpdateSchema),
  async (req, res) => {
    const { statementId, transactionId } = parse(
      statementTransactionParamsSchema,
      req.params,
    );
    const transaction = await updateStatementTransaction({
      userId: req.auth.userId,
      statementId,
      transactionId,
      input: req.body,
    });
    res.json({ transaction });
  },
);

statementRouter.post("/:statementId/confirm", async (req, res) => {
  const { statementId } = parse(statementFileParamsSchema, req.params);
  const result = await confirmStatementImport({
    userId: req.auth.userId,
    statementId,
  });
  res.json(result);
});

statementRouter.delete("/:statementId", async (req, res) => {
  const { statementId } = parse(statementFileParamsSchema, req.params);
  await deleteStatementImport({
    userId: req.auth.userId,
    statementId,
  });
  res.status(204).end();
});
