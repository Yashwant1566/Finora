import { randomUUID } from "node:crypto";
import { TransactionCategory } from "../../db/models/index.js";
import { classifyMerchant } from "../intelligence/merchant-rules.js";

export const DEFAULT_CATEGORIES = Object.freeze([
  { slug: "salary", name: "Salary & Income", color: "#4ade80", icon: "wallet" },
  { slug: "housing", name: "Housing & Rent", color: "#f59e0b", icon: "home" },
  { slug: "groceries", name: "Groceries", color: "#84cc16", icon: "cart" },
  { slug: "dining", name: "Dining & Food", color: "#fb923c", icon: "utensils" },
  { slug: "transport", name: "Transport", color: "#38bdf8", icon: "car" },
  { slug: "utilities", name: "Utilities & Bills", color: "#a78bfa", icon: "bolt" },
  { slug: "shopping", name: "Shopping", color: "#f472b6", icon: "bag" },
  { slug: "health", name: "Health", color: "#f87171", icon: "heart" },
  { slug: "entertainment", name: "Entertainment", color: "#c084fc", icon: "play" },
  { slug: "travel", name: "Travel", color: "#2dd4bf", icon: "plane" },
  { slug: "education", name: "Education", color: "#60a5fa", icon: "book" },
  { slug: "investments", name: "Investments", color: "#34d399", icon: "trend" },
  { slug: "fees", name: "Fees & Charges", color: "#94a3b8", icon: "receipt" },
  { slug: "transfers", name: "Transfers & Cash", color: "#64748b", icon: "transfer" },
  { slug: "refunds", name: "Refunds & Reversals", color: "#fbbf24", icon: "undo" },
  { slug: "other", name: "Other", color: "#667386", icon: "dots" },
]);

/**
 * Compatibility wrapper used by the statement importer. Phase 5 rules live in
 * the deterministic merchant intelligence module so every entry point agrees.
 */
export function categorizeTransaction(description, direction = "debit") {
  return classifyMerchant({ description, direction }).categorySlug;
}

export async function ensureUserCategories(userId, { transaction } = {}) {
  const existing = await TransactionCategory.findAll({
    where: { userId },
    transaction,
  });
  const existingSlugs = new Set(existing.map((category) => category.slug));

  const missing = DEFAULT_CATEGORIES.filter(
    (category) => !existingSlugs.has(category.slug),
  ).map((category) => ({
    id: randomUUID(),
    userId,
    name: category.name,
    slug: category.slug,
    color: category.color,
    icon: category.icon,
    isSystem: true,
  }));

  if (missing.length > 0) {
    await TransactionCategory.bulkCreate(missing, {
      transaction,
      ignoreDuplicates: true,
      validate: true,
    });
  }

  const categories = missing.length
    ? await TransactionCategory.findAll({ where: { userId }, transaction })
    : existing;

  return new Map(categories.map((category) => [category.slug, category]));
}

export async function listUserCategories(userId) {
  const categories = await ensureUserCategories(userId);
  return DEFAULT_CATEGORIES.map((definition) => {
    const category = categories.get(definition.slug);
    return {
      id: category.id,
      name: category.name,
      slug: category.slug,
      color: category.color,
      icon: category.icon,
    };
  });
}
