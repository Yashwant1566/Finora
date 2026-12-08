import { Router } from "express";
import { scopeFinancialRead } from "@finora/contracts";
import { z } from "zod";
import { parse } from "../../middleware/error.js";
import {
  requireInternalScope,
  requireInternalService,
  resolveInternalUser,
} from "../../middleware/internal-auth.js";
import {
  getAccountsSnapshot,
  getSpendingSnapshot,
  getTransactionsSnapshot,
} from "./financial.service.js";

export const internalFinancialRouter = Router();

const transactionsQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(50).default(10),
});

const spendingQuerySchema = z.object({
  period: z
    .enum(["current_month", "last_month", "last_30_days"])
    .default("current_month"),
});

internalFinancialRouter.use(requireInternalService);
internalFinancialRouter.use(requireInternalScope(scopeFinancialRead));
internalFinancialRouter.use(resolveInternalUser);
internalFinancialRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

internalFinancialRouter.get("/accounts", async (req, res) => {
  res.json(await getAccountsSnapshot(req.internal.userId));
});

internalFinancialRouter.get("/transactions", async (req, res) => {
  const { limit } = parse(transactionsQuerySchema, req.query);
  res.json(await getTransactionsSnapshot(req.internal.userId, limit));
});

internalFinancialRouter.get("/spending", async (req, res) => {
  const { period } = parse(spendingQuerySchema, req.query);
  res.json(await getSpendingSnapshot(req.internal.userId, period));
});
