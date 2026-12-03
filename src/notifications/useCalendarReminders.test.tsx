import { renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import { NOTIFICATIONS_STORAGE_KEY } from "./preference";
import { useCalendarReminders } from "./useCalendarReminders";

class FakeNotification {
  static permission: NotificationPermission = "granted";
  static requestPermission = vi.fn(async () => "granted" as NotificationPermission);
  static created: Array<{ title: string; body?: string }> = [];

  constructor(title: string, options?: { body?: string }) {
    FakeNotification.created.push({ title, body: options?.body });
  }
}

function localStart(ms: number): string {
  const date = new Date(ms);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}:${pad(date.getSeconds())}`;
}

describe("useCalendarReminders", () => {
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
    localStorage.clear();
    FakeNotification.created = [];
    FakeNotification.permission = "granted";
    vi.stubGlobal("Notification", FakeNotification);
    Object.defineProperty(document, "hidden", { configurable: true, value: true });
    vi.spyOn(document, "hasFocus").mockReturnValue(false);
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  test("shows the reminder when the page is mounted and the tab is in the background", () => {
    localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, "on");
    const startMs = Date.now() + 30 * 60 * 1000;
    const { unmount } = renderHook(() =>
      useCalendarReminders([
        { id: "e1", title: "Standup", start: localStart(startMs), reminder: "15m", description: "secret notes" }
      ])
    );

    vi.advanceTimersByTime(15 * 60 * 1000);
    expect(FakeNotification.created).toEqual([
      { title: "Standup", body: localStart(startMs).slice(0, 16).replace("T", " ") }
    ]);
    expect(JSON.stringify(FakeNotification.created)).not.toContain("secret");

    unmount();
  });

  test("clears the timer on unmount and skips a focused tab", () => {
    localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, "on");
    const startMs = Date.now() + 30 * 60 * 1000;
    const events = [{ id: "e1", title: "Standup", start: localStart(startMs), reminder: "15m" as const }];

    const hidden = renderHook(() => useCalendarReminders(events));
    hidden.unmount();
    vi.advanceTimersByTime(15 * 60 * 1000);
    expect(FakeNotification.created).toEqual([]);

    Object.defineProperty(document, "hidden", { configurable: true, value: false });
    vi.spyOn(document, "hasFocus").mockReturnValue(true);
    renderHook(() => useCalendarReminders(events));
    vi.advanceTimersByTime(15 * 60 * 1000);
    expect(FakeNotification.created).toEqual([]);
  });

  test("does not schedule when the setting is off", () => {
    const startMs = Date.now() + 30 * 60 * 1000;
    renderHook(() =>
      useCalendarReminders([{ id: "e1", title: "Standup", start: localStart(startMs), reminder: "15m" }])
    );
    vi.advanceTimersByTime(15 * 60 * 1000);
    expect(FakeNotification.created).toEqual([]);
  });
});
