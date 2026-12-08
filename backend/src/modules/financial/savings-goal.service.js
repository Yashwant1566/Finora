import { randomUUID } from "node:crypto";
import { SavingsGoal } from "../../db/models/index.js";
import { ApiError } from "../../middleware/error.js";
import { getIncomeExpenseTrend, round2 } from "./analytics.service.js";
import { isoDate } from "./periods.js";

const DAY_MS = 86_400_000;

function asNumber(value) {
  return Number(value ?? 0);
}

function monthDiff(from, to) {
  const start = new Date(`${from}T00:00:00.000Z`);
  const end = new Date(`${to}T00:00:00.000Z`);
  return (
    (end.getUTCFullYear() - start.getUTCFullYear()) * 12 +
    (end.getUTCMonth() - start.getUTCMonth()) +
    (end.getUTCDate() >= start.getUTCDate() ? 0 : -1)
  );
}

function addMonths(dateString, months) {
  const date = new Date(`${dateString}T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return isoDate(date);
}

function validateTargetDate(value) {
  if (value === undefined) return undefined;
  if (value === null) return null;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
    throw new ApiError(422, "VALIDATION_ERROR", "Target date must use YYYY-MM-DD.");
  }
  const parsed = new Date(`${value}T00:00:00.000Z`);
  if (Number.isNaN(parsed.getTime())) {
    throw new ApiError(422, "VALIDATION_ERROR", "Target date is invalid.");
  }
  return value;
}

function goalDto(goal) {
  return {
    id: goal.id,
    name: goal.name,
    target_amount: round2(goal.targetAmount),
    current_amount: round2(goal.currentAmount),
    currency: goal.currency,
    target_date: goal.targetDate ?? null,
    monthly_contribution:
      goal.monthlyContribution === null ? null : round2(goal.monthlyContribution),
    status: goal.status,
    notes: goal.notes,
    created_at: goal.createdAt?.toISOString?.() ?? null,
    updated_at: goal.updatedAt?.toISOString?.() ?? null,
  };
}

function progressFor(goal, { now, recentAverageSavings = null }) {
  const target = asNumber(goal.targetAmount);
  const current = asNumber(goal.currentAmount);
  const remaining = round2(Math.max(target - current, 0));
  const progress =
    target > 0 ? round2(Math.min((current / target) * 100, 100)) : current >= target ? 100 : 0;
  const today = isoDate(now);
  let monthsRemaining = null;
  let requiredMonthly = null;
  let projectedCompletionDate = null;
  let onTrack = null;
  if (goal.targetDate) {
    monthsRemaining = Math.max(monthDiff(today, goal.targetDate), 0);
    requiredMonthly =
      monthsRemaining > 0 ? round2(remaining / monthsRemaining) : remaining > 0 ? remaining : 0;
    if (goal.monthlyContribution && asNumber(goal.monthlyContribution) > 0) {
      const monthsNeeded = Math.ceil(remaining / asNumber(goal.monthlyContribution));
      projectedCompletionDate = addMonths(today, monthsNeeded);
      onTrack = projectedCompletionDate <= goal.targetDate;
    }
  }
  const scenarioMonths =
    recentAverageSavings && recentAverageSavings > 0 && remaining > 0
      ? Math.ceil(remaining / recentAverageSavings)
      : remaining === 0
        ? 0
        : null;

  let paceStatus = "no_target_date";
  if (goal.status === "completed" || remaining === 0) paceStatus = "completed";
  else if (goal.status === "paused") paceStatus = "paused";
  else if (goal.status === "cancelled") paceStatus = "cancelled";
  else if (goal.targetDate && onTrack === true) paceStatus = "on_track";
  else if (goal.targetDate && onTrack === false) paceStatus = "behind";
  else if (goal.targetDate && onTrack === null) paceStatus = "contribution_not_set";
  else if (!goal.targetDate) paceStatus = "no_target_date";

  return {
    progress_percent: progress,
    remaining_amount: remaining,
    is_complete: remaining === 0,
    target_date: goal.targetDate ?? null,
    months_until_target: monthsRemaining,
    required_monthly_to_meet_target: requiredMonthly,
    projected_completion_date: projectedCompletionDate,
    on_track_for_target_date: onTrack,
    pace_status: paceStatus,
  };
}

function scenarioFor(goal, recentAverageSavings, now) {
  const progress = progressFor(goal, { now, recentAverageSavings });
  const remaining = progress.remaining_amount;
  const monthlySavings = recentAverageSavings === null ? null : round2(recentAverageSavings);
  let months = null;
  if (remaining === 0) months = 0;
  else if (monthlySavings && monthlySavings > 0) months = Math.ceil(remaining / monthlySavings);

  return {
    recent_average_monthly_savings: monthlySavings,
    months_to_target_at_recent_pace: months,
    projected_date_at_recent_pace:
      months === null ? null : addMonths(isoDate(now), months),
    assumption:
      "Illustrative only. It applies the average net savings of recent complete months and assumes that pattern continues; income, expenses and contributions can change.",
    is_guarantee: false,
  };
}

async function loadGoal(userId, goalId) {
  const goal = await SavingsGoal.findOne({ where: { id: goalId, userId } });
  if (!goal) {
    throw new ApiError(404, "SAVINGS_GOAL_NOT_FOUND", "Savings goal not found.");
  }
  return goal;
}

export async function createSavingsGoal({
  userId,
  input,
  confirmed = false,
  now = new Date(),
}) {
  if (!confirmed) {
    throw new ApiError(
      428,
      "SAVINGS_GOAL_CONFIRMATION_REQUIRED",
      "Creating a savings goal requires explicit user confirmation.",
    );
  }
  const targetAmount = Number(input.target_amount);
  if (!Number.isFinite(targetAmount) || targetAmount <= 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "Target amount must be greater than zero.");
  }
  const currentAmount = Number(input.current_amount ?? 0);
  if (!Number.isFinite(currentAmount) || currentAmount < 0) {
    throw new ApiError(422, "VALIDATION_ERROR", "Current amount must be zero or greater.");
  }
  const targetDate = validateTargetDate(input.target_date);
  if (targetDate && targetDate < isoDate(now)) {
    throw new ApiError(422, "VALIDATION_ERROR", "Target date cannot be in the past.");
  }
  const monthlyContribution =
    input.monthly_contribution === null || input.monthly_contribution === undefined
      ? null
      : Number(input.monthly_contribution);
  if (
    monthlyContribution !== null &&
    (!Number.isFinite(monthlyContribution) || monthlyContribution < 0)
  ) {
    throw new ApiError(422, "VALIDATION_ERROR", "Monthly contribution is invalid.");
  }

  const goal = await SavingsGoal.create({
    id: randomUUID(),
    userId,
    name: input.name.trim(),
    targetAmount: round2(targetAmount),
    currentAmount: round2(Math.min(currentAmount, targetAmount)),
    currency: "INR",
    targetDate,
    monthlyContribution:
      monthlyContribution === null ? null : round2(monthlyContribution),
    status: currentAmount >= targetAmount ? "completed" : "active",
    notes: input.notes?.trim() || null,
  });
  return getSavingsGoal(userId, goal.id, now);
}

export async function updateSavingsGoal({
  userId,
  goalId,
  input,
  confirmed = false,
  now = new Date(),
}) {
  if (!confirmed) {
    throw new ApiError(
      428,
      "SAVINGS_GOAL_CONFIRMATION_REQUIRED",
      "Updating a savings goal requires explicit user confirmation.",
    );
  }
  const goal = await loadGoal(userId, goalId);

  if (input.name !== undefined) goal.name = input.name.trim();
  if (input.target_amount !== undefined) {
    const target = Number(input.target_amount);
    if (!Number.isFinite(target) || target <= 0) {
      throw new ApiError(422, "VALIDATION_ERROR", "Target amount must be greater than zero.");
    }
    goal.targetAmount = round2(target);
  }
  if (input.current_amount !== undefined) {
    const current = Number(input.current_amount);
    if (!Number.isFinite(current) || current < 0) {
      throw new ApiError(422, "VALIDATION_ERROR", "Current amount must be zero or greater.");
    }
    goal.currentAmount = round2(current);
  }
  if (input.target_date !== undefined) {
    const targetDate = validateTargetDate(input.target_date);
    if (targetDate && targetDate < isoDate(now)) {
      throw new ApiError(422, "VALIDATION_ERROR", "Target date cannot be in the past.");
    }
    goal.targetDate = targetDate;
  }
  if (input.monthly_contribution !== undefined) {
    if (input.monthly_contribution === null) {
      goal.monthlyContribution = null;
    } else {
      const contribution = Number(input.monthly_contribution);
      if (!Number.isFinite(contribution) || contribution < 0) {
        throw new ApiError(422, "VALIDATION_ERROR", "Monthly contribution is invalid.");
      }
      goal.monthlyContribution = round2(contribution);
    }
  }
  if (input.notes !== undefined) goal.notes = input.notes?.trim() || null;
  if (input.status !== undefined) {
    if (!["active", "paused", "cancelled"].includes(input.status)) {
      throw new ApiError(422, "VALIDATION_ERROR", "Savings goal status is invalid.");
    }
    goal.status = input.status;
  }
  if (asNumber(goal.currentAmount) >= asNumber(goal.targetAmount)) {
    goal.status = "completed";
  } else if (goal.status === "completed") {
    goal.status = "active";
  }

  await goal.save();
  return getSavingsGoal(userId, goal.id, now);
}

export async function getSavingsGoal(userId, goalId, now = new Date()) {
  const goal = await loadGoal(userId, goalId);
  const trend = await getIncomeExpenseTrend(userId, 6, now);
  const recentAverageSavings =
    trend?.totals?.average_monthly_savings ?? null;
  return {
    goal: {
      ...goalDto(goal),
      ...progressFor(goal, { now, recentAverageSavings }),
      scenario: scenarioFor(goal, recentAverageSavings, now),
    },
    data_state: trend?.data_state ?? null,
  };
}

export async function listSavingsGoals(userId, { now = new Date(), status = null } = {}) {
  const where = { userId };
  if (status) where.status = status;
  const goals = await SavingsGoal.findAll({
    where,
    order: [["createdAt", "ASC"]],
  });
  const trend = await getIncomeExpenseTrend(userId, 6, now);
  const recentAverageSavings = trend?.totals?.average_monthly_savings ?? null;
  const rows = goals.map((goal) => ({
    ...goalDto(goal),
    ...progressFor(goal, { now, recentAverageSavings }),
    scenario: scenarioFor(goal, recentAverageSavings, now),
  }));
  return {
    goals: rows,
    summary: {
      total_goals: rows.length,
      active_goals: rows.filter((goal) => goal.status === "active").length,
      completed_goals: rows.filter((goal) => goal.is_complete).length,
      total_target: round2(rows.reduce((sum, goal) => sum + goal.target_amount, 0)),
      total_saved: round2(rows.reduce((sum, goal) => sum + goal.current_amount, 0)),
      overall_progress_percent:
        rows.reduce((sum, goal) => sum + goal.target_amount, 0) > 0
          ? round2(
              (rows.reduce((sum, goal) => sum + goal.current_amount, 0) /
                rows.reduce((sum, goal) => sum + goal.target_amount, 0)) *
                100,
            )
          : 0,
    },
    data_state: trend?.data_state ?? null,
  };
}

export async function deleteSavingsGoalForTests(userId) {
  await SavingsGoal.destroy({ where: { userId } });
}

export { goalDto, progressFor, scenarioFor, DAY_MS };
