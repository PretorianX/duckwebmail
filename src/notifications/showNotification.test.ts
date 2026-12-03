import { describe, expect, test, vi } from "vitest";

import { showBrowserNotification } from "./showNotification";

describe("showBrowserNotification", () => {
  test("constructs Notification with the title and the subject or start time only", () => {
    const ctor = vi.fn();
    showBrowserNotification(ctor, { title: "Ada Lovelace", body: "Hello" });

    expect(ctor).toHaveBeenCalledOnce();
    expect(ctor).toHaveBeenCalledWith("Ada Lovelace", { body: "Hello" });
    expect(ctor.mock.calls[0][1]).toEqual({ body: "Hello" });
  });

  test("does nothing when Notification is missing", () => {
    expect(() => showBrowserNotification(undefined, { title: "Ada", body: "Hello" })).not.toThrow();
  });
});
