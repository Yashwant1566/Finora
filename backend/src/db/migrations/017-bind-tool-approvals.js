import { DataTypes } from "sequelize";

const TABLE = "tool_approvals";

/**
 * An approval is bound to the exact tool arguments the user was shown. The
 * backend recomputes and compares the hash when consuming the approval, so a
 * model cannot obtain consent for one action and execute another.
 */
export async function up({ context: queryInterface }) {
  await queryInterface.addColumn(TABLE, "arguments", {
    type: DataTypes.JSONB,
    allowNull: false,
    defaultValue: {},
  });
  await queryInterface.addColumn(TABLE, "arguments_hash", {
    type: DataTypes.STRING(64),
    allowNull: true,
  });
  await queryInterface.addIndex(TABLE, ["user_id", "status", "expires_at"], {
    name: "tool_approvals_user_status_expiry_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.removeIndex(
    TABLE,
    "tool_approvals_user_status_expiry_idx",
  );
  await queryInterface.removeColumn(TABLE, "arguments_hash");
  await queryInterface.removeColumn(TABLE, "arguments");
}
