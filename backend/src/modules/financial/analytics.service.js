import { Op } from "sequelize";
import {
  FinancialAccount,
  StatementImport,
  Transaction as FinancialTransaction,
} from "../../db/models/index.js";
import {
  financialDataState,
  financialLedgerFingerprint,
  freshnessMetadata,
  getFinancialSnapshot,
  upsertFinancialSnapshot,
  SNAPSHOT_DATA_SOURCE,
} from "./financial-memory.service.js";
import {
  isSupportedPeriod,
  monthKey,
  percentChange,
  periodWindow,
  previousWindow,
  recentCompleteMonths,
} from "./periods.js";
import {
  asNumber,
  emptyPeriodSummary,
  getAccountSummary,
  isSpendingTransaction,
  loadAllIntelligenceTransactions,
  summarizeTransactionRows,
  transactionRef,
} from "./transaction-intelligence.service.js";

export const DATA_SOURCE = SNAPSHOT_DATA_SOURCE;
export const NO_DATA_MESSAGE =
  "No confirmed bank statement transactions are available yet. Upload and confirm a statement to unlock financial intelligence.";
const DISCLAIMER =
  "Derived only from transactions the user confirmed from uploaded bank statements. No bank connection or payment action is involved.";

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function assertPeriod(period) {
  if (!isSupportedPeriod(period)) {
    throw new Error(`Unsupported financial period: ${period}`);
  }
}

function inWindow(transaction, window) {
  return (
    transaction.transactionDate >= window.startDate &&
    transaction.transactionDate <= window.endDate
  );
}

function filterWindow(rows, window) {
  return rows.filter((row) => inWindow(row, window));
}

function categorySlug(transaction) {
  return transaction.category?.slug ?? "other";
}

function categoryName(transaction) {
  return transaction.category?.name ?? "Uncategorised";
}

function summaryFor(rows, window) {
  return summarizeTransactionRows(filterWindow(rows, window), { window });
}

function periodComparison(current, previous) {
  return {
    current_total: current.total_spending,
    previous_total: previous.total_spending,
    difference: round2(current.total_spending - previous.total_spending),
    percent_change: percentChange(current.total_spending, previous.total_spending),
    higher_period:
      current.total_spending === previous.total_spending
        ? "equal"
        : current.total_spending > previous.total_spending
          ? "current"
          : "previous",
  };
}

function categoryComparison(current, previous) {
  const previousBySlug = new Map(
    previous.categories.map((category) => [category.slug, category]),
  );
  return current.categories.map((category) => {
    const before = previousBySlug.get(category.slug);
    return {
      slug: category.slug,
      category: category.name,
      amount: category.amount,
      gross_amount: category.gross,
      refunds: category.refunds,
      transaction_count: category.count,
      share_percent:
        current.total_spending > 0
          ? round2((category.amount / current.total_spending) * 100)
          : 0,
      previous_amount: before?.amount ?? 0,
      difference: round2(category.amount - (before?.amount ?? 0)),
      percent_change: percentChange(category.amount, before?.amount ?? 0),
    };
  });
}

async function ledgerFor(userId) {
  return loadAllIntelligenceTransactions(userId);
}

async function dataStateFor(userId, rows, now) {
  const state = await financialDataState(userId, now);
  return {
    ...state,
    loaded_transaction_count: rows.length,
    calculated_from: "confirmed_imported_transactions",
    calculation_version: "phase5-v1",
  };
}

function baseEnvelope({ state, fingerprint, now, extra = {} }) {
  return {
    data_source: state.transaction_count > 0 ? DATA_SOURCE : "none",
    synthetic: false,
    currency: "INR",
    as_of: state.latest_transaction_date ?? now.toISOString().slice(0, 10),
    disclaimer: DISCLAIMER,
    source_fingerprint: fingerprint,
    data_state: state,
    ...extra,
  };
}

async function cachedResult({
  userId,
  snapshotType,
  periodKey,
  periodStart = null,
  periodEnd = null,
  sourceRefs = {},
  now,
  compute,
}) {
  const fingerprint = await financialLedgerFingerprint(userId);
  const cached = await getFinancialSnapshot({
    userId,
    snapshotType,
    periodKey,
    sourceFingerprint: fingerprint,
    now,
  });
  if (cached) {
    return {
      ...cached.data,
      freshness: {
        ...cached.freshness,
        cached: true,
      },
    };
  }

  const data = await compute(fingerprint);
  const freshness = freshnessMetadata({
    sourceFingerprint: fingerprint,
    now,
  });
  const stored = {
    ...data,
    freshness: { ...freshness, cached: false },
  };
  await upsertFinancialSnapshot({
    userId,
    snapshotType,
    periodKey,
    periodStart,
    periodEnd,
    data: stored,
    sourceRefs,
    sourceFingerprint: fingerprint,
    now,
  });
  return stored;
}

function sourceRefsFor(rows) {
  return {
    transaction_ids: rows.slice(0, 100).map((row) => row.id),
    transaction_count: rows.length,
    calculation: "confirmed imported transactions only",
  };
}

export async function getFinancialOverview(userId, now = new Date()) {
  const rows = await ledgerFor(userId);
  const state = await dataStateFor(userId, rows, now);
  if (state.transaction_count === 0) {
    return {
      data_source: "none",
      synthetic: false,
      currency: "INR",
      message: NO_DATA_MESSAGE,
      data_state: state,
      overview: null,
      accounts: [],
    };
  }

  const window = periodWindow("current_month", now);
  return cachedResult({
    userId,
    snapshotType: "overview",
    periodKey: window.key,
    periodStart: window.startDate,
    periodEnd: window.endDate,
    sourceRefs: sourceRefsFor(rows),
    now,
    async compute(fingerprint) {
      const current = summaryFor(rows, window);
      const accounts = await getAccountSummary(userId, rows);
      const assets = round2(
        accounts.filter((account) => account.balance > 0).reduce(
          (sum, account) => sum + account.balance,
          0,
        ),
      );
      const liabilities = round2(
        Math.abs(
          accounts
            .filter((account) => account.balance < 0)
            .reduce((sum, account) => sum + account.balance, 0),
        ),
      );
      return baseEnvelope({
        state,
        fingerprint,
        now,
        extra: {
          period: {
            key: window.period,
            label: window.label,
            start_date: window.startDate,
            end_date: window.endDate,
          },
          overview: {
            net_worth: round2(assets - liabilities),
            assets,
            liabilities,
            monthly_income: current.income,
            monthly_spending: current.total_spending,
            gross_spending: current.gross_spending,
            refunds: current.refund_total,
            monthly_investments: current.investments,
            monthly_savings: current.net_savings,
            savings_rate_percent: current.savings_rate_percent,
            spending_transaction_count: current.spending_transaction_count,
            top_category: current.categories[0]?.name ?? null,
            largest_expense: current.largest_expense,
          },
          accounts,
          imported_transaction_count: state.transaction_count,
          import_count: await StatementImport.count({
            where: { userId, status: "imported" },
          }),
          cash_flow: {
            inflow: current.income,
            outflow: current.total_spending,
            investments: current.investments,
            net: current.net_savings,
          },
        },
      });
    },
  });
}

export async function getExpenseSummary(userId, period = "current_month", now = new Date()) {
  assertPeriod(period);
  const rows = await ledgerFor(userId);
  const state = await dataStateFor(userId, rows, now);
  const window = periodWindow(period, now);
  const previous = previousWindow(period, now);
  if (state.transaction_count === 0) {
    return {
      data_source: "none",
      synthetic: false,
      currency: "INR",
      message: NO_DATA_MESSAGE,
      period: window.period,
      period_label: window.label,
      start_date: window.startDate,
      end_date: window.endDate,
      data_state: state,
      summary: null,
    };
  }

  return cachedResult({
    userId,
    snapshotType: "expense_summary",
    periodKey: window.key,
    periodStart: window.startDate,
    periodEnd: window.endDate,
    sourceRefs: sourceRefsFor(filterWindow(rows, window)),
    now,
    async compute(fingerprint) {
      const current = summaryFor(rows, window);
      const before = summaryFor(rows, previous);
      const largest = filterWindow(rows, window)
        .filter((row) => isSpendingTransaction(row))
        .sort((left, right) => asNumber(right.amount) - asNumber(left.amount))
        .slice(0, 5)
        .map(transactionRef);
      return baseEnvelope({
        state,
        fingerprint,
        now,
        extra: {
          period: window.period,
          period_label: window.label,
          start_date: window.startDate,
          end_date: window.endDate,
          total_spending: current.total_spending,
          gross_spending: current.gross_spending,
          refund_total: current.refund_total,
          investment_total: current.investments,
          transaction_count: current.spending_transaction_count,
          average_transaction: current.average_expense,
          top_category: current.categories[0]?.name ?? null,
          top_merchant: current.largest_merchant,
          largest_expenses: largest,
          previous_period: previous.period,
          previous_period_label: previous.label,
          previous_start_date: previous.startDate,
          previous_end_date: previous.endDate,
          previous_total_spending: before.total_spending,
          change_percent: percentChange(current.total_spending, before.total_spending),
          change_amount: round2(current.total_spending - before.total_spending),
          comparison: periodComparison(current, before),
          income: current.income,
          net_savings: current.net_savings,
          savings_rate_percent: current.savings_rate_percent,
          transaction_refs: current.transaction_refs,
          refund_refs: current.refund_refs,
          summary: current,
        },
      });
    },
  });
}

export async function getCategoryBreakdown(
  userId,
  period = "current_month",
  limit = 10,
  now = new Date(),
) {
  assertPeriod(period);
  const rows = await ledgerFor(userId);
  const state = await dataStateFor(userId, rows, now);
  const window = periodWindow(period, now);
  if (state.transaction_count === 0) {
    return {
      data_source: "none",
      synthetic: false,
      currency: "INR",
      message: NO_DATA_MESSAGE,
      period: window.period,
      period_label: window.label,
      data_state: state,
      total_spending: 0,
      categories: [],
    };
  }

  const previous = previousWindow(period, now);
  return cachedResult({
    userId,
    snapshotType: "category_breakdown",
    periodKey: `${window.key}:${limit}`,
    periodStart: window.startDate,
    periodEnd: window.endDate,
    sourceRefs: sourceRefsFor(filterWindow(rows, window)),
    now,
    async compute(fingerprint) {
      const current = summaryFor(rows, window);
      const before = summaryFor(rows, previous);
      const categories = categoryComparison(current, before).slice(0, limit);
      return baseEnvelope({
        state,
        fingerprint,
        now,
        extra: {
          period: window.period,
          period_label: window.label,
          start_date: window.startDate,
          end_date: window.endDate,
          total_spending: current.total_spending,
          gross_spending: current.gross_spending,
          refund_total: current.refund_total,
          transaction_count: current.spending_transaction_count,
          categories,
          unlisted_category_count: Math.max(
            current.categories.length - categories.length,
            0,
          ),
          comparison_period: previous.period,
          comparison_label: previous.label,
        },
      });
    },
  });
}

export async function compareSpendingPeriods(
  userId,
  periodA,
  periodB,
  now = new Date(),
) {
  assertPeriod(periodA);
  assertPeriod(periodB);
  const rows = await ledgerFor(userId);
  const state = await dataStateFor(userId, rows, now);
  const windowA = periodWindow(periodA, now);
  const windowB = periodWindow(periodB, now);
  if (state.transaction_count === 0) {
    return {
      data_source: "none",
      synthetic: false,
      currency: "INR",
      message: NO_DATA_MESSAGE,
      period_a: null,
      period_b: null,
      by_category: [],
      data_state: state,
    };
  }

  return cachedResult({
    userId,
    snapshotType: "period_comparison",
    periodKey: `${windowA.startDate}:${windowB.startDate}`,
    periodStart: windowA.startDate,
    periodEnd: windowB.endDate,
    sourceRefs: sourceRefsFor([
      ...filterWindow(rows, windowA),
      ...filterWindow(rows, windowB),
    ]),
    now,
    async compute(fingerprint) {
      const first = summaryFor(rows, windowA);
      const second = summaryFor(rows, windowB);
      const comparison = categoryComparison(first, second);
      const difference = round2(first.total_spending - second.total_spending);
      return baseEnvelope({
        state,
        fingerprint,
        now,
        extra: {
          period_a: {
            period: windowA.period,
            label: windowA.label,
            start_date: windowA.startDate,
            end_date: windowA.endDate,
            total_spending: first.total_spending,
            transaction_count: first.spending_transaction_count,
            income: first.income,
          },
          period_b: {
            period: windowB.period,
            label: windowB.label,
            start_date: windowB.startDate,
            end_date: windowB.endDate,
            total_spending: second.total_spending,
            transaction_count: second.spending_transaction_count,
            income: second.income,
          },
          difference,
          percent_change: percentChange(first.total_spending, second.total_spending),
          higher_period:
            first.total_spending === second.total_spending
              ? "equal"
              : first.total_spending > second.total_spending
                ? "period_a"
                : "period_b",
          by_category: comparison.sort(
            (left, right) =>
              Math.abs(right.difference) - Math.abs(left.difference),
          ),
        },
      });
    },
  });
}

export async function getIncomeExpenseTrend(userId, months = 12, now = new Date()) {
  const rows = await ledgerFor(userId);
  const state = await dataStateFor(userId, rows, now);
  if (state.transaction_count === 0) {
    return {
      data_source: "none",
      synthetic: false,
      currency: "INR",
      message: NO_DATA_MESSAGE,
      months: [],
      data_state: state,
    };
  }

  const windows = recentCompleteMonths(months, now);
  return cachedResult({
    userId,
    snapshotType: "income_expense_trend",
    periodKey: `${months}:${windows.at(-1)?.endDate ?? "none"}`,
    periodStart: windows[0]?.startDate ?? null,
    periodEnd: windows.at(-1)?.endDate ?? null,
    sourceRefs: sourceRefsFor(rows.slice(-500)),
    now,
    async compute(fingerprint) {
      const monthRows = windows.map((window) => {
        const summary = summaryFor(rows, window);
        return {
          month: monthKey(window.start),
          label: window.label,
          start_date: window.startDate,
          end_date: window.endDate,
          income: summary.income,
          gross_spending: summary.gross_spending,
          refunds: summary.refund_total,
          spending: summary.total_spending,
          investments: summary.investments,
          net_savings: summary.net_savings,
          savings_rate_percent: summary.savings_rate_percent,
          transaction_count: summary.spending_transaction_count,
        };
      });
      const totals = monthRows.reduce(
        (accumulator, month) => ({
          income: accumulator.income + month.income,
          spending: accumulator.spending + month.spending,
          net_savings: accumulator.net_savings + month.net_savings,
        }),
        { income: 0, spending: 0, net_savings: 0 },
      );
      return baseEnvelope({
        state,
        fingerprint,
        now,
        extra: {
          months: monthRows,
          totals: {
            income: round2(totals.income),
            spending: round2(totals.spending),
            net_savings: round2(totals.net_savings),
            average_monthly_savings: round2(totals.net_savings / monthRows.length),
          },
        },
      });
    },
  });
}

export async function getLargestExpenses(
  userId,
  period = "current_month",
  limit = 10,
  now = new Date(),
) {
  assertPeriod(period);
  const rows = await ledgerFor(userId);
  const window = periodWindow(period, now);
  const scoped = filterWindow(rows, window)
    .filter((row) => isSpendingTransaction(row))
    .sort((left, right) => asNumber(right.amount) - asNumber(left.amount))
    .slice(0, limit);
  return {
    data_source: rows.length > 0 ? DATA_SOURCE : "none",
    synthetic: false,
    currency: "INR",
    period: window.period,
    period_label: window.label,
    start_date: window.startDate,
    end_date: window.endDate,
    expenses: scoped.map(transactionRef),
    disclaimer: DISCLAIMER,
  };
}

export async function getMerchantBreakdown(
  userId,
  period = "current_month",
  limit = 10,
  now = new Date(),
) {
  assertPeriod(period);
  const rows = await ledgerFor(userId);
  const window = periodWindow(period, now);
  const summary = summaryFor(rows, window);
  const merchants = summary.merchants.slice(0, limit).map((merchant) => ({
    ...merchant,
    share_percent:
      summary.gross_spending > 0
        ? round2((merchant.amount / summary.gross_spending) * 100)
        : 0,
  }));
  return {
    data_source: rows.length > 0 ? DATA_SOURCE : "none",
    synthetic: false,
    currency: "INR",
    period: window.period,
    period_label: window.label,
    start_date: window.startDate,
    end_date: window.endDate,
    total_spending: summary.total_spending,
    merchants,
    disclaimer: DISCLAIMER,
  };
}

export async function getAccountSummaries(userId) {
  const rows = await ledgerFor(userId);
  return {
    data_source: rows.length > 0 ? DATA_SOURCE : "none",
    synthetic: false,
    currency: "INR",
    accounts: await getAccountSummary(userId, rows),
    disclaimer: DISCLAIMER,
  };
}

/**
 * Compact context used by the browser's financial side panel. It is derived
 * from the same analytics functions as the tools, never calculated in the UI.
 */
export async function getFinancialContext(userId, now = new Date()) {
  const rows = await ledgerFor(userId);
  const state = await dataStateFor(userId, rows, now);
  if (state.transaction_count === 0) {
    return {
      data_source: "none",
      synthetic: false,
      currency: "INR",
      message: NO_DATA_MESSAGE,
      data_state: state,
      overview: null,
      spending: null,
      categories: [],
      accounts: [],
      recent_transactions: [],
    };
  }

  const window = periodWindow("current_month", now);
  const summary = summaryFor(rows, window);
  return {
    data_source: DATA_SOURCE,
    synthetic: false,
    currency: "INR",
    period: window.period,
    period_label: window.label,
    start_date: window.startDate,
    end_date: window.endDate,
    disclaimer: DISCLAIMER,
    data_state: state,
    overview: {
      monthly_income: summary.income,
      monthly_spending: summary.total_spending,
      gross_spending: summary.gross_spending,
      refunds: summary.refund_total,
      monthly_savings: summary.net_savings,
      savings_rate_percent: summary.savings_rate_percent,
      investments: summary.investments,
      top_category: summary.categories[0]?.name ?? null,
      largest_expense: summary.largest_expense,
    },
    spending: {
      total_spending: summary.total_spending,
      transaction_count: summary.spending_transaction_count,
      average_transaction: summary.average_expense,
    },
    categories: summary.categories.slice(0, 5),
    accounts: await getAccountSummary(userId, rows),
    recent_transactions: rows
      .slice(-8)
      .reverse()
      .map(transactionRef),
  };
}

export async function countImportedTransactions(userId) {
  return FinancialTransaction.count({ where: { userId, status: "imported" } });
}

export async function countImports(userId) {
  return StatementImport.count({ where: { userId, status: "imported" } });
}

export async function totalAccountAssets(userId) {
  const accounts = await FinancialAccount.findAll({ where: { userId } });
  return accounts.length;
}

export { emptyPeriodSummary, filterWindow, summaryFor, round2, DISCLAIMER };
