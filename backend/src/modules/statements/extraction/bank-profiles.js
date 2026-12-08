/**
 * Bank profiles supply display names and extra header vocabulary. The parser is
 * deterministic for every bank; profiles never invoke an LLM and never change
 * the security or validation pipeline.
 */
export const BANK_PROFILES = Object.freeze([
  {
    key: "hdfc",
    name: "HDFC Bank",
    pattern: /\bhdfc\b/i,
    debitHeaders: ["withdrawal amt", "withdrawal", "debit"],
    creditHeaders: ["deposit amt", "deposit", "credit"],
    balanceHeaders: ["closing balance", "balance"],
  },
  {
    key: "icici",
    name: "ICICI Bank",
    pattern: /\bicici\b/i,
    debitHeaders: ["withdrawal amount", "withdrawal", "debit"],
    creditHeaders: ["deposit amount", "deposit", "credit"],
    balanceHeaders: ["balance"],
  },
  {
    key: "sbi",
    name: "State Bank of India",
    pattern: /\bsbi\b|state bank of india/i,
    debitHeaders: ["debit", "withdrawal"],
    creditHeaders: ["credit", "deposit"],
    balanceHeaders: ["balance"],
  },
  {
    key: "axis",
    name: "Axis Bank",
    pattern: /\baxis bank\b/i,
    debitHeaders: ["debit", "withdrawal"],
    creditHeaders: ["credit", "deposit"],
    balanceHeaders: ["balance"],
  },
  {
    key: "kotak",
    name: "Kotak Mahindra Bank",
    pattern: /\bkotak\b/i,
    debitHeaders: ["debit", "withdrawal"],
    creditHeaders: ["credit", "deposit"],
    balanceHeaders: ["balance"],
  },
  {
    key: "yes",
    name: "YES Bank",
    pattern: /\byes bank\b/i,
    debitHeaders: ["debit", "withdrawal"],
    creditHeaders: ["credit", "deposit"],
    balanceHeaders: ["balance"],
  },
]);

export const GENERIC_HEADERS = Object.freeze({
  date: ["date", "txn date", "tran date", "transaction date", "value date"],
  description: [
    "narration",
    "description",
    "particulars",
    "details",
    "transaction",
    "remarks",
  ],
  debit: ["withdrawal", "withdrawal amt", "debit", "debit amount", "dr"],
  credit: ["deposit", "deposit amt", "credit", "credit amount", "cr"],
  balance: ["balance", "closing balance", "running balance"],
});

export function detectBankProfile(text) {
  const source = String(text ?? "").slice(0, 4000);
  return BANK_PROFILES.find((profile) => profile.pattern.test(source)) ?? null;
}

export function profileHeaders(profile) {
  return {
    date: [...GENERIC_HEADERS.date],
    description: [...GENERIC_HEADERS.description],
    debit: [...new Set([...(profile?.debitHeaders ?? []), ...GENERIC_HEADERS.debit])],
    credit: [
      ...new Set([...(profile?.creditHeaders ?? []), ...GENERIC_HEADERS.credit]),
    ],
    balance: [
      ...new Set([...(profile?.balanceHeaders ?? []), ...GENERIC_HEADERS.balance]),
    ],
  };
}
