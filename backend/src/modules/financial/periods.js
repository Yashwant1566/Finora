export const PERIODS = Object.freeze([
  "current_month",
  "last_month",
  "last_30_days",
  "last_3_months",
  "last_6_months",
  "last_12_months",
  "current_year",
  "last_year",
]);

const NAMED_LABELS = Object.freeze({
  last_30_days: "Last 30 days",
  last_3_months: "Last 3 months",
  last_6_months: "Last 6 months",
  last_12_months: "Last 12 months",
  current_year: "This year",
  last_year: "Last year",
});

export function isoDate(value) {
  return value.toISOString().slice(0, 10);
}

export function monthKey(value) {
  return isoDate(value).slice(0, 7);
}

export function monthLabel(value) {
  return new Intl.DateTimeFormat("en-IN", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(value);
}

export function isSupportedPeriod(period) {
  if (PERIODS.includes(period)) return true;
  return /^\d{4}-(?:0[1-9]|1[0-2])$/.test(period) || /^\d{4}$/.test(period);
}

export function periodKeyFor(window) {
  if (window.period.startsWith("month:")) return window.period.slice(6);
  if (window.period.startsWith("year:")) return window.period.slice(5);
  return window.startDate.slice(0, 7);
}

function monthBounds(year, monthIndex) {
  const start = new Date(Date.UTC(year, monthIndex, 1));
  const end = new Date(Date.UTC(year, monthIndex + 1, 0));
  return { start, end };
}

function todayUtc(now) {
  return new Date(
    Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()),
  );
}

function capAtToday(end, today) {
  return end.getTime() > today.getTime() ? today : end;
}

function makeWindow(period, start, end, label) {
  return {
    period,
    start,
    end,
    startDate: isoDate(start),
    endDate: isoDate(end),
    label,
    key: `${isoDate(start)}:${isoDate(end)}`,
  };
}

export function periodWindow(period, now = new Date()) {
  if (!isSupportedPeriod(period)) {
    throw new Error(`Unsupported financial period: ${period}`);
  }

  const today = todayUtc(now);

  if (period === "current_month") {
    const { start } = monthBounds(today.getUTCFullYear(), today.getUTCMonth());
    return makeWindow(period, start, today, monthLabel(start));
  }

  if (period === "last_month") {
    const { start, end } = monthBounds(
      today.getUTCFullYear(),
      today.getUTCMonth() - 1,
    );
    return makeWindow(period, start, end, monthLabel(start));
  }

  if (period === "last_30_days") {
    const start = new Date(today);
    start.setUTCDate(start.getUTCDate() - 29);
    return makeWindow(period, start, today, NAMED_LABELS[period]);
  }

  if (period === "current_year") {
    const start = new Date(Date.UTC(today.getUTCFullYear(), 0, 1));
    return makeWindow(period, start, today, NAMED_LABELS[period]);
  }

  if (period === "last_year") {
    const year = today.getUTCFullYear() - 1;
    return makeWindow(
      period,
      new Date(Date.UTC(year, 0, 1)),
      new Date(Date.UTC(year, 11, 31)),
      NAMED_LABELS[period],
    );
  }

  if (period.startsWith("last_")) {
    const months = Number(period.split("_")[1]);
    const start = new Date(
      Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - (months - 1), 1),
    );
    return makeWindow(period, start, today, NAMED_LABELS[period]);
  }

  const monthMatch = /^(\d{4})-(\d{2})$/.exec(period);
  if (monthMatch) {
    const year = Number(monthMatch[1]);
    const monthIndex = Number(monthMatch[2]) - 1;
    const { start, end } = monthBounds(year, monthIndex);
    const capped =
      year === today.getUTCFullYear() && monthIndex === today.getUTCMonth()
        ? today
        : end;
    return makeWindow(`month:${period}`, start, capped, monthLabel(start));
  }

  const year = Number(period);
  const start = new Date(Date.UTC(year, 0, 1));
  const end =
    year === today.getUTCFullYear() ? today : new Date(Date.UTC(year, 11, 31));
  return makeWindow(`year:${period}`, start, end, String(year));
}

export function previousPeriod(period) {
  if (period === "current_month") return "last_month";
  if (period === "last_month") {
    const now = new Date();
    return shiftMonthKey(now, -2);
  }
  if (period === "last_30_days") return "last_month";
  if (period === "current_year") return "last_year";
  if (period === "last_year") {
    return String(new Date().getUTCFullYear() - 2);
  }
  if (period.startsWith("last_")) return "last_30_days";
  if (/^\d{4}-(?:0[1-9]|1[0-2])$/.test(period)) {
    const [year, month] = period.split("-").map(Number);
    const previous = new Date(Date.UTC(year, month - 2, 1));
    return `${previous.getUTCFullYear()}-${String(
      previous.getUTCMonth() + 1,
    ).padStart(2, "0")}`;
  }
  if (/^\d{4}$/.test(period)) return String(Number(period) - 1);
  return "last_month";
}

function shiftMonthKey(date, offsetMonths) {
  const shifted = new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + offsetMonths, 1),
  );
  return `${shifted.getUTCFullYear()}-${String(
    shifted.getUTCMonth() + 1,
  ).padStart(2, "0")}`;
}

/**
 * Returns the comparison window immediately before the requested window. This
 * is used for month-over-month summaries and avoids treating a partial current
 * month as comparable to a full previous month without labelling it.
 */
export function previousWindow(period, now = new Date()) {
  const current = periodWindow(period, now);
  const today = todayUtc(now);

  if (current.period.startsWith("month:") || current.period.startsWith("year:")) {
    return periodWindow(previousPeriod(period), now);
  }

  if (period === "current_month" || period === "last_month") {
    return periodWindow(previousPeriod(period), now);
  }

  if (period === "last_30_days") {
    const end = new Date(current.start);
    end.setUTCDate(end.getUTCDate() - 1);
    const start = new Date(end);
    start.setUTCDate(start.getUTCDate() - 29);
    return makeWindow("previous_30_days", start, end, "Previous 30 days");
  }

  if (period === "current_year") {
    return periodWindow("last_year", now);
  }

  if (period === "last_year") {
    const year = today.getUTCFullYear() - 2;
    return makeWindow(
      "previous_year",
      new Date(Date.UTC(year, 0, 1)),
      new Date(Date.UTC(year, 11, 31)),
      String(year),
    );
  }

  if (period.startsWith("last_")) {
    const months = Number(period.split("_")[1]);
    const end = new Date(current.start);
    end.setUTCDate(end.getUTCDate() - 1);
    const start = new Date(
      Date.UTC(end.getUTCFullYear(), end.getUTCMonth() - (months - 1), 1),
    );
    return makeWindow(
      `previous_${period}`,
      start,
      end,
      `Previous ${months} months`,
    );
  }

  return periodWindow("last_month", now);
}

export function percentChange(current, previous) {
  if (!previous) return 0;
  return Math.round(((current - previous) / previous) * 10000) / 100;
}

/**
 * Prior complete calendar months, oldest first. Current-month data is excluded
 * from baselines because it is partial.
 */
export function recentCompleteMonths(count, now = new Date()) {
  const today = todayUtc(now);
  const windows = [];
  for (let offset = 1; offset <= count; offset += 1) {
    const { start, end } = monthBounds(
      today.getUTCFullYear(),
      today.getUTCMonth() - offset,
    );
    windows.push(makeWindow(`month:${monthKey(start)}`, start, end, monthLabel(start)));
  }
  return windows.reverse();
}

export function lastMonthKeys(count, now = new Date(), { includeCurrent = false } = {}) {
  const today = todayUtc(now);
  const keys = [];
  const firstOffset = includeCurrent ? 0 : 1;
  for (let offset = firstOffset; offset < count + firstOffset; offset += 1) {
    const date = new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - offset, 1));
    keys.push(monthKey(date));
  }
  return keys.reverse();
}

export function daysInWindow(window) {
  return (
    Math.floor(
      (window.end.getTime() - window.start.getTime()) / 86_400_000,
    ) + 1
  );
}
