import { describe, expect, test, vi } from "vitest";

import { createInboxAlerter } from "./inboxAlerter";

describe("inbox alerter", () => {
  test("seeds the open inbox and alerts only on a later arrival", async () => {
    const showMessages = vi.fn();
    const loadInboxIds = vi
      .fn<() => Promise<readonly string[]>>()
      .mockResolvedValueOnce(["m1"])
      .mockResolvedValueOnce(["m2", "m1"]);
    const loadMessages = vi.fn(async (ids: readonly string[]) => ids.map((id) => ({ id })));
    const alerter = createInboxAlerter({ loadInboxIds, loadMessages, showMessages });

    await alerter.onMailChanged();
    expect(showMessages).not.toHaveBeenCalled();

    await alerter.onMailChanged();
    expect(loadMessages).toHaveBeenCalledWith(["m2"]);
    expect(showMessages).toHaveBeenCalledWith([{ id: "m2" }]);
  });
});
