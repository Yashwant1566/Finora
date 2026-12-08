import { afterAll, beforeAll, beforeEach } from "vitest";
import { createMigrator } from "../../src/db/migrator.js";
import { sequelize } from "../../src/db/sequelize.js";

/**
 * Prepares the configured test database, applies every migration and clears
 * user-owned data before each test. Requires TEST_DATABASE_URL (or the default
 * local finora_test database) to exist; migrations never run automatically in
 * application code.
 */
export function useTestDatabase() {
  beforeAll(async () => {
    await sequelize.authenticate();
    await createMigrator().up();
  }, 120_000);

  beforeEach(async () => {
    await sequelize.query(
      'TRUNCATE TABLE "users" RESTART IDENTITY CASCADE',
    );
  });

  afterAll(async () => {
    await sequelize.close();
  });
}
