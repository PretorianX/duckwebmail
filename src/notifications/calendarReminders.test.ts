import { describe, expect, test, vi } from "vitest";

import { createReminderScheduler, planCalendarReminders, reminderFireAtMs } from "./calendarReminders";

const start = "2026-11-24T09:00:00";

describe("calendar reminder time", () => {
  test("subtracts 15 minutes, 1 hour, or 1 day from the start", () => {
    const startMs = Date.parse(start);
    expect(reminderFireAtMs(start, "15m")).toBe(startMs - 15 * 60 * 1000);
    expect(reminderFireAtMs(start, "1h")).toBe(startMs - 60 * 60 * 1000);
    expect(reminderFireAtMs(start, "1d")).toBe(startMs - 24 * 60 * 60 * 1000);
    expect(reminderFireAtMs(start, "none")).toBeNull();
    expect(reminderFireAtMs("not-a-date", "15m")).toBeNull();
  });

  test("keeps the local start time and does not skip a future occurrence", () => {
    const dailyStart = "2026-03-27T09:00:00";
    const nowMs = Date.parse("2026-03-30T08:40:00");
    const planned = planCalendarReminders(
      [{ id: "e1", title: "Standup", start: dailyStart, reminder: "15m", recurrence: "daily" }],
      nowMs
    );
    expect(planned).toHaveLength(1);
    const next = new Date(planned[0].fireAtMs + 15 * 60 * 1000);
    expect(next.getHours()).toBe(9);
    expect(next.getMinutes()).toBe(0);
    expect(planned[0].fireAtMs).toBeGreaterThan(nowMs);
    const previous = new Date(next);
    previous.setDate(previous.getDate() - 1);
    expect(previous.getTime() - 15 * 60 * 1000).toBeLessThanOrEqual(nowMs);
  });

  test("plans the next occurrence when the first reminder is already past", () => {
    const nowMs = Date.parse("2026-11-25T08:00:00");
    const nextStart = Date.parse("2026-12-01T09:00:00");
    expect(
      planCalendarReminders(
        [{ id: "e1", title: "Standup", start, reminder: "15m", recurrence: "weekly" }],
        nowMs
      )
    ).toEqual([
      {
        eventId: "e1",
        fireAtMs: nextStart - 15 * 60 * 1000,
        title: "Standup",
        body: "2026-12-01 09:00"
      }
    ]);
  });

  test("plans a notice with the event title and the start time", () => {
    const nowMs = Date.parse("2026-11-24T08:00:00");
    expect(
      planCalendarReminders(
        [
          {
            id: "e1",
            title: "Standup",
            start,
            reminder: "15m",
            description: "secret notes",
            location: "Room 4"
          },
          { id: "e2", title: "Skip", start, reminder: "none" },
          { id: "e3", title: "Past", start: "2026-11-24T08:10:00", reminder: "15m" }
        ],
        nowMs
      )
    ).toEqual([
      {
        eventId: "e1",
        fireAtMs: Date.parse(start) - 15 * 60 * 1000,
        title: "Standup",
        body: "2026-11-24 09:00"
      }
    ]);
  });
});

describe("reminder scheduler", () => {
  function fakeTimers() {
    let nextId = 1;
    const pending = new Map<number, { delayMs: number; fn: () => void }>();
    return {
      pending,
      api: {
        setTimeout: (fn: () => void, delayMs: number) => {
          const id = nextId;
          nextId += 1;
          pending.set(id, { delayMs, fn });
          return id;
        },
        clearTimeout: (handle: number) => {
          pending.delete(handle);
        }
      },
      fire(delayMs: number) {
        for (const [id, item] of [...pending.entries()]) {
          if (item.delayMs !== delayMs) continue;
          pending.delete(id);
          item.fn();
        }
      }
    };
  }

  test("fires the notice at the reminder time and clears timers", () => {
    const clock = fakeTimers();
    const show = vi.fn();
    const nowMs = Date.parse("2026-11-24T08:00:00");
    const scheduler = createReminderScheduler({
      now: () => nowMs,
      timers: clock.api,
      canShow: () => true,
      show
    });

    scheduler.schedule([
      { id: "e1", title: "Standup", start, reminder: "15m", description: "secret notes" }
    ]);
    expect(clock.pending.size).toBe(1);

    scheduler.clear();
    expect(clock.pending.size).toBe(0);
    clock.fire(45 * 60 * 1000);
    expect(show).not.toHaveBeenCalled();

    scheduler.schedule([{ id: "e1", title: "Standup", start, reminder: "15m" }]);
    clock.fire(45 * 60 * 1000);
    expect(show).toHaveBeenCalledOnce();
    expect(show).toHaveBeenCalledWith({ title: "Standup", body: "2026-11-24 09:00" });
    expect(JSON.stringify(show.mock.calls)).not.toContain("secret");
  });

  test("drops the previous timer when events change", () => {
    const clock = fakeTimers();
    const show = vi.fn();
    const scheduler = createReminderScheduler({
      now: () => Date.parse("2026-11-24T08:00:00"),
      timers: clock.api,
      canShow: () => true,
      show
    });

    scheduler.schedule([{ id: "e1", title: "Standup", start, reminder: "15m" }]);
    scheduler.schedule([{ id: "e2", title: "Lunch", start, reminder: "none" }]);
    expect(clock.pending.size).toBe(0);
    clock.fire(45 * 60 * 1000);
    expect(show).not.toHaveBeenCalled();
  });

  test("does not show when the tab is focused at fire time", () => {
    const clock = fakeTimers();
    const show = vi.fn();
    const scheduler = createReminderScheduler({
      now: () => Date.parse("2026-11-24T08:00:00"),
      timers: clock.api,
      canShow: () => false,
      show
    });

    scheduler.schedule([{ id: "e1", title: "Standup", start, reminder: "15m" }]);
    clock.fire(45 * 60 * 1000);
    expect(show).not.toHaveBeenCalled();
  });
});
