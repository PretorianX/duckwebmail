import { describe, expect, test, vi } from "vitest";

import {
  isNotificationApiAvailable,
  readNotificationPermission,
  requestNotificationPermission
} from "./permission";

describe("notification permission", () => {
  test("accepts the browser constructor, which is a function", () => {
    function NotificationApi() {}
    NotificationApi.requestPermission = async () => "granted" as const;
    NotificationApi.permission = "default";

    expect(isNotificationApiAvailable(NotificationApi)).toBe(true);
    expect(readNotificationPermission({ Notification: NotificationApi })).toBe("default");
  });

  test("reports unavailable when the API is missing", async () => {
    expect(isNotificationApiAvailable(null)).toBe(false);
    expect(isNotificationApiAvailable({})).toBe(false);
    expect(readNotificationPermission({})).toBe("unsupported");
    await expect(requestNotificationPermission(null)).resolves.toBe("unsupported");
  });

  test("calls requestPermission and returns its result", async () => {
    const requestPermission = vi.fn(async () => "granted" as const);
    const api = { permission: "default" as const, requestPermission };

    expect(isNotificationApiAvailable(api)).toBe(true);
    await expect(requestNotificationPermission(api)).resolves.toBe("granted");
    expect(requestPermission).toHaveBeenCalledOnce();
    expect(readNotificationPermission({ Notification: { permission: "denied" } })).toBe("denied");
  });
});
