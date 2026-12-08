import { DataTypes } from "sequelize";

const TABLE = "messages";

export async function up({ context: queryInterface }) {
  await queryInterface.addColumn(TABLE, "user_id", {
    type: DataTypes.UUID,
    allowNull: true,
  });

  // Backfill ownership from the parent conversation before enforcing NOT NULL.
  await queryInterface.sequelize.query(
    `UPDATE "messages" AS m
     SET "user_id" = c."user_id"
     FROM "conversations" AS c
     WHERE m."conversation_id" = c."id"`,
  );

  await queryInterface.changeColumn(TABLE, "user_id", {
    type: DataTypes.UUID,
    allowNull: false,
  });

  await queryInterface.addConstraint(TABLE, {
    fields: ["user_id"],
    type: "foreign key",
    name: "messages_user_id_fkey",
    references: {
      table: "users",
      field: "id",
    },
    onDelete: "CASCADE",
    onUpdate: "CASCADE",
  });

  await queryInterface.addIndex(TABLE, ["user_id", "created_at"], {
    name: "messages_user_id_created_at_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.removeIndex(
    TABLE,
    "messages_user_id_created_at_idx",
  );
  await queryInterface.removeConstraint(TABLE, "messages_user_id_fkey");
  await queryInterface.removeColumn(TABLE, "user_id");
}
