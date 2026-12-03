export const NOTIFICATIONS_STORAGE_KEY = "duckwebmail:notifications";

type KeyValueStore = {
  getItem: (key: string) => string | null;
  setItem: (key: string, value: string) => void;
};

export function readNotificationsEnabled(store: KeyValueStore): boolean {
  return store.getItem(NOTIFICATIONS_STORAGE_KEY) === "on";
}

export function writeNotificationsEnabled(store: KeyValueStore, enabled: boolean): void {
  store.setItem(NOTIFICATIONS_STORAGE_KEY, enabled ? "on" : "off");
}
