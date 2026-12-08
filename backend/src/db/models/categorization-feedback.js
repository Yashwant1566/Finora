import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

/**
 * A user's merchant-level category correction. This is a small preference
 * record, not a copy of transaction data, and it is only applied to future
 * classifications for the same user.
 */
export class CategorizationFeedback extends Model {}

CategorizationFeedback.init(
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
    merchantKey: {
      type: DataTypes.STRING(120),
      allowNull: false,
      field: "merchant_key",
    },
    categoryId: {
      type: DataTypes.UUID,
      allowNull: true,
      field: "category_id",
    },
    categorySlug: {
      type: DataTypes.STRING(60),
      allowNull: false,
      field: "category_slug",
    },
    source: {
      type: DataTypes.STRING(24),
      allowNull: false,
      defaultValue: "user_correction",
    },
    correctionCount: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
      field: "correction_count",
    },
    lastCorrectedAt: {
      type: DataTypes.DATE,
      allowNull: false,
      field: "last_corrected_at",
    },
  },
  {
    sequelize,
    tableName: "categorization_feedback",
    timestamps: true,
    indexes: [
      {
        name: "categorization_feedback_user_merchant_unique",
        unique: true,
        fields: ["user_id", "merchant_key"],
      },
    ],
  },
);
