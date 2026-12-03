import { describe, expect, test } from "vitest";

import { NOTIFICATIONS_STORAGE_KEY, readNotificationsEnabled, writeNotificationsEnabled } from "./preference";

function memoryStore() {
  const values = new Map<string, string>();
  return {
    getItem: (key: string) => values.get(key) ?? null,
    setItem: (key: string, value: string) => {
      values.set(key, value);
    }
  };
}

describe("notification preference", () => {
  test("stores the choice under duckwebmail:notifications", () => {
    const store = memoryStore();

    expect(readNotificationsEnabled(store)).toBe(false);

    writeNotificationsEnabled(store, true);
    expect(store.getItem(NOTIFICATIONS_STORAGE_KEY)).toBe("on");
    expect(readNotificationsEnabled(store)).toBe(true);

    writeNotificationsEnabled(store, false);
    expect(store.getItem(NOTIFICATIONS_STORAGE_KEY)).toBe("off");
    expect(readNotificationsEnabled(store)).toBe(false);
  });

  test("treats a missing or unknown value as off", () => {
    const store = memoryStore();
    store.setItem(NOTIFICATIONS_STORAGE_KEY, "yes");
    expect(readNotificationsEnabled(store)).toBe(false);
  });
});
