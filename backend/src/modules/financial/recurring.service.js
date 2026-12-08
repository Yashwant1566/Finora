import {
  asNumber,
  categoryNameFor,
  isInvestmentTransaction,
  isRefundTransaction,
  isTransferTransaction,
  loadAllIntelligenceTransactions,
  transactionRef,
} from "./transaction-intelligence.service.js";
import { DATA_SOURCE, DISCLAIMER } from "./analytics.service.js";
import { isoDate } from "./periods.js";
import {
  isKnownRecurringMerchant,
  isKnownSubscriptionMerchant,
} from "../intelligence/merchant-rules.js";

const CADENCES = Object.freeze([
  { name: "weekly", min: 5, max: 9, monthly_factor: 4.33 },
  { name: "monthly", min: 20, max: 40, monthly_factor: 1 },
  { name: "quarterly", min: 75, max: 105, monthly_factor: 1 / 3 },
  { name: "yearly", min: 330, max: 400, monthly_factor: 1 / 12 },
]);

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function median(values) {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((left, right) => left - right);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0
    ? (sorted[middle - 1] + sorted[middle]) / 2
    : sorted[middle];
}

function daysBetween(left, right) {
  return Math.round(
    (new Date(`${right}T00:00:00.000Z`) - new Date(`${left}T00:00:00.000Z`)) /
      86_400_000,
  );
}

function addDays(dateString, days) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return isoDate(date);
}

function addMonths(dateString, months) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  const day = date.getUTCDate();
  const target = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + months, 1),
  );
  const lastDay = new Date(
    Date.UTC(target.getUTCFullYear(), target.getUTCMonth() + 1, 0),
  ).getUTCDate();
  target.setUTCDate(Math.min(day, lastDay));
  return isoDate(target);
}

/**
 * A monthly subscription recurs on the same calendar day next month, not after
 * a rounded average number of days. Calendar arithmetic keeps the day stable
 * across 30/31-day months and month-end dates.
 */
function nextExpectedDate(dateString, cadence) {
  if (cadence.name === "weekly") return addDays(dateString, 7);
  if (cadence.name === "monthly") return addMonths(dateString, 1);
  if (cadence.name === "quarterly") return addMonths(dateString, 3);
  if (cadence.name === "yearly") return addMonths(dateString, 12);
  return addDays(dateString, Math.round(cadence.average_interval_days));
}

function cadenceFor(intervals) {
  const average = intervals.reduce((sum, interval) => sum + interval, 0) / intervals.length;
  const matched = CADENCES.find(
    (cadence) => average >= cadence.min && average <= cadence.max,
  );
  if (!matched) return null;
  const tolerance = matched.name === "monthly" ? 7 : 12;
  if (intervals.some((interval) => Math.abs(interval - average) > tolerance)) {
    return null;
  }
  return { ...matched, average_interval_days: Math.round(average * 10) / 10 };
}

function recurringKindFor(transaction) {
  const hint = transaction.metadata?.classification?.recurring_hint;
  if (hint) return hint;
  if (
    isKnownSubscriptionMerchant(transaction.merchantKey) ||
    transaction.category?.slug === "entertainment"
  ) {
    return "subscription";
  }
  if (/emi|loan|instal?ment/i.test(transaction.description ?? "")) return "emi";
  if (transaction.financialRole === "income") return "income";
  if (["housing", "utilities", "fees"].includes(transaction.category?.slug)) {
    return "bill";
  }
  return "regular";
}

function groupKey(transaction) {
  const merchant = transaction.merchantKey ?? transaction.normalizedDescription ?? "unknown";
  return `${transaction.direction}:${merchant}`;
}

function detectGroup(transactions, { now, includeIncome }) {
  if (transactions.length < 2) return null;
  const sample = transactions[0];
  if (!includeIncome && sample.direction === "credit") return null;
  if (sample.direction === "credit" && sample.financialRole !== "income") return null;
  if (isTransferTransaction(sample) || isRefundTransaction(sample)) return null;
  if (sample.direction === "debit" && isInvestmentTransaction(sample)) return null;

  const sorted = [...transactions].sort((left, right) =>
    left.transactionDate.localeCompare(right.transactionDate),
  );
  const intervals = [];
  for (let index = 1; index < sorted.length; index += 1) {
    intervals.push(daysBetween(sorted[index - 1].transactionDate, sorted[index].transactionDate));
  }
  if (intervals.length === 0 || intervals.some((interval) => interval < 4)) return null;
  const cadence = cadenceFor(intervals);
  if (!cadence) return null;

  const amounts = sorted.map((row) => asNumber(row.amount));
  const averageAmount = amounts.reduce((sum, amount) => sum + amount, 0) / amounts.length;
  const variance =
    averageAmount > 0
      ? Math.sqrt(
          amounts.reduce((sum, amount) => sum + (amount - averageAmount) ** 2, 0) /
            amounts.length,
        ) / averageAmount
      : 0;
  const known = isKnownRecurringMerchant(sample.merchantKey);
  if (amounts.length < 3 && variance > 0.08 && !known) return null;
  if (variance > 0.35) return null;

  const last = sorted.at(-1);
  const nextExpected = nextExpectedDate(last.transactionDate, cadence);
  const daysUntilNext = daysBetween(isoDate(now), nextExpected);
  const status =
    last.transactionDate < addDays(isoDate(now), -Math.round(cadence.average_interval_days * 1.75))
      ? "possibly_ended"
      : "active";
  const kind = recurringKindFor(sample);
  const typicalAmount = round2(median(amounts));
  const confidence = Math.min(
    0.99,
    round2(
      0.55 +
        Math.min(sorted.length, 6) * 0.06 +
        (known ? 0.15 : 0) +
        (variance <= 0.05 ? 0.1 : 0.04),
    ),
  );

  return {
    merchant_key: sample.merchantKey,
    merchant_name: sample.merchantName ?? sample.merchantKey,
    category: categoryNameFor(sample),
    kind,
    direction: sample.direction,
    cadence: cadence.name,
    average_interval_days: cadence.average_interval_days,
    typical_amount: typicalAmount,
    latest_amount: round2(amounts.at(-1)),
    monthly_equivalent: round2(typicalAmount * cadence.monthly_factor),
    currency: "INR",
    occurrence_count: sorted.length,
    first_seen: sorted[0].transactionDate,
    last_seen: last.transactionDate,
    next_expected_date: nextExpected,
    days_until_next: daysUntilNext,
    status,
    amount_variability_percent:
      averageAmount > 0 ? round2((variance * 100)) : 0,
    confidence,
    is_subscription: kind === "subscription",
    is_emi: kind === "emi",
    is_income: kind === "income",
    transaction_refs: sorted.slice(-6).map(transactionRef),
    calculation: {
      method: "same merchant, stable amount, regular date interval",
      occurrences: sorted.length,
      interval_median_days: round2(median(intervals)),
      amount_median: typicalAmount,
    },
  };
}

export async function detectRecurringPayments(
  userId,
  { lookbackMonths = 6, includeIncome = true, now = new Date() } = {},
) {
  const rows = await loadAllIntelligenceTransactions(userId);
  const cutoff = new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - lookbackMonths, now.getUTCDate()),
  );
  const cutoffDate = isoDate(cutoff);
  const scoped = rows.filter(
    (row) =>
      row.transactionDate >= cutoffDate &&
      !row.isDuplicate &&
      !isTransferTransaction(row) &&
      !isRefundTransaction(row) &&
      (row.direction === "debit" || (includeIncome && row.financialRole === "income")),
  );

  const groups = new Map();
  for (const row of scoped) {
    const key = groupKey(row);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(row);
  }

  const recurring = [...groups.values()]
    .map((transactions) => detectGroup(transactions, { now, includeIncome }))
    .filter(Boolean)
    .sort((left, right) => {
      if (left.kind === "income" && right.kind !== "income") return 1;
      if (right.kind === "income" && left.kind !== "income") return -1;
      return right.monthly_equivalent - left.monthly_equivalent;
    });

  const active = recurring.filter((item) => item.status === "active");
  const sum = (items) =>
    round2(items.reduce((total, item) => total + item.monthly_equivalent, 0));
  const subscriptions = active.filter((item) => item.is_subscription);
  const emis = active.filter((item) => item.is_emi);
  const income = active.filter((item) => item.is_income);
  const bills = active.filter(
    (item) => !item.is_subscription && !item.is_emi && !item.is_income,
  );

  return {
    data_source: rows.length > 0 ? DATA_SOURCE : "none",
    synthetic: false,
    currency: "INR",
    period_label: `Last ${lookbackMonths} months`,
    start_date: cutoffDate,
    end_date: isoDate(now),
    as_of: isoDate(now),
    disclaimer: DISCLAIMER,
    message:
      rows.length === 0
        ? "Upload and confirm a bank statement to detect recurring payments."
        : null,
    recurring_payments: recurring,
    summary: {
      detected_count: recurring.length,
      active_count: active.length,
      subscription_monthly_total: sum(subscriptions),
      emi_monthly_total: sum(emis),
      bill_monthly_total: sum(bills),
      income_monthly_total: sum(income),
      committed_monthly_total: sum([...subscriptions, ...emis, ...bills]),
      subscription_count: subscriptions.length,
      emi_count: emis.length,
      regular_income_count: income.length,
    },
    calculation: {
      lookback_months: lookbackMonths,
      method: "repeated merchant amounts at a regular cadence over at least two occurrences",
      references_are_transaction_ids: true,
    },
  };
}

export function recurringFreshness(result, now = new Date()) {
  return {
    generated_at: now.toISOString(),
    valid_until: new Date(now.getTime() + 30 * 60 * 1000).toISOString(),
    stale: false,
    source_transaction_count: result.recurring_payments.reduce(
      (count, item) => count + item.occurrence_count,
      0,
    ),
  };
}
