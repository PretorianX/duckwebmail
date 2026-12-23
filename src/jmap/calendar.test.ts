import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("./sendInvite", () => ({
  sendCalendarMessages: vi.fn(async () => undefined)
}));
import {
  addIsoDuration,
  computeIsoDuration,
  createCalendar,
  createCalendarEvent,
  DEFAULT_CALENDARS,
  deleteCalendarEvent,
  hasJmapCalendarsCapability,
  JMAP_CALENDARS_CAPABILITY,
  loadCalendarData,
  respondToCalendarEvent,
  viewerShouldRsvp,
  toggleCalendarVisibility,
  updateCalendarEvent
} from "./calendar";
import { sendCalendarMessages } from "./sendInvite";
import type { AuthState } from "../auth/AuthContext";

function makeAuth(withCalendarCap = true): AuthState {
  return {
    authHeader: "Basic dGVzdDp0ZXN0",
    accountId: "acc1",
    session: {
      apiUrl: "/jmap",
      downloadUrl: "/jmap/download/{accountId}/{blobId}/{name}",
      uploadUrl: "/jmap/upload/{accountId}",
      accounts: {
        acc1: {
          name: "user@duckmail.com",
          accountCapabilities: withCalendarCap
            ? { [JMAP_CALENDARS_CAPABILITY]: {} }
            : {}
        }
      },
      capabilities: withCalendarCap
        ? { "urn:ietf:params:jmap:core": {}, [JMAP_CALENDARS_CAPABILITY]: {} }
        : { "urn:ietf:params:jmap:core": {} }
    }
  };
}

describe("jmap/calendar", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("detects urn:ietf:params:jmap:calendars capability and computes ISO durations", () => {
    expect(hasJmapCalendarsCapability(makeAuth(true).session, "acc1")).toBe(true);
    expect(hasJmapCalendarsCapability(makeAuth(false).session, "acc1")).toBe(false);
    expect(computeIsoDuration("2026-12-02T10:00:00", "2026-12-02T11:30:00")).toBe(
      "PT1H30M"
    );
    expect(addIsoDuration("2026-12-02T10:00:00", "PT1H30M")).toBe(
      "2026-12-02T11:30:00"
    );
  });

  it("loads Calendar and JSCalendar CalendarEvent entries from JMAP", async () => {
    const auth = makeAuth(true);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const calls = body.methodCalls as Array<[string, Record<string, unknown>, string]>;
      const responses = calls.map(([name, , callId]) => {
        if (name === "Calendar/get") {
          return [
            "Calendar/get",
            {
              accountId: "acc1",
              list: [
                {
                  id: "cal1",
                  name: "Work",
                  color: "#2563eb",
                  isVisible: true,
                  myRights: { mayWriteAll: true }
                },
                {
                  id: "cal2",
                  name: "Holidays",
                  color: "#16a34a",
                  isVisible: false,
                  isSubscribed: true
                }
              ]
            },
            callId
          ];
        }
        return [
          "CalendarEvent/get",
          {
            accountId: "acc1",
            list: [
              {
                id: "ev1",
                calendarIds: { cal1: true },
                title: "Sprint Planning",
                start: "2026-12-02T10:00:00",
                duration: "PT1H",
                locations: { l1: { name: "Room 3" } },
                recurrenceRule: { "@type": "RecurrenceRule", frequency: "weekly" },
                alerts: { a1: { trigger: { offset: "-PT15M" } } },
                participants: {
                  p1: {
                    name: "User",
                    sendTo: { imip: "mailto:user@duckmail.com" },
                    participationStatus: "accepted"
                  }
                }
              }
            ]
          },
          callId
        ];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const data = await loadCalendarData(auth);
    expect(data.calendars).toHaveLength(2);
    expect(data.calendars[1]).toMatchObject({
      kind: "subscription",
      hidden: true,
      writable: false
    });
    expect(data.events[0]).toMatchObject({
      id: "ev1",
      calendarId: "cal1",
      title: "Sprint Planning",
      end: "2026-12-02T11:00:00",
      location: "Room 3",
      recurring: true,
      recurrence: "weekly",
      reminder: "15m",
      rsvpStatus: "accepted"
    });
  });

  it("keeps the JSCalendar timeZone on loaded events", async () => {
    const auth = makeAuth(true);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const calls = body.methodCalls as Array<[string, Record<string, unknown>, string]>;
      const responses = calls.map(([name, , callId]) => {
        if (name === "Calendar/get") {
          return ["Calendar/get", { accountId: "acc1", list: [] }, callId];
        }
        return [
          "CalendarEvent/get",
          {
            accountId: "acc1",
            list: [
              {
                id: "ev-tz",
                calendarIds: { cal1: true },
                title: "New York standup",
                start: "2026-01-15T10:00:00",
                duration: "PT1H",
                timeZone: "America/New_York"
              }
            ]
          },
          callId
        ];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const data = await loadCalendarData(auth);
    expect(data.events[0]).toMatchObject({
      id: "ev-tz",
      start: "2026-01-15T10:00:00",
      end: "2026-01-15T11:00:00",
      timeZone: "America/New_York"
    });
  });

  it("omits recurrenceRules on create and sends Stalwart recurrenceRule", async () => {
    const auth = makeAuth(true);
    const creates: Record<string, unknown>[] = [];
    const updates: Record<string, unknown>[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const calls = body.methodCalls as Array<
        [string, { create?: Record<string, Record<string, unknown>>; update?: Record<string, Record<string, unknown>> }, string]
      >;
      const responses = calls.map(([name, args, callId]) => {
        const created = args.create?.e1;
        if (created) creates.push(created);
        const updated = args.update ? Object.values(args.update)[0] : undefined;
        if (updated) updates.push(updated);
        return [
          name,
          { accountId: "acc1", created: { e1: { id: "srv-ev-1" } }, updated: { "srv-ev-1": null } },
          callId
        ];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const base = {
      calendarId: "cal1",
      title: "test",
      allDay: false,
      start: "2026-12-03T12:00:00",
      end: "2026-12-03T13:00:00",
      location: "test",
      description: "",
      attendees: [] as { id: string; email: string }[],
      reminder: "none" as const
    };

    const created = await createCalendarEvent(auth, { ...base, recurrence: "none" });
    expect(creates[0]).not.toHaveProperty("recurrenceRules");
    expect(creates[0]).not.toHaveProperty("recurrenceRule");

    await createCalendarEvent(auth, { ...base, recurrence: "weekly" });
    expect(creates[1]).not.toHaveProperty("recurrenceRules");
    expect(creates[1]?.recurrenceRule).toEqual({
      "@type": "RecurrenceRule",
      frequency: "weekly"
    });

    await updateCalendarEvent(auth, created, { ...base, recurrence: "none" });
    expect(updates[0]).not.toHaveProperty("recurrenceRules");
    expect(updates[0]?.recurrenceRule).toBeNull();
  });

  it("stores guests and sends our invite without Stalwart mail", async () => {
    const auth = makeAuth(true);
    const sets: Array<{
      sendSchedulingMessages?: boolean;
      create?: Record<string, Record<string, unknown>>;
      update?: Record<string, Record<string, unknown>>;
      destroy?: string[];
    }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const calls = body.methodCalls as Array<[string, (typeof sets)[number], string]>;
      const responses = calls.map(([name, args, callId]) => {
        if (name === "CalendarEvent/set") sets.push(args);
        return [
          name,
          { accountId: "acc1", created: { e1: { id: "srv-ev-9" } }, updated: { "srv-ev-9": null }, destroyed: ["srv-ev-9"] },
          callId
        ];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const created = await createCalendarEvent(auth, {
      calendarId: "cal1",
      title: "test",
      allDay: false,
      start: "2026-12-03T15:00:00",
      end: "2026-12-03T16:00:00",
      location: "test",
      description: "",
      attendees: [
        { id: "self", email: "user@duckmail.com" },
        { id: "g1", email: "grace@example.com", displayName: "Grace" }
      ],
      reminder: "none",
      recurrence: "none"
    });

    const sent = sets[0]?.create?.e1;
    expect(sets[0]?.sendSchedulingMessages).toBeUndefined();
    expect(sent?.organizerCalendarAddress).toBe("mailto:user@duckmail.com");
    expect(sent?.timeZone).toBe(Intl.DateTimeFormat().resolvedOptions().timeZone);
    expect(String(sent?.uid)).toMatch(/@duckmail\.com$/);
    expect(JSON.stringify(sent?.participants)).not.toContain("sendTo");
    expect(sent?.participants).toMatchObject({
      organizer: {
        calendarAddress: "mailto:user@duckmail.com",
        roles: { owner: true },
        participationStatus: "accepted",
        expectReply: false
      },
      g1: {
        name: "Grace",
        calendarAddress: "mailto:grace@example.com",
        roles: { attendee: true },
        participationStatus: "needs-action",
        expectReply: true,
        scheduleAgent: "client"
      }
    });
    expect(created.organizerEmail).toBe("user@duckmail.com");
    expect(created.uid).toBe(sent?.uid);
    expect(created.attendees?.map((attendee) => attendee.email)).toEqual(["grace@example.com"]);
    expect(created.attendees?.[0]?.reply).toBe("needs-action");
    expect(sendCalendarMessages).toHaveBeenCalledWith(
      auth,
      expect.objectContaining({
        organizerEmail: "user@duckmail.com",
        guests: ["grace@example.com"],
        uid: created.uid
      }),
      "REQUEST"
    );

    await updateCalendarEvent(auth, created, {
      calendarId: "cal1",
      title: "test",
      allDay: false,
      start: "2026-12-03T15:00:00",
      end: "2026-12-03T16:00:00",
      location: "test",
      description: "Bring notes",
      attendees: created.attendees ?? [],
      reminder: "none",
      recurrence: "none"
    });
    expect(sets[1]?.sendSchedulingMessages).toBeUndefined();
    expect(sets[1]?.update?.["srv-ev-9"]?.uid).toBe(created.uid);

    await deleteCalendarEvent(auth, created.id);
    expect(sets[2]?.sendSchedulingMessages).toBeUndefined();
    expect(sendCalendarMessages).toHaveBeenLastCalledWith(
      auth,
      expect.objectContaining({ uid: created.uid, guests: ["grace@example.com"] }),
      "CANCEL"
    );
    expect(sets[2]?.destroy).toEqual(["srv-ev-9"]);
  });

  it("sends the invite as the mailbox that owns the calendar", async () => {
    const auth = makeAuth(true);
    auth.authHeader = "Basic " + btoa("person@gmail.com:pw");
    auth.session.accounts.acc1.name = "owner@shop.test";
    const sets: Array<{ create?: Record<string, Record<string, unknown>> }> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const calls = body.methodCalls as Array<[string, (typeof sets)[number], string]>;
      const responses = calls.map(([name, args, callId]) => {
        if (name === "CalendarEvent/set") sets.push(args);
        return [name, { accountId: "acc1", created: { e1: { id: "srv-ev-shop" } } }, callId];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const created = await createCalendarEvent(auth, {
      calendarId: "cal1",
      title: "Shop meeting",
      allDay: false,
      start: "2026-12-03T15:00:00",
      end: "2026-12-03T16:00:00",
      location: "",
      description: "",
      attendees: [{ id: "g1", email: "guest@example.com" }],
      reminder: "none",
      recurrence: "none"
    });

    const sent = sets[0]?.create?.e1;
    expect(sent?.organizerCalendarAddress).toBe("mailto:owner@shop.test");
    expect(String(sent?.uid)).toMatch(/@shop\.test$/);
    expect(JSON.stringify(sent?.participants)).not.toContain("gmail.com");
    expect(created.organizerEmail).toBe("owner@shop.test");
  });

  it("loads the organizer and guest replies from calendarAddress", async () => {
    const auth = makeAuth(true);
    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const calls = body.methodCalls as Array<[string, Record<string, unknown>, string]>;
      const responses = calls.map(([name, , callId]) => {
        if (name === "Calendar/get") {
          return ["Calendar/get", { accountId: "acc1", list: [] }, callId];
        }
        return [
          "CalendarEvent/get",
          {
            accountId: "acc1",
            list: [
              {
                id: "ev-own",
                title: "Mine",
                start: "2026-12-03T15:00:00",
                duration: "PT1H",
                uid: "mine@duckmail.com",
                organizerCalendarAddress: "mailto:user@duckmail.com",
                participants: {
                  organizer: {
                    calendarAddress: "mailto:user@duckmail.com",
                    roles: { owner: true },
                    participationStatus: "accepted"
                  },
                  g1: {
                    name: "Grace",
                    calendarAddress: "mailto:grace@example.com",
                    roles: { attendee: true },
                    participationStatus: "needs-action"
                  }
                }
              },
              {
                id: "ev-invited",
                title: "Theirs",
                start: "2026-12-03T16:00:00",
                duration: "PT1H",
                organizerCalendarAddress: "mailto:ada@example.com",
                participants: {
                  organizer: {
                    calendarAddress: "mailto:ada@example.com",
                    roles: { owner: true }
                  },
                  me: {
                    calendarAddress: "mailto:user@duckmail.com",
                    roles: { attendee: true },
                    participationStatus: "needs-action"
                  }
                }
              }
            ]
          },
          callId
        ];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const data = await loadCalendarData(auth);
    const mine = data.events.find((event) => event.id === "ev-own");
    const invited = data.events.find((event) => event.id === "ev-invited");
    expect(mine).toMatchObject({
      organizerEmail: "user@duckmail.com",
      uid: "mine@duckmail.com",
      attendees: [{ id: "g1", email: "grace@example.com", reply: "needs-action" }]
    });
    expect(mine?.rsvpStatus).toBeUndefined();
    expect(viewerShouldRsvp(mine!, "user@duckmail.com")).toBe(false);
    expect(invited?.rsvpStatus).toBe("needs-action");
    expect(viewerShouldRsvp(invited!, "user@duckmail.com")).toBe(true);
    expect(viewerShouldRsvp(invited!, "ada@example.com")).toBe(false);
  });

  it("creates, updates, RSVPs, deletes events and creates/toggles calendars via JMAP", async () => {
    const auth = makeAuth(true);
    const seenMethods: string[] = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const calls = body.methodCalls as Array<[string, Record<string, unknown>, string]>;
      const responses = calls.map(([name, , callId]) => {
        seenMethods.push(name);
        return [
          name,
          {
            accountId: "acc1",
            created: { e1: { id: "srv-ev-1" }, cal1: { id: "srv-cal-2" } },
            updated: { "srv-ev-1": null, cal1: null },
            destroyed: ["srv-ev-1"]
          },
          callId
        ];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    const created = await createCalendarEvent(auth, {
      calendarId: "cal1",
      title: "Design Sync",
      allDay: false,
      start: "2026-12-02T14:00:00",
      end: "2026-12-02T15:00:00",
      location: "Zoom",
      description: "",
      attendees: [{ id: "a1", email: "grace@example.com" }],
      reminder: "15m",
      recurrence: "none"
    });
    expect(created.id).toBe("srv-ev-1");

    const updated = await updateCalendarEvent(auth, created, {
      calendarId: "cal1",
      title: "Design Sync v2",
      allDay: false,
      start: "2026-12-02T14:00:00",
      end: "2026-12-02T15:30:00",
      location: "Zoom",
      description: "Updated agenda",
      attendees: [{ id: "a1", email: "grace@example.com" }],
      reminder: "1h",
      recurrence: "weekly"
    });
    expect(updated.title).toBe("Design Sync v2");

    const rsvped = await respondToCalendarEvent(
      auth,
      {
        ...updated,
        organizerEmail: "ada@example.com",
        attendees: [{ id: "a1", email: "user@duckmail.com", reply: "needs-action" }]
      },
      "accepted"
    );
    expect(rsvped.rsvpStatus).toBe("accepted");

    await deleteCalendarEvent(auth, created.id);
    await toggleCalendarVisibility(auth, "cal1", true);
    const newCal = await createCalendar(auth, "Side Projects", "#9333ea");
    expect(newCal.id).toBe("srv-cal-2");
    expect(seenMethods).toEqual([
      "CalendarEvent/set",
      "CalendarEvent/set",
      "CalendarEvent/set",
      "CalendarEvent/set",
      "Calendar/set",
      "Calendar/set"
    ]);
  });

  it("persists to localStorage when JMAP Calendars capability is absent", async () => {
    const auth = makeAuth(false);
    const initial = await loadCalendarData(auth);
    expect(initial.calendars).toEqual(DEFAULT_CALENDARS);

    const created = await createCalendarEvent(auth, {
      calendarId: "personal",
      title: "Dentist",
      allDay: false,
      start: "2026-12-02T16:00:00",
      end: "2026-12-02T17:00:00",
      location: "",
      description: "",
      attendees: [],
      reminder: "none",
      recurrence: "none"
    });
    const reloaded = await loadCalendarData(auth);
    expect(reloaded.events).toHaveLength(1);
    expect(reloaded.events[0].id).toBe(created.id);
    expect(DEFAULT_CALENDARS[0]?.name).toBe("Main");
  });

  it("renames only the default calendar to Main", async () => {
    const auth = makeAuth(true);
    const record = mockCalendarFetch([
      {
        id: "cal-default",
        name: "Personal",
        isDefault: true,
        myRights: { mayWriteAll: true }
      },
      {
        id: "cal-work",
        name: "Work",
        myRights: { mayWriteAll: true }
      },
      {
        id: "cal-sub",
        name: "Calendar",
        isSubscribed: true
      }
    ]);

    const data = await loadCalendarData(auth);

    expect(record.setCalls).toEqual([
      {
        accountId: "acc1",
        update: { "cal-default": { name: "Main" } }
      }
    ]);
    expect(data.calendars.map((calendar) => ({ id: calendar.id, name: calendar.name }))).toEqual([
      { id: "cal-default", name: "Main" },
      { id: "cal-work", name: "Work" },
      { id: "cal-sub", name: "Calendar" }
    ]);
  });

  it("does not send Calendar/set when the default calendar is already Main", async () => {
    const auth = makeAuth(true);
    const record = mockCalendarFetch([
      {
        id: "cal-default",
        name: "Main",
        isDefault: true,
        myRights: { mayWriteAll: true }
      },
      {
        id: "cal-personal",
        name: "Personal",
        myRights: { mayWriteAll: true }
      }
    ]);

    const data = await loadCalendarData(auth);

    expect(record.methods).not.toContain("Calendar/set");
    expect(record.setCalls).toEqual([]);
    expect(data.calendars.map((calendar) => calendar.name)).toEqual(["Main", "Personal"]);
  });

  it.each(["Calendar", "Personal", "Default", "Stalwart", "user@duckmail.com"])(
    "renames the only writable personal calendar named %s",
    async (calendarName) => {
      const auth = makeAuth(true);
      const record = mockCalendarFetch([
        {
          id: "cal-default",
          name: calendarName,
          myRights: { mayWriteAll: true }
        },
        {
          id: "cal-trips",
          name: "Trips",
          myRights: { mayWriteAll: true }
        }
      ]);

      const data = await loadCalendarData(auth);

      expect(record.setCalls).toEqual([
        {
          accountId: "acc1",
          update: { "cal-default": { name: "Main" } }
        }
      ]);
      expect(data.calendars.find((calendar) => calendar.id === "cal-trips")?.name).toBe("Trips");
    }
  );

  it("does not rename a user calendar or a second stock-named calendar", async () => {
    const auth = makeAuth(true);
    const soleUserCalendar = mockCalendarFetch([
      { id: "cal-work", name: "Work", myRights: { mayWriteAll: true } }
    ]);
    await loadCalendarData(auth);
    expect(soleUserCalendar.methods).not.toContain("Calendar/set");

    const twoStockNames = mockCalendarFetch([
      { id: "cal-a", name: "Personal", myRights: { mayWriteAll: true } },
      { id: "cal-b", name: "Calendar", myRights: { mayWriteAll: true } }
    ]);
    const data = await loadCalendarData(auth);
    expect(twoStockNames.methods).not.toContain("Calendar/set");
    expect(data.calendars.map((calendar) => calendar.name)).toEqual(["Personal", "Calendar"]);
  });

  it("does not rename a subscription, even when it is marked default", async () => {
    const auth = makeAuth(true);
    const record = mockCalendarFetch([
      {
        id: "cal-sub",
        name: "Personal",
        isDefault: true,
        isSubscribed: true
      },
      {
        id: "cal-own",
        name: "Personal",
        myRights: { mayWriteAll: true }
      }
    ]);

    const data = await loadCalendarData(auth);

    expect(record.methods).not.toContain("Calendar/set");
    expect(data.calendars.map((calendar) => calendar.name)).toEqual(["Personal", "Personal"]);
  });
});

function mockCalendarFetch(list: Array<Record<string, unknown>>): {
  methods: string[];
  setCalls: Array<Record<string, unknown>>;
} {
  const methods: string[] = [];
  const setCalls: Array<Record<string, unknown>> = [];
  vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    const calls = body.methodCalls as Array<[string, Record<string, unknown>, string]>;
    const responses = calls.map(([name, args, callId]) => {
      methods.push(name);
      if (name === "Calendar/set") {
        setCalls.push(args);
        return [name, { accountId: "acc1", updated: {} }, callId];
      }
      if (name === "Calendar/get") {
        return [name, { accountId: "acc1", list }, callId];
      }
      return [name, { accountId: "acc1", list: [] }, callId];
    });
    return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
  });
  return { methods, setCalls };
}
