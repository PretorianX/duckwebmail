import { describe, expect, it } from "vitest";
import { getTheme } from "@pretorianx/mailduck-design-system";

import { SCHEME_OVERRIDES, applySchemeThemeOverride, buildSchemeOverrideCss } from "./schemeOverrides";

describe("scheme overrides", () => {
  it("patches the design-system theme for pure-email in light mode", () => {
    const theme = applySchemeThemeOverride(getTheme("pure-email", "light"));
    expect(theme.colors.primary).toBe("#24664d");
    expect(theme.colors.primaryLight).toBe("#e7f0e2");
    expect(theme.colors.background).toBe("#f4f6f3");
    expect(theme.colors.text.primary).toBe("#20352c");
    expect(theme.typography.fontFamily.sans).toContain("-apple-system");
    // Tokens the override does not name stay as the design system defines them.
    expect(theme.colors.error).toBe(getTheme("pure-email", "light").colors.error);
    expect(theme.spacing).toBe(getTheme("pure-email", "light").spacing);
  });

  it("patches the design-system theme for pure-email in dark mode", () => {
    const theme = applySchemeThemeOverride(getTheme("pure-email", "dark"));
    expect(theme.mode).toBe("dark");
    expect(theme.colors.background).toBe("#101712");
    expect(theme.colors.surface).toBe("#18201b");
    expect(theme.colors.primaryDark).toBe("#a9d690");
  });

  it("returns the same theme object for schemes without an override", () => {
    for (const id of ["duck", "duck2", "paper", "mono"] as const) {
      const base = getTheme(id, "light");
      expect(applySchemeThemeOverride(base)).toBe(base);
    }
  });

  it("gives dark mode a value for every colour variable set in light mode", () => {
    const sameInBothModes = new Set([
      "--focus-ring-color",
      "--meter-color",
      "--compose-font-family",
      "--compose-font-size",
      "--compose-line-height"
    ]);
    for (const override of Object.values(SCHEME_OVERRIDES)) {
      if (!override) continue;
      for (const [name, value] of Object.entries(override.vars)) {
        if (sameInBothModes.has(name) || value.startsWith("var(") || !/#|rgba?\(/.test(value)) continue;
        expect(override.darkVars, name).toHaveProperty(name);
      }
    }
  });

  it("scopes the generated CSS to the body so it wins over the design-system rules", () => {
    const css = buildSchemeOverrideCss();
    expect(css).toContain("body[data-scheme='pure-email'] {");
    expect(css).toContain("body[data-theme='dark'][data-scheme='pure-email'] {");
    expect(css).toContain("--on-accent-color: #ffffff;");
    expect(css).toContain("--on-accent-color: #142b1a;");
  });
});
