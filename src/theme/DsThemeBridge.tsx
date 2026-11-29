import { type ReactNode } from "react";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";

import { useTheme } from "./ThemeContext";

/**
 * Syncs duckwebmail ThemeContext (storage + data attributes) into the
 * design-system styled-components theme / scheme CSS bridge.
 */
export function DsThemeBridge({ children }: { children: ReactNode }) {
  const { theme, scheme } = useTheme();
  return (
    <MailDuckThemeProvider key={`${scheme}-${theme}`} defaultMode={theme} defaultScheme={scheme}>
      {children}
    </MailDuckThemeProvider>
  );
}
