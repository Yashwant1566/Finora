import { DataTypes } from "sequelize";

const TABLE = "transaction_categories";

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
      references: { model: "users", key: "id" },
      onDelete: "CASCADE",
      onUpdate: "CASCADE",
    },
    name: {
      type: DataTypes.STRING(60),
      allowNull: false,
    },
    slug: {
      type: DataTypes.STRING(60),
      allowNull: false,
    },
    color: {
      type: DataTypes.STRING(20),
      allowNull: true,
    },
    icon: {
      type: DataTypes.STRING(40),
      allowNull: true,
    },
    is_system: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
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

  await queryInterface.addIndex(TABLE, ["user_id", "slug"], {
    name: "transaction_categories_user_id_slug_unique",
    unique: true,
  });
  await queryInterface.addIndex(TABLE, ["user_id", "name"], {
    name: "transaction_categories_user_id_name_idx",
  });
}

export async function down({ context: queryInterface }) {
  await queryInterface.dropTable(TABLE);
}
