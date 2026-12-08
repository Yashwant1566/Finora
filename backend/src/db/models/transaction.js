import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export const TRANSACTION_DIRECTIONS = Object.freeze(["debit", "credit"]);

export const TRANSACTION_STATUSES = Object.freeze([
  "staged",
  "imported",
  "excluded",
]);

export class Transaction extends Model {}

Transaction.init(
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    userId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: "user_id",
    },
    statementImportId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: "statement_import_id",
    },
    financialAccountId: {
      type: DataTypes.UUID,
      allowNull: true,
      field: "financial_account_id",
    },
    categoryId: {
      type: DataTypes.UUID,
      allowNull: true,
      field: "category_id",
    },
    transactionDate: {
      type: DataTypes.DATEONLY,
      allowNull: false,
      field: "transaction_date",
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    normalizedDescription: {
      type: DataTypes.TEXT,
      allowNull: false,
      field: "normalized_description",
    },
    direction: {
      type: DataTypes.ENUM(...TRANSACTION_DIRECTIONS),
      allowNull: false,
      validate: { isIn: [TRANSACTION_DIRECTIONS] },
    },
    amount: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
    },
    signedAmount: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
      field: "signed_amount",
    },
    balanceAfter: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
      field: "balance_after",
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
      type: DataTypes.ENUM(...TRANSACTION_STATUSES),
      allowNull: false,
      defaultValue: "staged",
      validate: { isIn: [TRANSACTION_STATUSES] },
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
    validationFlags: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
      field: "validation_flags",
    },
    isDuplicate: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: "is_duplicate",
    },
    dedupeKey: {
      type: DataTypes.STRING(64),
      allowNull: false,
      field: "dedupe_key",
    },
    dedupeOccurrence: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
      field: "dedupe_occurrence",
    },
    rowIndex: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: "row_index",
    },
    extractionMethod: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "digital_text",
      field: "extraction_method",
    },
    merchantName: {
      type: DataTypes.STRING(160),
      allowNull: true,
      field: "merchant_name",
    },
    merchantKey: {
      type: DataTypes.STRING(120),
      allowNull: true,
      field: "merchant_key",
    },
    classificationSource: {
      type: DataTypes.STRING(24),
      allowNull: true,
      field: "classification_source",
    },
    classificationConfidence: {
      type: DataTypes.DECIMAL(4, 3),
      allowNull: true,
      field: "classification_confidence",
    },
    financialRole: {
      type: DataTypes.STRING(24),
      allowNull: true,
      field: "financial_role",
    },
    isTransfer: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: "is_transfer",
    },
    isRefund: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: "is_refund",
    },
    refundOfTransactionId: {
      type: DataTypes.UUID,
      allowNull: true,
      field: "refund_of_transaction_id",
    },
    editedByUser: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
      field: "edited_by_user",
    },
    metadata: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
  },
  {
    sequelize,
    tableName: "transactions",
    timestamps: true,
  },
);
