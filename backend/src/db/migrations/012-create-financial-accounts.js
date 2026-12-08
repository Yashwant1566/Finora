import { DataTypes } from "sequelize";

const TABLE = "financial_accounts";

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
    name: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    institution_name: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    account_type: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "bank",
    },
    account_number_masked: {
      type: DataTypes.STRING(32),
      allowNull: true,
    },
    // AES-256-GCM envelope. The full account number never appears in plaintext.
    account_number_encrypted: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    // Keyed digest used to identify the same account across statement imports.
    account_fingerprint: {
      type: DataTypes.STRING(64),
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

  await queryInterface.sequelize.query(
    `CREATE UNIQUE INDEX financial_accounts_user_id_fingerprint_unique
       ON financial_accounts (user_id, account_fingerprint)
       WHERE account_fingerprint IS NOT NULL;`,
  );
  await queryInterface.addIndex(TABLE, ["user_id", "created_at"], {
    name: "financial_accounts_user_id_created_at_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.dropTable(TABLE);
}
