export type NotificationPermissionState = "default" | "granted" | "denied" | "unsupported";

export type NotificationPermissionApi = {
  requestPermission: () => Promise<Exclude<NotificationPermissionState, "unsupported">>;
};

export function isNotificationApiAvailable(api: unknown): api is NotificationPermissionApi {
  if (!api || typeof api !== "object") return false;
  return typeof (api as { requestPermission?: unknown }).requestPermission === "function";
}

export function readNotificationApi(host: { Notification?: unknown } | null): NotificationPermissionApi | null {
  const api = host?.Notification;
  if (!isNotificationApiAvailable(api)) return null;
  return api;
}

export function readNotificationPermission(host: {
  Notification?: { permission?: string };
}): NotificationPermissionState {
  const value = host.Notification?.permission;
  if (value === "granted" || value === "denied" || value === "default") return value;
  return "unsupported";
}

export async function requestNotificationPermission(
  api: NotificationPermissionApi | null
): Promise<NotificationPermissionState> {
  if (!api) return "unsupported";
  return api.requestPermission();
}
