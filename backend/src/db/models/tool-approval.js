import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export const TOOL_APPROVAL_STATUSES = Object.freeze([
  "pending",
  "approved",
  "rejected",
  "consumed",
  "expired",
]);

export class ToolApproval extends Model {}

ToolApproval.init(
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
    conversationId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: "conversation_id",
    },
    toolName: {
      type: DataTypes.STRING(80),
      allowNull: false,
      field: "tool_name",
    },
    arguments: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    argumentsHash: {
      type: DataTypes.STRING(64),
      allowNull: true,
      field: "arguments_hash",
    },
    status: {
      type: DataTypes.ENUM(...TOOL_APPROVAL_STATUSES),
      allowNull: false,
      defaultValue: "pending",
      validate: { isIn: [TOOL_APPROVAL_STATUSES] },
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
      field: "expires_at",
    },
    decidedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: "decided_at",
    },
  },
  {
    sequelize,
    tableName: "tool_approvals",
    timestamps: true,
  },
);
