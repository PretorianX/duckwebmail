import { canShowNotification, type NotificationGate } from "./visibility";

export type MailNoticeMessage = {
  id: string;
  from?: Array<{ name?: string | null; email?: string | null }> | null;
  subject?: string | null;
  preview?: string | null;
  text?: string | null;
  html?: string | null;
};

export function mailNotificationContent(message: MailNoticeMessage): { title: string; body: string } {
  const sender = message.from?.[0];
  const name = (sender?.name ?? "").trim();
  const address = (sender?.email ?? "").trim();
  return {
    title: name || address,
    body: (message.subject ?? "").trim()
  };
}

export function collectInboxNotices(input: {
  mailboxRole: string | null | undefined;
  messages: readonly MailNoticeMessage[];
  gate: NotificationGate;
  notifiedIds: Set<string>;
  show: (notice: { title: string; body: string }) => void;
}): void {
  if ((input.mailboxRole ?? "").toLowerCase() !== "inbox") return;
  if (!canShowNotification(input.gate)) return;

  for (const message of input.messages) {
    if (!message.id || input.notifiedIds.has(message.id)) continue;
    const notice = mailNotificationContent(message);
    if (!notice.title && !notice.body) continue;
    input.notifiedIds.add(message.id);
    input.show(notice);
  }
}
