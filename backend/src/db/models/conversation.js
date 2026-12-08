import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export const CONVERSATION_STATUSES = Object.freeze([
  "active",
  "archived",
  "deleted",
]);

export class Conversation extends Model {}

Conversation.init(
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
    title: {
      type: DataTypes.STRING(160),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM(...CONVERSATION_STATUSES),
      allowNull: false,
      defaultValue: "active",
      validate: { isIn: [CONVERSATION_STATUSES] },
    },
  },
  {
    sequelize,
    tableName: "conversations",
    timestamps: true,
  },
);
