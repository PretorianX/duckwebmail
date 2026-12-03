import { describe, expect, test } from "vitest";

import { canShowNotification, shouldShowSystemNotification } from "./visibility";

const granted = {
  enabled: true,
  permission: "granted" as const
};

describe("notification visibility", () => {
  test("shows when the document is hidden", () => {
    expect(shouldShowSystemNotification({ documentHidden: true, windowFocused: true })).toBe(true);
    expect(canShowNotification({ ...granted, documentHidden: true, windowFocused: true })).toBe(true);
  });

  test("shows when the window is not focused", () => {
    expect(shouldShowSystemNotification({ documentHidden: false, windowFocused: false })).toBe(true);
    expect(canShowNotification({ ...granted, documentHidden: false, windowFocused: false })).toBe(true);
  });

  test("does not show when the tab is focused", () => {
    expect(shouldShowSystemNotification({ documentHidden: false, windowFocused: true })).toBe(false);
    expect(canShowNotification({ ...granted, documentHidden: false, windowFocused: true })).toBe(false);
  });

  test("does not show when the setting is off or permission is not granted", () => {
    expect(
      canShowNotification({ enabled: false, permission: "granted", documentHidden: true, windowFocused: false })
    ).toBe(false);
    expect(
      canShowNotification({ enabled: true, permission: "denied", documentHidden: true, windowFocused: false })
    ).toBe(false);
    expect(
      canShowNotification({ enabled: true, permission: "default", documentHidden: true, windowFocused: false })
    ).toBe(false);
  });
});
