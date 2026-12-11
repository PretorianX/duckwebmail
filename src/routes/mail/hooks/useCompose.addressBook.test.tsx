import { act, renderHook, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type { JmapSession } from "../../../jmap/normalizeSession";

const loadContactsData = vi.fn();

vi.mock("../../../jmap/contacts", () => ({
  loadContactsData: (...args: unknown[]) => loadContactsData(...args)
}));

import { useCompose } from "./useCompose";

const ada = {
  id: "ada",
  bookId: "personal",
  kind: "individual" as const,
  displayName: "Ada Lovelace",
  emails: [{ value: "ada@mail.test" }]
};

const session = {
  apiUrl: "/jmap",
  downloadUrl: "/download",
  uploadUrl: "/upload",
  accounts: { acc: { name: "Ada", accountCapabilities: {} } },
  primaryAccounts: {},
  capabilities: {}
} as unknown as JmapSession;

const auth = { authHeader: "Basic abc", accountId: "acc", session };

describe("useCompose address book contacts", () => {
  beforeEach(() => {
    loadContactsData.mockReset();
    loadContactsData.mockResolvedValue({ books: [], contacts: [ada] });
  });

  test("loads address book contacts when compose opens", async () => {
    const { result } = renderHook(() =>
      useCompose({
        auth,
        mailboxes: [],
        activeProfileName: "Ada",
        loadMessages: async () => undefined,
        loadMailboxes: async () => undefined
      })
    );

    expect(loadContactsData).not.toHaveBeenCalled();

    act(() => {
      result.current.beginCompose();
    });

    await waitFor(() => {
      expect(result.current.composeContacts).toEqual([ada]);
    });
    expect(loadContactsData).toHaveBeenCalledWith(expect.objectContaining({ accountId: "acc" }));
  });
});
