export type TimeZoneId =
  | "UTC"
  | "Europe/London"
  | "Europe/Paris"
  | "Europe/Berlin"
  | "Europe/Warsaw"
  | "Europe/Kyiv"
  | "Europe/Istanbul"
  | "Europe/Moscow"
  | "Africa/Cairo"
  | "Africa/Johannesburg"
  | "Asia/Jerusalem"
  | "Asia/Riyadh"
  | "Asia/Dubai"
  | "Asia/Tehran"
  | "Asia/Karachi"
  | "Asia/Kolkata"
  | "Asia/Dhaka"
  | "Asia/Bangkok"
  | "Asia/Singapore"
  | "Asia/Shanghai"
  | "Asia/Hong_Kong"
  | "Asia/Tokyo"
  | "Asia/Seoul"
  | "Australia/Sydney"
  | "Pacific/Auckland"
  | "America/St_Johns"
  | "America/Halifax"
  | "America/New_York"
  | "America/Chicago"
  | "America/Denver"
  | "America/Los_Angeles"
  | "America/Anchorage"
  | "Pacific/Honolulu"
  | "America/Sao_Paulo"
  | "America/Argentina/Buenos_Aires"
  | "America/Santiago"
  | "America/Mexico_City";

export const TIMEZONE_OPTIONS: ReadonlyArray<{ id: TimeZoneId; label: string }> = [
  { id: "UTC", label: "UTC" },
  { id: "Europe/London", label: "Europe/London" },
  { id: "Europe/Paris", label: "Europe/Paris" },
  { id: "Europe/Berlin", label: "Europe/Berlin" },
  { id: "Europe/Warsaw", label: "Europe/Warsaw" },
  { id: "Europe/Kyiv", label: "Europe/Kyiv" },
  { id: "Europe/Istanbul", label: "Europe/Istanbul" },
  { id: "Europe/Moscow", label: "Europe/Moscow" },
  { id: "Africa/Cairo", label: "Africa/Cairo" },
  { id: "Africa/Johannesburg", label: "Africa/Johannesburg" },
  { id: "Asia/Jerusalem", label: "Asia/Jerusalem" },
  { id: "Asia/Riyadh", label: "Asia/Riyadh" },
  { id: "Asia/Dubai", label: "Asia/Dubai" },
  { id: "Asia/Tehran", label: "Asia/Tehran" },
  { id: "Asia/Karachi", label: "Asia/Karachi" },
  { id: "Asia/Kolkata", label: "Asia/Kolkata" },
  { id: "Asia/Dhaka", label: "Asia/Dhaka" },
  { id: "Asia/Bangkok", label: "Asia/Bangkok" },
  { id: "Asia/Singapore", label: "Asia/Singapore" },
  { id: "Asia/Shanghai", label: "Asia/Shanghai" },
  { id: "Asia/Hong_Kong", label: "Asia/Hong_Kong" },
  { id: "Asia/Tokyo", label: "Asia/Tokyo" },
  { id: "Asia/Seoul", label: "Asia/Seoul" },
  { id: "Australia/Sydney", label: "Australia/Sydney" },
  { id: "Pacific/Auckland", label: "Pacific/Auckland" },
  { id: "America/St_Johns", label: "America/St_Johns" },
  { id: "America/Halifax", label: "America/Halifax" },
  { id: "America/New_York", label: "America/New_York" },
  { id: "America/Chicago", label: "America/Chicago" },
  { id: "America/Denver", label: "America/Denver" },
  { id: "America/Los_Angeles", label: "America/Los_Angeles" },
  { id: "America/Anchorage", label: "America/Anchorage" },
  { id: "Pacific/Honolulu", label: "Pacific/Honolulu" },
  { id: "America/Mexico_City", label: "America/Mexico_City" },
  { id: "America/Sao_Paulo", label: "America/Sao_Paulo" },
  { id: "America/Argentina/Buenos_Aires", label: "America/Argentina/Buenos_Aires" },
  { id: "America/Santiago", label: "America/Santiago" }
];

export const AUTO_TIMEZONE = "auto" as const;
export type TimeZonePreference = typeof AUTO_TIMEZONE | string;
export const STORAGE_TIMEZONE = "duckwebmail:timeZone";
export const STORAGE_EXTRA_TIMEZONES = "duckwebmail:extraTimeZones";
export const MAX_EXTRA_TIMEZONES = 4;

export function isTimeZoneId(value: unknown): value is TimeZoneId {
  return typeof value === "string" && TIMEZONE_OPTIONS.some((z) => z.id === value);
}

export function isValidTimeZone(tz: unknown): tz is string {
  if (typeof tz !== "string" || tz.trim() === "") return false;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

export function browserTimeZone(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
  return isValidTimeZone(tz) ? tz : "UTC";
}

export function listSupportedTimeZones(): string[] {
  const ids = new Set<string>(TIMEZONE_OPTIONS.map((zone) => zone.id));
  const browser = browserTimeZone();
  ids.add(browser);
  const supported =
    typeof Intl.supportedValuesOf === "function" ? Intl.supportedValuesOf("timeZone") : [];
  supported.forEach((tz) => {
    if (isValidTimeZone(tz)) ids.add(tz);
  });
  return Array.from(ids);
}

export function readTimeZonePreference(storage: Storage): TimeZonePreference {
  const saved = storage.getItem(STORAGE_TIMEZONE);
  if (saved === AUTO_TIMEZONE) return AUTO_TIMEZONE;
  if (isValidTimeZone(saved)) return saved;
  return AUTO_TIMEZONE;
}

export function resolveTimeZone(preference: TimeZonePreference): string {
  if (preference === AUTO_TIMEZONE) return browserTimeZone();
  return isValidTimeZone(preference) ? preference : browserTimeZone();
}

export function normalizeExtraTimeZones(value: unknown, primaryTimeZone: string): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  value.forEach((entry) => {
    if (!isValidTimeZone(entry) || entry === primaryTimeZone || seen.has(entry)) return;
    seen.add(entry);
    result.push(entry);
  });
  return result.slice(0, MAX_EXTRA_TIMEZONES);
}

export function readExtraTimeZones(storage: Storage, primaryTimeZone?: string): string[] {
  const raw = storage.getItem(STORAGE_EXTRA_TIMEZONES);
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (primaryTimeZone === undefined) {
      return normalizeStoredExtraTimeZones(parsed, MAX_EXTRA_TIMEZONES + 1);
    }
    return normalizeExtraTimeZones(parsed, primaryTimeZone);
  } catch {
    return [];
  }
}

export function normalizeStoredExtraTimeZones(
  value: unknown,
  maxCount = MAX_EXTRA_TIMEZONES
): string[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const result: string[] = [];
  value.forEach((entry) => {
    if (!isValidTimeZone(entry) || seen.has(entry)) return;
    seen.add(entry);
    result.push(entry);
  });
  return result.slice(0, maxCount);
}

const WALL_ISO = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2}))?/;

function pad2(value: number): string {
  return String(value).padStart(2, "0");
}

export type ZonedWallParts = {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
  second: number;
};

export function formatZonedWallIso(parts: ZonedWallParts): string {
  return `${parts.year}-${pad2(parts.month)}-${pad2(parts.day)}T${pad2(parts.hour)}:${pad2(parts.minute)}:${pad2(parts.second)}`;
}

export function getZonedWallParts(date: Date, timeZone: string): ZonedWallParts {
  const zone = isValidTimeZone(timeZone) ? timeZone : "UTC";
  const formatter = new Intl.DateTimeFormat("en-US", {
    timeZone: zone,
    year: "numeric",
    month: "numeric",
    day: "numeric",
    hour: "numeric",
    minute: "numeric",
    second: "numeric",
    hourCycle: "h23"
  });
  const parts = formatter.formatToParts(date);
  const read = (type: Intl.DateTimeFormatPartTypes) =>
    Number(parts.find((part) => part.type === type)?.value ?? "0");
  let hour = read("hour");
  if (hour === 24) hour = 0;
  return {
    year: read("year"),
    month: read("month"),
    day: read("day"),
    hour,
    minute: read("minute"),
    second: read("second")
  };
}

function zoneOffsetMs(instant: Date, timeZone: string): number {
  const parts = getZonedWallParts(instant, timeZone);
  const asUtc = Date.UTC(
    parts.year,
    parts.month - 1,
    parts.day,
    parts.hour,
    parts.minute,
    parts.second
  );
  return asUtc - instant.getTime();
}

export function zonedWallToUtc(wallIso: string, timeZone: string): Date {
  const match = WALL_ISO.exec(wallIso.trim());
  if (!match || !isValidTimeZone(timeZone)) return new Date(wallIso);
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const hour = Number(match[4]);
  const minute = Number(match[5]);
  const second = Number(match[6] ?? 0);
  const utcGuess = Date.UTC(year, month - 1, day, hour, minute, second);
  let instant = utcGuess - zoneOffsetMs(new Date(utcGuess), timeZone);
  instant = utcGuess - zoneOffsetMs(new Date(instant), timeZone);
  return new Date(instant);
}

export function convertWallTimeBetweenZones(
  wallIso: string,
  fromTimeZone: string,
  toTimeZone: string
): string {
  if (
    fromTimeZone === toTimeZone ||
    !isValidTimeZone(fromTimeZone) ||
    !isValidTimeZone(toTimeZone)
  ) {
    return wallIso;
  }
  const utc = zonedWallToUtc(wallIso, fromTimeZone);
  if (Number.isNaN(utc.getTime())) return wallIso;
  return formatZonedWallIso(getZonedWallParts(utc, toTimeZone));
}
