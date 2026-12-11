import { describe, expect, test } from "vitest";

import { buildFromAddress, formatFromMailbox } from "./fromMailbox";

describe("formatFromMailbox", () => {
  test("joins the given name and the family name with one space", () => {
    expect(formatFromMailbox("ada@mail.test", "Ada", "Lovelace")).toBe("Ada Lovelace <ada@mail.test>");
    expect(buildFromAddress("ada@mail.test", "Ada", "Lovelace")).toEqual({
      name: "Ada Lovelace",
      email: "ada@mail.test"
    });
  });

  test("uses the one name that is set", () => {
    expect(formatFromMailbox("ada@mail.test", "Ada", "")).toBe("Ada <ada@mail.test>");
    expect(formatFromMailbox("ada@mail.test", "Ada", "   ")).toBe("Ada <ada@mail.test>");
    expect(formatFromMailbox("ada@mail.test", "", "Lovelace")).toBe("Lovelace <ada@mail.test>");
    expect(formatFromMailbox("ada@mail.test", "  ", "Lovelace")).toBe("Lovelace <ada@mail.test>");
    expect(buildFromAddress("ada@mail.test", "", "Lovelace")).toEqual({
      name: "Lovelace",
      email: "ada@mail.test"
    });
  });

  test("keeps a bare email when both names are blank", () => {
    expect(formatFromMailbox("ada.lovelace@mail.test", "", "")).toBe("ada.lovelace@mail.test");
    expect(formatFromMailbox("ada.lovelace@mail.test", "  ", " \t ")).toBe("ada.lovelace@mail.test");
    expect(buildFromAddress("ada.lovelace@mail.test", "", "")).toEqual({
      email: "ada.lovelace@mail.test"
    });
    expect(buildFromAddress("ada.lovelace@mail.test", " ", " ").name).toBeUndefined();
  });

  test("quotes a display name that contains a special character", () => {
    expect(formatFromMailbox("ada@mail.test", "Doe,", "John")).toBe('"Doe, John" <ada@mail.test>');
    expect(formatFromMailbox("ada@mail.test", 'Ann "Ada"', "")).toBe('"Ann \\"Ada\\"" <ada@mail.test>');
    expect(buildFromAddress("ada@mail.test", "Doe,", "John")).toEqual({
      name: "Doe, John",
      email: "ada@mail.test"
    });
  });
});
