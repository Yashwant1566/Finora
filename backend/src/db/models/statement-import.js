import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export const STATEMENT_IMPORT_STATUSES = Object.freeze([
  "uploaded",
  "processing",
  "password_required",
  "needs_review",
  "imported",
  "failed",
  "deleted",
]);

export const RECONCILIATION_STATUSES = Object.freeze([
  "balanced",
  "mismatch",
  "unavailable",
]);

export class StatementImport extends Model {
  toJSON() {
    const values = { ...this.get() };
    delete values.storageKey;
    delete values.fileSha256;
    delete values.accountNumberEncrypted;
    delete values.accountFingerprint;
    return values;
  }
}

StatementImport.init(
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
    financialAccountId: {
      type: DataTypes.UUID,
      allowNull: true,
      field: "financial_account_id",
    },
    originalFileName: {
      type: DataTypes.STRING(255),
      allowNull: false,
      field: "original_file_name",
    },
    mimeType: {
      type: DataTypes.STRING(80),
      allowNull: false,
      defaultValue: "application/pdf",
      field: "mime_type",
    },
    fileSha256: {
      type: DataTypes.STRING(64),
      allowNull: false,
      field: "file_sha256",
    },
    fileSizeBytes: {
      type: DataTypes.BIGINT,
      allowNull: false,
      field: "file_size_bytes",
    },
    storageKey: {
      type: DataTypes.STRING(255),
      allowNull: true,
      field: "storage_key",
    },
    status: {
      type: DataTypes.ENUM(...STATEMENT_IMPORT_STATUSES),
      allowNull: false,
      defaultValue: "uploaded",
      validate: { isIn: [STATEMENT_IMPORT_STATUSES] },
    },
    failureCode: {
      type: DataTypes.STRING(80),
      allowNull: true,
      field: "failure_code",
    },
    failureMessage: {
      type: DataTypes.STRING(255),
      allowNull: true,
      field: "failure_message",
    },
    institutionName: {
      type: DataTypes.STRING(120),
      allowNull: true,
      field: "institution_name",
    },
    accountNumberMasked: {
      type: DataTypes.STRING(32),
      allowNull: true,
      field: "account_number_masked",
    },
    accountNumberEncrypted: {
      type: DataTypes.TEXT,
      allowNull: true,
      field: "account_number_encrypted",
    },
    accountFingerprint: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: "account_fingerprint",
    },
    currency: {
      type: DataTypes.STRING(3),
      allowNull: false,
      defaultValue: "INR",
    },
    statementStartDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: "statement_start_date",
    },
    statementEndDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: "statement_end_date",
    },
    openingBalance: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
      field: "opening_balance",
    },
    closingBalance: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
      field: "closing_balance",
    },
    reconciliationStatus: {
      type: DataTypes.ENUM(...RECONCILIATION_STATUSES),
      allowNull: false,
      defaultValue: "unavailable",
      field: "reconciliation_status",
      validate: { isIn: [RECONCILIATION_STATUSES] },
    },
    reconciliationDifference: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
      field: "reconciliation_difference",
    },
    extractionMethod: {
      type: DataTypes.STRING(20),
      allowNull: true,
      field: "extraction_method",
    },
    transactionCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: "transaction_count",
    },
    importedCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: "imported_count",
    },
    flaggedCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: "flagged_count",
    },
    duplicateCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      field: "duplicate_count",
    },
    extractedMetadata: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
      field: "extracted_metadata",
    },
    fileDeletedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: "file_deleted_at",
    },
    processedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: "processed_at",
    },
    importedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: "imported_at",
    },
  },
  {
    sequelize,
    tableName: "statement_imports",
    timestamps: true,
  },
);
