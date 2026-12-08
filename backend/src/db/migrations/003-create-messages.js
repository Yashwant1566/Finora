import { DataTypes } from "sequelize";

const TABLE = "messages";

export async function up({ context: queryInterface }) {
  await queryInterface.createTable(TABLE, {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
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
    role: {
      type: DataTypes.ENUM("user", "assistant"),
      allowNull: false,
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    metadata: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  });

  await queryInterface.addIndex(TABLE, ["conversation_id", "created_at"], {
    name: "messages_conversation_id_created_at_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.dropTable(TABLE);
  await queryInterface.sequelize.query(
    'DROP TYPE IF EXISTS "enum_messages_role";',
  );
}
