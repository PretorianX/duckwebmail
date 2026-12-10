import { describe, expect, it } from "vitest";
import { getTheme } from "@pretorianx/mailduck-design-system";
import { THEME_SCHEMES, isThemeSchemeId, schemeCss } from "./schemes";

describe("schemes from design-system", () => {
  it("exposes pure-email with the green palette", () => {
    expect(isThemeSchemeId("pure-email")).toBe(true);
    expect(THEME_SCHEMES["pure-email"].vars["--accent-color"]).toBe("#25694e");
    expect(THEME_SCHEMES["pure-email"].darkVars?.["--accent-color"]).toBe("#a9d690");
  });

  it("includes pure-email in generated CSS", () => {
    expect(schemeCss).toContain("[data-scheme='pure-email']");
    expect(schemeCss).toContain("[data-theme='dark'][data-scheme='pure-email']");
    expect(schemeCss).toContain("--accent-color: #25694e");
  });

  it("defines the variables the pure-email layout rules read, in both modes", () => {
    const { vars, darkVars } = THEME_SCHEMES["pure-email"];
    for (const name of [
      "--surface-soft",
      "--active-color",
      "--on-accent-color",
      "--elevated-shadow",
      "--overlay-color",
      "--avatar-background",
      "--avatar-color"
    ] as const) {
      expect(vars, name).toHaveProperty(name);
      expect(darkVars, name).toHaveProperty(name);
    }
    expect(vars).toHaveProperty("--focus-ring-color");
    expect(vars).toHaveProperty("--meter-color");
  });

  it("gets the labeled rail and the card workspace only for pure-email", () => {
    expect(getTheme("pure-email", "light").layout).toEqual({ navRail: "labeled", workspace: "card" });
    for (const id of ["duck", "duck2", "paper", "mono"] as const) {
      expect(getTheme(id, "light").layout).toEqual({ navRail: "compact", workspace: "flush" });
    }
  });
});
