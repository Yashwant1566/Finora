import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export class RefreshSession extends Model {
  toJSON() {
    const values = { ...this.get() };
    delete values.tokenHash;
    return values;
  }
}

RefreshSession.init(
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
    tokenHash: {
      type: DataTypes.STRING(64),
      allowNull: false,
      field: "token_hash",
    },
    expiresAt: {
      type: DataTypes.DATE,
      allowNull: false,
      field: "expires_at",
    },
    revokedAt: {
      type: DataTypes.DATE,
      allowNull: true,
      field: "revoked_at",
    },
    replacedById: {
      type: DataTypes.UUID,
      allowNull: true,
      field: "replaced_by_id",
    },
  },
  {
    sequelize,
    tableName: "refresh_sessions",
    timestamps: true,
    updatedAt: false,
    indexes: [
      { name: "refresh_sessions_token_hash_unique", unique: true, fields: ["token_hash"] },
      { name: "refresh_sessions_user_id_idx", fields: ["user_id"] },
      { name: "refresh_sessions_expires_at_idx", fields: ["expires_at"] },
    ],
  },
);
