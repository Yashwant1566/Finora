import { Op } from "sequelize";
import {
  FinancialAccount,
  StatementImport,
  Transaction as FinancialTransaction,
  TransactionCategory,
} from "../../db/models/index.js";
import {
  percentChange,
  periodWindow,
  previousPeriod,
  isoDate,
} from "./periods.js";

const DATA_SOURCE = "imported_statements";
const DISCLAIMER =
  "Based on transactions the user confirmed from uploaded bank statements. No bank connection or payment action is involved.";

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function asNumber(value) {
  return Number(value ?? 0);
}

function categoryName(transaction) {
  return transaction.category?.name ?? "Uncategorised";
}

function isTransfer(transaction) {
  return transaction.category?.slug === "transfers";
}

export async function hasImportedFinancialData(userId) {
  const count = await FinancialTransaction.count({
    where: { userId, status: "imported" },
  });
  return count > 0;
}

async function importedTransactionCount(userId) {
  return FinancialTransaction.count({
    where: { userId, status: "imported" },
  });
}

async function importCount(userId) {
  return StatementImport.count({
    where: { userId, status: "imported" },
  });
}

export async function loadPeriodTransactions(userId, window, { transaction } = {}) {
  return FinancialTransaction.findAll({
    where: {
      userId,
      status: "imported",
      transactionDate: {
        [Op.between]: [window.startDate, window.endDate],
      },
    },
    include: [
      { model: TransactionCategory, as: "category", required: false },
    ],
    order: [
      ["transactionDate", "ASC"],
      ["rowIndex", "ASC"],
    ],
    transaction,
  });
}

function summarizeTransactions(transactions) {
  let totalSpending = 0;
  let income = 0;
  let transactionCount = 0;
  const categories = new Map();

  for (const transaction of transactions) {
    if (isTransfer(transaction)) continue;
    const amount = asNumber(transaction.amount);
    if (transaction.direction === "debit") {
      totalSpending += amount;
      transactionCount += 1;
      const name = categoryName(transaction);
      const existing = categories.get(name) ?? { amount: 0, count: 0 };
      existing.amount += amount;
      existing.count += 1;
      categories.set(name, existing);
    } else {
      income += amount;
    }
  }

  const sorted = [...categories.entries()]
    .map(([category, value]) => ({
      category,
      amount: round2(value.amount),
      transaction_count: value.count,
    }))
    .sort((left, right) => right.amount - left.amount);

  return {
    totalSpending: round2(totalSpending),
    income: round2(income),
    transactionCount,
    averageTransaction:
      transactionCount > 0 ? round2(totalSpending / transactionCount) : 0,
    topCategory: sorted[0]?.category ?? "No spending",
    categories: sorted,
  };
}

async function latestAccountBalance(userId, accountId) {
  const latest = await FinancialTransaction.findOne({
    where: {
      userId,
      financialAccountId: accountId,
      status: "imported",
      balanceAfter: { [Op.ne]: null },
    },
    order: [
      ["transactionDate", "DESC"],
      ["rowIndex", "DESC"],
    ],
    attributes: ["balanceAfter"],
  });
  if (latest) return asNumber(latest.balanceAfter);

  const total = await FinancialTransaction.sum("signedAmount", {
    where: { userId, financialAccountId: accountId, status: "imported" },
  });
  return round2(asNumber(total));
}

export async function getDatabaseOverview(userId, now = new Date()) {
  const [accounts, currentTransactions, totalTransactions, imports] =
    await Promise.all([
      FinancialAccount.findAll({
        where: { userId },
        order: [["createdAt", "ASC"]],
      }),
      loadPeriodTransactions(userId, periodWindow("current_month", now)),
      importedTransactionCount(userId),
      importCount(userId),
    ]);

  const accountDtos = [];
  for (const account of accounts) {
    const balance = await latestAccountBalance(userId, account.id);
    accountDtos.push({
      name: account.name,
      type: account.accountType,
      balance: round2(balance),
      currency: account.currency,
      masked_account_number: account.accountNumberMasked,
    });
  }

  const summary = summarizeTransactions(currentTransactions);
  const assets = round2(
    accountDtos
      .filter((account) => account.balance > 0)
      .reduce((sum, account) => sum + account.balance, 0),
  );
  const liabilities = round2(
    Math.abs(
      accountDtos
        .filter((account) => account.balance < 0)
        .reduce((sum, account) => sum + account.balance, 0),
    ),
  );
  const netWorth = round2(assets - liabilities);
  const monthlySavings = round2(summary.income - summary.totalSpending);
  const savingsRate =
    summary.income > 0
      ? round2((monthlySavings / summary.income) * 100)
      : 0;

  const latestDate = currentTransactions.at(-1)?.transactionDate;
  return {
    data_source: DATA_SOURCE,
    synthetic: false,
    currency: "INR",
    as_of: latestDate ?? isoDate(now),
    period_label: periodWindow("current_month", now).label,
    disclaimer: DISCLAIMER,
    imported_transaction_count: totalTransactions,
    import_count: imports,
    overview: {
      net_worth: netWorth,
      assets,
      liabilities,
      monthly_income: summary.income,
      monthly_spending: summary.totalSpending,
      monthly_savings: monthlySavings,
      savings_rate_percent: savingsRate,
    },
    accounts: accountDtos,
  };
}

export async function getDatabaseExpenseSummary(userId, period, now = new Date()) {
  const currentWindow = periodWindow(period, now);
  const previous = previousPeriod(period);
  const previousWindow = periodWindow(previous, now);
  const [currentRows, previousRows, imports, totalTransactions] =
    await Promise.all([
      loadPeriodTransactions(userId, currentWindow),
      loadPeriodTransactions(userId, previousWindow),
      importCount(userId),
      importedTransactionCount(userId),
    ]);

  const current = summarizeTransactions(currentRows);
  const before = summarizeTransactions(previousRows);

  return {
    data_source: DATA_SOURCE,
    synthetic: false,
    currency: "INR",
    period: currentWindow.period,
    period_label: currentWindow.label,
    start_date: currentWindow.startDate,
    end_date: currentWindow.endDate,
    disclaimer: DISCLAIMER,
    imported_transaction_count: totalTransactions,
    import_count: imports,
    total_spending: current.totalSpending,
    transaction_count: current.transactionCount,
    average_transaction: current.averageTransaction,
    top_category: current.topCategory,
    previous_period: previousWindow.period,
    previous_period_label: previousWindow.label,
    previous_period_total: before.totalSpending,
    change_percent: percentChange(current.totalSpending, before.totalSpending),
  };
}

export async function getDatabaseCategoryBreakdown(
  userId,
  period,
  limit = 5,
  now = new Date(),
) {
  const window = periodWindow(period, now);
  const [rows, imports, totalTransactions] = await Promise.all([
    loadPeriodTransactions(userId, window),
    importCount(userId),
    importedTransactionCount(userId),
  ]);
  const summary = summarizeTransactions(rows);
  const selected = summary.categories.slice(0, limit).map((category) => ({
    category: category.category,
    amount: category.amount,
    share_percent:
      summary.totalSpending > 0
        ? round2((category.amount / summary.totalSpending) * 100)
        : 0,
    transaction_count: category.transaction_count,
  }));

  return {
    data_source: DATA_SOURCE,
    synthetic: false,
    currency: "INR",
    period: window.period,
    period_label: window.label,
    start_date: window.startDate,
    end_date: window.endDate,
    disclaimer: DISCLAIMER,
    imported_transaction_count: totalTransactions,
    import_count: imports,
    total_spending: summary.totalSpending,
    transaction_count: summary.transactionCount,
    categories: selected,
    other_categories: Math.max(summary.categories.length - selected.length, 0),
  };
}

function periodSummary(window, summary) {
  return {
    period: window.period,
    label: window.label,
    start_date: window.startDate,
    end_date: window.endDate,
    total_spending: summary.totalSpending,
    transaction_count: summary.transactionCount,
  };
}

export async function compareDatabaseSpendingPeriods(
  userId,
  periodA,
  periodB,
  now = new Date(),
) {
  const windowA = periodWindow(periodA, now);
  const windowB = periodWindow(periodB, now);
  const [rowsA, rowsB, imports, totalTransactions] = await Promise.all([
    loadPeriodTransactions(userId, windowA),
    loadPeriodTransactions(userId, windowB),
    importCount(userId),
    importedTransactionCount(userId),
  ]);
  const first = summarizeTransactions(rowsA);
  const second = summarizeTransactions(rowsB);
  const firstCategories = new Map(
    first.categories.map((category) => [category.category, category.amount]),
  );
  const secondCategories = new Map(
    second.categories.map((category) => [category.category, category.amount]),
  );
  const names = [
    ...new Set([...firstCategories.keys(), ...secondCategories.keys()]),
  ];

  const byCategory = names
    .map((name) => ({
      category: name,
      period_a_amount: firstCategories.get(name) ?? 0,
      period_b_amount: secondCategories.get(name) ?? 0,
      difference: round2(
        (firstCategories.get(name) ?? 0) - (secondCategories.get(name) ?? 0),
      ),
    }))
    .sort(
      (left, right) => Math.abs(right.difference) - Math.abs(left.difference),
    );

  const difference = round2(first.totalSpending - second.totalSpending);
  return {
    data_source: DATA_SOURCE,
    synthetic: false,
    currency: "INR",
    as_of: isoDate(now),
    disclaimer: DISCLAIMER,
    imported_transaction_count: totalTransactions,
    import_count: imports,
    period_a: periodSummary(windowA, first),
    period_b: periodSummary(windowB, second),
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

export async function getDatabaseAccounts(userId) {
  const accounts = await FinancialAccount.findAll({
    where: { userId },
    order: [["createdAt", "ASC"]],
  });
  const result = [];
  for (const account of accounts) {
    result.push({
      id: account.id,
      name: account.name,
      institution_name: account.institutionName,
      masked_account_number: account.accountNumberMasked,
      balance: await latestAccountBalance(userId, account.id),
      currency: account.currency,
    });
  }
  return result;
}

export async function getDatabaseTransactions(userId, limit = 10) {
  const rows = await FinancialTransaction.findAll({
    where: { userId, status: "imported" },
    include: [
      { model: TransactionCategory, as: "category", required: false },
      { model: FinancialAccount, as: "financialAccount", required: false },
    ],
    order: [
      ["transactionDate", "DESC"],
      ["rowIndex", "DESC"],
    ],
    limit,
  });
  return rows.map((row) => ({
    id: row.id,
    transaction_date: row.transactionDate,
    description: row.description,
    amount: asNumber(row.amount),
    direction: row.direction,
    category: categoryName(row),
    masked_account_number: row.financialAccount?.accountNumberMasked ?? null,
  }));
}
