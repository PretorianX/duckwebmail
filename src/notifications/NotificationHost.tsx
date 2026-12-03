import { useEffect, useState } from "react";

import type { AuthState } from "../auth/AuthContext";
import { useAuth } from "../auth/AuthContext";
import { loadCalendarData } from "../jmap/calendar";
import { emailGetSummariesByIds, emailQueryWindow } from "../jmap/email";
import { getMailboxes } from "../jmap/mailbox";
import { JmapPushClient, stateChangeAffectsAccount, type StateChange } from "../jmap/webSocketPush";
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

function useSessionAlerts(auth: AuthState | null) {
  const [events, setEvents] = useState<
    Array<{ id: string; title: string; start: string; reminder?: "15m" | "1h" | "1d" | "none"; recurrence?: "daily" | "weekly" | "monthly" | "none" }>
  >([]);
  useCalendarReminders(events);

  useEffect(() => {
    if (!auth?.session?.apiUrl || !auth.accountId) return;
    let cancelled = false;
    const load = () => {
      void loadCalendarData(auth, { skipRename: true }).then((data) => {
        if (cancelled) return;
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
    };
    load();
    const timer = window.setInterval(load, 60_000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [auth]);

  useEffect(() => {
    if (!auth?.session?.webSocketUrl || !auth.accountId) return;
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

    const client = new JmapPushClient({
      webSocketUrl: auth.session.webSocketUrl,
      authHeader: auth.authHeader,
      dataTypes: ["Email"],
      onStateChange: (change: StateChange) => {
        if (!stateChangeAffectsAccount(change, accountId, "Email")) return;
        void alerter.onMailChanged();
      },
      onOpen: () => {
        void alerter.onMailChanged();
      }
    });
    client.connect();
    return () => {
      client.close();
    };
  }, [auth]);
}

export function NotificationHost() {
  const { activeAuth } = useAuth();
  useSessionAlerts(activeAuth);
  return null;
}
