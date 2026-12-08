import { DataTypes } from "sequelize";

const TABLE = "conversations";

export async function up({ context: queryInterface }) {
  await queryInterface.addColumn(TABLE, "status", {
    type: DataTypes.ENUM("active", "archived", "deleted"),
    allowNull: false,
    defaultValue: "active",
  });

  await queryInterface.addIndex(TABLE, ["user_id", "status", "updated_at"], {
    name: "conversations_user_status_updated_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.removeIndex(
    TABLE,
    "conversations_user_status_updated_idx",
  );
  await queryInterface.removeColumn(TABLE, "status");
  await queryInterface.sequelize.query(
    `DROP TYPE IF EXISTS "enum_conversations_status"`,
  );
}
