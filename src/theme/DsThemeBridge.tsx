import { type ReactNode } from "react";
import { ThemeProvider as StyledThemeProvider, type DefaultTheme } from "styled-components";
import { MailDuckThemeProvider, type Theme } from "@pretorianx/mailduck-design-system";

import { applySchemeThemeOverride } from "./schemeOverrides";
import { useTheme } from "./ThemeContext";

function overrideTheme(outer?: DefaultTheme): DefaultTheme {
  return applySchemeThemeOverride(outer as unknown as Theme) as unknown as DefaultTheme;
}

/**
 * Syncs duckwebmail ThemeContext (storage + data attributes) into the
 * design-system styled-components theme / scheme CSS bridge, then applies
 * the local scheme overrides so design-system components match the page CSS.
 */
export function DsThemeBridge({ children }: { children: ReactNode }) {
  const { theme, scheme } = useTheme();
  return (
    <MailDuckThemeProvider mode={theme} scheme={scheme}>
      <StyledThemeProvider theme={overrideTheme}>{children}</StyledThemeProvider>
    </MailDuckThemeProvider>
  );
}
