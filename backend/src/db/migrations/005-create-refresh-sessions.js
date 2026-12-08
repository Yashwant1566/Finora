import { DataTypes } from "sequelize";

const TABLE = "refresh_sessions";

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
    token_hash: {
      type: DataTypes.STRING(64),
      allowNull: false,
    },
    expires_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
    revoked_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    replaced_by_id: {
      type: DataTypes.UUID,
      allowNull: true,
      references: {
        model: TABLE,
        key: "id",
      },
      onDelete: "SET NULL",
      onUpdate: "CASCADE",
    },
    created_at: {
      type: DataTypes.DATE,
      allowNull: false,
    },
  });

  await queryInterface.addIndex(TABLE, ["token_hash"], {
    name: "refresh_sessions_token_hash_unique",
    unique: true,
  });
  await queryInterface.addIndex(TABLE, ["user_id"], {
    name: "refresh_sessions_user_id_idx",
  });
  await queryInterface.addIndex(TABLE, ["expires_at"], {
    name: "refresh_sessions_expires_at_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.dropTable(TABLE);
}
