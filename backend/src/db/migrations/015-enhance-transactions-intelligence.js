import { DataTypes } from "sequelize";

const TABLE = "transactions";

/**
 * Phase 5 transaction intelligence metadata. Extraction confidence and
 * classification confidence are deliberately separate: the former describes
 * how reliably the row was read from the statement, the latter how confidently
 * the backend assigned its financial meaning.
 */
export async function up({ context: queryInterface }) {
  await queryInterface.addColumn(TABLE, "merchant_name", {
    type: DataTypes.STRING(160),
    allowNull: true,
  });
  await queryInterface.addColumn(TABLE, "merchant_key", {
    type: DataTypes.STRING(120),
    allowNull: true,
  });
  await queryInterface.addColumn(TABLE, "classification_source", {
    type: DataTypes.STRING(24),
    allowNull: true,
  });
  await queryInterface.addColumn(TABLE, "classification_confidence", {
    type: DataTypes.DECIMAL(4, 3),
    allowNull: true,
  });
  await queryInterface.addColumn(TABLE, "financial_role", {
    type: DataTypes.STRING(24),
    allowNull: true,
  });
  await queryInterface.addColumn(TABLE, "is_transfer", {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  });
  await queryInterface.addColumn(TABLE, "is_refund", {
    type: DataTypes.BOOLEAN,
    allowNull: false,
    defaultValue: false,
  });
  await queryInterface.addColumn(TABLE, "refund_of_transaction_id", {
    type: DataTypes.UUID,
    allowNull: true,
    references: { model: TABLE, key: "id" },
    onDelete: "SET NULL",
    onUpdate: "CASCADE",
  });

  await queryInterface.addIndex(TABLE, ["user_id", "merchant_key"], {
    name: "transactions_user_id_merchant_key_idx",
  });
  await queryInterface.addIndex(TABLE, ["user_id", "financial_role"], {
    name: "transactions_user_id_financial_role_idx",
  });
  await queryInterface.addIndex(TABLE, ["refund_of_transaction_id"], {
    name: "transactions_refund_of_transaction_id_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.removeIndex(
    TABLE,
    "transactions_refund_of_transaction_id_idx",
  );
  await queryInterface.removeIndex(
    TABLE,
    "transactions_user_id_financial_role_idx",
  );
  await queryInterface.removeIndex(
    TABLE,
    "transactions_user_id_merchant_key_idx",
  );
  await queryInterface.removeColumn(TABLE, "refund_of_transaction_id");
  await queryInterface.removeColumn(TABLE, "is_refund");
  await queryInterface.removeColumn(TABLE, "is_transfer");
  await queryInterface.removeColumn(TABLE, "financial_role");
  await queryInterface.removeColumn(TABLE, "classification_confidence");
  await queryInterface.removeColumn(TABLE, "classification_source");
  await queryInterface.removeColumn(TABLE, "merchant_key");
  await queryInterface.removeColumn(TABLE, "merchant_name");
}
