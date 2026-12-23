/* eslint-disable react-refresh/only-export-components */
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode
} from "react";

import {
  AUTO_TIMEZONE,
  MAX_EXTRA_TIMEZONES,
  STORAGE_EXTRA_TIMEZONES,
  STORAGE_TIMEZONE,
  browserTimeZone,
  isValidTimeZone,
  listSupportedTimeZones,
  normalizeStoredExtraTimeZones,
  readExtraTimeZones,
  readTimeZonePreference,
  resolveTimeZone,
  type TimeZonePreference
} from "./timezones";
import {
  readWorkingHours,
  writeWorkingHours,
  type CalendarWorkingHours
} from "./workingHours";

export { STORAGE_TIMEZONE, STORAGE_EXTRA_TIMEZONES, AUTO_TIMEZONE };
export { STORAGE_WORKING_HOURS } from "./workingHours";

type TimezoneContextValue = {
  timeZone: string;
  timeZonePreference: TimeZonePreference;
  browserTimeZone: string;
  setTimeZone: (tz: TimeZonePreference) => void;
  additionalTimeZones: string[];
  setAdditionalTimeZones: (zones: string[]) => void;
  addAdditionalTimeZone: (tz: string) => void;
  removeAdditionalTimeZone: (tz: string) => void;
  supportedTimeZones: readonly string[];
  workingHours: CalendarWorkingHours;
  setWorkingHours: (value: CalendarWorkingHours) => void;
};

const TimezoneContext = createContext<TimezoneContextValue | undefined>(undefined);

export function useTimezone(): TimezoneContextValue {
  const ctx = useContext(TimezoneContext);
  if (!ctx) throw new Error("useTimezone must be used within TimezoneProvider");
  return ctx;
}

export function TimezoneProvider({ children }: { children: ReactNode }) {
  const browser = useMemo(() => browserTimeZone(), []);
  const supportedTimeZones = useMemo(() => listSupportedTimeZones(), []);
  const [timeZonePreference, setTimeZonePreference] = useState<TimeZonePreference>(() =>
    readTimeZonePreference(localStorage)
  );
  const timeZone = resolveTimeZone(timeZonePreference);
  const [storedAdditionalTimeZones, setStoredAdditionalTimeZones] = useState<string[]>(() =>
    readExtraTimeZones(localStorage)
  );
  const additionalTimeZones = useMemo(
    () => storedAdditionalTimeZones.filter((tz) => tz !== timeZone).slice(0, MAX_EXTRA_TIMEZONES),
    [storedAdditionalTimeZones, timeZone]
  );
  const [workingHours, setWorkingHoursState] = useState<CalendarWorkingHours>(() =>
    readWorkingHours(localStorage)
  );

  const persistTimeZoneRef = useRef(localStorage.getItem(STORAGE_TIMEZONE) !== null);
  const persistExtraRef = useRef(localStorage.getItem(STORAGE_EXTRA_TIMEZONES) !== null);
  useEffect(() => {
    if (!persistTimeZoneRef.current) return;
    localStorage.setItem(STORAGE_TIMEZONE, timeZonePreference);
  }, [timeZonePreference]);

  useEffect(() => {
    if (!persistExtraRef.current) return;
    localStorage.setItem(STORAGE_EXTRA_TIMEZONES, JSON.stringify(storedAdditionalTimeZones));
  }, [storedAdditionalTimeZones]);

  const setTimeZone = useCallback((tz: TimeZonePreference) => {
    if (tz !== AUTO_TIMEZONE && !isValidTimeZone(tz)) return;
    persistTimeZoneRef.current = true;
    setTimeZonePreference(tz);
  }, []);

  const setAdditionalTimeZones = useCallback((zones: string[]) => {
    persistExtraRef.current = true;
    setStoredAdditionalTimeZones(normalizeStoredExtraTimeZones(zones));
  }, []);

  const addAdditionalTimeZone = useCallback(
    (tz: string) => {
      if (tz === timeZone) return;
      persistExtraRef.current = true;
      setStoredAdditionalTimeZones((prev) => {
        const hasHiddenPrimary = prev.includes(timeZone);
        const cap = hasHiddenPrimary ? MAX_EXTRA_TIMEZONES + 1 : MAX_EXTRA_TIMEZONES;
        return normalizeStoredExtraTimeZones([...prev, tz], cap);
      });
    },
    [timeZone]
  );

  const removeAdditionalTimeZone = useCallback((tz: string) => {
    persistExtraRef.current = true;
    setStoredAdditionalTimeZones((prev) => prev.filter((item) => item !== tz));
  }, []);

  const setWorkingHours = useCallback((value: CalendarWorkingHours) => {
    setWorkingHoursState(value);
    writeWorkingHours(localStorage, value);
  }, []);

  const value = useMemo(
    () => ({
      timeZone,
      timeZonePreference,
      browserTimeZone: browser,
      setTimeZone,
      additionalTimeZones,
      setAdditionalTimeZones,
      addAdditionalTimeZone,
      removeAdditionalTimeZone,
      supportedTimeZones,
      workingHours,
      setWorkingHours
    }),
    [
      addAdditionalTimeZone,
      additionalTimeZones,
      browser,
      removeAdditionalTimeZone,
      setAdditionalTimeZones,
      setTimeZone,
      setWorkingHours,
      supportedTimeZones,
      timeZone,
      timeZonePreference,
      workingHours
    ]
  );

  return <TimezoneContext.Provider value={value}>{children}</TimezoneContext.Provider>;
}
