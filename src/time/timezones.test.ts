import { describe, expect, test } from "vitest";

import {
  convertWallTimeBetweenZones,
  getZonedWallParts,
  zonedWallToUtc
} from "./timezones";

describe("time zone wall-clock helpers", () => {
  test("reads New York wall parts from a UTC instant in winter", () => {
    expect(getZonedWallParts(new Date("2026-01-15T15:00:00.000Z"), "America/New_York")).toEqual({
      year: 2026,
      month: 1,
      day: 15,
      hour: 10,
      minute: 0,
      second: 0
    });
  });

  test("maps a New York winter wall time to the matching UTC instant", () => {
    expect(zonedWallToUtc("2026-01-15T10:00:00", "America/New_York").toISOString()).toBe(
      "2026-01-15T15:00:00.000Z"
    );
  });

  test("maps a New York summer wall time with daylight saving", () => {
    expect(zonedWallToUtc("2026-07-15T10:00:00", "America/New_York").toISOString()).toBe(
      "2026-07-15T14:00:00.000Z"
    );
  });

  test("converts a New York wall time into UTC wall time without shifting the instant", () => {
    expect(
      convertWallTimeBetweenZones("2026-01-15T10:00:00", "America/New_York", "UTC")
    ).toBe("2026-01-15T15:00:00");
    expect(
      zonedWallToUtc("2026-01-15T15:00:00", "UTC").toISOString()
    ).toBe(zonedWallToUtc("2026-01-15T10:00:00", "America/New_York").toISOString());
  });

  test("returns the original wall time when the zones match or are invalid", () => {
    expect(
      convertWallTimeBetweenZones("2026-01-15T10:00:00", "UTC", "UTC")
    ).toBe("2026-01-15T10:00:00");
    expect(
      convertWallTimeBetweenZones("2026-01-15T10:00:00", "Not/AZone", "UTC")
    ).toBe("2026-01-15T10:00:00");
  });
});
