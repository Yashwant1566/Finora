import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export const BUDGET_STATUSES = Object.freeze(["active", "archived"]);

export class Budget extends Model {}

Budget.init(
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
    month: {
      type: DataTypes.DATEONLY,
      allowNull: false,
    },
    currency: {
      type: DataTypes.STRING(3),
      allowNull: false,
      defaultValue: "INR",
    },
    totalLimit: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
      field: "total_limit",
    },
    notes: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "active",
      validate: { isIn: [BUDGET_STATUSES] },
    },
  },
  {
    sequelize,
    tableName: "budgets",
    timestamps: true,
    indexes: [
      {
        name: "budgets_user_id_month_unique",
        unique: true,
        fields: ["user_id", "month"],
      },
    ],
  },
);
