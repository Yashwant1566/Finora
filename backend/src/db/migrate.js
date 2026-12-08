import { closeDatabase } from "./sequelize.js";
import { createMigrator } from "./migrator.js";

const umzug = createMigrator();

async function printStatus() {
  const executed = await umzug.executed();
  const pending = await umzug.pending();
  console.log("Executed migrations:");
  for (const migration of executed) {
    console.log(`  ✓ ${migration.name}`);
  }
  console.log("Pending migrations:");
  for (const migration of pending) {
    console.log(`  - ${migration.name}`);
  }
  if (pending.length === 0) {
    console.log("  (none)");
  }
}

async function main() {
  const command = process.argv[2] ?? "up";

  if (command === "up") {
    const applied = await umzug.up();
    if (applied.length === 0) {
      console.log("No pending migrations.");
    } else {
      for (const migration of applied) {
        console.log(`Applied ${migration.name}`);
      }
    }
  } else if (command === "down") {
    const reverted = await umzug.down();
    const revertedList = Array.isArray(reverted) ? reverted : [reverted];
    if (revertedList.length === 0) {
      console.log("No migrations to revert.");
    } else {
      for (const migration of revertedList) {
        console.log(`Reverted ${migration?.name ?? "(unknown)"}`);
      }
    }
  } else if (command === "status") {
    await printStatus();
  } else {
    throw new Error(`Unknown migration command: ${command}`);
  }
}

try {
  await main();
} catch (error) {
  console.error("Migration failed:", error);
  process.exitCode = 1;
} finally {
  await closeDatabase();
}
