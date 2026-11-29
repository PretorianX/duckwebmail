import { describe, expect, it } from "vitest";
import { colors } from "@pretorianx/mailduck-design-system";

describe("@pretorianx/mailduck-design-system", () => {
  it("exports design tokens", () => {
    expect(colors).toBeDefined();
    expect(typeof colors).toBe("object");
  });
});
