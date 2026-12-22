import { beforeEach, describe, expect, test } from "vitest";

import {
  DEFAULT_WORKING_HOURS,
  STORAGE_WORKING_HOURS,
  readWorkingHours,
  writeWorkingHours
} from "./workingHours";

describe("workingHours", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("falls back to the default working hours", () => {
    expect(readWorkingHours(localStorage)).toEqual(DEFAULT_WORKING_HOURS);
  });

  test("reads a valid stored value", () => {
    writeWorkingHours(localStorage, {
      enabled: false,
      startHour: 8,
      endHour: 16,
      days: [1, 2, 3]
    });
    expect(readWorkingHours(localStorage)).toEqual({
      enabled: false,
      startHour: 8,
      endHour: 16,
      days: [1, 2, 3]
    });
  });

  test("rejects an invalid range and unknown days", () => {
    localStorage.setItem(
      STORAGE_WORKING_HOURS,
      JSON.stringify({ enabled: true, startHour: 18, endHour: 9, days: [1] })
    );
    expect(readWorkingHours(localStorage)).toEqual(DEFAULT_WORKING_HOURS);

    localStorage.setItem(
      STORAGE_WORKING_HOURS,
      JSON.stringify({ enabled: true, startHour: 9, endHour: 18, days: [9] })
    );
    expect(readWorkingHours(localStorage)).toEqual(DEFAULT_WORKING_HOURS);
  });
});
