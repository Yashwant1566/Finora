import { DataTypes } from "sequelize";

const TIMESTAMPS = {
  created_at: { type: DataTypes.DATE, allowNull: false },
  updated_at: { type: DataTypes.DATE, allowNull: false },
};

const USER_REFERENCE = {
  type: DataTypes.UUID,
  allowNull: false,
  references: { model: "users", key: "id" },
  onDelete: "CASCADE",
  onUpdate: "CASCADE",
};

/**
 * Durable user-owned financial intelligence. Snapshots store only derived
 * summaries, never a duplicate copy of the transaction ledger.
 */
export async function up({ context: queryInterface }) {
  await queryInterface.createTable("categorization_feedback", {
    id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
    user_id: USER_REFERENCE,
    merchant_key: { type: DataTypes.STRING(120), allowNull: false },
    category_id: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: "transaction_categories", key: "id" },
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
    },
    category_slug: { type: DataTypes.STRING(60), allowNull: false },
    source: {
      type: DataTypes.STRING(24),
      allowNull: false,
      defaultValue: "user_correction",
    },
    correction_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    last_corrected_at: { type: DataTypes.DATE, allowNull: false },
    ...TIMESTAMPS,
  });
  await queryInterface.addIndex(
    "categorization_feedback",
    ["user_id", "merchant_key"],
    {
      name: "categorization_feedback_user_merchant_unique",
      unique: true,
    },
  );

  await queryInterface.createTable("budgets", {
    id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
    user_id: USER_REFERENCE,
    name: { type: DataTypes.STRING(120), allowNull: false },
    month: { type: DataTypes.DATEONLY, allowNull: false },
    currency: {
      type: DataTypes.STRING(3),
      allowNull: false,
      defaultValue: "INR",
    },
    total_limit: { type: DataTypes.DECIMAL(14, 2), allowNull: true },
    notes: { type: DataTypes.TEXT, allowNull: true },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "active",
    },
    ...TIMESTAMPS,
  });
  await queryInterface.addIndex("budgets", ["user_id", "month"], {
    name: "budgets_user_id_month_unique",
    unique: true,
  });

  await queryInterface.createTable("budget_categories", {
    id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
    budget_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: "budgets", key: "id" },
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    },
    user_id: USER_REFERENCE,
    category_id: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: "transaction_categories", key: "id" },
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
    },
    category_slug: { type: DataTypes.STRING(60), allowNull: false },
    limit_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
    ...TIMESTAMPS,
  });
  await queryInterface.addIndex(
    "budget_categories",
    ["budget_id", "category_slug"],
    {
      name: "budget_categories_budget_slug_unique",
      unique: true,
    },
  );
  await queryInterface.addIndex("budget_categories", ["user_id"], {
    name: "budget_categories_user_id_idx",
  });

  await queryInterface.createTable("savings_goals", {
    id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
    user_id: USER_REFERENCE,
    name: { type: DataTypes.STRING(120), allowNull: false },
    target_amount: { type: DataTypes.DECIMAL(14, 2), allowNull: false },
    current_amount: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
      defaultValue: 0,
    },
    currency: {
      type: DataTypes.STRING(3),
      allowNull: false,
      defaultValue: "INR",
    },
    target_date: { type: DataTypes.DATEONLY, allowNull: true },
    monthly_contribution: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "active",
    },
    notes: { type: DataTypes.TEXT, allowNull: true },
    ...TIMESTAMPS,
  });
  await queryInterface.addIndex("savings_goals", ["user_id", "status"], {
    name: "savings_goals_user_id_status_idx",
  });

  await queryInterface.createTable("financial_snapshots", {
    id: { type: DataTypes.UUID, primaryKey: true, allowNull: false },
    user_id: USER_REFERENCE,
    snapshot_type: { type: DataTypes.STRING(40), allowNull: false },
    period_key: { type: DataTypes.STRING(32), allowNull: false },
    period_start: { type: DataTypes.DATEONLY, allowNull: true },
    period_end: { type: DataTypes.DATEONLY, allowNull: true },
    data: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    data_source: { type: DataTypes.STRING(32), allowNull: false },
    source_refs: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    freshness: { type: DataTypes.JSONB, allowNull: false, defaultValue: {} },
    source_fingerprint: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },
    generated_at: { type: DataTypes.DATE, allowNull: false },
    ...TIMESTAMPS,
  });
  await queryInterface.addIndex(
    "financial_snapshots",
    ["user_id", "snapshot_type", "period_key"],
    {
      name: "financial_snapshots_user_type_period_unique",
      unique: true,
    },
  );
  await queryInterface.addIndex("financial_snapshots", ["user_id", "generated_at"], {
    name: "financial_snapshots_user_generated_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.dropTable("financial_snapshots");
  await queryInterface.dropTable("savings_goals");
  await queryInterface.dropTable("budget_categories");
  await queryInterface.dropTable("budgets");
  await queryInterface.dropTable("categorization_feedback");
}
