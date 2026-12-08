import { DataTypes } from "sequelize";

const TABLE = "tool_approvals";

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
    tool_name: {
      type: DataTypes.STRING(80),
      allowNull: false,
    },
    status: {
      type: DataTypes.ENUM(
        "pending",
        "approved",
        "rejected",
        "consumed",
        "expired",
      ),
      allowNull: false,
      defaultValue: "pending",
    },
    expires_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    decided_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    updated_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  });

  await queryInterface.addIndex(TABLE, ["user_id", "status"], {
    name: "tool_approvals_user_id_status_idx",
  });
  await queryInterface.addIndex(TABLE, ["conversation_id", "created_at"], {
    name: "tool_approvals_conversation_id_created_at_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.dropTable(TABLE);
  await queryInterface.sequelize.query(
    'DROP TYPE IF EXISTS "enum_tool_approvals_status";',
  );
}
