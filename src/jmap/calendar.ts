import type {
  AttendeeRef,
  CalendarEventRef,
  CalendarSidebarItem,
  EventFormValue,
  EventRecurrence,
  EventReminder,
  EventRsvpResponse,
  EventRsvpStatus
} from "@pretorianx/mailduck-design-system";
import type { AuthState } from "../auth/AuthContext";
import { findResponse, generateCallId, isErrorResponse, jmapRequest } from "./client";
import { DEFAULT_COLLECTION_NAME, defaultCollectionRenameId } from "./defaultCollectionName";
import type { JmapSession } from "./normalizeSession";

export const JMAP_CORE_CAPABILITY = "urn:ietf:params:jmap:core";
export const JMAP_CALENDARS_CAPABILITY = "urn:ietf:params:jmap:calendars";

const LOCAL_STORAGE_PREFIX = "duckwebmail:calendar:";

export interface CalendarStoreState {
  calendars: CalendarSidebarItem[];
  events: CalendarEventRef[];
}

export const CALENDAR_COLORS = [
  "#e67e22",
  "#2563eb",
  "#16a34a",
  "#9333ea",
  "#dc2626"
];

export const DEFAULT_CALENDARS: CalendarSidebarItem[] = [
  {
    id: "personal",
    name: DEFAULT_COLLECTION_NAME,
    color: "#e67e22",
    kind: "personal",
    hidden: false,
    writable: true
  }
];

interface JmapCalendarItem {
  id: string;
  name?: string;
  color?: string | null;
  isVisible?: boolean;
  isSubscribed?: boolean;
  isDefault?: boolean;
  shareWith?: Record<string, unknown> | null;
  myRights?: {
    mayWriteAll?: boolean;
    mayWriteOwn?: boolean;
  };
}

interface JsCalendarParticipant {
  name?: string;
  sendTo?: { imip?: string };
  email?: string;
  participationStatus?: EventRsvpStatus;
}

interface JsCalendarEventItem {
  id: string;
  calendarIds?: Record<string, boolean>;
  title?: string;
  start?: string;
  duration?: string;
  showWithoutTime?: boolean;
  description?: string;
  locations?: Record<string, { name?: string }>;
  recurrenceRule?: { frequency?: string } | null;
  participants?: Record<string, JsCalendarParticipant>;
  alerts?: Record<string, { trigger?: { offset?: string } }>;
}

interface JmapSetPayload {
  created?: Record<string, { id: string }>;
  updated?: Record<string, unknown>;
  destroyed?: string[];
  notCreated?: Record<string, { type?: string; description?: string }>;
  notUpdated?: Record<string, { type?: string; description?: string }>;
  notDestroyed?: Record<string, { type?: string; description?: string }>;
}

export function hasJmapCalendarsCapability(
  session: JmapSession | undefined,
  accountId: string
): boolean {
  if (!session) return false;
  const accountCaps = session.accounts?.[accountId]?.accountCapabilities ?? {};
  return Boolean(
    session.capabilities?.[JMAP_CALENDARS_CAPABILITY] ||
      accountCaps[JMAP_CALENDARS_CAPABILITY]
  );
}

function readLocalCache(accountId: string): CalendarStoreState | null {
  try {
    const raw = localStorage.getItem(`${LOCAL_STORAGE_PREFIX}${accountId}`);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<CalendarStoreState>;
    if (!parsed || !Array.isArray(parsed.calendars) || !Array.isArray(parsed.events)) {
      return null;
    }
    return {
      calendars: parsed.calendars.length > 0 ? parsed.calendars : DEFAULT_CALENDARS,
      events: parsed.events
    };
  } catch {
    return null;
  }
}

function writeLocalCache(accountId: string, state: CalendarStoreState): void {
  try {
    localStorage.setItem(
      `${LOCAL_STORAGE_PREFIX}${accountId}`,
      JSON.stringify(state)
    );
  } catch {
    // ignore storage quota errors
  }
}

export function toLocalIsoDateTime(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

export function computeIsoDuration(
  startIso: string,
  endIso: string,
  allDay = false
): string {
  const startMs = new Date(startIso).getTime();
  const endMs = new Date(endIso).getTime();
  if (allDay) {
    const dayDiff = Math.max(
      1,
      Math.round((endMs - startMs) / (24 * 60 * 60 * 1000)) || 1
    );
    return `P${dayDiff}D`;
  }
  const totalMinutes = Math.max(15, Math.round((endMs - startMs) / 60_000) || 60);
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (hours > 0 && minutes > 0) return `PT${hours}H${minutes}M`;
  if (hours > 0) return `PT${hours}H`;
  return `PT${minutes}M`;
}

export function addIsoDuration(
  startIso: string,
  duration?: string,
  allDay = false
): string {
  const base = new Date(startIso);
  if (Number.isNaN(base.getTime())) return startIso;
  if (!duration) {
    const fallback = new Date(base.getTime() + (allDay ? 86_400_000 : 3_600_000));
    return toLocalIsoDateTime(fallback);
  }

  const match =
    /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(
      duration.trim()
    );
  if (!match) {
    const fallback = new Date(base.getTime() + (allDay ? 86_400_000 : 3_600_000));
    return toLocalIsoDateTime(fallback);
  }

  const weeks = Number(match[1] ?? 0);
  const days = Number(match[2] ?? 0);
  const hours = Number(match[3] ?? 0);
  const minutes = Number(match[4] ?? 0);
  const seconds = Number(match[5] ?? 0);

  const next = new Date(base);
  next.setDate(next.getDate() + weeks * 7 + days);
  next.setHours(next.getHours() + hours);
  next.setMinutes(next.getMinutes() + minutes);
  next.setSeconds(next.getSeconds() + seconds);

  if (allDay && days > 0 && hours === 0 && minutes === 0 && seconds === 0) {
    next.setMilliseconds(next.getMilliseconds() - 60_000);
  }
  return toLocalIsoDateTime(next);
}

function reminderToOffset(reminder: EventReminder): string | null {
  switch (reminder) {
    case "15m":
      return "-PT15M";
    case "1h":
      return "-PT1H";
    case "1d":
      return "-P1D";
    default:
      return null;
  }
}

function offsetToReminder(
  alerts?: Record<string, { trigger?: { offset?: string } }>
): EventReminder {
  const offset = Object.values(alerts ?? {})[0]?.trigger?.offset?.toUpperCase();
  if (offset === "-PT15M") return "15m";
  if (offset === "-PT1H") return "1h";
  if (offset === "-P1D") return "1d";
  return "none";
}

function mapCalendarItem(item: JmapCalendarItem, index: number): CalendarSidebarItem {
  const kind = item.isSubscribed
    ? "subscription"
    : item.shareWith && Object.keys(item.shareWith).length > 0
      ? "shared"
      : "personal";
  const writable = item.myRights
    ? item.myRights.mayWriteAll !== false || item.myRights.mayWriteOwn !== false
    : kind !== "subscription";
  return {
    id: item.id,
    name: item.name?.trim() || "Calendar",
    color: item.color?.trim() || CALENDAR_COLORS[index % CALENDAR_COLORS.length],
    kind,
    hidden: item.isVisible === false,
    writable
  };
}

function decodeBasicUsername(authHeader: string): string | null {
  const trimmed = authHeader.trim();
  if (!trimmed.toLowerCase().startsWith("basic ")) return null;
  const encoded = trimmed.slice(6).trim();
  try {
    const decoded = globalThis.atob(encoded);
    const idx = decoded.indexOf(":");
    const user = (idx >= 0 ? decoded.slice(0, idx) : decoded).trim();
    return user || null;
  } catch {
    return null;
  }
}

function extractCurrentUserEmail(auth: AuthState): string {
  const username = auth.authHeader ? decodeBasicUsername(auth.authHeader) : null;
  if (username && username.includes("@")) return username.toLowerCase();
  const acctName = auth.session.accounts?.[auth.accountId]?.name ?? "";
  if (acctName.includes("@")) return acctName.toLowerCase();
  return "";
}

function mapJsCalendarEvent(
  ev: JsCalendarEventItem,
  fallbackCalendarId: string,
  userEmail: string
): CalendarEventRef {
  const calendarId =
    Object.entries(ev.calendarIds ?? {}).find(([, v]) => Boolean(v))?.[0] ??
    fallbackCalendarId;
  const allDay = Boolean(ev.showWithoutTime);
  const rawStart = ev.start ?? toLocalIsoDateTime(new Date());
  const normalizedStart =
    rawStart.length === 10 ? `${rawStart}T00:00:00` : rawStart.slice(0, 19);
  const end = addIsoDuration(normalizedStart, ev.duration, allDay);
  const location = Object.values(ev.locations ?? {})
    .map((l) => l.name?.trim())
    .find(Boolean);

  const freq = ev.recurrenceRule?.frequency?.toLowerCase();
  const recurrence: EventRecurrence =
    freq === "daily" || freq === "weekly" || freq === "monthly" ? freq : "none";

  const attendees: AttendeeRef[] = Object.entries(ev.participants ?? {})
    .map(([pid, p]) => {
      const email =
        p.email?.trim() ||
        p.sendTo?.imip?.replace(/^mailto:/i, "").trim() ||
        "";
      return {
        id: pid,
        email,
        displayName: p.name?.trim() || undefined,
        freeBusy:
          p.participationStatus === "accepted"
            ? ("busy" as const)
            : p.participationStatus === "tentative"
              ? ("tentative" as const)
              : ("unknown" as const),
        participationStatus: p.participationStatus
      } as AttendeeRef & { participationStatus?: EventRsvpStatus };
    })
    .filter((a) => a.email !== "");

  const selfParticipant = Object.values(ev.participants ?? {}).find((p) => {
    const email = (
      p.email ??
      p.sendTo?.imip?.replace(/^mailto:/i, "") ??
      ""
    ).toLowerCase();
    return userEmail && email === userEmail;
  });

  return {
    id: ev.id,
    calendarId,
    title: ev.title?.trim() || "Untitled event",
    start: normalizedStart,
    end,
    allDay,
    location: location || undefined,
    description: ev.description?.trim() || undefined,
    recurring: recurrence !== "none",
    recurrence,
    reminder: offsetToReminder(ev.alerts),
    attendees: attendees.length > 0 ? attendees : undefined,
    rsvpStatus: selfParticipant?.participationStatus
  };
}

function toJsCalendarPayload(
  value: EventFormValue,
  existingAttendees?: AttendeeRef[],
  clearMissingRecurrence = false
): Record<string, unknown> {
  const duration = computeIsoDuration(value.start, value.end, value.allDay);
  const payload: Record<string, unknown> = {
    "@type": "Event",
    calendarIds: { [value.calendarId]: true },
    title: value.title.trim(),
    start: value.start.slice(0, 19),
    duration,
    showWithoutTime: value.allDay,
    description: value.description.trim() || null,
    locations: value.location.trim()
      ? { loc1: { "@type": "Location", name: value.location.trim() } }
      : null
  };

  // Stalwart implements JSCalendar 2.0. The property is recurrenceRule,
  // one object. The RFC 8984 name recurrenceRules is rejected, including null.
  if (value.recurrence !== "none") {
    payload.recurrenceRule = {
      "@type": "RecurrenceRule",
      frequency: value.recurrence
    };
  } else if (clearMissingRecurrence) {
    payload.recurrenceRule = null;
  }

  const offset = reminderToOffset(value.reminder);
  if (offset) {
    payload.alerts = {
      a1: {
        "@type": "Alert",
        trigger: { "@type": "OffsetTrigger", offset, relativeTo: "start" },
        action: "display"
      }
    };
  } else {
    payload.alerts = null;
  }

  if (value.attendees.length > 0) {
    const participants: Record<string, Record<string, unknown>> = {};
    value.attendees.forEach((att, idx) => {
      const existing = existingAttendees?.find((e) => e.email.toLowerCase() === att.email.toLowerCase());
      const participantId = existing?.id ?? att.id ?? `p${idx}`;
      const participationStatus = existing && (existing as AttendeeRef & { participationStatus?: EventRsvpStatus }).participationStatus
        ? (existing as AttendeeRef & { participationStatus?: EventRsvpStatus }).participationStatus
        : "needs-action";
      participants[participantId] = {
        "@type": "Participant",
        name: att.displayName ?? att.email,
        sendTo: { imip: `mailto:${att.email}` },
        roles: { attendee: true },
        participationStatus
      };
    });
    payload.participants = participants;
  } else {
    payload.participants = null;
  }

  return payload;
}

function toEventRef(
  id: string,
  value: EventFormValue,
  rsvpStatus?: EventRsvpStatus
): CalendarEventRef {
  return {
    id,
    calendarId: value.calendarId,
    title: value.title.trim(),
    start: value.start.slice(0, 19),
    end: value.end.slice(0, 19),
    allDay: value.allDay,
    location: value.location.trim() || undefined,
    description: value.description.trim() || undefined,
    recurring: value.recurrence !== "none",
    recurrence: value.recurrence,
    reminder: value.reminder,
    attendees: value.attendees.length > 0 ? value.attendees : undefined,
    rsvpStatus
  };
}

function assertSetSucceeded(
  methodResponses: Awaited<ReturnType<typeof jmapRequest>>["methodResponses"],
  callId: string,
  label: string
): JmapSetPayload {
  const errResp = methodResponses.find((r) => isErrorResponse(r));
  if (errResp) {
    const desc = String(
      (errResp[1] as { description?: string; type?: string } | undefined)
        ?.description ??
        (errResp[1] as { type?: string } | undefined)?.type ??
        "JMAP error"
    );
    throw new Error(`${label} failed: ${desc}`);
  }
  const payload = findResponse<JmapSetPayload>(methodResponses, callId) ?? {};
  const firstRejection =
    Object.values(payload.notCreated ?? {})[0] ??
    Object.values(payload.notUpdated ?? {})[0] ??
    Object.values(payload.notDestroyed ?? {})[0];
  if (firstRejection) {
    throw new Error(
      `${label} rejected: ${firstRejection.description || firstRejection.type || "server error"}`
    );
  }
  return payload;
}

async function withDefaultCalendarName(
  auth: AuthState,
  calsRaw: JmapCalendarItem[]
): Promise<CalendarSidebarItem[]> {
  const calendars = calsRaw.map(mapCalendarItem);
  const renameId = defaultCollectionRenameId(
    calendars.map((calendar, index) => ({
      id: calendar.id,
      name: calendar.name,
      kind: calendar.kind,
      writable: calendar.writable,
      isDefault: calsRaw[index]?.isDefault
    })),
    auth.session.accounts?.[auth.accountId]?.name ?? ""
  );
  if (!renameId) return calendars;

  const callId = generateCallId("calRename");
  const res = await jmapRequest(
    auth.session.apiUrl,
    auth.authHeader,
    [JMAP_CORE_CAPABILITY, JMAP_CALENDARS_CAPABILITY],
    [
      [
        "Calendar/set",
        {
          accountId: auth.accountId,
          update: { [renameId]: { name: DEFAULT_COLLECTION_NAME } }
        },
        callId
      ]
    ]
  );
  try {
    assertSetSucceeded(res.methodResponses, callId, "Rename calendar");
  } catch {
    return calendars;
  }
  return calendars.map((calendar) =>
    calendar.id === renameId ? { ...calendar, name: DEFAULT_COLLECTION_NAME } : calendar
  );
}

export async function loadCalendarData(
  auth: AuthState | null,
  options?: { skipRename?: boolean }
): Promise<CalendarStoreState> {
  const fallback: CalendarStoreState = {
    calendars: DEFAULT_CALENDARS,
    events: []
  };
  if (!auth) return fallback;
  const cached = readLocalCache(auth.accountId);

  if (!hasJmapCalendarsCapability(auth.session, auth.accountId)) {
    return cached ?? fallback;
  }

  try {
    const calCallId = generateCallId("cals");
    const evCallId = generateCallId("events");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CALENDARS_CAPABILITY],
      [
        ["Calendar/get", { accountId: auth.accountId }, calCallId],
        ["CalendarEvent/get", { accountId: auth.accountId }, evCallId]
      ]
    );
    const errResp = res.methodResponses.find((r) => isErrorResponse(r));
    if (errResp) {
      throw new Error(
        String(
          (errResp[1] as { description?: string; type?: string } | undefined)
            ?.description ??
            (errResp[1] as { type?: string } | undefined)?.type ??
            "JMAP error"
        )
      );
    }
    const calsRaw =
      findResponse<{ list?: JmapCalendarItem[] }>(
        res.methodResponses,
        calCallId
      )?.list ?? [];
    const evsRaw =
      findResponse<{ list?: JsCalendarEventItem[] }>(
        res.methodResponses,
        evCallId
      )?.list ?? [];

    let calendars = calsRaw.map(mapCalendarItem);
    if (!options?.skipRename) {
      try {
        calendars = await withDefaultCalendarName(auth, calsRaw);
      } catch (renameErr) {
        console.warn("[loadCalendarData] Rename failed, using data without rename:", renameErr);
      }
    }
    
    const defaultCalId = calendars[0]?.id ?? "";
    const userEmail = extractCurrentUserEmail(auth);
    const events = evsRaw.map((e) =>
      mapJsCalendarEvent(e, defaultCalId, userEmail)
    );

    const nextState = { calendars, events };
    writeLocalCache(auth.accountId, nextState);
    return nextState;
  } catch {
    return cached ?? fallback;
  }
}

export async function toggleCalendarVisibility(
  auth: AuthState | null,
  calendarId: string,
  nextHidden: boolean
): Promise<void> {
  if (!auth) return;

  if (hasJmapCalendarsCapability(auth.session, auth.accountId)) {
    const callId = generateCallId("calVis");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CALENDARS_CAPABILITY],
      [
        [
          "Calendar/set",
          {
            accountId: auth.accountId,
            update: { [calendarId]: { isVisible: !nextHidden } }
          },
          callId
        ]
      ]
    );
    assertSetSucceeded(res.methodResponses, callId, "Update calendar visibility");
  }

  const cached = readLocalCache(auth.accountId) ?? {
    calendars: DEFAULT_CALENDARS,
    events: []
  };
  writeLocalCache(auth.accountId, {
    ...cached,
    calendars: cached.calendars.map((c) =>
      c.id === calendarId ? { ...c, hidden: nextHidden } : c
    )
  });
}

export async function createCalendar(
  auth: AuthState | null,
  name: string,
  color = CALENDAR_COLORS[0]
): Promise<CalendarSidebarItem> {
  const trimmed = name.trim();
  let cal: CalendarSidebarItem = {
    id: `cal-${Date.now()}`,
    name: trimmed,
    color,
    kind: "personal",
    hidden: false,
    writable: true
  };
  if (!auth) return cal;

  if (hasJmapCalendarsCapability(auth.session, auth.accountId)) {
    const callId = generateCallId("calCreate");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CALENDARS_CAPABILITY],
      [
        [
          "Calendar/set",
          {
            accountId: auth.accountId,
            create: { cal1: { name: trimmed, color, isVisible: true } }
          },
          callId
        ]
      ]
    );
    const payload = assertSetSucceeded(
      res.methodResponses,
      callId,
      "Create calendar"
    );
    if (payload.created?.cal1?.id) {
      cal = { ...cal, id: payload.created.cal1.id };
    }
  }

  const cached = readLocalCache(auth.accountId) ?? {
    calendars: DEFAULT_CALENDARS,
    events: []
  };
  writeLocalCache(auth.accountId, {
    ...cached,
    calendars: [...cached.calendars, cal]
  });
  return cal;
}

export async function createCalendarEvent(
  auth: AuthState | null,
  value: EventFormValue
): Promise<CalendarEventRef> {
  const localId = `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  let event = toEventRef(localId, value);
  if (!auth) return event;

  if (hasJmapCalendarsCapability(auth.session, auth.accountId)) {
    const callId = generateCallId("evCreate");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CALENDARS_CAPABILITY],
      [
        [
          "CalendarEvent/set",
          {
            accountId: auth.accountId,
            create: { e1: toJsCalendarPayload(value) }
          },
          callId
        ]
      ]
    );
    const payload = assertSetSucceeded(
      res.methodResponses,
      callId,
      "Create event"
    );
    if (payload.created?.e1?.id) {
      event = { ...event, id: payload.created.e1.id };
    }
  }

  const cached = readLocalCache(auth.accountId) ?? {
    calendars: DEFAULT_CALENDARS,
    events: []
  };
  writeLocalCache(auth.accountId, {
    ...cached,
    events: [...cached.events, event]
  });
  return event;
}

export async function updateCalendarEvent(
  auth: AuthState | null,
  existing: CalendarEventRef,
  value: EventFormValue
): Promise<CalendarEventRef> {
  const updated = toEventRef(existing.id, value, existing.rsvpStatus);
  if (!auth) return updated;

  if (hasJmapCalendarsCapability(auth.session, auth.accountId)) {
    const callId = generateCallId("evUpdate");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CALENDARS_CAPABILITY],
      [
        [
          "CalendarEvent/set",
          {
            accountId: auth.accountId,
            update: {
              [existing.id]: toJsCalendarPayload(value, existing.attendees, true)
            }
          },
          callId
        ]
      ]
    );
    assertSetSucceeded(res.methodResponses, callId, "Update event");
  }

  const cached = readLocalCache(auth.accountId) ?? {
    calendars: DEFAULT_CALENDARS,
    events: []
  };
  writeLocalCache(auth.accountId, {
    ...cached,
    events: cached.events.map((e) => (e.id === existing.id ? updated : e))
  });
  return updated;
}

export async function deleteCalendarEvent(
  auth: AuthState | null,
  eventId: string
): Promise<void> {
  if (!auth) return;

  if (hasJmapCalendarsCapability(auth.session, auth.accountId)) {
    const callId = generateCallId("evDestroy");
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CALENDARS_CAPABILITY],
      [
        [
          "CalendarEvent/set",
          {
            accountId: auth.accountId,
            destroy: [eventId]
          },
          callId
        ]
      ]
    );
    assertSetSucceeded(res.methodResponses, callId, "Delete event");
  }

  const cached = readLocalCache(auth.accountId) ?? {
    calendars: DEFAULT_CALENDARS,
    events: []
  };
  writeLocalCache(auth.accountId, {
    ...cached,
    events: cached.events.filter((e) => e.id !== eventId)
  });
}

export async function respondToCalendarEvent(
  auth: AuthState | null,
  event: CalendarEventRef,
  response: EventRsvpResponse
): Promise<CalendarEventRef> {
  const userEmail = auth ? extractCurrentUserEmail(auth) : "";
  const updatedAttendees = event.attendees?.map((att) => {
    if (userEmail && att.email.toLowerCase() === userEmail) {
      return {
        ...att,
        participationStatus: response,
        freeBusy:
          response === "accepted"
            ? ("busy" as const)
            : response === "tentative"
              ? ("tentative" as const)
              : ("unknown" as const)
      } as AttendeeRef & { participationStatus?: EventRsvpStatus };
    }
    return att;
  });
  const updated: CalendarEventRef = {
    ...event,
    rsvpStatus: response,
    attendees: updatedAttendees
  };
  if (!auth) return updated;

  if (hasJmapCalendarsCapability(auth.session, auth.accountId)) {
    const self = event.attendees?.find(
      (a) => a.email.toLowerCase() === userEmail
    );
    if (!self) {
      throw new Error("Cannot RSVP: current user is not an attendee of this event");
    }
    const callId = generateCallId("evRsvp");
    const patch = { [`participants/${self.id}/participationStatus`]: response };
    const res = await jmapRequest(
      auth.session.apiUrl,
      auth.authHeader,
      [JMAP_CORE_CAPABILITY, JMAP_CALENDARS_CAPABILITY],
      [
        [
          "CalendarEvent/set",
          {
            accountId: auth.accountId,
            update: { [event.id]: patch }
          },
          callId
        ]
      ]
    );
    assertSetSucceeded(res.methodResponses, callId, "RSVP update");
  }

  const cached = readLocalCache(auth.accountId) ?? {
    calendars: DEFAULT_CALENDARS,
    events: []
  };
  writeLocalCache(auth.accountId, {
    ...cached,
    events: cached.events.map((e) => (e.id === event.id ? updated : e))
  });
  return updated;
}
