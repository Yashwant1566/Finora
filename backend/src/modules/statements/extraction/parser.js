import {
  detectBankProfile,
  profileHeaders,
} from "./bank-profiles.js";
import {
  DATE_TOKEN_SOURCE,
  leadingDateToken,
  parseDateToken,
  parseStatementPeriod,
} from "./dates.js";

const PARSER_VERSION = "1.0.0";
const AMOUNT_REGEX =
  /^[₹Rs.\s]*\(?-?\d[\d,]*(?:\.\d{1,2})?\)?\s*(?:Cr|Dr|CR|DR)?\.?$/;
const AMOUNT_TOKEN_REGEX =
  /[₹Rs.\s]*\(?-?\d[\d,]*(?:\.\d{1,2})?\)?\s*(?:Cr|Dr|CR|DR)?\.?/gi;

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function normalizeText(value) {
  return String(value ?? "").replace(/\s+/g, " ").trim();
}

function tokenizeLine(line) {
  if (Array.isArray(line.items) && line.items.length > 0) {
    const tokens = [];
    for (const item of line.items) {
      const text = String(item.str ?? "");
      const parts = [...text.matchAll(/\S+/g)];
      for (const part of parts) {
        const ratio = text.length > 0 ? part.index / text.length : 0;
        tokens.push({
          text: part[0],
          x: Number(item.x ?? 0) + Number(item.width ?? 0) * ratio,
          width: Math.max(1, Number(item.width ?? text.length) * (part[0].length / Math.max(text.length, 1))),
        });
      }
    }
    return tokens;
  }

  const text = String(line.text ?? "");
  return [...text.matchAll(/\S+/g)].map((match) => ({
    text: match[0],
    x: match.index,
    width: match[0].length,
  }));
}

function headerKind(tokenText, headers) {
  const value = tokenText
    .toLowerCase()
    .replace(/[^a-z/ ]+/g, "")
    .trim();
  if (!value) return null;
  for (const [kind, words] of Object.entries(headers)) {
    if (kind === "date" || kind === "description") continue;
    if (words.some((word) => value === word || value.startsWith(`${word} `))) {
      return kind;
    }
  }
  return null;
}

function detectHeader(line, headers) {
  if (leadingDateToken(line.text)) return null;
  const text = line.text.toLowerCase();
  if (!/date|particular|narration|description/.test(text)) return null;
  if (!/withdraw|debit|deposit|credit|balance/.test(text)) return null;

  const tokens = tokenizeLine(line);
  const columns = {};
  const positional = Array.isArray(line.items) && line.items.length > 0;
  for (const token of tokens) {
    const kind = headerKind(token.text, headers);
    if (kind && columns[kind] === undefined) {
      columns[kind] = token.x;
    }
  }

  return {
    columns,
    // Character offsets in OCR text do not preserve the statement's table
    // geometry, so OCR always uses the generic amount/balance heuristic.
    hasAmountColumns:
      positional &&
      (columns.debit !== undefined ||
        columns.credit !== undefined ||
        columns.balance !== undefined),
  };
}

function amountTokenValue(token) {
  const source = String(token.text ?? "").trim();
  if (!AMOUNT_REGEX.test(source)) return null;
  const marker = /(?:^|[.\s])(cr|dr)\.?$/i.exec(source)?.[1]?.toLowerCase() ?? null;
  const parenthesized = /^\(.*\)$/.test(source);
  let numeric = source
    .replace(/(?:cr|dr)\.?$/i, "")
    .replace(/^(?:₹|rs\.?|inr)\s*/i, "")
    .replace(/[(),\s]/g, "")
    .trim();
  if (!numeric || numeric === "-" || /[^\d.-]/.test(numeric)) return null;
  const value = Number(numeric);
  if (!Number.isFinite(value) || value < 0) return null;
  return {
    value: round2(Math.abs(value)),
    marker,
    negative: parenthesized || /^-/.test(numeric),
    token,
  };
}

function amountTokens(tokens) {
  const results = [];
  tokens.forEach((token, index) => {
    const parsed = amountTokenValue(token);
    if (!parsed) return;
    const lastThree = index >= tokens.length - 3;
    if (!String(token.text).includes(".") && !lastThree) return;
    const next = tokens[index + 1];
    if (!parsed.marker && next && /^(?:dr|cr)\.?$/i.test(next.text)) {
      parsed.marker = next.text.toLowerCase();
    }
    results.push(parsed);
  });
  return results;
}

function withMarkerDirection(parsed) {
  if (parsed.marker === "dr") return "debit";
  if (parsed.marker === "cr") return "credit";
  if (parsed.negative) return "debit";
  return null;
}

function nearestColumn(token, columns) {
  let best = null;
  for (const [kind, x] of Object.entries(columns)) {
    const distance = Math.abs(token.x - x);
    if (!best || distance < best.distance) best = { kind, distance };
  }
  return best;
}

function descriptionFrom(tokens) {
  const description = tokens
    .filter((token) => !amountTokenValue(token))
    .filter((token) => !/^(?:dr|cr|inr|rs|₹)\.?$/i.test(token.text))
    .map((token) => token.text)
    .join(" ")
    .replace(/\s+/g, " ")
    .replace(/^[-/\s]+|[-/\s]+$/g, "")
    .trim();
  return description.slice(0, 500);
}

function tokensAfterDate(tokens, dateRaw) {
  const expected = normalizeText(dateRaw).toLowerCase();
  let accumulated = "";
  for (let index = 0; index < tokens.length; index += 1) {
    accumulated = normalizeText(`${accumulated} ${tokens[index].text}`).toLowerCase();
    if (accumulated === expected) {
      return tokens.slice(index + 1);
    }
    if (accumulated.length > expected.length) break;
  }

  // OCR and some PDFs split the date differently. Fall back to dropping the
  // leading tokens that look like the date's day/month/year components.
  const dateParts = expected.split(/[\/\-\s.,]+/).filter(Boolean);
  let remaining = [...tokens];
  for (const part of dateParts) {
    if (remaining[0] && normalizeText(remaining[0].text).toLowerCase() === part) {
      remaining = remaining.slice(1);
    } else {
      break;
    }
  }
  return remaining.length < tokens.length ? remaining : tokens.slice(1);
}

function summaryBalance(text) {
  if (/\bopening\s+bal|\bbalance\s+b\/?f|\bbrought\s+forward|\bopening\s+balance\b/i.test(text)) {
    return "opening";
  }
  if (/\bclosing\s+bal|\bbalance\s+c\/?f|\bcarried\s+forward|\bclosing\s+balance\b/i.test(text)) {
    return "closing";
  }
  return null;
}

function numbersInText(text) {
  const matches = String(text).match(AMOUNT_TOKEN_REGEX) ?? [];
  return matches
    .map((match) => amountTokenValue({ text: match.trim(), x: 0, width: 0 }))
    .filter(Boolean)
    .map((parsed) => parsed.value);
}

function extractAccountNumber(text) {
  const patterns = [
    /(?:a\/c|account|acct)\s*(?:no\.?|number)?\s*[:\-#]?\s*([Xx*•]?[\dXx*•][\dXx*•\s-]{5,26})/i,
    /(?:a\/c|account|acct)\s*(?:no\.?|number)\s*[:\-#]?\s*([\d*Xx•\s-]{6,26})/i,
  ];
  for (const pattern of patterns) {
    const match = pattern.exec(text);
    if (!match) continue;
    const candidate = match[1].trim().split(/\s{2,}/)[0].replace(/[^\dXx*•\s-]/g, "");
    const digits = candidate.replace(/\D/g, "");
    if (digits.length >= 4) return candidate.replace(/\s+/g, "");
  }
  return null;
}

function maskAccount(raw) {
  if (!raw) return null;
  const digits = String(raw).replace(/\D/g, "");
  if (digits.length < 4) return null;
  return `XXXX XXXX ${digits.slice(-4)}`;
}

function inferInstitution(text, profile) {
  if (profile) return profile.name;
  const match = /\b([A-Z][A-Za-z&.]*(?:\s+[A-Z][A-Za-z&.]*){0,4}\s+Bank(?:\s+Limited|\s+Ltd\.?)?)\b/.exec(
    text.slice(0, 4000),
  );
  return match ? normalizeText(match[1]) : "Imported bank account";
}

function detectPeriod(text, referenceYear) {
  const parsed = parseStatementPeriod(text, { referenceYear });
  if (!parsed) return null;
  const start = parseDateToken(parsed.startDate);
  const end = parseDateToken(parsed.endDate);
  if (!start || !end) return null;
  return { startDate: start.iso, endDate: end.iso, ambiguous: parsed.ambiguous };
}

function daysBetween(leftIso, rightIso) {
  return Math.abs(
    (Date.parse(`${leftIso}T00:00:00Z`) - Date.parse(`${rightIso}T00:00:00Z`)) /
      86_400_000,
  );
}

function parsedRow({ date, description, direction, amount, balanceAfter, flags, columnMapped, dateAmbiguous, confidenceBase }) {
  return {
    transactionDate: date,
    description: description || "Bank transaction",
    direction,
    amount: round2(amount),
    signedAmount: round2(direction === "credit" ? amount : -amount),
    balanceAfter: balanceAfter === null || balanceAfter === undefined
      ? null
      : round2(balanceAfter),
    flags: [...new Set(flags)],
    columnMapped,
    dateAmbiguous,
    confidenceBase,
  };
}

function parseTransactionLine(line, columns, headers) {
  const date = leadingDateToken(line.text);
  if (!date) return null;

  const parsedDate = parseDateToken(date.raw);
  if (!parsedDate) return null;

  const summary = summaryBalance(line.text);
  if (summary) return { summary, amount: numbersInText(line.text).at(-1) ?? null };

  const tokens = tokenizeLine(line);
  const rest = tokensAfterDate(tokens, date.raw);
  if (rest.length === 0) return null;

  const amounts = amountTokens(rest);
  if (amounts.length === 0) return null;

  const flags = [];
  let debit = null;
  let credit = null;
  let balance = null;
  let columnMapped = false;

  if (columns?.hasAmountColumns) {
    for (const parsed of amounts) {
      const nearest = nearestColumn(parsed.token, columns.columns);
      if (!nearest || nearest.distance > 160) continue;
      if (nearest.kind === "balance" && balance === null) {
        balance = parsed.value;
        columnMapped = true;
      } else if (nearest.kind === "debit" && debit === null) {
        debit = parsed;
        columnMapped = true;
      } else if (nearest.kind === "credit" && credit === null) {
        credit = parsed;
        columnMapped = true;
      }
    }
  }

  if (debit === null && credit === null && balance === null) {
    if (amounts.length >= 3) {
      debit = amounts[0];
      credit = amounts[1];
      balance = amounts[2].value;
    } else if (amounts.length === 2) {
      if (amounts[0].marker && !amounts[1].marker) {
        if (amounts[0].marker === "dr") debit = amounts[0];
        else credit = amounts[0];
        balance = amounts[1].value;
      } else {
        debit = amounts[0];
        balance = amounts[1].value;
        if (!amounts[0].marker) flags.push("direction_uncertain");
      }
    } else {
      const parsed = amounts[0];
      const markerDirection = withMarkerDirection(parsed);
      if (markerDirection === "credit") credit = parsed;
      else debit = parsed;
      if (!markerDirection && !columnMapped) flags.push("direction_uncertain");
    }
  }

  if (debit && credit && debit.value > 0 && credit.value > 0) {
    flags.push("ambiguous_debit_credit");
    // Choose the larger figure and let the reviewer correct it if necessary.
    if (credit.value > debit.value) debit = null;
    else credit = null;
  }

  let direction;
  let amount;
  if (debit) {
    direction = "debit";
    amount = debit.value;
  } else if (credit) {
    direction = "credit";
    amount = credit.value;
  } else if (balance !== null && amounts.length === 1) {
    // A lone number under the balance column is informational, not a row.
    return null;
  } else {
    return null;
  }

  if (amount === 0) {
    flags.push("zero_amount");
    return null;
  }

  const description = descriptionFrom(rest);
  return parsedRow({
    date: parsedDate.iso,
    description,
    direction,
    amount,
    balanceAfter: balance,
    flags,
    columnMapped,
    dateAmbiguous: parsedDate.ambiguous,
  });
}

function finalizeTransactions(rows, { openingBalance, closingBalance, period, referenceYear }) {
  if (rows.length === 0) {
    return { transactions: rows, openingBalance, closingBalance };
  }

  let decreasing = 0;
  let increasing = 0;
  for (let index = 1; index < rows.length; index += 1) {
    if (rows[index].transactionDate < rows[index - 1].transactionDate) decreasing += 1;
    else increasing += 1;
  }

  if (decreasing > 0 && decreasing > increasing) {
    rows.reverse();
  }

  let previousBalance = openingBalance ?? null;
  let previousDate = null;
  let explicitOpening = openingBalance;

  for (let index = 0; index < rows.length; index += 1) {
    const row = rows[index];
    if (period) {
      if (
        row.transactionDate < period.startDate &&
        daysBetween(row.transactionDate, period.startDate) > 1
      ) {
        row.flags.push("out_of_period");
      }
      if (
        row.transactionDate > period.endDate &&
        daysBetween(row.transactionDate, period.endDate) > 1
      ) {
        row.flags.push("out_of_period");
      }
    }
    if (previousDate && row.transactionDate < previousDate) {
      row.flags.push("out_of_order");
    }
    previousDate = row.transactionDate;
    if (row.dateAmbiguous) row.flags.push("ambiguous_date");

    if (row.balanceAfter !== null && previousBalance !== null) {
      const delta = round2(row.balanceAfter - previousBalance);
      let expected = round2(previousBalance + row.signedAmount);
      const matches = (candidate) => Math.abs(candidate - row.balanceAfter) <= 0.05;

      if (
        Math.abs(Math.abs(delta) - row.amount) <= 0.05 &&
        Math.sign(delta) !== 0 &&
        !row.columnMapped
      ) {
        const inferred = delta > 0 ? "credit" : "debit";
        if (inferred !== row.direction) {
          row.direction = inferred;
          row.signedAmount = round2(
            inferred === "credit" ? row.amount : -row.amount,
          );
          expected = round2(previousBalance + row.signedAmount);
        }
      }

      if (matches(expected)) {
        row.flags = row.flags.filter(
          (flag) => flag !== "direction_uncertain",
        );
      } else {
        const opposite = round2(
          previousBalance +
            (row.direction === "credit" ? -row.amount : row.amount),
        );
        if (!row.columnMapped && matches(opposite)) {
          row.direction = row.direction === "credit" ? "debit" : "credit";
          row.signedAmount = round2(-row.signedAmount);
          row.flags = row.flags.filter(
            (flag) => flag !== "direction_uncertain",
          );
        } else {
          row.flags.push("balance_mismatch");
        }
      }
    } else if (row.balanceAfter === null) {
      row.flags.push("missing_balance");
    }

    if (row.balanceAfter !== null) {
      previousBalance = row.balanceAfter;
    } else if (previousBalance !== null) {
      previousBalance = round2(previousBalance + row.signedAmount);
    }
  }

  if (explicitOpening === null && rows[0].balanceAfter !== null) {
    explicitOpening = round2(rows[0].balanceAfter - rows[0].signedAmount);
  }

  let explicitClosing = closingBalance;
  if (explicitClosing === null && rows.at(-1).balanceAfter !== null) {
    explicitClosing = rows.at(-1).balanceAfter;
  }

  if (explicitOpening !== null) {
    const expected = round2(
      explicitOpening + rows.reduce((sum, row) => sum + row.signedAmount, 0),
    );
    if (explicitClosing === null) explicitClosing = expected;
    else if (Math.abs(expected - explicitClosing) > 0.05) {
      rows.at(-1).flags.push("closing_balance_mismatch");
    }
  }

  for (const row of rows) {
    if (row.balanceAfter !== null && row.flags.includes("balance_mismatch")) {
      row.flags.push("low_confidence");
    }
  }

  return {
    transactions: rows,
    openingBalance: explicitOpening,
    closingBalance: explicitClosing,
  };
}

function confidenceFor(row) {
  let confidence = 0.45;
  if (row.description && row.description !== "Bank transaction") confidence += 0.12;
  if (row.transactionDate) confidence += 0.08;
  if (row.balanceAfter !== null) confidence += 0.15;
  if (row.columnMapped) confidence += 0.15;
  if (row.flags.length === 0) confidence += 0.05;

  const penalties = {
    balance_mismatch: 0.3,
    missing_balance: 0.12,
    ambiguous_date: 0.1,
    ambiguous_debit_credit: 0.12,
    direction_uncertain: 0.08,
    out_of_period: 0.1,
    out_of_order: 0.05,
    closing_balance_mismatch: 0.05,
    zero_amount: 0.2,
  };
  for (const flag of row.flags) {
    confidence -= penalties[flag] ?? 0;
  }
  return Math.max(0.3, Math.min(0.99, round2(confidence)));
}

function reconciliationFor({ openingBalance, closingBalance, transactions }) {
  if (openingBalance === null || closingBalance === null) {
    return { status: "unavailable", difference: null };
  }
  const expected = round2(
    openingBalance + transactions.reduce((sum, row) => sum + row.signedAmount, 0),
  );
  const difference = round2(closingBalance - expected);
  return {
    status: Math.abs(difference) <= 0.05 ? "balanced" : "mismatch",
    difference,
  };
}

/**
 * Deterministic statement parser. Works on positioned digital text and on
 * plain OCR text; no LLM is involved and every correction remains reviewable.
 */
export function parseStatementLayout(layout, { extractionMethod = "digital_text" } = {}) {
  const pages = layout?.pages ?? [];
  const text = pages
    .map((page) => page.lines.map((line) => line.text).join("\n"))
    .join("\n");

  const profile = detectBankProfile(text);
  const headers = profileHeaders(profile);
  const period = detectPeriod(text, new Date().getUTCFullYear());
  const referenceYear = period?.endDate
    ? Number(period.endDate.slice(0, 4))
    : undefined;

  const warnings = new Map();
  const warn = (code, count = 1) => {
    warnings.set(code, (warnings.get(code) ?? 0) + count);
  };

  let openingBalance = null;
  let closingBalance = null;
  let headerFound = false;
  const rows = [];

  for (const page of pages) {
    let columns = null;
    for (const line of page.lines) {
      const header = detectHeader(line, headers);
      if (header) {
        columns = header;
        headerFound = true;
        continue;
      }

      const summary = summaryBalance(line.text);
      if (summary) {
        const amount = numbersInText(line.text).at(-1);
        if (amount === undefined) continue;
        if (summary === "opening" && openingBalance === null) openingBalance = amount;
        if (summary === "closing" && closingBalance === null) closingBalance = amount;
        continue;
      }

      const leading = leadingDateToken(line.text);
      if (!leading) continue;

      const parsed = parseTransactionLine(line, columns, headers);
      if (!parsed) {
        if (/\d/.test(leading.rest) && leading.rest.trim().length > 0) {
          warn("unparsed_date_rows");
        }
        continue;
      }
      if (parsed.summary) {
        if (parsed.summary === "opening" && openingBalance === null) {
          openingBalance = parsed.amount;
        }
        if (parsed.summary === "closing" && closingBalance === null) {
          closingBalance = parsed.amount;
        }
        continue;
      }
      rows.push(parsed);
    }
  }

  const finalized = finalizeTransactions(rows, {
    openingBalance,
    closingBalance,
    period,
    referenceYear,
  });

  const transactions = finalized.transactions.map((row, index) => {
    if (row.flags.includes("missing_balance")) row.flags.push("low_confidence");
    const confidence = confidenceFor(row);
    if (confidence < 0.7 && !row.flags.includes("low_confidence")) {
      row.flags.push("low_confidence");
    }
    return {
      rowIndex: index,
      transactionDate: row.transactionDate,
      description: row.description,
      direction: row.direction,
      amount: row.amount,
      signedAmount: row.signedAmount,
      balanceAfter: row.balanceAfter,
      confidence,
      flags: [...new Set(row.flags)],
      extractionMethod,
    };
  });

  if (!headerFound) warn("header_not_detected");
  if (transactions.length === 0) warn("no_transactions_found");
  if (period?.ambiguous) warn("ambiguous_statement_period");

  const dates = transactions.map((row) => row.transactionDate).sort();
  const statementStartDate = period?.startDate ?? dates[0] ?? null;
  const statementEndDate = period?.endDate ?? dates.at(-1) ?? null;
  const reconciliation = reconciliationFor({
    openingBalance: finalized.openingBalance,
    closingBalance: finalized.closingBalance,
    transactions,
  });

  return {
    parserVersion: PARSER_VERSION,
    extractionMethod,
    profileKey: profile?.key ?? null,
    institutionName: inferInstitution(text, profile),
    accountNumber: extractAccountNumber(text),
    accountNumberMasked: maskAccount(extractAccountNumber(text)),
    currency: "INR",
    statementStartDate,
    statementEndDate,
    openingBalance: finalized.openingBalance,
    closingBalance: finalized.closingBalance,
    reconciliation,
    headerFound,
    transactions,
    warnings: [...warnings.entries()].map(([code, count]) => ({ code, count })),
  };
}

export function layoutFromOcrText(text, pageCount = 1) {
  const pageTexts = String(text ?? "").split(/\f/);
  return {
    pageCount,
    pages: pageTexts.map((pageText, index) => ({
      pageNumber: index + 1,
      lines: pageText
        .split(/\r?\n/)
        .map((line) => ({ text: normalizeText(line), items: null }))
        .filter((line) => line.text.length > 0),
      characters: pageText.length,
    })),
    characters: String(text ?? "").length,
  };
}

export const STATEMENT_PARSER_VERSION = PARSER_VERSION;
export { DATE_TOKEN_SOURCE };
