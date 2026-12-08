import { DataTypes, Model } from "sequelize";
import { sequelize } from "../sequelize.js";

export const USER_STATUSES = Object.freeze([
  "active",
  "disabled",
  "pending_deletion",
]);

export class User extends Model {
  /**
   * Password hashes must never reach a response or a log serializer. Services
   * still read the raw attribute through `user.passwordHash`.
   */
  toJSON() {
    const values = { ...this.get() };
    delete values.passwordHash;
    return values;
  }
}

User.init(
  {
    id: {
      type: DataTypes.UUID,
      primaryKey: true,
      allowNull: false,
    },
    email: {
      type: DataTypes.STRING(320),
      allowNull: true,
      validate: { isEmail: true },
    },
    passwordHash: {
      type: DataTypes.STRING(255),
      allowNull: true,
      field: "password_hash",
    },
    displayName: {
      type: DataTypes.STRING(80),
      allowNull: false,
      field: "display_name",
    },
    status: {
      type: DataTypes.ENUM(...USER_STATUSES),
      allowNull: false,
      defaultValue: "active",
      validate: { isIn: [USER_STATUSES] },
    },
  },
  {
    sequelize,
    tableName: "users",
    timestamps: true,
    indexes: [
      { name: "users_email_unique", unique: true, fields: ["email"] },
    ],
  },
);
