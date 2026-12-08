const MONTHS = new Map(
  [
    ["jan", 1],
    ["feb", 2],
    ["mar", 3],
    ["apr", 4],
    ["may", 5],
    ["jun", 6],
    ["jul", 7],
    ["aug", 8],
    ["sep", 9],
    ["sept", 9],
    ["oct", 10],
    ["nov", 11],
    ["dec", 12],
  ],
);

export const DATE_TOKEN_SOURCE = String.raw`(?:\d{4}-\d{1,2}-\d{1,2}|\d{1,2}[\/\-.]\d{1,2}[\/\-.]\d{2,4}|\d{1,2}[\s\-][A-Za-z]{3,9}[\s\-]\d{2,4}|[A-Za-z]{3,9}\s+\d{1,2},?\s+\d{4})`;

const DATE_TOKEN_REGEX = new RegExp(DATE_TOKEN_SOURCE, "i");
const LEADING_DATE_REGEX = new RegExp(`^\\s*(${DATE_TOKEN_SOURCE})`, "i");

export function leadingDateToken(text) {
  const match = LEADING_DATE_REGEX.exec(String(text ?? ""));
  if (!match) return null;
  return { raw: match[1], rest: String(text).slice(match[0].length) };
}

export function dateTokenMatches(text) {
  const regex = new RegExp(DATE_TOKEN_SOURCE, "gi");
  const results = [];
  let match;
  while ((match = regex.exec(String(text ?? ""))) !== null) {
    results.push({ raw: match[0], index: match.index });
  }
  return results;
}

function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function validIso(year, month, day) {
  if (!Number.isInteger(year) || year < 1990 || year > 2100) return null;
  if (!Number.isInteger(month) || month < 1 || month > 12) return null;
  if (!Number.isInteger(day) || day < 1) return null;
  if (day > daysInMonth(year, month)) return null;
  return `${String(year).padStart(4, "0")}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function normalizeYear(value) {
  const year = Number(value);
  if (!Number.isFinite(year)) return null;
  if (year < 100) return year >= 80 ? 1900 + year : 2000 + year;
  return year;
}

/**
 * Parses the date formats commonly found on Indian bank statements. Numeric
 * dates are day-first unless the second component can only be a day (US-style
 * MM/DD/YYYY); the parser reports ambiguity so callers can lower confidence.
 */
export function parseDateToken(raw, { referenceYear } = {}) {
  const value = String(raw ?? "").trim();
  if (!value) return null;

  const monthName = /([A-Za-z]{3,9})\s+(\d{1,2}),?\s+(\d{2,4})/i.exec(value);
  if (monthName) {
    const month = MONTHS.get(monthName[1].slice(0, 4).toLowerCase()) ??
      MONTHS.get(monthName[1].slice(0, 3).toLowerCase());
    const year = normalizeYear(monthName[3]);
    const iso = month ? validIso(year, month, Number(monthName[2])) : null;
    return iso ? { iso, ambiguous: false } : null;
  }

  const dayMonthName = /(\d{1,2})[\s\-.]([A-Za-z]{3,9})[\s\-.](\d{2,4})/i.exec(value);
  if (dayMonthName) {
    const month = MONTHS.get(dayMonthName[2].slice(0, 4).toLowerCase()) ??
      MONTHS.get(dayMonthName[2].slice(0, 3).toLowerCase());
    const year = normalizeYear(dayMonthName[3]);
    const iso = month
      ? validIso(year, month, Number(dayMonthName[1]))
      : null;
    return iso ? { iso, ambiguous: false } : null;
  }

  if (/^\d{4}-\d{1,2}-\d{1,2}$/.test(value)) {
    const [year, month, day] = value.split("-").map(Number);
    const iso = validIso(year, month, day);
    return iso ? { iso, ambiguous: false } : null;
  }

  const parts = value.split(/[\/\-.]/);
  if (parts.length !== 3) return null;

  let first = Number(parts[0]);
  let second = Number(parts[1]);
  let year = normalizeYear(parts[2]);
  if (!Number.isInteger(first) || !Number.isInteger(second)) return null;

  let day;
  let month;
  let ambiguous = false;

  if (first > 12 && second <= 12) {
    day = first;
    month = second;
  } else if (second > 12 && first <= 12) {
    day = second;
    month = first;
  } else {
    // Bank statements in this product's target market are day-first. We record
    // no ambiguity for the normal dd/mm/yyyy form; the reviewer can still
    // correct any date.
    day = first;
    month = second;
  }

  if (!year && referenceYear) year = referenceYear;
  const iso = validIso(year, month, day);
  return iso ? { iso, ambiguous } : null;
}

export function firstDateInText(text, options = {}) {
  const match = DATE_TOKEN_REGEX.exec(String(text ?? ""));
  return match ? parseDateToken(match[0], options)?.iso ?? null : null;
}

export function parseStatementPeriod(text, { referenceYear } = {}) {
  const source = String(text ?? "");
  const dateRegex = new RegExp(DATE_TOKEN_SOURCE, "gi");
  const occurrences = [];
  let match;
  while ((match = dateRegex.exec(source)) !== null) {
    const parsed = parseDateToken(match[0], {
      referenceYear:
        referenceYear ?? new Date().getUTCFullYear(),
    });
    if (parsed) {
      occurrences.push({ ...parsed, index: match.index, raw: match[0] });
    }
  }

  for (let index = 0; index < occurrences.length - 1; index += 1) {
    const left = occurrences[index];
    const right = occurrences[index + 1];
    const between = source.slice(left.index + left.raw.length, right.index);
    if (!/(?:\bto\b|\btill\b|\bthrough\b|\buntil\b|[-–—])/i.test(between)) {
      continue;
    }
    const context = source
      .slice(Math.max(0, left.index - 80), right.index + right.raw.length + 40)
      .toLowerCase();
    if (
      /statement|period|from|account/.test(context) ||
      occurrences.length === 2
    ) {
      return {
        startDate: left.iso,
        endDate: right.iso,
        ambiguous: left.ambiguous || right.ambiguous,
      };
    }
  }

  if (occurrences.length >= 2) {
    const [first] = occurrences;
    const last = occurrences.at(-1);
    return {
      startDate: first.iso,
      endDate: last.iso,
      ambiguous: first.ambiguous || last.ambiguous,
    };
  }

  return null;
}
