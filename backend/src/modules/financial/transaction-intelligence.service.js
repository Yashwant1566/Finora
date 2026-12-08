import { Op } from "sequelize";
import {
  FinancialAccount,
  Transaction as FinancialTransaction,
  TransactionCategory,
} from "../../db/models/index.js";
import { ApiError } from "../../middleware/error.js";
import { ensureUserCategories } from "../statements/category.service.js";
import {
  classifyMerchant,
  normalizeMerchantDescription,
} from "../intelligence/merchant-rules.js";
import {
  financialRoleForCategory,
  recordCategoryCorrection,
} from "../intelligence/classification.service.js";
import { invalidateFinancialSnapshots } from "./financial-memory.service.js";

const REFUND_WINDOW_DAYS = 120;
const TRANSFER_WINDOW_DAYS = 4;
const CURRENCY = "INR";

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

export function asNumber(value) {
  return Number(value ?? 0);
}

export function categorySlugFor(transaction) {
  return transaction.category?.slug ?? null;
}

export function categoryNameFor(transaction) {
  return transaction.category?.name ?? "Uncategorised";
}

export function isTransferTransaction(transaction) {
  return Boolean(
    transaction.isTransfer ||
    transaction.financialRole === "transfer" ||
    categorySlugFor(transaction) === "transfers",
  );
}

export function isRefundTransaction(transaction) {
  return Boolean(
    transaction.isRefund ||
    transaction.financialRole === "refund" ||
    categorySlugFor(transaction) === "refunds",
  );
}

export function isInvestmentTransaction(transaction) {
  return Boolean(
    transaction.financialRole === "investment" ||
    categorySlugFor(transaction) === "investments",
  );
}

export function isIncomeTransaction(transaction) {
  if (isRefundTransaction(transaction) || isTransferTransaction(transaction)) {
    return false;
  }
  if (isInvestmentTransaction(transaction)) return false;
  return (
    transaction.direction === "credit" &&
    (transaction.financialRole === "income" ||
      !transaction.financialRole ||
      ["salary", "other"].includes(categorySlugFor(transaction)))
  );
}

export function isSpendingTransaction(transaction) {
  return (
    transaction.direction === "debit" &&
    !isTransferTransaction(transaction) &&
    !isInvestmentTransaction(transaction) &&
    !isRefundTransaction(transaction)
  );
}

export function transactionRef(transaction) {
  return {
    transaction_id: transaction.id,
    transaction_date: transaction.transactionDate,
    description: String(transaction.description ?? "").slice(0, 120),
    amount: round2(asNumber(transaction.amount)),
    direction: transaction.direction,
    category: categoryNameFor(transaction),
    merchant: transaction.merchantName ?? null,
  };
}

function daysBetween(left, right) {
  const start = new Date(`${left}T00:00:00.000Z`).getTime();
  const end = new Date(`${right}T00:00:00.000Z`).getTime();
  return Math.abs(end - start) / 86_400_000;
}

function merchantKeyFor(transaction) {
  return (
    transaction.merchantKey ||
    classifyMerchant({
      description: transaction.description,
      direction: transaction.direction,
    }).merchantKey
  );
}

/**
 * Backfills deterministic intelligence onto rows imported before Phase 5.
 * Existing user categories always win over a fresh rule classification. The
 * function only writes fields that are missing or provably inconsistent.
 */
export async function enrichImportedTransactions(userId, { transaction } = {}) {
  const [categories, rows] = await Promise.all([
    ensureUserCategories(userId, { transaction }),
    FinancialTransaction.findAll({
      where: { userId, status: "imported" },
      include: [
        { model: TransactionCategory, as: "category", required: false },
      ],
      transaction,
    }),
  ]);

  let updated = 0;
  for (const row of rows) {
    const reason = classifyMerchant({
      description: row.description,
      direction: row.direction,
    });
    const currentSlug = categorySlugFor(row);
    let changed = false;

    if (!row.merchantKey) {
      row.merchantKey = reason.merchantKey;
      changed = true;
    }
    if (!row.merchantName) {
      row.merchantName = reason.merchantName;
      changed = true;
    }
    if (!row.normalizedDescription) {
      row.normalizedDescription = normalizeMerchantDescription(row.description);
      changed = true;
    }
    if (!row.classificationSource) {
      row.classificationSource = row.editedByUser
        ? "manual"
        : reason.classificationSource;
      row.classificationConfidence = row.editedByUser
        ? 1
        : reason.classificationConfidence;
      changed = true;
    }
    if (!row.categoryId && !currentSlug) {
      const category = categories.get(reason.categorySlug);
      if (category) {
        row.categoryId = category.id;
        row.category = category;
        changed = true;
      }
    }

    const resolvedSlug = categorySlugFor(row) ?? reason.categorySlug;
    const transfer = resolvedSlug === "transfers" || reason.isTransfer;
    const refund = resolvedSlug === "refunds" || reason.isRefund;
    const role = financialRoleForCategory(resolvedSlug, row.direction, {
      isTransfer: transfer,
      isRefund: refund,
    });
    if (row.isTransfer !== transfer) {
      row.isTransfer = transfer;
      changed = true;
    }
    if (row.isRefund !== refund) {
      row.isRefund = refund;
      changed = true;
    }
    if (!row.financialRole || row.financialRole !== role) {
      row.financialRole = role;
      changed = true;
    }
    if (changed) {
      await row.save({ transaction });
      updated += 1;
    }
  }

  return updated;
}

/**
 * Links a credit refund/reversal to the most plausible original debit. Only a
 * credit can be linked and the original must precede it. Linking is advisory:
 * spending still nets the refund even when no original can be found.
 */
export async function linkRefundTransactions(
  userId,
  rows,
  { transaction } = {},
) {
  const refunds = rows
    .filter((row) => row.direction === "credit" && isRefundTransaction(row))
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));
  const debits = rows.filter((row) => row.direction === "debit");
  const used = new Set();
  let linked = 0;

  for (const refund of refunds) {
    if (refund.refundOfTransactionId) {
      used.add(refund.refundOfTransactionId);
      continue;
    }
    const refundKey = merchantKeyFor(refund);
    const refundAmount = asNumber(refund.amount);
    const candidates = debits
      .filter((debit) => {
        if (used.has(debit.id)) return false;
        if (debit.transactionDate > refund.transactionDate) return false;
        if (
          daysBetween(debit.transactionDate, refund.transactionDate) >
          REFUND_WINDOW_DAYS
        ) {
          return false;
        }
        if (Math.abs(asNumber(debit.amount) - refundAmount) > 1) return false;
        return merchantKeyFor(debit) === refundKey;
      })
      .sort((a, b) => b.transactionDate.localeCompare(a.transactionDate));

    const original = candidates[0];
    if (!original) continue;
    refund.refundOfTransactionId = original.id;
    used.add(original.id);
    await refund.save({ transaction });
    linked += 1;
  }
  return linked;
}

/**
 * Detects pairs of opposite-direction transfer rows on different accounts. The
 * pair keeps both rows visible for traceability but excludes both from income
 * and spending analytics.
 */
export async function linkInternalTransferPairs(
  userId,
  rows,
  { transaction } = {},
) {
  const transfers = rows
    .filter((row) => isTransferTransaction(row))
    .sort((a, b) => a.transactionDate.localeCompare(b.transactionDate));
  const used = new Set();
  let linked = 0;

  for (const debit of transfers.filter((row) => row.direction === "debit")) {
    if (used.has(debit.id)) continue;
    const candidate = transfers.find((row) => {
      if (row.id === debit.id || used.has(row.id)) return false;
      if (row.direction !== "credit") return false;
      if (row.financialAccountId === debit.financialAccountId) return false;
      if (
        daysBetween(row.transactionDate, debit.transactionDate) >
        TRANSFER_WINDOW_DAYS
      ) {
        return false;
      }
      return Math.abs(asNumber(row.amount) - asNumber(debit.amount)) <= 1;
    });
    if (!candidate) continue;
    used.add(debit.id);
    used.add(candidate.id);
    linked += 1;
  }

  return linked;
}

export async function loadImportedTransactions(
  userId,
  { startDate = null, endDate = null, withAccount = true, transaction } = {},
) {
  const where = { userId, status: "imported" };
  if (startDate || endDate) {
    where.transactionDate = {};
    if (startDate) where.transactionDate[Op.gte] = startDate;
    if (endDate) where.transactionDate[Op.lte] = endDate;
  }

  const include = [
    { model: TransactionCategory, as: "category", required: false },
  ];
  if (withAccount) {
    include.push({
      model: FinancialAccount,
      as: "financialAccount",
      required: false,
    });
  }

  return FinancialTransaction.findAll({
    where,
    include,
    order: [
      ["transactionDate", "ASC"],
      ["rowIndex", "ASC"],
    ],
    transaction,
  });
}

export async function loadAllIntelligenceTransactions(
  userId,
  { transaction } = {},
) {
  const rows = await loadImportedTransactions(userId, { transaction });
  await linkRefundTransactions(userId, rows, { transaction });
  await linkInternalTransferPairs(userId, rows, { transaction });
  return rows;
}

/**
 * Builds a period summary from transaction rows. Refunds reduce spending
 * instead of inflating income; internal transfers and investments are tracked
 * separately so they are never counted as consumption.
 */
export function summarizeTransactionRows(rows, { window = null } = {}) {
  let grossSpending = 0;
  let refundTotal = 0;
  let income = 0;
  let investments = 0;
  let transfers = 0;
  let spendingCount = 0;
  let incomeCount = 0;
  let transferCount = 0;
  let investmentCount = 0;
  const categories = new Map();
  const incomeCategories = new Map();
  const merchants = new Map();
  const debits = [];
  const refunds = [];
  const byId = new Map(rows.map((row) => [row.id, row]));

  for (const row of rows) {
    const amount = asNumber(row.amount);

    if (isTransferTransaction(row)) {
      transfers += amount;
      transferCount += 1;
      continue;
    }

    if (isInvestmentTransaction(row)) {
      investments += row.direction === "debit" ? amount : -amount;
      investmentCount += 1;
      continue;
    }

    if (isRefundTransaction(row) && row.direction === "credit") {
      refundTotal += amount;
      refunds.push(row);
      // A linked refund reduces the category of the purchase it reversed, not
      // a separate "refunds" bucket, so category totals stay truthful.
      const original = row.refundOfTransactionId
        ? byId.get(row.refundOfTransactionId)
        : null;
      const category = original?.category ?? row.category;
      const key = category?.slug ?? "refunds";
      const existing = categories.get(key) ?? {
        slug: key,
        name: category?.name ?? "Refunds & Reversals",
        gross: 0,
        refunds: 0,
        amount: 0,
        count: 0,
      };
      existing.refunds += amount;
      existing.amount = round2(existing.gross - existing.refunds);
      categories.set(key, existing);
      continue;
    }

    if (isIncomeTransaction(row)) {
      income += amount;
      incomeCount += 1;
      const key = categorySlugFor(row) ?? "other";
      const existing = incomeCategories.get(key) ?? {
        slug: key,
        name: categoryNameFor(row),
        amount: 0,
        count: 0,
      };
      existing.amount += amount;
      existing.count += 1;
      incomeCategories.set(key, existing);
      continue;
    }

    if (isSpendingTransaction(row)) {
      grossSpending += amount;
      spendingCount += 1;
      debits.push(row);
      const key = categorySlugFor(row) ?? "other";
      const existing = categories.get(key) ?? {
        slug: key,
        name: categoryNameFor(row),
        gross: 0,
        refunds: 0,
        amount: 0,
        count: 0,
      };
      existing.gross += amount;
      existing.amount = round2(existing.gross - existing.refunds);
      existing.count += 1;
      categories.set(key, existing);

      const merchantKey = merchantKeyFor(row);
      const merchant = merchants.get(merchantKey) ?? {
        key: merchantKey,
        name: row.merchantName ?? merchantKey,
        amount: 0,
        count: 0,
        category: categoryNameFor(row),
      };
      merchant.amount += amount;
      merchant.count += 1;
      merchants.set(merchantKey, merchant);
    }
  }

  const categoryList = [...categories.values()]
    .map((category) => ({
      ...category,
      gross: round2(category.gross),
      refunds: round2(category.refunds),
      amount: round2(category.amount),
    }))
    .filter((category) => category.amount !== 0 || category.count > 0)
    .sort((left, right) => right.amount - left.amount);
  const merchantList = [...merchants.values()]
    .map((merchant) => ({ ...merchant, amount: round2(merchant.amount) }))
    .sort((left, right) => right.amount - left.amount);
  const incomeList = [...incomeCategories.values()]
    .map((category) => ({ ...category, amount: round2(category.amount) }))
    .sort((left, right) => right.amount - left.amount);
  const totalSpending = round2(grossSpending - refundTotal);
  const netSavings = round2(income - totalSpending);
  const savingsRate =
    income > 0
      ? round2((netSavings / income) * 100)
      : totalSpending === 0
        ? 0
        : null;
  const largestExpense = debits
    .slice()
    .sort((left, right) => asNumber(right.amount) - asNumber(left.amount))[0];

  return {
    currency: CURRENCY,
    period: window?.period ?? null,
    period_label: window?.label ?? null,
    start_date: window?.startDate ?? null,
    end_date: window?.endDate ?? null,
    gross_spending: round2(grossSpending),
    refund_total: round2(refundTotal),
    total_spending: totalSpending,
    income: round2(income),
    investments: round2(Math.max(investments, 0)),
    investment_redemptions: round2(Math.max(-investments, 0)),
    transfers: round2(transfers),
    net_savings: netSavings,
    savings_rate_percent: savingsRate,
    transaction_count: rows.length,
    spending_transaction_count: spendingCount,
    income_transaction_count: incomeCount,
    transfer_transaction_count: transferCount,
    investment_transaction_count: investmentCount,
    refund_count: refunds.length,
    average_expense:
      spendingCount > 0 ? round2(grossSpending / spendingCount) : 0,
    categories: categoryList,
    income_categories: incomeList,
    merchants: merchantList,
    largest_expense: largestExpense ? transactionRef(largestExpense) : null,
    largest_merchant: merchantList[0] ?? null,
    transaction_refs: debits.slice(0, 50).map(transactionRef),
    refund_refs: refunds.slice(0, 25).map(transactionRef),
  };
}

export async function getAccountSummary(userId, rows = null) {
  const [accounts, transactionRows] = await Promise.all([
    FinancialAccount.findAll({
      where: { userId },
      order: [["createdAt", "ASC"]],
    }),
    rows
      ? Promise.resolve(rows)
      : loadImportedTransactions(userId, { withAccount: true }),
  ]);

  const summaries = [];
  for (const account of accounts) {
    const accountRows = transactionRows.filter(
      (row) => row.financialAccountId === account.id,
    );
    const summary = summarizeTransactionRows(accountRows);
    const balanceRow = accountRows
      .filter(
        (row) => row.balanceAfter !== null && row.balanceAfter !== undefined,
      )
      .sort((left, right) => {
        const date = right.transactionDate.localeCompare(left.transactionDate);
        return date !== 0 ? date : (right.rowIndex ?? 0) - (left.rowIndex ?? 0);
      })[0];
    summaries.push({
      id: account.id,
      name: account.name,
      institution_name: account.institutionName,
      masked_account_number: account.accountNumberMasked,
      account_type: account.accountType,
      currency: account.currency,
      balance: round2(
        balanceRow
          ? asNumber(balanceRow.balanceAfter)
          : accountRows.reduce(
              (sum, row) => sum + asNumber(row.signedAmount),
              0,
            ),
      ),
      transaction_count: accountRows.length,
      income: summary.income,
      spending: summary.total_spending,
      net_savings: summary.net_savings,
      latest_transaction_date: accountRows.at(-1)?.transactionDate ?? null,
    });
  }
  return summaries;
}

export async function correctImportedTransactionCategory({
  userId,
  transactionId,
  categoryId,
  confirmed = false,
}) {
  if (!confirmed) {
    throw new ApiError(
      428,
      "CATEGORY_CONFIRMATION_REQUIRED",
      "Changing a transaction category requires explicit user confirmation.",
    );
  }
  const row = await FinancialTransaction.findOne({
    where: { id: transactionId, userId, status: "imported" },
    include: [{ model: TransactionCategory, as: "category", required: false }],
  });
  if (!row) {
    throw new ApiError(
      404,
      "TRANSACTION_NOT_FOUND",
      "The imported transaction was not found.",
    );
  }
  const category = await TransactionCategory.findOne({
    where: { id: categoryId, userId },
  });
  if (!category) {
    throw new ApiError(
      422,
      "CATEGORY_NOT_FOUND",
      "The selected category was not found.",
    );
  }

  const before = {
    category_id: row.categoryId,
    category: categoryNameFor(row),
  };
  const reason = classifyMerchant({
    description: row.description,
    direction: row.direction,
  });
  row.categoryId = category.id;
  row.category = category;
  row.merchantKey = row.merchantKey ?? reason.merchantKey;
  row.merchantName = row.merchantName ?? reason.merchantName;
  row.classificationSource = "manual";
  row.classificationConfidence = 1;
  row.isTransfer = category.slug === "transfers";
  row.isRefund = category.slug === "refunds";
  row.financialRole = financialRoleForCategory(category.slug, row.direction, {
    isTransfer: row.isTransfer,
    isRefund: row.isRefund,
  });
  row.editedByUser = true;
  if (!row.validationFlags?.includes("user_corrected")) {
    row.validationFlags = [...(row.validationFlags ?? []), "user_corrected"];
  }
  await row.save();

  await recordCategoryCorrection({
    userId,
    merchantKey: row.merchantKey,
    category,
  });
  await invalidateFinancialSnapshots(userId);

  return {
    transaction: transactionRef(row),
    previous_category: before,
    category: {
      id: category.id,
      name: category.name,
      slug: category.slug,
    },
    classification: {
      source: "manual",
      confidence: 1,
      learned_for_merchant: row.merchantKey,
    },
    snapshots_invalidated: true,
  };
}

export async function hasImportedTransactions(userId) {
  return (
    (await FinancialTransaction.count({
      where: { userId, status: "imported" },
    })) > 0
  );
}

export function emptyPeriodSummary(window = null) {
  return summarizeTransactionRows([], { window });
}

export { REFUND_WINDOW_DAYS, TRANSFER_WINDOW_DAYS, CURRENCY };
