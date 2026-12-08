import { Router } from "express";
import {
  budgetStatusQuerySchema,
  createBudgetRequestSchema,
  createSavingsGoalRequestSchema,
  financialPeriodSchema,
  transactionCategoryCorrectionSchema,
  updateBudgetRequestSchema,
  updateSavingsGoalRequestSchema,
} from "@finora/contracts";
import { z } from "zod";
import { requireActiveUser, requireAuth } from "../auth/auth.middleware.js";
import { parse } from "../../middleware/error.js";
import { listUserCategories } from "../statements/category.service.js";
import {
  compareSpendingPeriods,
  getAccountSummaries,
  getCategoryBreakdown,
  getExpenseSummary,
  getFinancialContext,
  getFinancialOverview,
  getIncomeExpenseTrend,
  getLargestExpenses,
  getMerchantBreakdown,
} from "./analytics.service.js";
import { detectRecurringPayments } from "./recurring.service.js";
import { generateFinancialInsights } from "./insight.service.js";
import {
  archiveBudget,
  createBudget,
  getBudgetStatus,
  listBudgets,
  updateBudget,
} from "./budget.service.js";
import {
  createSavingsGoal,
  getSavingsGoal,
  listSavingsGoals,
  updateSavingsGoal,
} from "./savings-goal.service.js";
import {
  correctImportedTransactionCategory,
  loadImportedTransactions,
  transactionRef,
} from "./transaction-intelligence.service.js";
import { periodWindow } from "./periods.js";

export const financialRouter = Router();

const periodQuerySchema = z.object({
  period: financialPeriodSchema.default("current_month"),
});

const categoryQuerySchema = z.object({
  period: financialPeriodSchema.default("current_month"),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

const comparisonQuerySchema = z
  .object({
    period_a: financialPeriodSchema.default("current_month"),
    period_b: financialPeriodSchema.default("last_month"),
  })
  .strict()
  .refine((value) => value.period_a !== value.period_b, {
    message: "period_a and period_b must be different.",
    path: ["period_b"],
  });

const trendQuerySchema = z.object({
  months: z.coerce.number().int().min(1).max(24).default(12),
});

const merchantQuerySchema = z.object({
  period: financialPeriodSchema.default("current_month"),
  limit: z.coerce.number().int().min(1).max(20).default(10),
});

const expenseListQuerySchema = z.object({
  period: financialPeriodSchema.default("current_month"),
  limit: z.coerce.number().int().min(1).max(20).default(5),
});

const recurringQuerySchema = z.object({
  lookback_months: z.coerce.number().int().min(2).max(12).default(6),
  include_income: z
    .enum(["true", "false"])
    .default("true")
    .transform((value) => value === "true"),
});

const transactionsQuerySchema = z.object({
  period: financialPeriodSchema.default("current_month"),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

const budgetListQuerySchema = z.object({
  limit: z.coerce.number().int().min(1).max(36).default(12),
});

const goalListQuerySchema = z.object({
  status: z.enum(["active", "paused", "completed", "cancelled"]).optional(),
});

const goalParamsSchema = z.object({ goalId: z.uuid() });
const budgetParamsSchema = z.object({ budgetId: z.uuid() });
const transactionParamsSchema = z.object({ transactionId: z.uuid() });
const confirmationSchema = z.object({ confirmed: z.literal(true) }).strict();

financialRouter.use(requireAuth);
financialRouter.use(requireActiveUser);
financialRouter.use((_req, res, next) => {
  res.setHeader("Cache-Control", "no-store");
  next();
});

financialRouter.get("/context", async (req, res) => {
  res.json(await getFinancialContext(req.auth.userId));
});

financialRouter.get("/categories", async (req, res) => {
  res.json({ categories: await listUserCategories(req.auth.userId) });
});

financialRouter.get("/transactions", async (req, res) => {
  const { period, limit } = parse(transactionsQuerySchema, req.query);
  const window = periodWindow(period);
  const rows = await loadImportedTransactions(req.auth.userId, {
    startDate: window.startDate,
    endDate: window.endDate,
  });
  res.json({
    data_source: rows.length > 0 ? "imported_statements" : "none",
    synthetic: false,
    period: window.period,
    period_label: window.label,
    start_date: window.startDate,
    end_date: window.endDate,
    transactions: rows
      .slice(-limit)
      .reverse()
      .map((row) => ({
        ...transactionRef(row),
        id: row.id,
        currency: row.currency,
        financial_role: row.financialRole,
        is_transfer: row.isTransfer,
        is_refund: row.isRefund,
        edited_by_user: row.editedByUser,
        classification_source: row.classificationSource,
        classification_confidence:
          row.classificationConfidence === null
            ? null
            : Number(row.classificationConfidence),
        account: row.financialAccount
          ? {
              id: row.financialAccount.id,
              name: row.financialAccount.name,
              masked_account_number:
                row.financialAccount.accountNumberMasked ?? null,
            }
          : null,
        category: row.category
          ? {
              id: row.category.id,
              name: row.category.name,
              slug: row.category.slug,
              color: row.category.color,
              icon: row.category.icon,
            }
          : null,
      })),
  });
});

financialRouter.patch(
  "/transactions/:transactionId/category",
  async (req, res) => {
    const { transactionId } = parse(transactionParamsSchema, req.params);
    const body = parse(transactionCategoryCorrectionSchema, req.body ?? {});
    res.json(
      await correctImportedTransactionCategory({
        userId: req.auth.userId,
        transactionId,
        categoryId: body.category_id,
        confirmed: body.confirmed,
      }),
    );
  },
);

financialRouter.get("/analytics/overview", async (req, res) => {
  res.json(await getFinancialOverview(req.auth.userId));
});

financialRouter.get("/analytics/spending", async (req, res) => {
  const { period } = parse(periodQuerySchema, req.query);
  res.json(await getExpenseSummary(req.auth.userId, period));
});

financialRouter.get("/analytics/categories", async (req, res) => {
  const { period, limit } = parse(categoryQuerySchema, req.query);
  res.json(await getCategoryBreakdown(req.auth.userId, period, limit));
});

financialRouter.get("/analytics/compare", async (req, res) => {
  const { period_a, period_b } = parse(comparisonQuerySchema, req.query);
  res.json(await compareSpendingPeriods(req.auth.userId, period_a, period_b));
});

financialRouter.get("/analytics/trend", async (req, res) => {
  const { months } = parse(trendQuerySchema, req.query);
  res.json(await getIncomeExpenseTrend(req.auth.userId, months));
});

financialRouter.get("/analytics/largest-expenses", async (req, res) => {
  const { period, limit } = parse(expenseListQuerySchema, req.query);
  res.json(await getLargestExpenses(req.auth.userId, period, limit));
});

financialRouter.get("/analytics/merchants", async (req, res) => {
  const { period, limit } = parse(merchantQuerySchema, req.query);
  res.json(await getMerchantBreakdown(req.auth.userId, period, limit));
});

financialRouter.get("/accounts", async (req, res) => {
  res.json(await getAccountSummaries(req.auth.userId));
});

financialRouter.get("/recurring", async (req, res) => {
  const { lookback_months, include_income } = parse(
    recurringQuerySchema,
    req.query,
  );
  res.json(
    await detectRecurringPayments(req.auth.userId, {
      lookbackMonths: lookback_months,
      includeIncome: include_income,
    }),
  );
});

financialRouter.get("/insights", async (req, res) => {
  res.json(await generateFinancialInsights(req.auth.userId));
});

financialRouter.get("/budgets", async (req, res) => {
  const { limit } = parse(budgetListQuerySchema, req.query);
  res.json(await listBudgets(req.auth.userId, { limit }));
});

financialRouter.get("/budgets/status", async (req, res) => {
  const query = parse(budgetStatusQuerySchema, req.query);
  res.json(
    await getBudgetStatus(req.auth.userId, {
      budgetId: query.budget_id ?? null,
      month: query.month ?? null,
    }),
  );
});

financialRouter.post("/budgets", async (req, res) => {
  const body = parse(createBudgetRequestSchema, req.body ?? {});
  const budget = await createBudget({
    userId: req.auth.userId,
    input: body,
    confirmed: body.confirmed,
  });
  res.status(201).json({ budget });
});

financialRouter.patch("/budgets/:budgetId", async (req, res) => {
  const { budgetId } = parse(budgetParamsSchema, req.params);
  const body = parse(updateBudgetRequestSchema, req.body ?? {});
  const budget = await updateBudget({
    userId: req.auth.userId,
    budgetId,
    input: body,
    confirmed: body.confirmed,
  });
  res.json({ budget });
});

financialRouter.post("/budgets/:budgetId/archive", async (req, res) => {
  const { budgetId } = parse(budgetParamsSchema, req.params);
  const body = parse(confirmationSchema, req.body ?? {});
  const budget = await archiveBudget({
    userId: req.auth.userId,
    budgetId,
    confirmed: body.confirmed,
  });
  res.json({ budget });
});

financialRouter.get("/savings-goals", async (req, res) => {
  const { status } = parse(goalListQuerySchema, req.query);
  res.json(await listSavingsGoals(req.auth.userId, { status: status ?? null }));
});

financialRouter.get("/savings-goals/:goalId", async (req, res) => {
  const { goalId } = parse(goalParamsSchema, req.params);
  res.json(await getSavingsGoal(req.auth.userId, goalId));
});

financialRouter.post("/savings-goals", async (req, res) => {
  const body = parse(createSavingsGoalRequestSchema, req.body ?? {});
  const goal = await createSavingsGoal({
    userId: req.auth.userId,
    input: body,
    confirmed: body.confirmed,
  });
  res.status(201).json(goal);
});

financialRouter.patch("/savings-goals/:goalId", async (req, res) => {
  const { goalId } = parse(goalParamsSchema, req.params);
  const body = parse(updateSavingsGoalRequestSchema, req.body ?? {});
  res.json(
    await updateSavingsGoal({
      userId: req.auth.userId,
      goalId,
      input: body,
      confirmed: body.confirmed,
    }),
  );
});
