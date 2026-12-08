import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export const TOOL_EXECUTION_STATUSES = Object.freeze([
  "success",
  "denied",
  "error",
  "approval_required",
]);

export class ToolExecution extends Model {}

ToolExecution.init(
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
    turnId: {
      type: DataTypes.UUID,
      allowNull: false,
      field: "turn_id",
    },
    toolName: {
      type: DataTypes.STRING(80),
      allowNull: false,
      field: "tool_name",
    },
    toolVersion: {
      type: DataTypes.STRING(20),
      allowNull: false,
      field: "tool_version",
    },
    status: {
      type: DataTypes.ENUM(...TOOL_EXECUTION_STATUSES),
      allowNull: false,
      validate: { isIn: [TOOL_EXECUTION_STATUSES] },
    },
    durationMs: {
      type: DataTypes.INTEGER,
      allowNull: false,
      field: "duration_ms",
    },
    errorCode: {
      type: DataTypes.STRING(80),
      allowNull: true,
      field: "error_code",
    },
    requestId: {
      type: DataTypes.STRING(120),
      allowNull: true,
      field: "request_id",
    },
  },
  {
    sequelize,
    tableName: "tool_executions",
    timestamps: true,
    updatedAt: false,
  },
);
