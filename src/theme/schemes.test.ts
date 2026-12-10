import { describe, expect, it } from "vitest";
import { THEME_SCHEMES as DS_THEME_SCHEMES } from "@pretorianx/mailduck-design-system";
import { THEME_SCHEMES, isThemeSchemeId, schemeCss } from "./schemes";

describe("schemes from design-system", () => {
  it("exposes pure-email with the local palette", () => {
    expect(isThemeSchemeId("pure-email")).toBe(true);
    expect(THEME_SCHEMES["pure-email"].vars["--accent-color"]).toBe("#25694e");
    expect(THEME_SCHEMES["pure-email"].darkVars?.["--accent-color"]).toBe("#a9d690");
  });

  it("includes pure-email in generated CSS", () => {
    expect(schemeCss).toContain("[data-scheme='pure-email']");
    expect(schemeCss).toContain("body[data-scheme='pure-email']");
    expect(schemeCss).toContain("body[data-theme='dark'][data-scheme='pure-email']");
    expect(schemeCss).toContain("--accent-color: #25694e");
  });

  it("leaves the other schemes as the design system ships them", () => {
    for (const id of ["duck", "duck2", "paper", "mono"] as const) {
      expect(THEME_SCHEMES[id]).toBe(DS_THEME_SCHEMES[id]);
      expect(schemeCss).not.toContain(`body[data-scheme='${id}']`);
    }
  });
});
