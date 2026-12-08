import { DataTypes } from "sequelize";

const TABLE = "tool_executions";

export async function up({ context: queryInterface }) {
  await queryInterface.createTable(TABLE, {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "users",
        key: "id",
      },
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    },
    conversation_id: {
      type: DataTypes.UUID,
      allowNull: false,
      references: {
        model: "conversations",
        key: "id",
      },
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    },
    turn_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    tool_name: {
      type: DataTypes.STRING(80),
      allowNull: false,
    },
    tool_version: {
      type: DataTypes.STRING(20),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM("success", "denied", "error", "approval_required"),
      allowNull: false,
    },
    duration_ms: {
      type: DataTypes.INTEGER,
      allowNull: false,
    },
    error_code: {
      type: DataTypes.STRING(80),
      allowNull: true,
    },
    request_id: {
      type: DataTypes.STRING(120),
      allowNull: true,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  });

  await queryInterface.addIndex(TABLE, ["user_id", "created_at"], {
    name: "tool_executions_user_id_created_at_idx",
  });
  await queryInterface.addIndex(TABLE, ["conversation_id", "created_at"], {
    name: "tool_executions_conversation_id_created_at_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.dropTable(TABLE);
  await queryInterface.sequelize.query(
    'DROP TYPE IF EXISTS "enum_tool_executions_status";',
  );
}
