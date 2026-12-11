import { act, renderHook } from "@testing-library/react";
import { beforeEach, describe, expect, test, vi } from "vitest";

import type { JmapSession } from "../../../jmap/normalizeSession";
import type { ComposeDraft } from "../types";

const upsertDraftEmail = vi.fn(async () => ({ emailId: "new-draft" }));
const sendEmailSubmission = vi.fn(async () => ({ submissionId: "sub-1" }));
const destroyEmail = vi.fn(async () => true);

vi.mock("../../../jmap/compose", async () => {
  const actual = await vi.importActual<typeof import("../../../jmap/compose")>("../../../jmap/compose");
  return {
    ...actual,
    getDraftsMailboxId: vi.fn(async () => "drafts"),
    getSentMailboxId: vi.fn(async () => "sent"),
    getOrCreateIdentity: vi.fn(async () => ({ id: "ident-1", email: "ada@mail.test" })),
    upsertDraftEmail: (...args: unknown[]) => upsertDraftEmail(...args),
    sendEmailSubmission: (...args: unknown[]) => sendEmailSubmission(...args)
  };
});

vi.mock("../../../jmap/email", () => ({
  clearEmailListCacheForAccount: vi.fn(),
  destroyEmail: (...args: unknown[]) => destroyEmail(...args)
}));

import { getOrCreateIdentity } from "../../../jmap/compose";
import { useCompose } from "./useCompose";

const session = {
  apiUrl: "/jmap",
  downloadUrl: "/download",
  uploadUrl: "/upload",
  accounts: {
    sub: {
      name: "Sub",
      accountCapabilities: { "urn:ietf:params:jmap:submission": {} }
    }
  },
  primaryAccounts: { "urn:ietf:params:jmap:submission": "sub" },
  capabilities: {}
} as unknown as JmapSession;

const draft = (to: string): ComposeDraft => ({
  from: "ada@mail.test",
  to,
  cc: "",
  bcc: "",
  subject: "Hi",
  body: "<p>Hi</p>"
});

function renderCompose(names: { fromGivenName?: string; fromFamilyName?: string } = {}) {
  return renderHook(() =>
    useCompose({
      auth: { authHeader: "Basic abc", accountId: "acc", session },
      mailboxes: [
        { id: "drafts", name: "Drafts", role: "drafts" },
        { id: "sent", name: "Sent", role: "sent" }
      ],
      fromGivenName: names.fromGivenName ?? "",
      fromFamilyName: names.fromFamilyName ?? "",
      loadMessages: async () => {},
      loadMailboxes: async () => {}
    })
  );
}

describe("sendComposeToServer recipients", () => {
  beforeEach(() => {
    upsertDraftEmail.mockClear();
    sendEmailSubmission.mockReset();
    sendEmailSubmission.mockResolvedValue({ submissionId: "sub-1" });
    destroyEmail.mockClear();
    destroyEmail.mockResolvedValue(true);
  });

  test("rejects an invalid recipient before it writes a draft", async () => {
    const { result } = renderCompose();
    act(() => result.current.setComposeDraft(draft("not-an-email")));

    await act(async () => {
      await result.current.sendComposeToServer();
    });

    expect(upsertDraftEmail).not.toHaveBeenCalled();
    expect(result.current.composeError).toBe("Invalid recipient address. Check the To, Cc, and Bcc fields.");
  });

  test("removes a new draft when the server rejects the send", async () => {
    sendEmailSubmission.mockRejectedValue(
      new Error(
        'invalidProperties: Invalid e-mail address "ada@mail.test". The "From" address must be a real mailbox/domain configured in Stalwart (create it in the admin UI).'
      )
    );
    const { result } = renderCompose();
    act(() => result.current.setComposeDraft(draft("ada@mail.test")));

    await act(async () => {
      await result.current.sendComposeToServer();
    });

    expect(destroyEmail).toHaveBeenCalledWith(expect.objectContaining({ emailId: "new-draft" }));
    expect(result.current.composeError).toBe("Invalid recipient address. Check the To, Cc, and Bcc fields.");
    expect(result.current.composeError?.toLowerCase()).not.toContain("stalwart");
  });

  test("retries send in the same compose without a second footer in the draft", async () => {
    sendEmailSubmission.mockRejectedValue(new Error("Failed to fetch"));
    const { result } = renderCompose();
    act(() => result.current.setComposeDraft(draft("ada@mail.test")));

    await act(async () => {
      await result.current.sendComposeToServer();
    });
    await act(async () => {
      await result.current.sendComposeToServer();
    });

    expect(upsertDraftEmail).toHaveBeenCalledTimes(2);
    for (const call of upsertDraftEmail.mock.calls) {
      expect(call[0]).toEqual(
        expect.objectContaining({
          htmlBody: "<p>Hi</p>",
          forSend: true
        })
      );
    }
    expect(result.current.composeDraft.body).toBe("<p>Hi</p>");
  });

  test("saves a draft without the send footer flag", async () => {
    const { result } = renderCompose();
    act(() => result.current.setComposeDraft(draft("ada@mail.test")));

    await act(async () => {
      await result.current.saveDraftToServer();
    });

    const saved = upsertDraftEmail.mock.calls[0]?.[0] as { htmlBody?: string; forSend?: boolean };
    expect(saved.htmlBody).toBe("<p>Hi</p>");
    expect(saved.forSend ?? false).toBe(false);
  });

  test("keeps a new draft when the network drops the send response", async () => {
    sendEmailSubmission.mockRejectedValue(new Error("Failed to fetch"));
    const { result } = renderCompose();
    act(() => result.current.setComposeDraft(draft("ada@mail.test")));

    await act(async () => {
      await result.current.sendComposeToServer();
    });

    expect(destroyEmail).not.toHaveBeenCalled();
    expect(result.current.composeError).toBe("Failed to fetch");
  });

  test("sends the given name and the family name", async () => {
    const { result } = renderCompose({ fromGivenName: "Ada", fromFamilyName: "Lovelace" });
    act(() => result.current.setComposeDraft(draft("to@mail.test")));

    await act(async () => {
      await result.current.sendComposeToServer();
    });

    expect(upsertDraftEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        from: "ada@mail.test",
        givenName: "Ada",
        familyName: "Lovelace"
      })
    );
    expect(vi.mocked(getOrCreateIdentity)).toHaveBeenCalledWith(
      expect.objectContaining({ email: "ada@mail.test", name: "Ada Lovelace" })
    );
  });

  test("does not invent a From name when both names are blank", async () => {
    const { result } = renderCompose();
    act(() => result.current.setComposeDraft(draft("to@mail.test")));

    await act(async () => {
      await result.current.sendComposeToServer();
    });

    expect(upsertDraftEmail).toHaveBeenCalledWith(
      expect.objectContaining({ from: "ada@mail.test", givenName: "", familyName: "" })
    );
    expect(vi.mocked(getOrCreateIdentity).mock.calls.at(-1)?.[0]).toEqual(
      expect.objectContaining({ email: "ada@mail.test", name: null })
    );
  });
});
