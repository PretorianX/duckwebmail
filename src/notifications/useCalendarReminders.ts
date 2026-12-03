import { useEffect } from "react";

import { createReminderScheduler, type CalendarReminderEvent } from "./calendarReminders";
import { readNotificationPermission } from "./permission";
import { readNotificationsEnabled } from "./preference";
import { showBrowserNotification } from "./showNotification";
import { canShowNotification } from "./visibility";

function currentGate() {
  return {
    enabled: readNotificationsEnabled(localStorage),
    permission: readNotificationPermission(window),
    documentHidden: document.hidden,
    windowFocused: document.hasFocus()
  };
}

function notificationConstructor(): (new (title: string, options?: { body?: string }) => unknown) | undefined {
  if (typeof window.Notification !== "function") return undefined;
  return window.Notification;
}

export function useCalendarReminders(events: readonly CalendarReminderEvent[]): void {
  useEffect(() => {
    const scheduler = createReminderScheduler({
      now: () => Date.now(),
      timers: window,
      canShow: () => canShowNotification(currentGate()),
      show: (notice) => showBrowserNotification(notificationConstructor(), notice)
    });

    if (readNotificationsEnabled(localStorage)) {
      scheduler.schedule(events);
    }

    return () => {
      scheduler.clear();
    };
  }, [events]);
}
