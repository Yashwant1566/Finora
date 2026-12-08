import { describe, expect, it } from "vitest";
import { periodWindow, previousWindow } from "../src/modules/financial/periods.js";

const NOW = new Date("2026-12-05T12:00:00.000Z");

describe("financial period windows", () => {
  it("builds the current-year window and its previous year", () => {
    const current = periodWindow("current_year", NOW);
    expect(current.startDate).toBe("2026-01-01");
    expect(current.endDate).toBe("2026-12-05");

    const previous = previousWindow("current_year", NOW);
    expect(previous.period).toBe("last_year");
    expect(previous.startDate).toBe("2025-01-01");
    expect(previous.endDate).toBe("2025-12-31");
  });

  it("builds last year and the year before it", () => {
    const lastYear = periodWindow("last_year", NOW);
    expect(lastYear.startDate).toBe("2025-01-01");
    expect(lastYear.endDate).toBe("2025-12-31");

    const before = previousWindow("last_year", NOW);
    expect(before.period).toBe("previous_year");
    expect(before.startDate).toBe("2024-01-01");
    expect(before.endDate).toBe("2024-12-31");
  });

  it("keeps rolling multi-month windows numeric", () => {
    expect(periodWindow("last_6_months", NOW).startDate).toBe("2026-07-01");
    expect(periodWindow("last_12_months", NOW).startDate).toBe("2026-01-01");
    expect(previousWindow("last_6_months", NOW).startDate).toBe("2026-01-01");
    expect(previousWindow("last_6_months", NOW).endDate).toBe("2026-06-30");
  });
});
