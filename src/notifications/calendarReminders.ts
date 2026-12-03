export type ReminderKind = "15m" | "1h" | "1d" | "none";

const LEAD_MS: Record<Exclude<ReminderKind, "none">, number> = {
  "15m": 15 * 60 * 1000,
  "1h": 60 * 60 * 1000,
  "1d": 24 * 60 * 60 * 1000
};

const MAX_TIMEOUT_MS = 2_147_483_647;

export type RecurrenceStep = "daily" | "weekly" | "monthly" | "none";

export type CalendarReminderEvent = {
  id: string;
  title: string;
  start: string;
  reminder?: ReminderKind;
  recurrence?: RecurrenceStep;
  description?: string;
  location?: string;
};

export type PlannedReminder = {
  eventId: string;
  fireAtMs: number;
  title: string;
  body: string;
};

export interface TimerApi {
  setTimeout: (fn: () => void, delayMs: number) => number;
  clearTimeout: (handle: number) => void;
}

function formatLocalDateTime(ms: number): string {
  const date = new Date(ms);
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function formatEventStart(startIso: string): string {
  const match = /^(\d{4}-\d{2}-\d{2})[T ](\d{2}:\d{2})/.exec(startIso.trim());
  if (!match) return startIso.trim();
  return `${match[1]} ${match[2]}`;
}

export function reminderFireAtMs(startIso: string, reminder: ReminderKind): number | null {
  if (reminder === "none") return null;
  const startMs = Date.parse(startIso);
  if (Number.isNaN(startMs)) return null;
  return startMs - LEAD_MS[reminder];
}

function stepStartMs(startMs: number, step: RecurrenceStep): number {
  const next = new Date(startMs);
  if (step === "daily") next.setDate(next.getDate() + 1);
  if (step === "weekly") next.setDate(next.getDate() + 7);
  if (step === "monthly") {
    const day = next.getDate();
    next.setMonth(next.getMonth() + 1);
    if (next.getDate() !== day) {
      next.setDate(0);
    }
  }
  return next.getTime();
}

export function nextReminderFireAtMs(
  startIso: string,
  reminder: ReminderKind,
  recurrence: RecurrenceStep,
  nowMs: number
): { fireAtMs: number; occurrenceStartMs: number } | null {
  if (reminder === "none") return null;
  const leadMs = LEAD_MS[reminder];
  const first = reminderFireAtMs(startIso, reminder);
  if (first === null) return null;
  let occurrenceStartMs = Date.parse(startIso);
  let fireAtMs = first;
  
  if (fireAtMs > nowMs) {
    return { fireAtMs, occurrenceStartMs };
  }
  
  if (recurrence === "none") {
    return null;
  }

  if (recurrence === "daily") {
    const dayMs = 24 * 60 * 60 * 1000;
    const daysNeeded = Math.ceil((nowMs - fireAtMs) / dayMs);
    for (let i = 0; i < daysNeeded; i++) {
      occurrenceStartMs = stepStartMs(occurrenceStartMs, "daily");
    }
    fireAtMs = occurrenceStartMs - leadMs;
    if (fireAtMs <= nowMs) {
      occurrenceStartMs = stepStartMs(occurrenceStartMs, "daily");
      fireAtMs = occurrenceStartMs - leadMs;
    }
  } else if (recurrence === "weekly") {
    const weekMs = 7 * 24 * 60 * 60 * 1000;
    const weeksNeeded = Math.ceil((nowMs - fireAtMs) / weekMs);
    for (let i = 0; i < weeksNeeded; i++) {
      occurrenceStartMs = stepStartMs(occurrenceStartMs, "weekly");
    }
    fireAtMs = occurrenceStartMs - leadMs;
    if (fireAtMs <= nowMs) {
      occurrenceStartMs = stepStartMs(occurrenceStartMs, "weekly");
      fireAtMs = occurrenceStartMs - leadMs;
    }
  } else {
    let steps = 0;
    while (fireAtMs <= nowMs && steps < 400) {
      occurrenceStartMs = stepStartMs(occurrenceStartMs, recurrence);
      fireAtMs = occurrenceStartMs - leadMs;
      steps += 1;
    }
    if (fireAtMs <= nowMs) return null;
  }
  
  return { fireAtMs, occurrenceStartMs };
}

export function planCalendarReminders(
  events: readonly CalendarReminderEvent[],
  nowMs: number
): PlannedReminder[] {
  const planned: PlannedReminder[] = [];
  for (const event of events) {
    const next = nextReminderFireAtMs(
      event.start,
      event.reminder ?? "none",
      event.recurrence ?? "none",
      nowMs
    );
    if (!next) continue;
    planned.push({
      eventId: event.id,
      fireAtMs: next.fireAtMs,
      title: event.title,
      body: formatLocalDateTime(next.occurrenceStartMs)
    });
  }
  return planned;
}

export function createReminderScheduler(deps: {
  now: () => number;
  timers: TimerApi;
  canShow: () => boolean;
  show: (notice: { title: string; body: string }) => void;
}) {
  let handles: number[] = [];
  let generation = 0;

  function clear() {
    generation += 1;
    for (const handle of handles) deps.timers.clearTimeout(handle);
    handles = [];
  }

  function arm(token: number, delayMs: number, fire: () => void) {
    const wait = Math.min(delayMs, MAX_TIMEOUT_MS);
    const handle = deps.timers.setTimeout(() => {
      if (token !== generation) return;
      if (delayMs > MAX_TIMEOUT_MS) {
        arm(token, delayMs - MAX_TIMEOUT_MS, fire);
        return;
      }
      if (!deps.canShow()) return;
      fire();
    }, wait);
    handles.push(handle);
  }

  function schedule(events: readonly CalendarReminderEvent[]) {
    clear();
    const token = generation;
    const nowMs = deps.now();
    for (const item of planCalendarReminders(events, nowMs)) {
      arm(token, item.fireAtMs - nowMs, () => {
        deps.show({ title: item.title, body: item.body });
      });
    }
  }

  return { schedule, clear };
}
