import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

/**
 * A derived financial summary owned by one user. Snapshots hold aggregate
 * results and source references only; they are never a second transaction
 * ledger and are invalidated when the underlying ledger fingerprint changes.
 */
export class FinancialSnapshot extends Model {}

FinancialSnapshot.init(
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
    snapshotType: {
      type: DataTypes.STRING(40),
      allowNull: false,
      field: "snapshot_type",
    },
    periodKey: {
      type: DataTypes.STRING(32),
      allowNull: false,
      field: "period_key",
    },
    periodStart: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: "period_start",
    },
    periodEnd: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: "period_end",
    },
    data: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    dataSource: {
      type: DataTypes.STRING(32),
      allowNull: false,
      field: "data_source",
    },
    sourceRefs: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
      field: "source_refs",
    },
    freshness: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    sourceFingerprint: {
      type: DataTypes.STRING(64),
      allowNull: false,
      field: "source_fingerprint",
    },
    generatedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      field: "generated_at",
    },
  },
  {
    sequelize,
    tableName: "financial_snapshots",
    timestamps: true,
    indexes: [
      {
        name: "financial_snapshots_user_type_period_unique",
        unique: true,
        fields: ["user_id", "snapshot_type", "period_key"],
      },
    ],
  },
);
