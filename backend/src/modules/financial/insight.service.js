import {
  getCategoryBreakdown,
  getExpenseSummary,
  getFinancialOverview,
  getIncomeExpenseTrend,
  round2,
} from "./analytics.service.js";
import { detectRecurringPayments } from "./recurring.service.js";
import { listBudgets } from "./budget.service.js";
import { listSavingsGoals } from "./savings-goal.service.js";
import { financialLedgerFingerprint } from "./financial-memory.service.js";
import { percentChange } from "./periods.js";

function insight({
  id,
  type,
  category,
  title,
  detail,
  severity = "info",
  period,
  evidence,
  recommendation = null,
}) {
  return {
    id,
    type,
    category,
    title,
    detail,
    severity,
    period,
    evidence: {
      ...evidence,
      derivation:
        evidence?.derivation ??
        "Calculated by the backend from confirmed imported transactions.",
      references_are_transaction_ids: Boolean(evidence?.transaction_ids?.length),
    },
    ...(recommendation
      ? {
          recommendation: {
            ...recommendation,
            is_guarantee: false,
            disclaimer:
              "A suggestion based on the observed pattern, not a prediction or guarantee.",
          },
        }
      : {}),
  };
}

export async function generateFinancialInsights(userId, now = new Date()) {
  const [overview, current, previous, trend, recurring, budgets, goals, fingerprint] =
    await Promise.all([
      getFinancialOverview(userId, now),
      getExpenseSummary(userId, "current_month", now),
      getExpenseSummary(userId, "last_month", now),
      getIncomeExpenseTrend(userId, 6, now),
      detectRecurringPayments(userId, { lookbackMonths: 6, now }),
      listBudgets(userId, { limit: 2, now }),
      listSavingsGoals(userId, { now }),
      financialLedgerFingerprint(userId),
    ]);

  if (overview.data_source === "none" || !current.summary) {
    return {
      data_source: "none",
      synthetic: false,
      currency: "INR",
      generated_at: now.toISOString(),
      period: null,
      insights: [],
      message:
        "Financial insights will appear after at least one bank statement is imported and confirmed.",
      detected_patterns: [],
      recommendations: [],
      data_state: overview.data_state ?? null,
    };
  }

  const insights = [];
  const period = {
    key: current.period,
    label: current.period_label,
    start_date: current.start_date,
    end_date: current.end_date,
  };
  const previousPeriod = {
    key: previous.period,
    label: previous.previous_period_label ?? previous.period_label,
    start_date: previous.previous_start_date,
    end_date: previous.previous_end_date,
  };

  if (previous.total_spending > 0) {
    const difference = round2(current.total_spending - previous.total_spending);
    const change = percentChange(current.total_spending, previous.total_spending);
    if (Math.abs(change) >= 10) {
      const increased = difference > 0;
      insights.push(
        insight({
          id: `spending-change-${current.period}`,
          type: "detected",
          category: "spending",
          title: increased ? "Monthly spending increased" : "Monthly spending decreased",
          detail: `Net spending was ₹${current.total_spending.toLocaleString("en-IN")} in ${current.period_label}, ${
            increased ? "up" : "down"
          } ${Math.abs(change)}% from ${previousPeriod.label}.`,
          severity: increased ? "warning" : "positive",
          period,
          evidence: {
            current_total: current.total_spending,
            previous_total: previous.total_spending,
            difference,
            percent_change: change,
            calculation: "current period net spending minus previous period net spending",
            transaction_ids: current.largest_expenses?.map((item) => item.transaction_id) ?? [],
          },
          recommendation: increased
            ? {
                action: "Review the largest categories before the next billing cycle.",
                category_slug: current.summary.categories[0]?.slug ?? null,
                suggested_step: current.summary.categories[0]
                  ? `Set a monthly limit for ${current.summary.categories[0].name}.`
                  : null,
              }
            : null,
        }),
      );
    }
  }

  const categories = await getCategoryBreakdown(userId, "current_month", 10, now);
  const topIncrease = [...(categories.categories ?? [])]
    .filter((category) => category.previous_amount > 0 && category.difference > 0)
    .sort((left, right) => right.difference - left.difference)[0];
  if (topIncrease && topIncrease.percent_change >= 20) {
    insights.push(
      insight({
        id: `category-increase-${current.period}-${topIncrease.slug}`,
        type: "detected",
        category: "category",
        title: `${topIncrease.category} spending is rising`,
        detail: `${topIncrease.category} spending rose ${topIncrease.percent_change}% to ₹${topIncrease.amount.toLocaleString("en-IN")} from ₹${topIncrease.previous_amount.toLocaleString("en-IN")} in the comparison period.`,
        severity: "warning",
        period,
        evidence: {
          category_slug: topIncrease.slug,
          current_amount: topIncrease.amount,
          previous_amount: topIncrease.previous_amount,
          difference: topIncrease.difference,
          percent_change: topIncrease.percent_change,
          calculation: "category amount in current period minus previous period amount",
        },
        recommendation: {
          action: `Review ${topIncrease.category} transactions and set a category budget if the increase was not planned.`,
          category_slug: topIncrease.slug,
        },
      }),
    );
  }

  if (recurring.summary?.subscription_count > 0) {
    insights.push(
      insight({
        id: `subscriptions-${current.period}`,
        type: "detected",
        category: "recurring",
        title: "Recurring subscriptions detected",
        detail: `${recurring.summary.subscription_count} subscription${
          recurring.summary.subscription_count === 1 ? "" : "s"
        } total about ₹${recurring.summary.subscription_monthly_total.toLocaleString("en-IN")} per month.`,
        severity: "info",
        period: {
          key: "last_6_months",
          label: recurring.period_label,
          start_date: recurring.start_date,
          end_date: recurring.end_date,
        },
        evidence: {
          method: "repeated merchant and amount with a regular cadence",
          subscription_monthly_total: recurring.summary.subscription_monthly_total,
          recurring_payments: recurring.recurring_payments
            .filter((item) => item.is_subscription)
            .slice(0, 10),
          transaction_ids: recurring.recurring_payments
            .filter((item) => item.is_subscription)
            .flatMap((item) => item.transaction_refs.map((ref) => ref.transaction_id))
            .slice(0, 20),
        },
        recommendation: {
          action: "Review subscriptions you no longer use before the next renewal.",
          suggested_step: "Cancel any subscription that no longer provides value.",
        },
      }),
    );
  }

  if (recurring.summary?.committed_monthly_total > 0 && current.income > 0) {
    const share = round2(
      (recurring.summary.committed_monthly_total / current.income) * 100,
    );
    if (share >= 25) {
      insights.push(
        insight({
          id: `committed-share-${current.period}`,
          type: "detected",
          category: "recurring",
          title: "Committed payments use a large share of income",
          detail: `Detected recurring bills, EMIs and subscriptions total about ${share}% of this month's income.`,
          severity: share >= 40 ? "warning" : "info",
          period,
          evidence: {
            committed_monthly_total: recurring.summary.committed_monthly_total,
            monthly_income: current.income,
            share_percent: share,
            calculation: "recurring monthly equivalents divided by monthly income",
          },
          recommendation: {
            action: "Keep a buffer for fixed commitments before discretionary spending.",
            is_ideation: true,
          },
        }),
      );
    }
  }

  if (current.refund_total > 0) {
    insights.push(
      insight({
        id: `refunds-${current.period}`,
        type: "detected",
        category: "refunds",
        title: "Refunds reduced net spending",
        detail: `₹${current.refund_total.toLocaleString("en-IN")} of refunds or reversals were netted against spending and are not counted as income.`,
        severity: "info",
        period,
        evidence: {
          refund_total: current.refund_total,
          gross_spending: current.gross_spending,
          net_spending: current.total_spending,
          refund_refs: current.refund_refs ?? [],
          transaction_ids: (current.refund_refs ?? []).map((item) => item.transaction_id),
        },
      }),
    );
  }

  const budget = budgets.budgets?.[0];
  if (budget?.alerts?.length > 0) {
    const exceeded = budget.alerts.find((alert) => alert.severity === "exceeded");
    const alert = exceeded ?? budget.alerts[0];
    insights.push(
      insight({
        id: `budget-alert-${budget.id}-${alert.severity}`,
        type: "detected",
        category: "budget",
        title: exceeded ? "Budget exceeded" : "Budget approaching its limit",
        detail: alert.message,
        severity: exceeded ? "warning" : "info",
        period,
        evidence: {
          budget_id: budget.id,
          actual_spending: alert.actual_spending,
          limit_amount: alert.limit_amount,
          utilization_percent: alert.utilization_percent,
          calculation: "actual monthly spending divided by the budget limit",
        },
      }),
    );
  }

  const activeGoal = goals.goals?.find(
    (goal) => goal.status === "active" && !goal.is_complete && goal.target_date,
  );
  if (activeGoal && activeGoal.pace_status === "behind") {
    insights.push(
      insight({
        id: `goal-pace-${activeGoal.id}`,
        type: "detected",
        category: "savings_goal",
        title: "Savings goal pace is behind plan",
        detail: `${activeGoal.name} needs about ₹${activeGoal.required_monthly_to_meet_target?.toLocaleString("en-IN")} per month to reach its target date.`,
        severity: "info",
        period,
        evidence: {
          goal_id: activeGoal.id,
          remaining_amount: activeGoal.remaining_amount,
          months_until_target: activeGoal.months_until_target,
          required_monthly_to_meet_target:
            activeGoal.required_monthly_to_meet_target,
          planned_monthly_contribution: activeGoal.monthly_contribution,
          calculation:
            "remaining amount divided by whole months until the target date",
        },
        recommendation: {
          action: `Increase the monthly contribution or choose a later target date.`,
          scenario: activeGoal.scenario,
        },
      }),
    );
  }

  if (trend.months?.length >= 3) {
    const positiveMonths = trend.months.filter((month) => month.net_savings > 0).length;
    if (positiveMonths === trend.months.length) {
      insights.push(
        insight({
          id: "positive-savings-streak",
          type: "detected",
          category: "savings",
          title: "Positive savings across recent months",
          detail: `Income exceeded expenses in each of the last ${trend.months.length} complete months.`,
          severity: "positive",
          period: {
            key: "last_6_months",
            label: "Recent complete months",
            start_date: trend.months[0].start_date,
            end_date: trend.months.at(-1).end_date,
          },
          evidence: {
            months: trend.months.map((month) => ({
              month: month.month,
              income: month.income,
              spending: month.spending,
              net_savings: month.net_savings,
            })),
            average_monthly_savings: trend.totals.average_monthly_savings,
            calculation: "count of complete months where income exceeded spending",
          },
        }),
      );
    }
  }

  if (insights.length === 0) {
    insights.push(
      insight({
        id: `baseline-${current.period}`,
        type: "detected",
        category: "overview",
        title: "A baseline is being established",
        detail:
          "There are not yet enough complete months to identify a strong spending pattern. Keep importing statements to build a baseline.",
        severity: "info",
        period,
        evidence: {
          imported_transaction_count: overview.data_state?.loaded_transaction_count ?? 0,
          complete_months: trend.months?.length ?? 0,
        },
      }),
    );
  }

  const recommendations = insights
    .filter((item) => item.recommendation)
    .map((item) => ({
      insight_id: item.id,
      category: item.category,
      ...item.recommendation,
      evidence_summary: item.evidence,
    }));

  return {
    data_source: overview.data_source,
    synthetic: false,
    currency: "INR",
    generated_at: new Date().toISOString(),
    as_of: overview.as_of,
    period,
    insights,
    detected_patterns: insights.filter((item) => item.type === "detected"),
    recommendations,
    data_state: overview.data_state,
    calculation: {
      method: "deterministic backend aggregation and pattern detection",
      complete_months_used_for_baseline: trend.months?.length ?? 0,
      current_month_is_partial: true,
      references_are_transaction_ids: true,
    },
    disclaimer:
      "Detected patterns describe the imported data. Recommendations are suggestions, not guarantees or personalised financial advice.",
    source_fingerprint: fingerprint,
  };
}

export function insightFreshness(insights, now = new Date()) {
  return {
    generated_at: now.toISOString(),
    generated_for_period: insights.period,
    stale: false,
    calculation_version: "phase5-v1",
    based_on_transaction_count: insights.data_state?.loaded_transaction_count ?? 0,
  };
}

export { insight };
