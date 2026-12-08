import { DataTypes } from "sequelize";

const TABLE = "transactions";

export async function up({ context: queryInterface }) {
  await queryInterface.createTable(TABLE, {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: "users", key: "id" },
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    },
    statement_import_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: { model: "statement_imports", key: "id" },
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    },
    financial_account_id: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: "financial_accounts", key: "id" },
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
    },
    category_id: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: "transaction_categories", key: "id" },
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
    },
    transaction_date: {
      type: DataTypes.DATEONLY,
      allowNull: false,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    normalized_description: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    direction: {
      type: DataTypes.ENUM("debit", "credit"),
      allowNull: false,
    },
    amount: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
    },
    signed_amount: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
    },
    balance_after: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
    },
    currency: {
      type: DataTypes.STRING(3),
      allowNull: false,
      defaultValue: "INR",
    },
    source: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "statement_import",
    },
    status: {
      type: DataTypes.ENUM("staged", "imported", "excluded"),
      allowNull: false,
      defaultValue: "staged",
    },
    included: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    confidence: {
      type: DataTypes.DECIMAL(4, 3),
      allowNull: false,
      defaultValue: 0.5,
    },
    validation_flags: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    is_duplicate: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    dedupe_key: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },
    dedupe_occurrence: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
    },
    row_index: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    extraction_method: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "digital_text",
    },
    edited_by_user: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    metadata: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    updated_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  });

  await queryInterface.addIndex(TABLE, ["user_id", "transaction_date"], {
    name: "transactions_user_id_transaction_date_idx",
  });
  await queryInterface.addIndex(TABLE, ["statement_import_id", "row_index"], {
    name: "transactions_import_id_row_index_idx",
  });
  await queryInterface.addIndex(TABLE, ["user_id", "status", "transaction_date"], {
    name: "transactions_user_status_date_idx",
  });
  await queryInterface.addIndex(TABLE, ["category_id"], {
    name: "transactions_category_id_idx",
  });
  await queryInterface.addIndex(TABLE, ["financial_account_id"], {
    name: "transactions_financial_account_id_idx",
  });

  // A confirmed transaction with the same account/date/amount/description may
  // only exist once. Staged review rows are deliberately not constrained.
  await queryInterface.sequelize.query(
    `CREATE UNIQUE INDEX transactions_user_dedupe_imported_unique
       ON transactions (user_id, dedupe_key, dedupe_occurrence)
       WHERE status = 'imported';`,
  );
}

export async function down({ context: queryInterface }) {
  await queryInterface.dropTable(TABLE);
  await queryInterface.sequelize.query(
    'DROP TYPE IF EXISTS "enum_transactions_direction";',
  );
  await queryInterface.sequelize.query(
    'DROP TYPE IF EXISTS "enum_transactions_status";',
  );
}
