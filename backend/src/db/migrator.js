import { Umzug, SequelizeStorage } from "umzug";
import { sequelize } from "./sequelize.js";
import { migrations } from "./migrations/index.js";

export function createMigrator() {
  return new Umzug({
    migrations,
    context: sequelize.getQueryInterface(),
    storage: new SequelizeStorage({ sequelize }),
    logger: undefined,
  });
}
