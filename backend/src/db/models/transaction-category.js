import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export class TransactionCategory extends Model {}

TransactionCategory.init(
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
      type: DataTypes.STRING(60),
      allowNull: false,
    },
    slug: {
      type: DataTypes.STRING(60),
      allowNull: false,
    },
    color: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    icon: {
      type: DataTypes.STRING(40),
      allowNull: true,
    },
    isSystem: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
      field: "is_system",
    },
  },
  {
    sequelize,
    tableName: "transaction_categories",
    timestamps: true,
  },
);
