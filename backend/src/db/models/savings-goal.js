import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export const SAVINGS_GOAL_STATUSES = Object.freeze([
  "active",
  "paused",
  "completed",
  "cancelled",
]);

export class SavingsGoal extends Model {}

SavingsGoal.init(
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
    targetAmount: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
      field: "target_amount",
    },
    currentAmount: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: false,
      defaultValue: 0,
      field: "current_amount",
    },
    currency: {
      type: DataTypes.STRING(3),
      allowNull: false,
      defaultValue: "INR",
    },
    targetDate: {
      type: DataTypes.DATEONLY,
      allowNull: true,
      field: "target_date",
    },
    monthlyContribution: {
      type: DataTypes.DECIMAL(14, 2),
      allowNull: true,
      field: "monthly_contribution",
    },
    status: {
      type: DataTypes.STRING(20),
      allowNull: false,
      defaultValue: "active",
      validate: { isIn: [SAVINGS_GOAL_STATUSES] },
    },
    notes: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
  },
  {
    sequelize,
    tableName: "savings_goals",
    timestamps: true,
  },
);
