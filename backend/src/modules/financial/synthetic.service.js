/**
 * Synthetic financial demonstration data for the Phase 3 agent.
 *
 * This module never reads a bank, a Finvu API, or another user's records. Every
 * value is deterministically derived from the authenticated user id and the
 * requested period, and every response is explicitly labelled as synthetic.
 */

const DATA_SOURCE = "synthetic_demo";
const DISCLAIMER =
  "Synthetic demonstration data. No real bank account is connected and no real financial action is performed.";

const CATEGORY_BLUEPRINTS = Object.freeze([
  { name: "Housing", min: 24000, max: 34000, transactions: [1, 2] },
  { name: "Groceries", min: 7000, max: 13000, transactions: [8, 18] },
  { name: "Dining", min: 3000, max: 8000, transactions: [6, 14] },
  { name: "Transport", min: 2500, max: 6500, transactions: [6, 16] },
  { name: "Utilities", min: 2000, max: 5000, transactions: [2, 5] },
  { name: "Shopping", min: 3000, max: 10000, transactions: [3, 9] },
  { name: "Health", min: 1500, max: 6000, transactions: [1, 4] },
  { name: "Entertainment", min: 1000, max: 4000, transactions: [2, 6] },
]);

const PERIODS = Object.freeze(["current_month", "last_month", "last_30_days"]);

function round2(value) {
  return Math.round(value * 100) / 100;
}

function hashString(value) {
  let hash = 2166136261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}

function createRandom(seed) {
  let state = seed >>> 0;
  return () => {
    state += 0x6d2b79f5;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function between(random, min, max) {
  return min + random() * (max - min);
}

function integerBetween(random, min, max) {
  return Math.floor(min + random() * (max - min + 1));
}

function isoDate(value) {
  return value.toISOString().slice(0, 10);
}

function monthLabel(value) {
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(value);
}

function periodWindow(period, now = new Date()) {
  if (!PERIODS.includes(period)) {
    throw new Error(`Unsupported synthetic period: ${period}`);
  }

  const today = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );

  if (period === "current_month") {
    const start = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 1));
    return {
      period,
      start,
      end: today,
      key: isoDate(start),
      label: monthLabel(start),
    };
  }

  if (period === "last_month") {
    const start = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - 1, 1),
    );
    const end = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth(), 0));
    return {
      period,
      start,
      end,
      key: isoDate(start),
      label: monthLabel(start),
    };
  }

  const start = new Date(today);
  start.setUTCDate(start.getUTCDate() - 29);
  return {
    period,
    start,
    end: today,
    key: isoDate(start),
    label: "Last 30 days",
  };
}

function previousPeriod(period) {
  if (period === "current_month") return "last_month";
  if (period === "last_month") return "last_30_days";
  return "last_month";
}

function generatePeriod(userId, period, now = new Date()) {
  const window = periodWindow(period, now);
  const random = createRandom(hashString(`${userId}:${period}:${window.key}`));

  const categories = CATEGORY_BLUEPRINTS.map((blueprint) => {
    const [minTransactions, maxTransactions] = blueprint.transactions;
    return {
      category: blueprint.name,
      amount: round2(between(random, blueprint.min, blueprint.max)),
      transactionCount: integerBetween(random, minTransactions, maxTransactions),
    };
  });

  const totalSpending = round2(
    categories.reduce((sum, category) => sum + category.amount, 0),
  );
  const transactionCount = categories.reduce(
    (sum, category) => sum + category.transactionCount,
    0,
  );
  const monthlyIncome = round2(between(random, 150000, 240000));
  const topCategory = [...categories].sort((a, b) => b.amount - a.amount)[0];

  return {
    ...window,
    categories,
    totalSpending,
    transactionCount,
    monthlyIncome,
    topCategory: topCategory.category,
    averageTransaction:
      transactionCount > 0 ? round2(totalSpending / transactionCount) : 0,
  };
}

function percentChange(current, previous) {
  if (!previous) return 0;
  return round2(((current - previous) / previous) * 100);
}

function basePayload(period) {
  return {
    data_source: DATA_SOURCE,
    synthetic: true,
    currency: "INR",
    period: period.period,
    period_label: period.label,
    start_date: isoDate(period.start),
    end_date: isoDate(period.end),
    disclaimer: DISCLAIMER,
  };
}

export function getFinancialOverview(userId, now = new Date()) {
  const current = generatePeriod(userId, "current_month", now);
  const random = createRandom(hashString(`${userId}:overview`));

  const checking = round2(between(random, 60000, 180000));
  const savings = round2(between(random, 50000, 250000));
  const investments = round2(between(random, 200000, 700000));
  const creditCard = round2(between(random, 10000, 70000));
  const loan = round2(between(random, 0, 150000));

  const accounts = [
    {
      name: "Synthetic checking",
      type: "checking",
      balance: checking,
      currency: "INR",
    },
    {
      name: "Synthetic savings",
      type: "savings",
      balance: savings,
      currency: "INR",
    },
    {
      name: "Synthetic investments",
      type: "investment",
      balance: investments,
      currency: "INR",
    },
    {
      name: "Synthetic credit card",
      type: "credit_card",
      balance: -creditCard,
      currency: "INR",
    },
    {
      name: "Synthetic loan",
      type: "loan",
      balance: -loan,
      currency: "INR",
    },
  ];

  const assets = round2(checking + savings + investments);
  const liabilities = round2(creditCard + loan);
  const netWorth = round2(assets - liabilities);
  const monthlySavings = round2(current.monthlyIncome - current.totalSpending);
  const savingsRate =
    current.monthlyIncome > 0
      ? round2((monthlySavings / current.monthlyIncome) * 100)
      : 0;

  return {
    data_source: DATA_SOURCE,
    synthetic: true,
    currency: "INR",
    as_of: isoDate(current.end),
    period_label: current.label,
    disclaimer: DISCLAIMER,
    overview: {
      net_worth: netWorth,
      assets,
      liabilities,
      monthly_income: current.monthlyIncome,
      monthly_spending: current.totalSpending,
      monthly_savings: monthlySavings,
      savings_rate_percent: savingsRate,
    },
    accounts,
  };
}

export function getExpenseSummary(userId, period, now = new Date()) {
  const current = generatePeriod(userId, period, now);
  const previous = generatePeriod(userId, previousPeriod(period), now);

  return {
    ...basePayload(current),
    total_spending: current.totalSpending,
    transaction_count: current.transactionCount,
    average_transaction: current.averageTransaction,
    top_category: current.topCategory,
    previous_period: previous.period,
    previous_period_label: previous.label,
    previous_period_total: previous.totalSpending,
    change_percent: percentChange(current.totalSpending, previous.totalSpending),
  };
}

export function getCategoryBreakdown(userId, period, limit = 5, now = new Date()) {
  const current = generatePeriod(userId, period, now);
  const sorted = [...current.categories].sort((a, b) => b.amount - a.amount);
  const selected = sorted.slice(0, limit).map((category) => ({
    category: category.category,
    amount: category.amount,
    share_percent:
      current.totalSpending > 0
        ? round2((category.amount / current.totalSpending) * 100)
        : 0,
    transaction_count: category.transactionCount,
  }));

  return {
    ...basePayload(current),
    total_spending: current.totalSpending,
    transaction_count: current.transactionCount,
    categories: selected,
    other_categories: Math.max(sorted.length - selected.length, 0),
  };
}

export function compareSpendingPeriods(
  userId,
  periodA,
  periodB,
  now = new Date(),
) {
  const first = generatePeriod(userId, periodA, now);
  const second = generatePeriod(userId, periodB, now);
  const firstCategories = new Map(
    first.categories.map((category) => [category.category, category.amount]),
  );
  const secondCategories = new Map(
    second.categories.map((category) => [category.category, category.amount]),
  );
  const names = [...new Set([...firstCategories.keys(), ...secondCategories.keys()])];

  const byCategory = names
    .map((name) => {
      const firstAmount = firstCategories.get(name) ?? 0;
      const secondAmount = secondCategories.get(name) ?? 0;
      return {
        category: name,
        period_a_amount: firstAmount,
        period_b_amount: secondAmount,
        difference: round2(firstAmount - secondAmount),
      };
    })
    .sort(
      (left, right) =>
        Math.abs(right.difference) - Math.abs(left.difference),
    );

  const difference = round2(first.totalSpending - second.totalSpending);

  return {
    data_source: DATA_SOURCE,
    synthetic: true,
    currency: "INR",
    as_of: isoDate(first.end),
    disclaimer: DISCLAIMER,
    period_a: {
      period: first.period,
      label: first.label,
      start_date: isoDate(first.start),
      end_date: isoDate(first.end),
      total_spending: first.totalSpending,
      transaction_count: first.transactionCount,
    },
    period_b: {
      period: second.period,
      label: second.label,
      start_date: isoDate(second.start),
      end_date: isoDate(second.end),
      total_spending: second.totalSpending,
      transaction_count: second.transactionCount,
    },
    difference,
    percent_change: percentChange(first.totalSpending, second.totalSpending),
    higher_period:
      first.totalSpending === second.totalSpending
        ? "equal"
        : first.totalSpending > second.totalSpending
          ? "period_a"
          : "period_b",
    by_category: byCategory,
  };
}
