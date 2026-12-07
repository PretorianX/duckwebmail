import { describe, expect, test } from "vitest";

import { clampImageWidth } from "./resizableImage";

describe("clampImageWidth", () => {
  test("grows and shrinks inside the allowed range", () => {
    expect(clampImageWidth(120, 40)).toBe(160);
    expect(clampImageWidth(120, -30)).toBe(90);
  });

  test("stays between 48 and 800 px", () => {
    expect(clampImageWidth(50, -100)).toBe(48);
    expect(clampImageWidth(790, 50)).toBe(800);
  });
});
