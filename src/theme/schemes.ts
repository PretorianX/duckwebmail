import {
  DEFAULT_THEME_SCHEME,
  THEME_SCHEMES as DS_THEME_SCHEMES,
  THEME_SCHEME_IDS,
  buildSchemeCss,
  isThemeSchemeId,
  type ThemeSchemeId,
} from "@pretorianx/mailduck-design-system";

import { SCHEME_OVERRIDES, buildSchemeOverrideCss } from "./schemeOverrides";

export type { ThemeSchemeId };
export { DEFAULT_THEME_SCHEME, isThemeSchemeId, THEME_SCHEME_IDS };

type SchemeTable = typeof DS_THEME_SCHEMES;

/**
 * Duckwebmail settings UI still reads id/label/vars from this table.
 * Design-system schemes, with the local overrides from `schemeOverrides.ts` applied on top.
 */
export const THEME_SCHEMES: SchemeTable = Object.fromEntries(
  THEME_SCHEME_IDS.map((id) => {
    const base = DS_THEME_SCHEMES[id];
    const override = SCHEME_OVERRIDES[id];
    if (!override) return [id, base];
    return [
      id,
      {
        ...base,
        vars: { ...base.vars, ...override.vars },
        darkVars: { ...base.darkVars, ...override.darkVars }
      }
    ];
  })
) as SchemeTable;

export const schemeCss = `${buildSchemeCss()}\n${buildSchemeOverrideCss()}`;
