import { act, render } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { NotificationHost } from "./NotificationHost";

type Batch = {
  accountId: string;
  dirtyTypes: Set<string>;
  states: Record<string, string>;
  source: "ws";
};

const pushClient = vi.hoisted(() => vi.fn(function MockJmapPushClient() {
  return {
    connect: vi.fn(),
    close: vi.fn()
  };
}));

const calendarApi = vi.hoisted(() => ({
  loadCalendarData: vi.fn(async () => ({ calendars: [], events: [] }))
}));

const mailboxApi = vi.hoisted(() => ({
  getMailboxes: vi.fn(async () => ({
    mailboxes: [{ id: "inbox", name: "Inbox", role: "inbox" }]
  }))
}));

const emailApi = vi.hoisted(() => ({
  emailQueryWindow: vi.fn(async () => ({ ids: ["m1"], queryState: "q1" })),
  emailGetSummariesByIds: vi.fn(async () => [])
}));

const realtime = vi.hoisted(() => {
  const subscribers: Array<{ types: string[]; handler: { current: (batch: Batch) => void } }> = [];
  return { subscribers };
});

const authState = vi.hoisted(() => ({
  activeAuth: {
    authHeader: "Basic x",
    accountId: "acc",
    session: {
      apiUrl: "/jmap",
      webSocketUrl: "/jmap/ws/",
      capabilities: {},
      accounts: { acc: { accountCapabilities: {} } }
    }
  } as {
    authHeader: string;
    accountId: string;
    session: { apiUrl: string; webSocketUrl?: string; capabilities: object; accounts: object };
  } | null
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({ activeAuth: authState.activeAuth })
}));

vi.mock("../jmap/calendar", () => ({
  loadCalendarData: calendarApi.loadCalendarData
}));

vi.mock("../jmap/mailbox", () => ({
  getMailboxes: mailboxApi.getMailboxes
}));

vi.mock("../jmap/email", () => ({
  emailQueryWindow: emailApi.emailQueryWindow,
  emailGetSummariesByIds: emailApi.emailGetSummariesByIds
}));

vi.mock("../jmap/webSocketPush", () => ({
  JmapPushClient: pushClient,
  stateChangeAffectsAccount: vi.fn()
}));

vi.mock("./useCalendarReminders", () => ({
  useCalendarReminders: vi.fn()
}));

vi.mock("../realtime/RealtimeContext", async () => {
  const React = await import("react");
  return {
    useRealtime: () => ({
      status: "connected",
      subscribe: () => () => {},
      publishLocalMutation: vi.fn(),
      subscribeLocalMutation: () => () => {}
    }),
    useRealtimeStatus: () => "connected",
    useRealtimeSubscription: (types: string[], handler: (batch: Batch) => void) => {
      const handlerRef = React.useRef(handler);
      handlerRef.current = handler;
      const typesKey = types.join("\0");
      React.useEffect(() => {
        const entry = { types: typesKey.length === 0 ? [] : typesKey.split("\0"), handler: handlerRef };
        realtime.subscribers.push(entry);
        return () => {
          const index = realtime.subscribers.indexOf(entry);
          if (index >= 0) realtime.subscribers.splice(index, 1);
        };
      }, [typesKey]);
    }
  };
});

function emit(types: string[]) {
  const batch: Batch = {
    accountId: "acc",
    dirtyTypes: new Set(types),
    states: {},
    source: "ws"
  };
  for (const subscriber of realtime.subscribers) {
    if (!types.some((typeName) => subscriber.types.includes(typeName))) continue;
    subscriber.handler.current(batch);
  }
}

describe("NotificationHost", () => {
  afterEach(() => {
    authState.activeAuth = {
      authHeader: "Basic x",
      accountId: "acc",
      session: {
        apiUrl: "/jmap",
        webSocketUrl: "/jmap/ws/",
        capabilities: {},
        accounts: { acc: { accountCapabilities: {} } }
      }
    };
    realtime.subscribers.splice(0, realtime.subscribers.length);
    vi.clearAllMocks();
    vi.useRealTimers();
  });

  test("seeds inbox alerts on mount and again on an Email batch, without a private WebSocket", async () => {
    render(<NotificationHost />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(pushClient).not.toHaveBeenCalled();
    expect(mailboxApi.getMailboxes).toHaveBeenCalledTimes(1);
    expect(emailApi.emailQueryWindow).toHaveBeenCalledTimes(1);
    expect(realtime.subscribers.some((subscriber) => subscriber.types.includes("Email"))).toBe(true);

    emit(["Email"]);
    await act(async () => {
      await Promise.resolve();
    });
    expect(emailApi.emailQueryWindow).toHaveBeenCalledTimes(2);
  });

  test("reloads calendar reminders on CalendarEvent and on a 5 minute timer", async () => {
    vi.useFakeTimers();
    render(<NotificationHost />);
    await act(async () => {
      await Promise.resolve();
    });

    expect(calendarApi.loadCalendarData).toHaveBeenCalledTimes(1);
    expect(realtime.subscribers.some((subscriber) => subscriber.types.includes("CalendarEvent"))).toBe(true);

    emit(["CalendarEvent"]);
    await act(async () => {
      await Promise.resolve();
    });
    expect(calendarApi.loadCalendarData).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(60_000);
    });
    expect(calendarApi.loadCalendarData).toHaveBeenCalledTimes(2);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(240_000);
    });
    expect(calendarApi.loadCalendarData).toHaveBeenCalledTimes(3);
  });
});
