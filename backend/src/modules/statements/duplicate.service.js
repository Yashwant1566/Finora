import { Op } from "sequelize";
import { Transaction } from "../../db/models/index.js";
import { transactionDedupeKey } from "./encryption.js";

/**
 * Duplicate keys ignore bank reference noise but include account, date, exact
 * amount, direction and normalized description. Repeated identical rows within
 * one statement receive occurrence numbers; only the same occurrence from a
 * previously confirmed import counts as a duplicate.
 */
export async function findExistingDedupeOccurrences({
  userId,
  dedupeKeys,
  transaction,
}) {
  if (dedupeKeys.length === 0) return new Map();
  const existing = await Transaction.findAll({
    where: {
      userId,
      status: "imported",
      dedupeKey: { [Op.in]: [...new Set(dedupeKeys)] },
    },
    attributes: ["dedupeKey", "dedupeOccurrence"],
    transaction,
  });

  const occurrences = new Map();
  for (const row of existing) {
    const key = row.dedupeKey;
    if (!occurrences.has(key)) occurrences.set(key, new Set());
    occurrences.get(key).add(row.dedupeOccurrence);
  }
  return occurrences;
}

export function applyDedupeKeys(rows, accountFingerprint) {
  const counts = new Map();
  for (const row of rows) {
    const key = transactionDedupeKey({
      accountFingerprint,
      transactionDate: row.transactionDate,
      direction: row.direction,
      amount: row.amount,
      description: row.description,
    });
    const occurrence = (counts.get(key) ?? 0) + 1;
    counts.set(key, occurrence);
    row.dedupeKey = key;
    row.dedupeOccurrence = occurrence;
  }
  return rows;
}

export function markDuplicates(rows, existingOccurrences) {
  let duplicateCount = 0;
  for (const row of rows) {
    const duplicate = existingOccurrences
      .get(row.dedupeKey)
      ?.has(row.dedupeOccurrence);
    row.isDuplicate = Boolean(duplicate);
    if (duplicate) {
      duplicateCount += 1;
      row.included = false;
      if (!row.flags.includes("duplicate")) row.flags.push("duplicate");
    }
  }
  return duplicateCount;
}
