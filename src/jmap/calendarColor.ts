import { THEME_SCHEMES, type ThemeSchemeId } from "../theme/schemes";

export const LEGACY_CALENDAR_ORANGE = "#e67e22";

export function calendarMarkColor(color: string | null | undefined, accent: string | null): string {
  const value = color?.trim() ?? "";
  if (accent && (!value || value.toLowerCase() === LEGACY_CALENDAR_ORANGE)) {
    return accent;
  }
  return value || LEGACY_CALENDAR_ORANGE;
}

export function calendarColorChoices(accent: string | null, colors: readonly string[]): string[] {
  if (!accent) return [...colors];
  return [accent, ...colors.filter((color) => color.toLowerCase() !== LEGACY_CALENDAR_ORANGE)];
}

export function pureEmailCalendarAccent(scheme: ThemeSchemeId, theme: "light" | "dark"): string | null {
  if (scheme !== "pure-email") return null;
  const entry = THEME_SCHEMES["pure-email"];
  const vars = theme === "dark" ? entry.darkVars ?? entry.vars : entry.vars;
  return vars["--accent-color"] ?? null;
}
