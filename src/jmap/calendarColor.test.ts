import { describe, expect, test } from "vitest";

import { calendarColorChoices, calendarMarkColor, pureEmailCalendarAccent } from "./calendarColor";

const TEAL = "#14b8a6";

describe("calendarMarkColor", () => {
  test("replaces the spare orange with the Pure Email accent", () => {
    expect(calendarMarkColor("#e67e22", TEAL)).toBe(TEAL);
    expect(calendarMarkColor("#E67E22", TEAL)).toBe(TEAL);
    expect(calendarMarkColor("", TEAL)).toBe(TEAL);
    expect(calendarMarkColor(undefined, TEAL)).toBe(TEAL);
  });

  test("keeps a color the user chose", () => {
    expect(calendarMarkColor("#2563eb", TEAL)).toBe("#2563eb");
  });

  test("keeps the orange mark on other schemes", () => {
    expect(calendarMarkColor("#e67e22", null)).toBe("#e67e22");
    expect(calendarMarkColor(undefined, null)).toBe("#e67e22");
  });
});

describe("pure email calendar palette", () => {
  test("uses the scheme accent for each mode", () => {
    expect(pureEmailCalendarAccent("pure-email", "light")).toBe("#145b47");
    expect(pureEmailCalendarAccent("pure-email", "dark")).toBe("#a9d690");
  });

  test("drops the spare orange", () => {
    expect(pureEmailCalendarAccent("duck", "dark")).toBeNull();
    expect(calendarColorChoices(TEAL, ["#e67e22", "#2563eb", "#16a34a"])).toEqual([
      TEAL,
      "#2563eb",
      "#16a34a"
    ]);
  });
});
