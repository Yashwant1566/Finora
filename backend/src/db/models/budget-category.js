import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export class BudgetCategory extends Model {}

BudgetCategory.init(
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    budgetId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: "budget_id",
    },
    userId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: "user_id",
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
    limitAmount: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
      field: "limit_amount",
    },
  },
  {
    sequelize,
    tableName: "budget_categories",
    timestamps: true,
    indexes: [
      {
        name: "budget_categories_budget_slug_unique",
        unique: true,
        fields: ["budget_id", "category_slug"],
      },
    ],
  },
);
