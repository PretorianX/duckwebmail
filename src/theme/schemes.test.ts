import { describe, expect, it } from "vitest";
import { THEME_SCHEMES, isThemeSchemeId, schemeCss } from "./schemes";

describe("schemes from design-system", () => {
  it("exposes pure-email", () => {
    expect(isThemeSchemeId("pure-email")).toBe(true);
    expect(THEME_SCHEMES["pure-email"].vars["--accent-color"]).toBe("#0d9488");
  });

  it("includes pure-email in generated CSS", () => {
    expect(schemeCss).toContain("[data-scheme='pure-email']");
    expect(schemeCss).toContain("--accent-color: #0d9488");
  });
});
