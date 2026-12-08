import { DataTypes } from "sequelize";

const TABLE = "users";

/**
 * Extends the Phase 1 guest-user table without destroying existing rows.
 * Legacy rows keep a NULL email and are marked disabled so they can never
 * authenticate. New accounts enforce credentials at the application layer and
 * a lowercase-email check at the database layer.
 */
export async function up({ context: queryInterface }) {
  await queryInterface.addColumn(TABLE, "email", {
    type: DataTypes.STRING(320),
    allowNull: true,
  });
  await queryInterface.addColumn(TABLE, "password_hash", {
    type: DataTypes.STRING(255),
    allowNull: true,
  });
  await queryInterface.addColumn(TABLE, "status", {
    type: DataTypes.ENUM("active", "disabled", "pending_deletion"),
    allowNull: false,
    defaultValue: "active",
  });

  await queryInterface.sequelize.query(
    `UPDATE "users" SET "status" = 'disabled' WHERE "email" IS NULL`,
  );

  await queryInterface.addIndex(TABLE, ["email"], {
    name: "users_email_unique",
    unique: true,
  });

  await queryInterface.sequelize.query(
    `ALTER TABLE "users" ADD CONSTRAINT "users_email_lowercase_chk" CHECK ("email" IS NULL OR "email" = lower("email"))`,
  );
}

export async function down({ context: queryInterface }) {
  await queryInterface.sequelize.query(
    `ALTER TABLE "users" DROP CONSTRAINT IF EXISTS "users_email_lowercase_chk"`,
  );
  await queryInterface.removeIndex(TABLE, "users_email_unique");
  await queryInterface.removeColumn(TABLE, "status");
  await queryInterface.removeColumn(TABLE, "password_hash");
  await queryInterface.removeColumn(TABLE, "email");
  await queryInterface.sequelize.query(
    `DROP TYPE IF EXISTS "enum_users_status"`,
  );
}
