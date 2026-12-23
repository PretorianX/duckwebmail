import {
  DEFAULT_WORKING_HOURS,
  type CalendarWorkingHours
} from "@pretorianx/mailduck-design-system";

export const STORAGE_WORKING_HOURS = "duckwebmail:workingHours";

export { DEFAULT_WORKING_HOURS };
export type { CalendarWorkingHours };

function isHour(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

export function isWorkingHours(value: unknown): value is CalendarWorkingHours {
  if (!value || typeof value !== "object") return false;
  const candidate = value as Partial<CalendarWorkingHours>;
  if (typeof candidate.enabled !== "boolean") return false;
  if (!isHour(candidate.startHour, 0, 23)) return false;
  if (!isHour(candidate.endHour, 1, 24)) return false;
  if (candidate.startHour >= candidate.endHour) return false;
  if (!Array.isArray(candidate.days)) return false;
  return candidate.days.every((day) => isHour(day, 0, 6));
}

export function readWorkingHours(storage: Storage): CalendarWorkingHours {
  const raw = storage.getItem(STORAGE_WORKING_HOURS);
  if (!raw) return { ...DEFAULT_WORKING_HOURS, days: [...DEFAULT_WORKING_HOURS.days] };
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (!isWorkingHours(parsed)) {
      return { ...DEFAULT_WORKING_HOURS, days: [...DEFAULT_WORKING_HOURS.days] };
    }
    return {
      enabled: parsed.enabled,
      startHour: parsed.startHour,
      endHour: parsed.endHour,
      days: [...parsed.days]
    };
  } catch {
    return { ...DEFAULT_WORKING_HOURS, days: [...DEFAULT_WORKING_HOURS.days] };
  }
}

export function writeWorkingHours(storage: Storage, value: CalendarWorkingHours): void {
  const next = isWorkingHours(value)
    ? value
    : { ...DEFAULT_WORKING_HOURS, days: [...DEFAULT_WORKING_HOURS.days] };
  storage.setItem(STORAGE_WORKING_HOURS, JSON.stringify(next));
}
