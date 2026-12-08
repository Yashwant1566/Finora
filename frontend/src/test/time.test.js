import { describe, expect, it } from "vitest";
import { formatRelativeTime } from "../lib/time.js";

const NOW = new Date("2026-12-04T12:00:00Z").getTime();

describe("formatRelativeTime", () => {
  it("formats recent timestamps", () => {
    expect(formatRelativeTime("2026-12-04T11:59:50Z", NOW)).toBe("just now");
    expect(formatRelativeTime("2026-12-04T11:55:00Z", NOW)).toBe("5m ago");
    expect(formatRelativeTime("2026-12-04T09:00:00Z", NOW)).toBe("3h ago");
    expect(formatRelativeTime("2026-12-02T12:00:00Z", NOW)).toBe("2d ago");
  });

  it("falls back to a short date for older timestamps", () => {
    expect(formatRelativeTime("2026-10-01T12:00:00Z", NOW)).toBe("Oct 1");
  });

  it("returns an empty string for invalid values", () => {
    expect(formatRelativeTime("not-a-date", NOW)).toBe("");
  });
});
