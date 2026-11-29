import {
  DEFAULT_THEME_SCHEME,
  THEME_SCHEMES as DS_THEME_SCHEMES,
  THEME_SCHEME_IDS,
  buildSchemeCss,
  isThemeSchemeId,
  type ThemeSchemeId,
} from "@pretorianx/mailduck-design-system";

export type { ThemeSchemeId };
export { DEFAULT_THEME_SCHEME, isThemeSchemeId, THEME_SCHEME_IDS };

/** Duckwebmail settings UI still reads id/label/vars from this table. */
export const THEME_SCHEMES = DS_THEME_SCHEMES;

export const schemeCss = buildSchemeCss();
