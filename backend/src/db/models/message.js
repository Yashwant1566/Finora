import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export class Message extends Model {}

Message.init(
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    conversationId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: "conversation_id",
    },
    userId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: "user_id",
    },
    role: {
      type: DataTypes.ENUM("user", "assistant"),
      allowNull: false,
      validate: {
        isIn: [["user", "assistant"]],
      },
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    metadata: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
  },
  {
    sequelize,
    tableName: "messages",
    timestamps: true,
    updatedAt: false,
  },
);
