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
import { sendCalendarMessages } from "./sendInvite";
import type { InviteEvent } from "./inviteMessage";
import { DEFAULT_COLLECTION_NAME, defaultCollectionRenameId } from "./defaultCollectionName";
import type { JmapSession } from "./normalizeSession";
import { getZonedWallParts, zonedWallToUtc } from "../time/timezones";

declare module "@pretorianx/mailduck-design-system" {
  interface CalendarEventRef {
    organizerEmail?: string;
    uid?: string;
    timeZone?: string;
  }
  interface AttendeeRef {
    reply?: EventRsvpStatus;
  }
}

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
  calendarAddress?: string;
  sendTo?: { imip?: string };
  email?: string;
  roles?: { owner?: boolean; attendee?: boolean };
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
  uid?: string;
  organizerCalendarAddress?: string;
  participants?: Record<string, JsCalendarParticipant>;
  alerts?: Record<string, { trigger?: { offset?: string } }>;
  timeZone?: string | null;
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
  allDay = false,
  timeZone?: string
): string {
  const startMs =
    !allDay && timeZone ? zonedWallToUtc(startIso, timeZone).getTime() : new Date(startIso).getTime();
  const endMs =
    !allDay && timeZone ? zonedWallToUtc(endIso, timeZone).getTime() : new Date(endIso).getTime();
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

function formatZonedWallIso(date: Date, timeZone: string): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  const p = getZonedWallParts(date, timeZone);
  return `${p.year}-${pad(p.month)}-${pad(p.day)}T${pad(p.hour)}:${pad(p.minute)}:${pad(p.second)}`;
}

export function addIsoDuration(
  startIso: string,
  duration?: string,
  allDay = false,
  timeZone?: string
): string {
  const base = !allDay && timeZone ? zonedWallToUtc(startIso, timeZone) : new Date(startIso);
  if (Number.isNaN(base.getTime())) return startIso;
  if (!duration) {
    const fallback = new Date(base.getTime() + (allDay ? 86_400_000 : 3_600_000));
    return !allDay && timeZone ? formatZonedWallIso(fallback, timeZone) : toLocalIsoDateTime(fallback);
  }

  const match =
    /^P(?:(\d+)W)?(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/i.exec(
      duration.trim()
    );
  if (!match) {
    const fallback = new Date(base.getTime() + (allDay ? 86_400_000 : 3_600_000));
    return !allDay && timeZone ? formatZonedWallIso(fallback, timeZone) : toLocalIsoDateTime(fallback);
  }

  const weeks = Number(match[1] ?? 0);
  const days = Number(match[2] ?? 0);
  const hours = Number(match[3] ?? 0);
  const minutes = Number(match[4] ?? 0);
  const seconds = Number(match[5] ?? 0);

  if (!allDay && timeZone) {
    const startParts = getZonedWallParts(base, timeZone);
    const shiftedDay = new Date(
      Date.UTC(startParts.year, startParts.month - 1, startParts.day + weeks * 7 + days)
    );
    const dayWall = `${shiftedDay.getUTCFullYear()}-${String(shiftedDay.getUTCMonth() + 1).padStart(2, "0")}-${String(shiftedDay.getUTCDate()).padStart(2, "0")}T${String(startParts.hour).padStart(2, "0")}:${String(startParts.minute).padStart(2, "0")}:${String(startParts.second).padStart(2, "0")}`;
    const anchor = zonedWallToUtc(dayWall, timeZone);
    const endUtc = new Date(anchor.getTime() + (hours * 3600 + minutes * 60 + seconds) * 1000);
    return formatZonedWallIso(endUtc, timeZone);
  }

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

export function extractCurrentUserEmail(auth: AuthState): string {
  const username = auth.authHeader ? decodeBasicUsername(auth.authHeader) : null;
  if (username && username.includes("@")) return username.toLowerCase();
  const acctName = auth.session.accounts?.[auth.accountId]?.name ?? "";
  if (acctName.includes("@")) return acctName.toLowerCase();
  return "";
}

/** Mailbox that owns the calendar. Invites are sent as this address. */
export function calendarMailboxEmail(auth: AuthState): string {
  const accountName = (auth.session.accounts?.[auth.accountId]?.name ?? "").trim().toLowerCase();
  if (accountName.includes("@")) return accountName;
  return extractCurrentUserEmail(auth);
}

export function viewerShouldRsvp(event: CalendarEventRef, userEmail: string): boolean {
  const viewer = userEmail.trim().toLowerCase();
  const organizer = event.organizerEmail?.trim().toLowerCase() ?? "";
  if (!viewer || !organizer || viewer === organizer) return false;
  return (event.attendees ?? []).some((attendee) => attendee.email.toLowerCase() === viewer);
}

function mailtoAddress(value?: string): string {
  return (value ?? "").replace(/^mailto:/i, "").trim().toLowerCase();
}

function participantEmail(participant: JsCalendarParticipant): string {
  return (
    mailtoAddress(participant.calendarAddress) ||
    mailtoAddress(participant.email) ||
    mailtoAddress(participant.sendTo?.imip)
  );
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
  const eventTimeZone = ev.timeZone?.trim() || undefined;
  const end = addIsoDuration(normalizedStart, ev.duration, allDay, eventTimeZone);
  const location = Object.values(ev.locations ?? {})
    .map((l) => l.name?.trim())
    .find(Boolean);

  const freq = ev.recurrenceRule?.frequency?.toLowerCase();
  const recurrence: EventRecurrence =
    freq === "daily" || freq === "weekly" || freq === "monthly" ? freq : "none";

  const participantEntries = Object.entries(ev.participants ?? {});
  const owner = participantEntries.find(([, participant]) => participant.roles?.owner);
  const organizerEmail =
    mailtoAddress(ev.organizerCalendarAddress) ||
    (owner ? participantEmail(owner[1]) : "");
  const attendees: AttendeeRef[] = participantEntries
    .map(([pid, participant]) => {
      const email = participantEmail(participant);
      return {
        id: pid,
        email,
        displayName: participant.name?.trim() || undefined,
        freeBusy:
          participant.participationStatus === "accepted"
            ? ("busy" as const)
            : participant.participationStatus === "tentative"
              ? ("tentative" as const)
              : ("unknown" as const),
        reply: participant.participationStatus
      };
    })
    .filter((attendee) => {
      if (!attendee.email) return false;
      if (organizerEmail && attendee.email === organizerEmail) return false;
      return true;
    });

  const selfIsOrganizer = Boolean(userEmail && organizerEmail && userEmail === organizerEmail);
  const selfParticipant = selfIsOrganizer
    ? undefined
    : participantEntries
        .map(([, participant]) => participant)
        .find((participant) => userEmail && participantEmail(participant) === userEmail);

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
    organizerEmail: organizerEmail || undefined,
    uid: ev.uid?.trim() || undefined,
    rsvpStatus: selfParticipant?.participationStatus,
    timeZone: ev.timeZone?.trim() || undefined
  };
}

interface BuiltCalendarEvent {
  payload: Record<string, unknown>;
  uid?: string;
  organizerEmail?: string;
  guests: AttendeeRef[];
}

function eventUid(existingUid: string | undefined, organizerEmail: string): string {
  if (existingUid?.trim()) return existingUid.trim();
  const domain = organizerEmail.includes("@")
    ? organizerEmail.slice(organizerEmail.indexOf("@") + 1)
    : "duckwebmail.local";
  return `${globalThis.crypto.randomUUID()}@${domain}`;
}

function toJsCalendarPayload(
  value: EventFormValue,
  existingAttendees?: AttendeeRef[],
  clearMissingRecurrence = false,
  organizerEmail = "",
  existingUid?: string,
  timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
): BuiltCalendarEvent {
  const duration = computeIsoDuration(value.start, value.end, value.allDay, timeZone);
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

  const owner = organizerEmail.trim().toLowerCase();
  const guests = value.attendees
    .filter((attendee) => {
      const email = attendee.email.trim().toLowerCase();
      return email.includes("@") && email !== owner;
    })
    .map((attendee) => {
      const existing = existingAttendees?.find(
        (item) => item.email.toLowerCase() === attendee.email.toLowerCase()
      );
      const reply = existing?.reply ?? attendee.reply ?? "needs-action";
      return {
        ...attendee,
        id: existing?.id ?? attendee.id,
        email: attendee.email.trim(),
        reply,
        freeBusy:
          reply === "accepted" ? ("busy" as const) : reply === "tentative" ? ("tentative" as const) : ("unknown" as const)
      };
    });

  const uid = owner || existingUid ? eventUid(existingUid, owner) : undefined;
  if (uid) payload.uid = uid;
  if (timeZone) payload.timeZone = timeZone;

  if (guests.length > 0 && owner) {
    const participants: Record<string, Record<string, unknown>> = {
      organizer: {
        "@type": "Participant",
        name: owner,
        calendarAddress: `mailto:${owner}`,
        roles: { owner: true },
        participationStatus: "accepted",
        expectReply: false
      }
    };
    guests.forEach((attendee, index) => {
      const participantId =
        attendee.id && attendee.id !== "organizer" ? attendee.id : `p${index}`;
      participants[participantId] = {
        "@type": "Participant",
        name: attendee.displayName ?? attendee.email,
        calendarAddress: `mailto:${attendee.email}`,
        roles: { attendee: true },
        participationStatus: attendee.reply ?? "needs-action",
        expectReply: true,
        scheduleAgent: "client"
      };
    });
    payload.participants = participants;
    payload.organizerCalendarAddress = `mailto:${owner}`;
  } else {
    payload.participants = null;
  }

  return {
    payload,
    uid,
    organizerEmail: owner || undefined,
    guests
  };
}

function toInviteEvent(
  value: EventFormValue,
  built: BuiltCalendarEvent,
  sequence: number,
  timeZone?: string
): InviteEvent | null {
  if (!built.uid || !built.organizerEmail || built.guests.length === 0) return null;
  return {
    uid: built.uid,
    title: value.title,
    start: value.start,
    end: value.end,
    allDay: value.allDay,
    location: value.location,
    description: value.description,
    organizerEmail: built.organizerEmail,
    guests: built.guests.map((guest) => guest.email),
    sequence,
    timeZone
  };
}

function toEventRef(
  id: string,
  value: EventFormValue,
  built: BuiltCalendarEvent,
  rsvpStatus?: EventRsvpStatus,
  timeZone?: string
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
    attendees: built.guests.length > 0 ? built.guests : undefined,
    organizerEmail: built.organizerEmail,
    uid: built.uid,
    rsvpStatus,
    timeZone: timeZone?.trim() || undefined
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
    const userEmail = calendarMailboxEmail(auth);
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
  value: EventFormValue,
  timeZone?: string
): Promise<CalendarEventRef> {
  const localId = `ev-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
  const organizerEmail = auth ? calendarMailboxEmail(auth) : "";
  const resolvedTimeZone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const built = toJsCalendarPayload(
    value,
    undefined,
    false,
    organizerEmail,
    undefined,
    resolvedTimeZone
  );
  let event = toEventRef(localId, value, built, undefined, resolvedTimeZone);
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
            create: { e1: built.payload }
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
    const invite = toInviteEvent(value, built, 0, resolvedTimeZone);
    if (invite) await sendCalendarMessages(auth, invite, "REQUEST");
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
  value: EventFormValue,
  timeZone?: string
): Promise<CalendarEventRef> {
  const mailbox = auth ? calendarMailboxEmail(auth) : "";
  const login = auth ? extractCurrentUserEmail(auth) : "";
  const stored = (existing.organizerEmail ?? "").trim().toLowerCase();
  const organizerEmail = !stored || stored === mailbox || stored === login ? mailbox : stored;
  const resolvedTimeZone = timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
  const built = toJsCalendarPayload(
    value,
    existing.attendees,
    true,
    organizerEmail,
    existing.uid,
    resolvedTimeZone
  );
  const updated = toEventRef(existing.id, value, built, existing.rsvpStatus, resolvedTimeZone);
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
              [existing.id]: built.payload
            }
          },
          callId
        ]
      ]
    );
    assertSetSucceeded(res.methodResponses, callId, "Update event");
    const sequence = Math.floor(Date.now() / 1000);
    const invite = toInviteEvent(value, built, sequence, resolvedTimeZone);
    if (invite) await sendCalendarMessages(auth, invite, "REQUEST");
    const nextGuests = new Set(built.guests.map((guest) => guest.email.toLowerCase()));
    const removed = (existing.attendees ?? [])
      .map((guest) => guest.email.trim())
      .filter((email) => email.includes("@") && !nextGuests.has(email.toLowerCase()));
    if (removed.length > 0 && built.uid && built.organizerEmail) {
      await sendCalendarMessages(
        auth,
        {
          uid: built.uid,
          title: value.title,
          start: value.start,
          end: value.end,
          allDay: value.allDay,
          location: value.location,
          description: value.description,
          organizerEmail: built.organizerEmail,
          guests: removed,
          sequence,
          timeZone: resolvedTimeZone
        },
        "CANCEL"
      );
    }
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

  const cachedBefore = readLocalCache(auth.accountId);
  const existing = cachedBefore?.events.find((event) => event.id === eventId);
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
    if (existing?.uid && existing.organizerEmail && existing.attendees && existing.attendees.length > 0) {
      await sendCalendarMessages(
        auth,
        {
          uid: existing.uid,
          title: existing.title,
          start: existing.start,
          end: existing.end,
          allDay: existing.allDay === true,
          location: existing.location,
          description: existing.description,
          organizerEmail: existing.organizerEmail,
          guests: existing.attendees.map((guest) => guest.email),
          sequence: Math.floor(Date.now() / 1000),
          timeZone: existing.timeZone
        },
        "CANCEL"
      );
    }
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
  const userEmail = auth ? calendarMailboxEmail(auth) : "";
  const updatedAttendees = event.attendees?.map((att) => {
    if (userEmail && att.email.toLowerCase() === userEmail) {
      return {
        ...att,
        reply: response,
        freeBusy:
          response === "accepted"
            ? ("busy" as const)
            : response === "tentative"
              ? ("tentative" as const)
              : ("unknown" as const)
      };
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
            sendSchedulingMessages: true,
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
