import { Sequelize } from "sequelize";
import { config } from "../config/env.js";
import { logger } from "../config/logger.js";

if (config.nodeEnv === "development") {
  logger.debug(
    "Sequelize model definitions use underscore column names; migrations are the only schema authority.",
  );
}

export const sequelize = new Sequelize(config.databaseUrl, {
  dialect: "postgres",
  logging:
    config.nodeEnv === "development"
      ? (sql, timing) => logger.trace({ sql, timing }, "sequelize query")
      : false,
  pool: {
    max: 10,
    min: 0,
    acquire: 10000,
    idle: 10000,
  },
  define: {
    underscored: true,
    freezeTableName: true,
  },
});

export async function verifyDatabaseConnection() {
  await sequelize.authenticate();
}

export async function closeDatabase() {
  await sequelize.close();
}
