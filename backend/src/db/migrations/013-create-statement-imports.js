import { DataTypes } from "sequelize";

const TABLE = "statement_imports";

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
    financial_account_id: {
      type: DataTypes.UUID,
      allowNull: true,
      references: { model: "financial_accounts", key: "id" },
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
    },
    original_file_name: {
      type: DataTypes.STRING(255),
      allowNull: false,
    },
    mime_type: {
      type: DataTypes.STRING(80),
      allowNull: false,
      defaultValue: "application/pdf",
    },
    file_sha256: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },
    file_size_bytes: {
      type: DataTypes.BIGINT,
      allowNull: false,
    },
    storage_key: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    status: {
      type: DataTypes.ENUM(
        "uploaded",
        "processing",
        "password_required",
        "needs_review",
        "imported",
        "failed",
        "deleted",
      ),
      allowNull: false,
      defaultValue: "uploaded",
    },
    failure_code: {
      type: DataTypes.STRING(80),
      allowNull: true,
    },
    failure_message: {
      type: DataTypes.STRING(255),
      allowNull: true,
    },
    institution_name: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    account_number_masked: {
      type: DataTypes.STRING(32),
      allowNull: true,
    },
    account_number_encrypted: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    account_fingerprint: {
      type: DataTypes.STRING(64),
      allowNull: true,
    },
    currency: {
      type: DataTypes.STRING(3),
      allowNull: false,
      defaultValue: "INR",
    },
    statement_start_date: {
      type: DataTypes.DATEONLY,
      allowNull: true,
    },
    statement_end_date: {
      type: DataTypes.DATEONLY,
      allowNull: true,
    },
    opening_balance: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
    },
    closing_balance: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
    },
    reconciliation_status: {
      type: DataTypes.ENUM("balanced", "mismatch", "unavailable"),
      allowNull: false,
      defaultValue: "unavailable",
    },
    reconciliation_difference: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
    },
    extraction_method: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    transaction_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    imported_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    flagged_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    duplicate_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
    },
    extracted_metadata: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    file_deleted_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    processed_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    imported_at: {
      type: DataTypes.DATE,
      allowNull: true,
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

  await queryInterface.addIndex(TABLE, ["user_id", "created_at"], {
    name: "statement_imports_user_id_created_at_idx",
  });
  await queryInterface.addIndex(TABLE, ["user_id", "status"], {
    name: "statement_imports_user_id_status_idx",
  });
  await queryInterface.addIndex(TABLE, ["financial_account_id"], {
    name: "statement_imports_financial_account_id_idx",
  });

  // Identical files cannot be uploaded twice while an earlier copy is active.
  // Failed and deleted imports may be retried with the same file.
  await queryInterface.sequelize.query(
    `CREATE UNIQUE INDEX statement_imports_user_file_active_unique
       ON statement_imports (user_id, file_sha256)
       WHERE status NOT IN ('failed', 'deleted');`,
  );
}

export async function down({ context: queryInterface }) {
  await queryInterface.dropTable(TABLE);
  await queryInterface.sequelize.query(
    'DROP TYPE IF EXISTS "enum_statement_imports_status";',
  );
  await queryInterface.sequelize.query(
    'DROP TYPE IF EXISTS "enum_statement_imports_reconciliation_status";',
  );
}
