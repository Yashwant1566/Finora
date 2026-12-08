import { randomUUID } from "node:crypto";
import {
  CategorizationFeedback,
  TransactionCategory,
} from "../../db/models/index.js";
import {
  classifyMerchant,
  financialRoleForCategory,
  normalizeMerchantDescription,
} from "./merchant-rules.js";

/**
 * Loads the user's merchant corrections once per batch. Corrections are scoped
 * to the authenticated user and are never shared across accounts.
 */
export async function loadCategorizationFeedback(userId, { transaction } = {}) {
  const rows = await CategorizationFeedback.findAll({
    where: { userId },
    transaction,
  });
  return new Map(rows.map((row) => [row.merchantKey, row]));
}

/**
 * Applies user feedback ahead of deterministic rules, but never blindly trusts
 * an LLM. Only an explicit user correction stored by the backend can produce a
 * learned classification.
 */
export function classifyTransaction({
  description,
  direction,
  feedback = new Map(),
}) {
  const base = classifyMerchant({ description, direction });
  const correction = feedback.get(base.merchantKey);
  if (!correction) return base;

  return {
    ...base,
    categorySlug: correction.categorySlug,
    classificationSource: "learned",
    classificationConfidence: 0.98,
    isTransfer: correction.categorySlug === "transfers",
    isRefund: correction.categorySlug === "refunds",
    financialRole: financialRoleForCategory(correction.categorySlug, direction, {
      isTransfer: correction.categorySlug === "transfers",
      isRefund: correction.categorySlug === "refunds",
    }),
    classificationReason: "user_merchant_correction",
    learnedFromFeedbackId: correction.id,
  };
}

/**
 * Records a user's category correction for a merchant. Repeated corrections
 * strengthen the same record rather than creating an unbounded history.
 */
export async function recordCategoryCorrection({
  userId,
  merchantKey,
  category,
  transaction = undefined,
}) {
  if (!merchantKey || !category) return null;
  const now = new Date();
  const [record, created] = await CategorizationFeedback.findOrCreate({
    where: { userId, merchantKey },
    defaults: {
      id: randomUUID(),
      userId,
      merchantKey,
      categoryId: category.id,
      categorySlug: category.slug,
      source: "user_correction",
      correctionCount: 1,
      lastCorrectedAt: now,
    },
    transaction,
  });

  if (!created) {
    record.categoryId = category.id;
    record.categorySlug = category.slug;
    record.source = "user_correction";
    record.correctionCount = Number(record.correctionCount ?? 1) + 1;
    record.lastCorrectedAt = now;
    await record.save({ transaction });
  }
  return record;
}

/**
 * Finds a user-owned category by id or slug. Callers must pass the
 * authenticated user id; ownership is enforced here, not in the caller.
 */
export async function resolveUserCategory(
  userId,
  { categoryId, categorySlug },
  { transaction } = {},
) {
  const where = { userId };
  if (categoryId) where.id = categoryId;
  else if (categorySlug) where.slug = categorySlug;
  else return null;

  return TransactionCategory.findOne({ where, transaction });
}

export function merchantFieldsForTransaction(transaction) {
  const normalized = normalizeMerchantDescription(transaction.description);
  const classified = classifyMerchant({
    description: transaction.description,
    direction: transaction.direction,
  });
  return {
    normalizedDescription: normalized,
    merchantName: transaction.merchantName ?? classified.merchantName,
    merchantKey: transaction.merchantKey ?? classified.merchantKey,
  };
}

export function categorySlugFor(transaction) {
  return transaction.category?.slug ?? null;
}

export { financialRoleForCategory, normalizeMerchantDescription };
