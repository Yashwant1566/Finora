import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export class FinancialAccount extends Model {
  /**
   * Encrypted account numbers are decrypted only when explicitly needed by an
   * account operation. They must never be included in a JSON response.
   */
  toJSON() {
    const values = { ...this.get() };
    delete values.accountNumberEncrypted;
    delete values.accountFingerprint;
    return values;
  }
}

FinancialAccount.init(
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
    name: {
      type: DataTypes.STRING(120),
      allowNull: false,
    },
    institutionName: {
      type: DataTypes.STRING(120),
      allowNull: true,
      field: "institution_name",
    },
    accountType: {
      type: DataTypes.STRING(32),
      allowNull: false,
      defaultValue: "bank",
      field: "account_type",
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
  },
  {
    sequelize,
    tableName: "financial_accounts",
    timestamps: true,
  },
);
