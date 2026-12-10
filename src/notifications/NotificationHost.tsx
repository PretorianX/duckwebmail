import { useCallback, useEffect, useRef, useState } from "react";

import type { AuthState } from "../auth/AuthContext";
import { useAuth } from "../auth/AuthContext";
import { loadCalendarData } from "../jmap/calendar";
import { emailGetSummariesByIds, emailQueryWindow } from "../jmap/email";
import { getMailboxes } from "../jmap/mailbox";
import { useRealtimeSubscription } from "../realtime/RealtimeContext";
import { createInboxAlerter } from "./inboxAlerter";
import { collectInboxNotices } from "./mailNotice";
import { readNotificationPermission } from "./permission";
import { readNotificationsEnabled } from "./preference";
import { showBrowserNotification, type NotificationCtor } from "./showNotification";
import { useCalendarReminders } from "./useCalendarReminders";

function notificationConstructor(): NotificationCtor | undefined {
  if (typeof window.Notification !== "function") return undefined;
  return window.Notification;
}

function currentGate() {
  return {
    enabled: readNotificationsEnabled(localStorage),
    permission: readNotificationPermission(window),
    documentHidden: document.hidden,
    windowFocused: document.hasFocus()
  };
}

const CALENDAR_REFRESH_MS = 300_000;

function useSessionAlerts(auth: AuthState | null) {
  const [events, setEvents] = useState<
    Array<{ id: string; title: string; start: string; reminder?: "15m" | "1h" | "1d" | "none"; recurrence?: "daily" | "weekly" | "monthly" | "none" }>
  >([]);
  useCalendarReminders(events);
  const alerterRef = useRef<ReturnType<typeof createInboxAlerter> | null>(null);

  const reloadCalendar = useCallback(() => {
    if (!auth?.session?.apiUrl || !auth.accountId) return;
    void loadCalendarData(auth, { skipRename: true }).then((data) => {
      setEvents(
        data.events.map((event) => ({
          id: event.id,
          title: event.title,
          start: event.start,
          reminder: event.reminder,
          recurrence: event.recurrence
        }))
      );
    });
  }, [auth]);

  useEffect(() => {
    if (!auth?.session?.apiUrl || !auth.accountId) return;
    reloadCalendar();
    const timer = window.setInterval(reloadCalendar, CALENDAR_REFRESH_MS);
    return () => window.clearInterval(timer);
  }, [auth, reloadCalendar]);

  useEffect(() => {
    if (!auth?.session?.apiUrl || !auth.accountId) {
      alerterRef.current = null;
      return;
    }
    const accountId = auth.accountId;
    const alerter = createInboxAlerter({
      loadInboxIds: async () => {
        const { mailboxes } = await getMailboxes({
          apiUrl: auth.session.apiUrl,
          authHeader: auth.authHeader,
          accountId
        });
        const inbox = mailboxes.find((box) => box.role === "inbox");
        if (!inbox) return [];
        const window = await emailQueryWindow({
          apiUrl: auth.session.apiUrl,
          authHeader: auth.authHeader,
          accountId,
          mailboxId: inbox.id,
          position: 0,
          limit: 15
        });
        return window.ids;
      },
      loadMessages: (ids) =>
        emailGetSummariesByIds({
          apiUrl: auth.session.apiUrl,
          authHeader: auth.authHeader,
          accountId,
          ids: [...ids]
        }),
      showMessages: (messages) => {
        collectInboxNotices({
          mailboxRole: "inbox",
          messages,
          gate: currentGate(),
          notifiedIds: new Set<string>(),
          show: (notice) => showBrowserNotification(notificationConstructor(), notice)
        });
      }
    });
    alerterRef.current = alerter;
    void alerter.onMailChanged().catch(() => {});
    return () => {
      alerterRef.current = null;
    };
  }, [auth]);

  useRealtimeSubscription(["Email"], () => {
    void alerterRef.current?.onMailChanged().catch(() => {});
  });

  useRealtimeSubscription(["CalendarEvent"], () => {
    reloadCalendar();
  });
}

export function NotificationHost() {
  const { activeAuth } = useAuth();
  useSessionAlerts(activeAuth);
  return null;
}
