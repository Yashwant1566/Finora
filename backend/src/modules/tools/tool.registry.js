import {
  financialPeriodSchema,
  scopeFinancialRead,
  scopeFinancialWrite,
} from "@finora/contracts";
import { z } from "zod";
import {
  compareSpendingPeriods as getLegacyComparison,
  getCategoryBreakdown as getLegacyCategoryBreakdown,
  getExpenseSummary as getLegacyExpenseSummary,
  getFinancialOverview as getLegacyOverview,
} from "../financial/financial.service.js";
import {
  compareSpendingPeriods,
  getCategoryBreakdown,
  getExpenseSummary,
  getFinancialOverview,
} from "../financial/analytics.service.js";
import { detectRecurringPayments } from "../financial/recurring.service.js";
import {
  createBudget,
  getBudgetStatus,
  updateBudget,
} from "../financial/budget.service.js";
import {
  createSavingsGoal,
  listSavingsGoals,
  updateSavingsGoal,
} from "../financial/savings-goal.service.js";
import { generateFinancialInsights } from "../financial/insight.service.js";

const periodSchema = financialPeriodSchema;

const emptyArgumentsSchema = z.object({}).strict();

const expenseSummaryArgumentsSchema = z
  .object({
    period: periodSchema.default("current_month"),
  })
  .strict();

const categoryBreakdownArgumentsSchema = z
  .object({
    period: periodSchema.default("current_month"),
    limit: z.coerce.number().int().min(1).max(10).default(5),
  })
  .strict();

const comparePeriodsArgumentsSchema = z
  .object({
    period_a: periodSchema.default("current_month"),
    period_b: periodSchema.default("last_month"),
  })
  .strict()
  .refine((value) => value.period_a !== value.period_b, {
    message: "period_a and period_b must be different.",
    path: ["period_b"],
  });

const budgetCategorySchema = z
  .object({
    category_slug: z.string().trim().min(1).max(60),
    limit_amount: z.coerce.number().nonnegative().max(1_000_000_000_000),
  })
  .strict();

const createBudgetArgumentsSchema = z
  .object({
    month: z.string().regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-\d{2})?$/),
    name: z.string().trim().min(1).max(120).optional(),
    total_limit: z.coerce.number().nonnegative().max(1_000_000_000_000).optional(),
    notes: z.string().trim().max(2000).optional(),
    categories: z.array(budgetCategorySchema).min(1).max(40),
  })
  .strict();

const updateBudgetArgumentsSchema = z
  .object({
    budget_id: z.uuid(),
    name: z.string().trim().min(1).max(120).optional(),
    total_limit: z.coerce.number().nonnegative().max(1_000_000_000_000).nullable().optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
    status: z.enum(["active", "archived"]).optional(),
    categories: z.array(budgetCategorySchema).min(1).max(40).optional(),
  })
  .strict()
  .refine(
    (value) =>
      ["name", "total_limit", "notes", "status", "categories"].some(
        (field) => value[field] !== undefined,
      ),
    { message: "At least one budget field must be supplied." },
  );

const budgetStatusArgumentsSchema = z
  .object({
    month: z
      .string()
      .regex(/^\d{4}-(?:0[1-9]|1[0-2])(?:-\d{2})?$/)
      .optional(),
    budget_id: z.uuid().optional(),
  })
  .strict();

const recurringArgumentsSchema = z
  .object({
    lookback_months: z.coerce.number().int().min(2).max(12).default(6),
    include_income: z.boolean().default(true),
  })
  .strict();

const createSavingsGoalArgumentsSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    target_amount: z.coerce.number().positive().max(1_000_000_000_000),
    current_amount: z.coerce.number().nonnegative().max(1_000_000_000_000).optional(),
    target_date: z.iso.date().nullable().optional(),
    monthly_contribution: z.coerce
      .number()
      .nonnegative()
      .max(1_000_000_000_000)
      .nullable()
      .optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict();

const updateSavingsGoalArgumentsSchema = z
  .object({
    goal_id: z.uuid(),
    name: z.string().trim().min(1).max(120).optional(),
    target_amount: z.coerce.number().positive().max(1_000_000_000_000).optional(),
    current_amount: z.coerce.number().nonnegative().max(1_000_000_000_000).optional(),
    target_date: z.iso.date().nullable().optional(),
    monthly_contribution: z.coerce
      .number()
      .nonnegative()
      .max(1_000_000_000_000)
      .nullable()
      .optional(),
    status: z.enum(["active", "paused", "cancelled"]).optional(),
    notes: z.string().trim().max(2000).nullable().optional(),
  })
  .strict()
  .refine(
    (value) =>
      [
        "name",
        "target_amount",
        "current_amount",
        "target_date",
        "monthly_contribution",
        "status",
        "notes",
      ].some((field) => value[field] !== undefined),
    { message: "At least one savings goal field must be supplied." },
  );

const registry = new Map();

function assertDefinition(definition) {
  if (!definition || typeof definition !== "object") {
    throw new Error("Tool definition must be an object.");
  }
  if (typeof definition.name !== "string" || definition.name.length === 0) {
    throw new Error("Tool definition requires a name.");
  }
  if (typeof definition.version !== "string" || definition.version.length === 0) {
    throw new Error(`Tool '${definition.name}' requires a version.`);
  }
  if (!["read", "write"].includes(definition.kind)) {
    throw new Error(`Tool '${definition.name}' must be read or write.`);
  }
  if (!Array.isArray(definition.requiredScopes)) {
    throw new Error(`Tool '${definition.name}' requires a scope list.`);
  }
  if (typeof definition.argsSchema?.safeParse !== "function") {
    throw new Error(`Tool '${definition.name}' requires a Zod argument schema.`);
  }
  if (typeof definition.execute !== "function") {
    throw new Error(`Tool '${definition.name}' requires an execute function.`);
  }
}

export function registerToolDefinition(definition) {
  assertDefinition(definition);
  if (registry.has(definition.name)) {
    throw new Error(`Tool '${definition.name}' is already registered.`);
  }
  registry.set(definition.name, {
    enabled: true,
    requiresApproval: false,
    exposedToAgent: true,
    ...definition,
  });
}

export function unregisterToolDefinition(name) {
  return registry.delete(name);
}

export function getToolDefinition(name) {
  return registry.get(name) ?? null;
}

export function listToolDefinitions() {
  return [...registry.values()].map((definition) => ({
    name: definition.name,
    description: definition.description,
    version: definition.version,
    kind: definition.kind,
    requiredScopes: [...definition.requiredScopes],
    requiresApproval: definition.requiresApproval,
    enabled: definition.enabled,
    exposedToAgent: definition.exposedToAgent,
  }));
}

async function overviewWithLegacyFallback(userId) {
  const result = await getFinancialOverview(userId);
  if (result.data_source === "none") return getLegacyOverview(userId);
  return result;
}

async function expenseWithLegacyFallback(userId, period) {
  const result = await getExpenseSummary(userId, period);
  if (result.data_source === "none") return getLegacyExpenseSummary(userId, period);
  return result;
}

async function categoriesWithLegacyFallback(userId, period, limit) {
  const result = await getCategoryBreakdown(userId, period, limit);
  if (result.data_source === "none") {
    return getLegacyCategoryBreakdown(userId, period, limit);
  }
  return result;
}

async function comparisonWithLegacyFallback(userId, periodA, periodB) {
  const result = await compareSpendingPeriods(userId, periodA, periodB);
  if (result.data_source === "none") {
    return getLegacyComparison(userId, periodA, periodB);
  }
  return result;
}

registerToolDefinition({
  name: "get_financial_overview",
  description:
    "Overview of net worth, assets, liabilities, income, spending, refunds, investments, and savings rate from confirmed bank statement imports. Falls back to clearly labelled synthetic demo data only when no statement has been imported.",
  version: "2.0.0",
  kind: "read",
  requiredScopes: [scopeFinancialRead],
  argsSchema: emptyArgumentsSchema,
  async execute({ userId }) {
    return overviewWithLegacyFallback(userId);
  },
});

registerToolDefinition({
  name: "get_expense_summary",
  description:
    "Spending summary for a named, monthly or yearly period with previous-period comparison, refunds and largest expenses. Uses confirmed statement imports when available, otherwise clearly labelled synthetic demo data.",
  version: "2.0.0",
  kind: "read",
  requiredScopes: [scopeFinancialRead],
  argsSchema: expenseSummaryArgumentsSchema,
  async execute({ userId, args }) {
    return expenseWithLegacyFallback(userId, args.period);
  },
});

registerToolDefinition({
  name: "get_category_breakdown",
  description:
    "Category breakdown with net amounts after refunds, shares, transaction counts, and comparison with the previous period. Uses confirmed statement imports when available, otherwise clearly labelled synthetic demo data.",
  version: "2.0.0",
  kind: "read",
  requiredScopes: [scopeFinancialRead],
  argsSchema: categoryBreakdownArgumentsSchema,
  async execute({ userId, args }) {
    return categoriesWithLegacyFallback(userId, args.period, args.limit);
  },
});

registerToolDefinition({
  name: "compare_spending_periods",
  description:
    "Compare spending between two named, monthly or yearly periods, including totals, percentage change, and per-category differences. Uses confirmed statement imports when available, otherwise clearly labelled synthetic demo data.",
  version: "2.0.0",
  kind: "read",
  requiredScopes: [scopeFinancialRead],
  argsSchema: comparePeriodsArgumentsSchema,
  async execute({ userId, args }) {
    return comparisonWithLegacyFallback(userId, args.period_a, args.period_b);
  },
});

registerToolDefinition({
  name: "get_recurring_payments",
  description:
    "Detected recurring subscriptions, bills, EMIs and regular income with cadence, typical amount, next expected date and transaction references. Read-only.",
  version: "1.0.0",
  kind: "read",
  requiredScopes: [scopeFinancialRead],
  argsSchema: recurringArgumentsSchema,
  async execute({ userId, args }) {
    return detectRecurringPayments(userId, {
      lookbackMonths: args.lookback_months,
      includeIncome: args.include_income,
    });
  },
});

registerToolDefinition({
  name: "get_budget_status",
  description:
    "Current or historical monthly budget with category limits, actual spending, utilization, approaching/exceeded alerts, and prior-month performance. Read-only.",
  version: "1.0.0",
  kind: "read",
  requiredScopes: [scopeFinancialRead],
  argsSchema: budgetStatusArgumentsSchema,
  async execute({ userId, args }) {
    return getBudgetStatus(userId, {
      budgetId: args.budget_id ?? null,
      month: args.month ?? null,
    });
  },
});

registerToolDefinition({
  name: "get_savings_goals",
  description:
    "Savings goals with progress, target dates, required monthly contribution, and an explicitly illustrative recent-savings scenario. Read-only.",
  version: "1.0.0",
  kind: "read",
  requiredScopes: [scopeFinancialRead],
  argsSchema: emptyArgumentsSchema,
  async execute({ userId }) {
    return listSavingsGoals(userId);
  },
});

registerToolDefinition({
  name: "get_financial_insights",
  description:
    "Backend-derived financial insights and detected patterns with periods, calculation metadata, transaction references, and clearly separated recommendations. Read-only.",
  version: "1.0.0",
  kind: "read",
  requiredScopes: [scopeFinancialRead],
  argsSchema: emptyArgumentsSchema,
  async execute({ userId }) {
    return generateFinancialInsights(userId);
  },
});

registerToolDefinition({
  name: "create_budget",
  description:
    "Create a monthly category budget. This is a write action: it requires explicit user approval before the backend executes the exact approved arguments.",
  version: "1.0.0",
  kind: "write",
  requiredScopes: [scopeFinancialWrite],
  requiresApproval: true,
  argsSchema: createBudgetArgumentsSchema,
  async execute({ userId, args }) {
    const budget = await createBudget({
      userId,
      input: args,
      confirmed: true,
    });
    return {
      data_source: "imported_statements",
      synthetic: false,
      action: "budget_created",
      budget,
    };
  },
});

registerToolDefinition({
  name: "update_budget",
  description:
    "Update a monthly budget by id. This is a write action: it requires explicit user approval before the backend executes the exact approved arguments.",
  version: "1.0.0",
  kind: "write",
  requiredScopes: [scopeFinancialWrite],
  requiresApproval: true,
  argsSchema: updateBudgetArgumentsSchema,
  async execute({ userId, args }) {
    const { budget_id: budgetId, ...fields } = args;
    const budget = await updateBudget({
      userId,
      budgetId,
      input: fields,
      confirmed: true,
    });
    return {
      data_source: "imported_statements",
      synthetic: false,
      action: "budget_updated",
      budget,
    };
  },
});

registerToolDefinition({
  name: "create_savings_goal",
  description:
    "Create a savings goal with a target amount and optional target date. This is a write action: it requires explicit user approval before the backend executes the exact approved arguments.",
  version: "1.0.0",
  kind: "write",
  requiredScopes: [scopeFinancialWrite],
  requiresApproval: true,
  argsSchema: createSavingsGoalArgumentsSchema,
  async execute({ userId, args }) {
    const result = await createSavingsGoal({
      userId,
      input: args,
      confirmed: true,
    });
    return {
      data_source: "imported_statements",
      synthetic: false,
      action: "savings_goal_created",
      ...result,
    };
  },
});

registerToolDefinition({
  name: "update_savings_goal",
  description:
    "Update a savings goal by id, including current saved amount or monthly contribution. This is a write action: it requires explicit user approval before the backend executes the exact approved arguments.",
  version: "1.0.0",
  kind: "write",
  requiredScopes: [scopeFinancialWrite],
  requiresApproval: true,
  argsSchema: updateSavingsGoalArgumentsSchema,
  async execute({ userId, args }) {
    const { goal_id: goalId, ...fields } = args;
    const result = await updateSavingsGoal({
      userId,
      goalId,
      input: fields,
      confirmed: true,
    });
    return {
      data_source: "imported_statements",
      synthetic: false,
      action: "savings_goal_updated",
      ...result,
    };
  },
});

/**
 * Approval foundation probe. It is intentionally not exposed to the model and
 * performs no financial action. It exists so the gateway and tests can exercise
 * the independent approval gate that write tools use.
 */
registerToolDefinition({
  name: "demo_approval_probe",
  description:
    "Synthetic approval-gate probe. Requires approval and returns a dry-run acknowledgement.",
  version: "1.0.0",
  kind: "write",
  requiredScopes: [scopeFinancialRead],
  requiresApproval: true,
  exposedToAgent: false,
  argsSchema: z
    .object({
      note: z.string().trim().max(120).optional(),
    })
    .strict(),
  async execute({ args }) {
    return {
      data_source: "synthetic_demo",
      synthetic: true,
      dry_run: true,
      message: "Approval probe completed. No financial action was performed.",
      note: args.note ?? null,
    };
  },
});
