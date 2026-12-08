import {
  compareDatabaseSpendingPeriods,
  getDatabaseAccounts,
  getDatabaseCategoryBreakdown,
  getDatabaseExpenseSummary,
  getDatabaseOverview,
  getDatabaseTransactions,
  hasImportedFinancialData,
} from "./db-financial.service.js";
import {
  compareSpendingPeriods as getSyntheticComparison,
  getCategoryBreakdown as getSyntheticCategoryBreakdown,
  getExpenseSummary as getSyntheticExpenseSummary,
  getFinancialOverview as getSyntheticOverview,
} from "./synthetic.service.js";

const NOT_CONNECTED_MESSAGE =
  "No confirmed bank statement transactions are available for this user. Upload and confirm a statement to use real financial data.";
const CONNECTED_MESSAGE =
  "Financial data is based on transactions the user confirmed from uploaded bank statements.";

/**
 * Financial read facade. Confirmed statement data always wins; synthetic demo
 * data is a clearly labelled development fallback for users with no imports.
 */
export async function getFinancialOverview(userId, now = new Date()) {
  if (await hasImportedFinancialData(userId)) {
    return getDatabaseOverview(userId, now);
  }
  return getSyntheticOverview(userId, now);
}

export async function getExpenseSummary(userId, period, now = new Date()) {
  if (await hasImportedFinancialData(userId)) {
    return getDatabaseExpenseSummary(userId, period, now);
  }
  return getSyntheticExpenseSummary(userId, period, now);
}

export async function getCategoryBreakdown(
  userId,
  period,
  limit = 5,
  now = new Date(),
) {
  if (await hasImportedFinancialData(userId)) {
    return getDatabaseCategoryBreakdown(userId, period, limit, now);
  }
  return getSyntheticCategoryBreakdown(userId, period, limit, now);
}

export async function compareSpendingPeriods(
  userId,
  periodA,
  periodB,
  now = new Date(),
) {
  if (await hasImportedFinancialData(userId)) {
    return compareDatabaseSpendingPeriods(userId, periodA, periodB, now);
  }
  return getSyntheticComparison(userId, periodA, periodB, now);
}

export async function getAccountsSnapshot(userId) {
  if (!(await hasImportedFinancialData(userId))) {
    return {
      connection_status: "not_connected",
      message: NOT_CONNECTED_MESSAGE,
      accounts: [],
    };
  }
  return {
    connection_status: "connected",
    message: CONNECTED_MESSAGE,
    accounts: await getDatabaseAccounts(userId),
  };
}

export async function getTransactionsSnapshot(userId, limit) {
  if (!(await hasImportedFinancialData(userId))) {
    return {
      connection_status: "not_connected",
      message: NOT_CONNECTED_MESSAGE,
      transactions: [],
    };
  }
  return {
    connection_status: "connected",
    message: CONNECTED_MESSAGE,
    transactions: await getDatabaseTransactions(userId, limit),
  };
}

export async function getSpendingSnapshot(userId, period) {
  if (!(await hasImportedFinancialData(userId))) {
    return {
      connection_status: "not_connected",
      message: NOT_CONNECTED_MESSAGE,
      period,
      summary: null,
    };
  }
  return {
    connection_status: "connected",
    message: CONNECTED_MESSAGE,
    period,
    summary: await getDatabaseExpenseSummary(userId, period),
  };
}
