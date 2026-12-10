import type { Theme, ThemeSchemeId } from "@pretorianx/mailduck-design-system";

type CssVars = Record<`--${string}`, string>;

/** Colors of the design-system styled theme that a scheme may replace. */
type ThemeColorPatch = {
  primary: string;
  primaryLight: string;
  primaryDark: string;
  accent: string;
  accentLight: string;
  accentDark: string;
  background: string;
  surface: string;
  border: string;
  text: { primary: string; secondary: string; disabled: string };
  gray: Record<50 | 100 | 200 | 300 | 400 | 500 | 600 | 700 | 800 | 900, string>;
  brand: Theme["colors"]["brand"];
};

type ThemePatch = {
  colors: ThemeColorPatch;
};

export type SchemeOverride = {
  /** CSS variables for light mode. Replace the ones the design system ships for the scheme. */
  vars: CssVars;
  /** CSS variables for dark mode. Must repeat every key of `vars` that differs in dark. */
  darkVars: CssVars;
  /** Font stack for the page and for design-system components. */
  fontFamily?: string;
  /** Patch for the styled-components theme that design-system components read. */
  theme: { light: ThemePatch; dark: ThemePatch };
};

const SYSTEM_FONT = "-apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";

/**
 * Pure Email palette (calm green). Names in comments are the roles the design uses:
 * bg, panel, soft, ink, muted, line, accent, active, button, on (text on button).
 */
const pureEmail: SchemeOverride = {
  fontFamily: SYSTEM_FONT,
  vars: {
    "--bg-color": "#f4f6f3",
    "--background-color": "#f4f6f3",
    "--surface-color": "#ffffff",
    "--card-background": "#ffffff",
    "--secondary-color": "#f7f9f6",
    "--surface-soft": "#f7f9f6",
    "--text-primary": "#20352c",
    "--text-color": "#20352c",
    "--text-secondary": "#6b786f",
    "--light-text": "#6b786f",
    "--border-color": "#e1e7df",
    "--primary-color": "#25694e",
    "--accent-color": "#25694e",
    "--accent-rgb": "37, 105, 78",
    "--accent-hover": "#1f5a43",
    "--hover-color": "#f7f9f6",
    "--active-color": "#e7f0e2",
    "--on-accent-color": "#ffffff",
    "--focus-ring-color": "#518de0",
    "--shadow-color": "rgba(22, 53, 34, 0.08)",
    "--elevated-shadow": "0 20px 70px rgba(22, 53, 34, 0.125)",
    "--overlay-color": "rgba(17, 28, 25, 0.4)",
    "--meter-color": "#92b577",
    "--avatar-background": "#e8e4d7",
    "--avatar-color": "#665d45",
    "--round-button-background": "var(--card-background)",
    "--round-button-color": "var(--text-color)",
    "--round-button-border": "1px solid var(--border-color)",
    "--round-button-hover": "var(--active-color)",
    "--menu-item-weight": "400",
    "--menu-title-weight": "600",
    "--menu-label-spacing": "0.13em",
    "--menu-item-hover-border": "transparent",
    "--duck-orange": "#24664d",
    "--duck-orange-rgb": "36, 102, 77",
    "--duck-orange-light": "#215f48",
    "--duck-black": "#20352c",
    "--duck-gray": "#f4f6f3",
    "--duck-white": "#ffffff",
    "--duck-yellow": "#e7f0e2",
    "--dark-button-text": "#ffffff",
    "--compose-font-family": SYSTEM_FONT,
    "--compose-font-size": "15px",
    "--compose-line-height": "1.7",
    "--compose-toolbar-bg": "#f7f9f6",
    "--compose-quote-bg": "#f7f9f6",
    "--compose-quote-border": "#25694e"
  },
  darkVars: {
    "--bg-color": "#101712",
    "--background-color": "#101712",
    "--surface-color": "#18201b",
    "--card-background": "#18201b",
    "--secondary-color": "#1d2821",
    "--surface-soft": "#1d2821",
    "--text-primary": "#e5ede6",
    "--text-color": "#e5ede6",
    "--text-secondary": "#a2afa5",
    "--light-text": "#a2afa5",
    "--border-color": "#303e33",
    "--primary-color": "#a9d690",
    "--accent-color": "#a9d690",
    "--accent-rgb": "169, 214, 144",
    "--accent-hover": "#b7df9c",
    "--hover-color": "#1d2821",
    "--active-color": "#2a3d2c",
    "--on-accent-color": "#142b1a",
    "--focus-ring-color": "#518de0",
    "--shadow-color": "rgba(0, 0, 0, 0.4)",
    "--elevated-shadow": "0 20px 70px rgba(0, 0, 0, 0.4)",
    "--overlay-color": "rgba(0, 0, 0, 0.5)",
    "--meter-color": "#92b577",
    "--avatar-background": "#2a3d2c",
    "--avatar-color": "#a9d690",
    "--duck-orange": "#b7df9c",
    "--duck-orange-rgb": "183, 223, 156",
    "--duck-orange-light": "#a9d690",
    "--duck-black": "#e5ede6",
    "--duck-gray": "#101712",
    "--duck-white": "#18201b",
    "--duck-yellow": "#2a3d2c",
    "--dark-button-text": "#142b1a",
    "--dark-input-bg": "#1d2821",
    "--dark-border": "#303e33",
    "--compose-toolbar-bg": "#1d2821",
    "--compose-quote-bg": "#1d2821",
    "--compose-quote-border": "#a9d690"
  },
  theme: {
    light: {
      colors: {
        primary: "#24664d",
        primaryLight: "#e7f0e2",
        primaryDark: "#25694e",
        accent: "#25694e",
        accentLight: "#e7f0e2",
        accentDark: "#1f5a43",
        background: "#f4f6f3",
        surface: "#ffffff",
        border: "#e1e7df",
        text: { primary: "#20352c", secondary: "#6b786f", disabled: "#9aa59d" },
        gray: {
          50: "#ffffff",
          100: "#f7f9f6",
          200: "#f4f6f3",
          300: "#e1e7df",
          400: "#c5cfc6",
          500: "#94a097",
          600: "#6b786f",
          700: "#4d5c53",
          800: "#33463c",
          900: "#20352c"
        },
        brand: {
          duckOrange: "#24664d",
          duckOrangeLight: "#24664d",
          duckYellow: "#e7f0e2",
          duckBlack: "#20352c",
          duckGray: "#f4f6f3",
          duckWhite: "#ffffff"
        }
      }
    },
    dark: {
      colors: {
        // Design-system buttons draw white text on `primary`, so dark mode keeps a deep green here
        // instead of the light button colour the CSS variables use.
        primary: "#2f7d5b",
        primaryLight: "#2a3d2c",
        primaryDark: "#a9d690",
        accent: "#a9d690",
        accentLight: "#2a3d2c",
        accentDark: "#b7df9c",
        background: "#101712",
        surface: "#18201b",
        border: "#303e33",
        text: { primary: "#e5ede6", secondary: "#a2afa5", disabled: "#6f7d73" },
        gray: {
          50: "#e5ede6",
          100: "#1d2821",
          200: "#101712",
          300: "#303e33",
          400: "#46564a",
          500: "#6f7d73",
          600: "#a2afa5",
          700: "#c3cdc5",
          800: "#d6dfd8",
          900: "#e5ede6"
        },
        brand: {
          duckOrange: "#2f7d5b",
          duckOrangeLight: "#2f7d5b",
          duckYellow: "#2a3d2c",
          duckBlack: "#e5ede6",
          duckGray: "#101712",
          duckWhite: "#18201b"
        }
      }
    }
  }
};

/**
 * Schemes whose look this app refines on top of what the design-system package ships.
 * A scheme that is not listed here is used exactly as the package defines it.
 */
export const SCHEME_OVERRIDES: Partial<Record<ThemeSchemeId, SchemeOverride>> = {
  "pure-email": pureEmail
};

function block(selector: string, vars: CssVars): string {
  const body = Object.entries(vars)
    .map(([name, value]) => `    ${name}: ${value};`)
    .join("\n");
  return `
  ${selector} {
${body}
  }`;
}

/**
 * CSS for the overrides. The `body` prefix makes each rule more specific than the matching
 * design-system rule, so the order of the two style sheets in the page does not matter.
 */
export function buildSchemeOverrideCss(): string {
  return Object.entries(SCHEME_OVERRIDES)
    .map(([id, override]) => {
      if (!override) return "";
      const font = override.fontFamily
        ? `
  body[data-scheme='${id}'] {
    font-family: ${override.fontFamily};
  }`
        : "";
      return [
        block(`body[data-scheme='${id}']`, override.vars),
        block(`body[data-theme='dark'][data-scheme='${id}']`, override.darkVars),
        font
      ].join("\n");
    })
    .join("\n");
}

/** Applies a scheme override to the design-system styled theme. Other schemes pass through. */
export function applySchemeThemeOverride<T extends Theme>(theme: T): T {
  const override = theme.scheme ? SCHEME_OVERRIDES[theme.scheme as ThemeSchemeId] : undefined;
  if (!override) return theme;
  const patch = theme.mode === "dark" ? override.theme.dark : override.theme.light;
  const fontFamily = override.fontFamily
    ? { ...theme.typography.fontFamily, sans: override.fontFamily }
    : theme.typography.fontFamily;
  return {
    ...theme,
    typography: { ...theme.typography, fontFamily },
    brand: { ...theme.brand, ...patch.colors.brand },
    colors: {
      ...theme.colors,
      ...patch.colors,
      text: { ...theme.colors.text, ...patch.colors.text },
      gray: { ...theme.colors.gray, ...patch.colors.gray },
      brand: { ...theme.colors.brand, ...patch.colors.brand }
    }
  };
}
