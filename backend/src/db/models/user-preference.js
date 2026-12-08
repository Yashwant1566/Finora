import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export class UserPreference extends Model {}

UserPreference.init(
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    userId: {
      type: DataTypes.UUID,
      allowNull: false,
      unique: true,
      field: "user_id",
    },
    currency: {
      type: DataTypes.STRING(3),
      allowNull: false,
      defaultValue: "INR",
    },
    locale: {
      type: DataTypes.STRING(35),
      allowNull: false,
      defaultValue: "en-IN",
    },
    preferences: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
  },
  {
    sequelize,
    tableName: "user_preferences",
    timestamps: true,
    indexes: [
      {
        name: "user_preferences_user_id_unique",
        unique: true,
        fields: ["user_id"],
      },
    ],
  },
);
