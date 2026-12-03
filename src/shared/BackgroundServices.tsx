import { type ReactNode, useEffect, useRef, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { JmapPushClient, stateChangeAffectsAccount, type StateChange } from "../jmap/webSocketPush";
import { clearEmailListCacheForAccount, emailQueryWindow, emailGetSummariesByIds } from "../jmap/email";
import { collectInboxNotices } from "../notifications/mailNotice";
import { readNotificationPermission } from "../notifications/permission";
import { readNotificationsEnabled } from "../notifications/preference";
import { showBrowserNotification, type NotificationCtor } from "../notifications/showNotification";
import { loadCalendarData } from "../jmap/calendar";
import { createReminderScheduler, type CalendarReminderEvent } from "../notifications/calendarReminders";
import { canShowNotification } from "../notifications/visibility";

function notificationConstructor(): NotificationCtor | undefined {
  if (typeof window.Notification !== "function") return undefined;
  return window.Notification;
}

function currentNotificationGate() {
  return {
    enabled: readNotificationsEnabled(localStorage),
    permission: readNotificationPermission(window),
    documentHidden: document.hidden,
    windowFocused: document.hasFocus()
  };
}

export default function BackgroundServices({ children }: { children: ReactNode }) {
  const { activeAuth: auth } = useAuth();
  const [calendarEvents, setCalendarEvents] = useState<CalendarReminderEvent[]>([]);
  
  const pushClientRef = useRef<JmapPushClient | null>(null);
  const refreshTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const notifiedIdsRef = useRef(new Set<string>());
  const inboxMailboxIdRef = useRef<string | null>(null);

  // Calendar reminders
  useEffect(() => {
    const scheduler = createReminderScheduler({
      now: () => Date.now(),
      timers: window,
      canShow: () => canShowNotification(currentNotificationGate()),
      show: (notice) => showBrowserNotification(notificationConstructor(), notice)
    });

    if (readNotificationsEnabled(localStorage)) {
      scheduler.schedule(calendarEvents);
    }

    return () => {
      scheduler.clear();
    };
  }, [calendarEvents]);

  // Load calendar data for reminders
  useEffect(() => {
    if (!auth) {
      setCalendarEvents([]);
      return;
    }

    let cancelled = false;
    async function loadEvents() {
      const data = await loadCalendarData(auth);
      if (cancelled) return;
      setCalendarEvents(data.events);
    }
    void loadEvents();
    
    return () => {
      cancelled = true;
    };
  }, [auth]);

  // WebSocket push for mail notifications
  useEffect(() => {
    if (!auth) return;
    
    const wsUrl = auth.session.webSocketUrl;
    if (!wsUrl) {
      console.log("[BackgroundServices] No webSocketUrl in session, push disabled");
      return;
    }

    const debounceMs = 800;

    const handleStateChange = async (change: StateChange) => {
      const affectsMailbox = stateChangeAffectsAccount(change, auth.accountId, "Mailbox");
      const affectsEmail = stateChangeAffectsAccount(change, auth.accountId, "Email");

      if (!affectsMailbox && !affectsEmail) return;

      console.log("[BackgroundServices] StateChange received:", {
        affectsMailbox,
        affectsEmail,
        changed: change.changed
      });

      if (affectsEmail) {
        clearEmailListCacheForAccount({ apiUrl: auth.session.apiUrl, accountId: auth.accountId });
      }

      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
      }

      refreshTimeoutRef.current = setTimeout(() => {
        refreshTimeoutRef.current = null;
        
        const refreshPromises: Promise<void>[] = [];

        if (affectsEmail) {
          console.log("[BackgroundServices] Checking Inbox for new messages");
          refreshPromises.push(
            (async () => {
              try {
                // Find or use cached Inbox mailbox
                if (!inboxMailboxIdRef.current) {
                  const inboxMailbox = await findInboxMailbox(auth);
                  if (!inboxMailbox) {
                    console.log("[BackgroundServices] No Inbox mailbox found");
                    return;
                  }
                  inboxMailboxIdRef.current = inboxMailbox.id;
                }

                const inboxId = inboxMailboxIdRef.current;
                if (!inboxId) return;

                const queryResult = await emailQueryWindow({
                  apiUrl: auth.session.apiUrl,
                  authHeader: auth.authHeader,
                  accountId: auth.accountId,
                  mailboxId: inboxId,
                  position: 0,
                  limit: 20
                });

                if (queryResult.ids.length === 0) return;

                const summaries = await emailGetSummariesByIds({
                  apiUrl: auth.session.apiUrl,
                  authHeader: auth.authHeader,
                  accountId: auth.accountId,
                  ids: queryResult.ids
                });

                collectInboxNotices({
                  mailboxRole: "inbox",
                  messages: summaries,
                  gate: currentNotificationGate(),
                  notifiedIds: notifiedIdsRef.current,
                  show: (notice) => showBrowserNotification(notificationConstructor(), notice)
                });
              } catch (err) {
                console.error("[BackgroundServices] Error checking Inbox:", err);
              }
            })()
          );
        }

        if (pushClientRef.current) {
          pushClientRef.current.recordRefresh();
        }

        void Promise.all(refreshPromises);
      }, debounceMs);
    };

    const client = new JmapPushClient({
      webSocketUrl: wsUrl,
      authHeader: auth.authHeader,
      dataTypes: ["Email", "Mailbox"],
      onStateChange: handleStateChange,
      onOpen: () => {
        console.log("[BackgroundServices] Connected to JMAP WebSocket");
      },
      onClose: (event) => {
        const m = client.metrics;
        const sessionDurationMs = m.connectionOpenedAt ? Date.now() - m.connectionOpenedAt : 0;
        console.log("[BackgroundServices] WebSocket closed:", event.code, event.reason);
        console.log("[BackgroundServices] Session metrics:", {
          sessionDurationMs,
          sessionDurationSec: Math.round(sessionDurationMs / 1000),
          stateChangesReceived: m.stateChangesReceived,
          refreshesTriggered: m.refreshesTriggered
        });
      },
      onError: () => {
        console.log("[BackgroundServices] WebSocket error");
      },
      debug: true
    });

    pushClientRef.current = client;
    client.connect();

    return () => {
      if (refreshTimeoutRef.current) {
        clearTimeout(refreshTimeoutRef.current);
        refreshTimeoutRef.current = null;
      }
      const m = client.metrics;
      const sessionDurationMs = m.connectionOpenedAt ? Date.now() - m.connectionOpenedAt : 0;
      console.log("[BackgroundServices] Closing - Final metrics:", {
        sessionDurationMs,
        sessionDurationSec: Math.round(sessionDurationMs / 1000),
        stateChangesReceived: m.stateChangesReceived,
        refreshesTriggered: m.refreshesTriggered
      });
      client.close();
      pushClientRef.current = null;
    };
  }, [auth]);

  return <>{children}</>;
}

async function findInboxMailbox(auth: { session: { apiUrl: string }; authHeader: string; accountId: string }) {
  try {
    const response = await fetch(auth.session.apiUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: auth.authHeader
      },
      body: JSON.stringify({
        using: ["urn:ietf:params:jmap:core", "urn:ietf:params:jmap:mail"],
        methodCalls: [
          [
            "Mailbox/get",
            {
              accountId: auth.accountId
            },
            "m0"
          ]
        ]
      })
    });

    if (!response.ok) return null;

    const data = await response.json();
    const mailboxesResponse = data.methodResponses?.find((r: unknown[]) => r[0] === "Mailbox/get");
    if (!mailboxesResponse) return null;

    const mailboxes = mailboxesResponse[1]?.list ?? [];
    return mailboxes.find((m: { role?: string }) => m.role === "inbox") ?? null;
  } catch {
    return null;
  }
}
