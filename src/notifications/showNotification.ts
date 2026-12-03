export type NotificationCtor = new (title: string, options?: { body?: string }) => unknown;

export function showBrowserNotification(
  NotificationConstructor: NotificationCtor | undefined,
  notice: { title: string; body: string }
): void {
  if (!NotificationConstructor) return;
  new NotificationConstructor(notice.title, { body: notice.body });
}
