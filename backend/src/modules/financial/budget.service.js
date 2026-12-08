import { randomUUID } from "node:crypto";
import { Op, UniqueConstraintError } from "sequelize";
import {
  Budget,
  BudgetCategory,
  TransactionCategory,
} from "../../db/models/index.js";
import { sequelize } from "../../db/sequelize.js";
import { ApiError } from "../../middleware/error.js";
import { ensureUserCategories } from "../statements/category.service.js";
import {
  filterWindow,
  round2,
  summaryFor,
} from "./analytics.service.js";
import {
  loadAllIntelligenceTransactions,
  asNumber,
} from "./transaction-intelligence.service.js";
import { isoDate, monthLabel, periodWindow } from "./periods.js";

function normalizeMonth(value) {
  if (!value) {
    throw new ApiError(422, "VALIDATION_ERROR", "A budget month is required.");
  }
  const text = String(value).slice(0, 10);
  const match = /^(\d{4})-(\d{2})(?:-(\d{2}))?$/.exec(text);
  if (!match) {
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "Budget month must use YYYY-MM or YYYY-MM-DD.",
    );
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  if (month < 1 || month > 12) {
    throw new ApiError(422, "VALIDATION_ERROR", "Budget month is invalid.");
  }
  return `${year}-${String(month).padStart(2, "0")}-01`;
}

function budgetMonthKey(month) {
  return String(month).slice(0, 7);
}

function monthWindow(month, now = new Date()) {
  return periodWindow(budgetMonthKey(month), now);
}

function budgetDto(budget) {
  return {
    id: budget.id,
    name: budget.name,
    month: budgetMonthKey(budget.month),
    currency: budget.currency,
    total_limit: budget.totalLimit === null ? null : round2(budget.totalLimit),
    notes: budget.notes,
    status: budget.status,
    created_at: budget.createdAt?.toISOString?.() ?? null,
    updated_at: budget.updatedAt?.toISOString?.() ?? null,
  };
}

function deterministicId() {
  return randomUUID();
}

async function categoryMapFor(userId, { transaction } = {}) {
  return ensureUserCategories(userId, { transaction });
}

function normalizeCategoryInputs(categories, categoryMap) {
  if (!Array.isArray(categories) || categories.length === 0) {
    throw new ApiError(
      422,
      "VALIDATION_ERROR",
      "At least one budget category limit is required.",
    );
  }
  const seen = new Set();
  return categories.map((entry) => {
    const slug = entry.category_slug ?? entry.categorySlug;
    const limit = Number(entry.limit_amount ?? entry.limitAmount);
    if (!slug || !categoryMap.has(slug)) {
      throw new ApiError(
        422,
        "CATEGORY_NOT_FOUND",
        "A budget category was not found for this user.",
      );
    }
    if (!Number.isFinite(limit) || limit < 0 || limit > 1_000_000_000_000) {
      throw new ApiError(422, "VALIDATION_ERROR", "Category limits must be valid amounts.");
    }
    if (seen.has(slug)) {
      throw new ApiError(422, "VALIDATION_ERROR", "Budget categories must be unique.");
    }
    seen.add(slug);
    return {
      category: categoryMap.get(slug),
      categorySlug: slug,
      limitAmount: round2(limit),
    };
  });
}

async function loadBudget(userId, budgetId, { transaction } = {}) {
  const budget = await Budget.findOne({
    where: { id: budgetId, userId },
    include: [{ model: BudgetCategory, as: "categories", required: false }],
    transaction,
  });
  if (!budget) {
    throw new ApiError(404, "BUDGET_NOT_FOUND", "Budget not found.");
  }
  return budget;
}

async function loadBudgetForMonth(userId, month, { transaction } = {}) {
  return Budget.findOne({
    where: { userId, month },
    include: [{ model: BudgetCategory, as: "categories", required: false }],
    transaction,
  });
}

export async function createBudget({ userId, input, confirmed = false, now = new Date() }) {
  if (!confirmed) {
    throw new ApiError(
      428,
      "BUDGET_CONFIRMATION_REQUIRED",
      "Creating a budget requires explicit user confirmation.",
    );
  }
  const month = normalizeMonth(input.month);
  if (month > isoDate(now).slice(0, 7) + "-01" && !input.allow_future_month) {
    const currentKey = isoDate(now).slice(0, 7);
    if (budgetMonthKey(month) > currentKey) {
      throw new ApiError(
        422,
        "BUDGET_FUTURE_MONTH",
        "Budgets can be created for the current or a past month.",
      );
    }
  }

  try {
    return await sequelize.transaction(async (transaction) => {
      const categoryMap = await categoryMapFor(userId, { transaction });
      const categories = normalizeCategoryInputs(input.categories, categoryMap);
      const totalLimit =
        input.total_limit !== undefined && input.total_limit !== null
          ? round2(input.total_limit)
          : round2(categories.reduce((sum, entry) => sum + entry.limitAmount, 0));
      if (!Number.isFinite(totalLimit) || totalLimit < 0) {
        throw new ApiError(422, "VALIDATION_ERROR", "The total budget limit is invalid.");
      }
      const existing = await loadBudgetForMonth(userId, month, { transaction });
      if (existing) {
        throw new ApiError(
          409,
          "BUDGET_EXISTS",
          "A budget already exists for that month.",
          { budgetId: existing.id },
        );
      }

      const budget = await Budget.create(
        {
          id: deterministicId(),
          userId,
          name: input.name?.trim() || `Budget for ${monthLabel(new Date(`${month}T00:00:00.000Z`))}`,
          month,
          currency: "INR",
          totalLimit,
          notes: input.notes?.trim() || null,
          status: "active",
        },
        { transaction },
      );
      await BudgetCategory.bulkCreate(
        categories.map((entry) => ({
          id: deterministicId(),
          budgetId: budget.id,
          userId,
          categoryId: entry.category.id,
          categorySlug: entry.categorySlug,
          limitAmount: entry.limitAmount,
        })),
        { transaction },
      );
      return budgetDto(await loadBudget(userId, budget.id, { transaction }));
    });
  } catch (error) {
    if (error instanceof UniqueConstraintError) {
      throw new ApiError(409, "BUDGET_EXISTS", "A budget already exists for that month.");
    }
    throw error;
  }
}

export async function updateBudget({
  userId,
  budgetId,
  input,
  confirmed = false,
  now = new Date(),
}) {
  if (!confirmed) {
    throw new ApiError(
      428,
      "BUDGET_CONFIRMATION_REQUIRED",
      "Updating a budget requires explicit user confirmation.",
    );
  }

  return sequelize.transaction(async (transaction) => {
    const budget = await loadBudget(userId, budgetId, { transaction });
    if (budget.status === "archived" && input.status !== "active") {
      throw new ApiError(409, "BUDGET_ARCHIVED", "This budget is archived.");
    }

    if (input.name !== undefined) budget.name = input.name.trim();
    if (input.notes !== undefined) budget.notes = input.notes?.trim() || null;
    if (input.status !== undefined) budget.status = input.status;

    let categoryMap = null;
    if (input.categories !== undefined) {
      categoryMap = await categoryMapFor(userId, { transaction });
      const categories = normalizeCategoryInputs(input.categories, categoryMap);
      await BudgetCategory.destroy({
        where: { budgetId: budget.id, userId },
        transaction,
      });
      await BudgetCategory.bulkCreate(
        categories.map((entry) => ({
          id: deterministicId(),
          budgetId: budget.id,
          userId,
          categoryId: entry.category.id,
          categorySlug: entry.categorySlug,
          limitAmount: entry.limitAmount,
        })),
        { transaction },
      );
      if (input.total_limit === undefined) {
        budget.totalLimit = round2(
          categories.reduce((sum, entry) => sum + entry.limitAmount, 0),
        );
      }
    }
    if (input.total_limit !== undefined) {
      budget.totalLimit =
        input.total_limit === null ? null : round2(input.total_limit);
    }
    await budget.save({ transaction });
    return budgetDto(await loadBudget(userId, budget.id, { transaction }));
  });
}

export async function archiveBudget({ userId, budgetId, confirmed = false }) {
  if (!confirmed) {
    throw new ApiError(
      428,
      "BUDGET_CONFIRMATION_REQUIRED",
      "Archiving a budget requires explicit user confirmation.",
    );
  }
  const budget = await loadBudget(userId, budgetId);
  budget.status = "archived";
  await budget.save();
  return budgetDto(budget);
}

function budgetWithActuals(budget, summary, now) {
  const actualBySlug = new Map(
    summary.categories.map((category) => [
      category.slug,
      { amount: category.amount, gross: category.gross, refunds: category.refunds },
    ]),
  );
  const categories = budget.categories
    .map((entry) => {
      const actual = actualBySlug.get(entry.categorySlug);
      const spent = round2(actual?.amount ?? 0);
      const limit = round2(entry.limitAmount);
      const utilization = limit > 0 ? round2((spent / limit) * 100) : spent > 0 ? 100 : 0;
      return {
        category_slug: entry.categorySlug,
        category: entry.category?.name ?? entry.categorySlug,
        limit_amount: limit,
        actual_spending: spent,
        gross_spending: round2(actual?.gross ?? 0),
        refunds: round2(actual?.refunds ?? 0),
        remaining: round2(limit - spent),
        utilization_percent: utilization,
        status:
          spent > limit
            ? "exceeded"
            : utilization >= 80
              ? "approaching"
              : "on_track",
      };
    })
    .sort((left, right) => right.actual_spending - left.actual_spending);
  const categoryLimit = round2(
    budget.categories.reduce((sum, entry) => sum + asNumber(entry.limitAmount), 0),
  );
  const totalLimit =
    budget.totalLimit === null || budget.totalLimit === undefined
      ? categoryLimit
      : round2(budget.totalLimit);
  const budgetedActual = round2(
    categories.reduce((sum, category) => sum + category.actual_spending, 0),
  );
  const totalActual = summary.total_spending;
  const totalUtilization =
    totalLimit > 0 ? round2((totalActual / totalLimit) * 100) : totalActual > 0 ? 100 : 0;
  const alerts = [];
  for (const category of categories) {
    if (category.status === "exceeded") {
      alerts.push({
        severity: "exceeded",
        category_slug: category.category_slug,
        category: category.category,
        message: `${category.category} is over its monthly limit.`,
        actual_spending: category.actual_spending,
        limit_amount: category.limit_amount,
        utilization_percent: category.utilization_percent,
      });
    } else if (category.status === "approaching") {
      alerts.push({
        severity: "approaching",
        category_slug: category.category_slug,
        category: category.category,
        message: `${category.category} has used at least 80% of its monthly limit.`,
        actual_spending: category.actual_spending,
        limit_amount: category.limit_amount,
        utilization_percent: category.utilization_percent,
      });
    }
  }
  if (totalUtilization >= 100) {
    alerts.unshift({
      severity: "exceeded",
      category_slug: null,
      category: "Total budget",
      message: "Total spending has reached or exceeded the monthly budget.",
      actual_spending: totalActual,
      limit_amount: totalLimit,
      utilization_percent: totalUtilization,
    });
  } else if (totalUtilization >= 80) {
    alerts.unshift({
      severity: "approaching",
      category_slug: null,
      category: "Total budget",
      message: "Total spending has reached at least 80% of the monthly budget.",
      actual_spending: totalActual,
      limit_amount: totalLimit,
      utilization_percent: totalUtilization,
    });
  }

  return {
    ...budgetDto(budget),
    total_limit: totalLimit,
    category_limit_total: categoryLimit,
    actual_spending: totalActual,
    budgeted_category_spending: budgetedActual,
    unbudgeted_spending: round2(totalActual - budgetedActual),
    remaining: round2(totalLimit - totalActual),
    utilization_percent: totalUtilization,
    status:
      budget.status === "archived"
        ? "archived"
        : totalActual > totalLimit
          ? "exceeded"
          : totalUtilization >= 80
            ? "approaching"
            : "on_track",
    current_period: {
      month: budgetMonthKey(budget.month),
      label: monthLabel(new Date(`${budget.month}T00:00:00.000Z`)),
      start_date: now.startDate,
      end_date: now.endDate,
      as_of: isoDate(new Date()),
    },
    categories,
    alerts,
    transaction_count: summary.spending_transaction_count,
    is_based_on_current_data: budgetMonthKey(budget.month) <= isoDate(new Date()).slice(0, 7),
  };
}

async function historicalPerformance(userId, budget, now) {
  const previousBudgets = await Budget.findAll({
    where: {
      userId,
      month: { [Op.lt]: budget.month },
      status: "active",
    },
    include: [{ model: BudgetCategory, as: "categories", required: false }],
    order: [["month", "DESC"]],
    limit: 3,
  });
  if (previousBudgets.length === 0) return [];
  const rows = await loadAllIntelligenceTransactions(userId);
  return previousBudgets.map((previous) => {
    const window = monthWindow(previous.month, now);
    const summary = summaryFor(rows, window);
    const actual = round2(summary.total_spending);
    const limit =
      previous.totalLimit === null
        ? round2(
            previous.categories.reduce(
              (sum, entry) => sum + asNumber(entry.limitAmount),
              0,
            ),
          )
        : round2(previous.totalLimit);
    return {
      month: budgetMonthKey(previous.month),
      label: monthLabel(new Date(`${previous.month}T00:00:00.000Z`)),
      total_limit: limit,
      actual_spending: actual,
      utilization_percent:
        limit > 0 ? round2((actual / limit) * 100) : actual > 0 ? 100 : 0,
      status:
        actual > limit ? "exceeded" : limit > 0 && actual / limit >= 0.8 ? "approaching" : "on_track",
    };
  });
}

export async function getBudgetStatus(
  userId,
  { budgetId = null, month = null, now = new Date() } = {},
) {
  const budget = budgetId
    ? await loadBudget(userId, budgetId)
    : await loadBudgetForMonth(userId, normalizeMonth(month ?? isoDate(now)));
  if (!budget) {
    return {
      budget: null,
      message: "No budget exists for that month.",
      alerts: [],
      history: [],
    };
  }

  const rows = await loadAllIntelligenceTransactions(userId);
  const window = monthWindow(budget.month, now);
  const summary = summaryFor(rows, window);
  const history = await historicalPerformance(userId, budget, now);
  return {
    budget: budgetWithActuals(budget, summary, window),
    history,
    data_state: {
      transaction_count: rows.length,
      has_data: rows.length > 0,
      start_date: window.startDate,
      end_date: window.endDate,
      as_of: isoDate(now),
    },
    calculation: {
      actual_spending: "net of refunds; transfers and investments excluded",
      utilization_formula: "actual_spending / limit_amount * 100",
      comparison_is_partial_period: budgetMonthKey(budget.month) === isoDate(now).slice(0, 7),
    },
  };
}

export async function listBudgets(userId, { limit = 12, now = new Date() } = {}) {
  const budgets = await Budget.findAll({
    where: { userId },
    include: [{ model: BudgetCategory, as: "categories", required: false }],
    order: [["month", "DESC"]],
    limit,
  });
  if (budgets.length === 0) {
    return { budgets: [], history: [] };
  }
  const rows = await loadAllIntelligenceTransactions(userId);
  return {
    budgets: budgets.map((budget) => {
      const window = monthWindow(budget.month, now);
      return budgetWithActuals(budget, summaryFor(rows, window), window);
    }),
    data_state: { transaction_count: rows.length, has_data: rows.length > 0 },
  };
}

export async function resolveBudgetCategory(userId, categorySlug) {
  const categories = await categoryMapFor(userId);
  return categories.get(categorySlug) ?? null;
}

export async function deleteBudgetForTests(userId) {
  await Budget.destroy({ where: { userId } });
}

export { normalizeMonth, budgetMonthKey, monthWindow, BudgetCategory };
