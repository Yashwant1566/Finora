import { createHash, randomUUID } from "node:crypto";
import { Op, UniqueConstraintError } from "sequelize";
import {
  FinancialSnapshot,
  Transaction as FinancialTransaction,
} from "../../db/models/index.js";

export const SNAPSHOT_DATA_SOURCE = "imported_statements";
export const SNAPSHOT_FRESHNESS_MINUTES = 30;

const DISCLAIMER =
  "Derived from transactions the user confirmed from uploaded bank statements. No bank connection or payment action is involved.";

function round2(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function asNumber(value) {
  return Number(value ?? 0);
}

/**
 * The fingerprint intentionally captures ledger identity and aggregate shape.
 * A new import, an edited row, an excluded row or a deleted import changes it,
 * so a cached snapshot cannot silently describe a different ledger.
 */
export async function financialLedgerFingerprint(userId, { transaction } = {}) {
  const sequelize = FinancialTransaction.sequelize;
  const [rows, imports] = await Promise.all([
    FinancialTransaction.findAll({
      where: { userId, status: "imported" },
      attributes: [
        [sequelize.fn("COUNT", sequelize.col("id")), "row_count"],
        [sequelize.fn("MAX", sequelize.col("updated_at")), "last_updated"],
        [sequelize.fn("MAX", sequelize.col("created_at")), "last_created"],
        [sequelize.fn("MAX", sequelize.cast(sequelize.col("id"), "text")), "max_id"],
        [sequelize.fn("MIN", sequelize.col("transaction_date")), "first_date"],
        [sequelize.fn("MAX", sequelize.col("transaction_date")), "last_date"],
        [sequelize.fn("SUM", sequelize.col("signed_amount")), "signed_total"],
      ],
      raw: true,
      transaction,
    }),
    FinancialTransaction.findAll({
      where: { userId, status: "imported" },
      attributes: [
        "statementImportId",
        [sequelize.fn("COUNT", sequelize.col("id")), "row_count"],
      ],
      group: ["statement_import_id"],
      raw: true,
      transaction,
    }),
  ]);

  const ledger = rows[0] ?? {};
  const importShape = imports
    .map((row) => `${row.statement_import_id}:${row.row_count}`)
    .sort()
    .join("|");
  const material = JSON.stringify({
    row_count: asNumber(ledger.row_count),
    last_updated: ledger.last_updated ?? null,
    last_created: ledger.last_created ?? null,
    max_id: ledger.max_id ?? null,
    first_date: ledger.first_date ?? null,
    last_date: ledger.last_date ?? null,
    signed_total: round2(asNumber(ledger.signed_total)),
    import_shape: importShape,
  });

  return createHash("sha256").update(material).digest("hex");
}

export function freshnessMetadata({
  sourceFingerprint,
  now = new Date(),
  freshnessMinutes = SNAPSHOT_FRESHNESS_MINUTES,
}) {
  const validUntil = new Date(now.getTime() + freshnessMinutes * 60 * 1000);
  return {
    generated_at: now.toISOString(),
    valid_until: validUntil.toISOString(),
    source_fingerprint: sourceFingerprint,
    freshness_minutes: freshnessMinutes,
    stale: false,
    calculation_version: "phase5-v1",
  };
}

/**
 * Persists a derived summary. Only aggregates and source references are stored;
 * transactions remain the single ledger of record.
 */
export async function upsertFinancialSnapshot({
  userId,
  snapshotType,
  periodKey,
  periodStart = null,
  periodEnd = null,
  data,
  sourceRefs = {},
  sourceFingerprint = null,
  dataSource = SNAPSHOT_DATA_SOURCE,
  now = new Date(),
  transaction,
}) {
  if (!userId || !snapshotType || !periodKey) {
    throw new Error("userId, snapshotType and periodKey are required.");
  }
  const fingerprint =
    sourceFingerprint ?? (await financialLedgerFingerprint(userId, { transaction }));
  const freshness = freshnessMetadata({ sourceFingerprint: fingerprint, now });

  const existing = await FinancialSnapshot.findOne({
    where: { userId, snapshotType, periodKey },
    transaction,
    lock: transaction ? transaction.LOCK.UPDATE : undefined,
  });

  if (existing) {
    existing.periodStart = periodStart;
    existing.periodEnd = periodEnd;
    existing.data = data;
    existing.dataSource = dataSource;
    existing.sourceRefs = sourceRefs;
    existing.freshness = freshness;
    existing.sourceFingerprint = fingerprint;
    existing.generatedAt = now;
    await existing.save({ transaction });
    return existing;
  }

  try {
    return await FinancialSnapshot.create(
      {
        id: randomUUID(),
        userId,
        snapshotType,
        periodKey,
        periodStart,
        periodEnd,
        data,
        dataSource,
        sourceRefs,
        freshness,
        sourceFingerprint: fingerprint,
        generatedAt: now,
      },
      { transaction },
    );
  } catch (error) {
    // Two parallel reads can miss the same cache entry and race to insert it.
    // The unique key makes that safe; the loser updates the winner's row.
    if (!(error instanceof UniqueConstraintError)) throw error;
    const concurrent = await FinancialSnapshot.findOne({
      where: { userId, snapshotType, periodKey },
      transaction,
    });
    if (!concurrent) throw error;
    concurrent.periodStart = periodStart;
    concurrent.periodEnd = periodEnd;
    concurrent.data = data;
    concurrent.dataSource = dataSource;
    concurrent.sourceRefs = sourceRefs;
    concurrent.freshness = freshness;
    concurrent.sourceFingerprint = fingerprint;
    concurrent.generatedAt = now;
    await concurrent.save({ transaction });
    return concurrent;
  }
}

export async function getFinancialSnapshot({
  userId,
  snapshotType,
  periodKey,
  sourceFingerprint = null,
  now = new Date(),
  transaction,
}) {
  const row = await FinancialSnapshot.findOne({
    where: { userId, snapshotType, periodKey },
    transaction,
  });
  if (!row) return null;

  const fingerprint =
    sourceFingerprint ?? (await financialLedgerFingerprint(userId, { transaction }));
  const validUntil = row.freshness?.valid_until
    ? new Date(row.freshness.valid_until)
    : null;
  const fingerprintMatches = row.sourceFingerprint === fingerprint;
  const notExpired = validUntil ? validUntil.getTime() >= now.getTime() : true;
  if (!fingerprintMatches || !notExpired) return null;

  return row;
}

/**
 * Snapshots are a cache of derived intelligence, never an authority. They are
 * removed whenever a category correction, import confirmation or deletion
 * changes the ledger shape.
 */
export async function invalidateFinancialSnapshots(
  userId,
  { snapshotType = null, transaction } = {},
) {
  const where = { userId };
  if (snapshotType) where.snapshotType = snapshotType;
  return FinancialSnapshot.destroy({ where, transaction });
}

export async function listFinancialSnapshots(userId, { limit = 20 } = {}) {
  return FinancialSnapshot.findAll({
    where: { userId },
    order: [["generatedAt", "DESC"]],
    limit,
  });
}

export async function financialDataState(userId, now = new Date()) {
  const [count, latest, earliest] = await Promise.all([
    FinancialTransaction.count({ where: { userId, status: "imported" } }),
    FinancialTransaction.findOne({
      where: { userId, status: "imported" },
      attributes: ["transactionDate"],
      order: [["transactionDate", "DESC"]],
    }),
    FinancialTransaction.findOne({
      where: { userId, status: "imported" },
      attributes: ["transactionDate"],
      order: [["transactionDate", "ASC"]],
    }),
  ]);

  const latestDate = latest?.transactionDate ?? null;
  const earliestDate = earliest?.transactionDate ?? null;
  const ageDays = latestDate
    ? Math.max(
        0,
        Math.floor(
          (Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()) -
            new Date(`${latestDate}T00:00:00.000Z`).getTime()) /
            86_400_000,
        ),
      )
    : null;

  return {
    transaction_count: count,
    earliest_transaction_date: earliestDate,
    latest_transaction_date: latestDate,
    latest_data_age_days: ageDays,
    data_completeness:
      count === 0 ? "empty" : ageDays !== null && ageDays > 45 ? "outdated" : "current",
    disclaimer: DISCLAIMER,
    checked_at: now.toISOString(),
  };
}

export async function pruneExpiredSnapshots({ now = new Date() } = {}) {
  const cutoff = new Date(now.getTime() - 7 * 24 * 60 * 60 * 1000);
  return FinancialSnapshot.destroy({
    where: { generatedAt: { [Op.lt]: cutoff } },
  });
}
