import { beforeEach, describe, expect, test, vi } from "vitest";

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

let nextError: { type: string; description?: string } | null = null;
let callSeq = 0;

vi.mock("./client", () => {
  const jmapRequest = vi.fn(async (_apiUrl: string, _authHeader: string, _caps: string[], methodCalls: unknown[]) => {
    const responses = asArray(methodCalls).map((call) => {
      const callArr = asArray(call);
      const methodName = typeof callArr[0] === "string" ? callArr[0] : "";
      const args = asRecord(callArr[1]);
      const callId = typeof callArr[2] === "string" ? callArr[2] : "c0";

      if (nextError) {
        const err = nextError;
        nextError = null;
        return ["error", { type: err.type, description: err.description }, callId];
      }

      if (methodName === "Mailbox/get") {
        const ref = asRecord(args["#ids"]);
        const path = typeof ref.path === "string" ? ref.path : "";
        const list =
          path === "/created"
            ? [{ id: "created-1", name: "Created" }]
            : path === "/updated"
              ? [
                  { id: "created-1", name: "Created renamed" },
                  { id: "updated-1", name: "Updated" }
                ]
              : [{ id: "inbox", name: "Inbox", role: "inbox" }];
        return [methodName, { accountId: String(args.accountId ?? ""), state: "mbx-get-1", list }, callId];
      }

      if (methodName === "Mailbox/changes") {
        return [
          methodName,
          {
            accountId: String(args.accountId ?? ""),
            oldState: String(args.sinceState ?? ""),
            newState: "mbx-change-2",
            hasMoreChanges: false,
            created: ["created-1"],
            updated: ["updated-1"],
            destroyed: ["gone-1"],
            updatedProperties: null
          },
          callId
        ];
      }

      if (methodName === "Mailbox/set") {
        const create = asRecord(args.create);
        const createKey = Object.keys(create)[0];
        return [
          methodName,
          {
            accountId: String(args.accountId ?? ""),
            newState: "mbx-set-1",
            created: createKey ? { [createKey]: { id: "created-box" } } : undefined,
            updated: asRecord(args.update),
            destroyed: asArray(args.destroy)
          },
          callId
        ];
      }

      return [methodName, { accountId: String(args.accountId ?? "") }, callId];
    });

    return { methodResponses: responses, sessionState: "sess-1" };
  });

  return {
    jmapRequest,
    generateCallId: (prefix = "c") => `${prefix}${++callSeq}`,
    isErrorResponse: (r: unknown) => asArray(r)[0] === "error",
    findResponse: (methodResponses: unknown[], callId: string) =>
      asArray(methodResponses).find((r) => asArray(r)[2] === callId)?.[1]
  };
});

import { JmapCannotCalculateChangesError } from "./email";
import { createMailbox, deleteMailbox, getMailboxes, mailboxChanges, moveMailbox, renameMailbox } from "./mailbox";
import { clearAllStates, getServerState, isSelfEcho } from "./stateTracker";

beforeEach(async () => {
  nextError = null;
  callSeq = 0;
  clearAllStates();
  const { jmapRequest } = await import("./client");
  vi.mocked(jmapRequest).mockClear();
});

describe("mailbox delta and state", () => {
  test("getMailboxes returns the mailbox state and records it", async () => {
    const result = await getMailboxes({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "get-acc" });

    expect(result.mailboxes).toEqual([{ id: "inbox", name: "Inbox", role: "inbox" }]);
    expect(result.sessionState).toBe("sess-1");
    expect(result.state).toBe("mbx-get-1");
    expect(getServerState("/jmap", "get-acc", "Mailbox")).toBe("mbx-get-1");
  });

  test("getMailboxes reuses the cache until mailbox changes invalidate it", async () => {
    const { jmapRequest } = await import("./client");
    const params = { apiUrl: "/jmap", authHeader: "Basic abc", accountId: "cache-acc" };

    await getMailboxes(params);
    await getMailboxes(params);
    expect(vi.mocked(jmapRequest)).toHaveBeenCalledTimes(1);

    const changes = await mailboxChanges({ ...params, sinceState: "mbx-get-1" });
    expect(changes).toEqual({
      oldState: "mbx-get-1",
      newState: "mbx-change-2",
      hasMoreChanges: false,
      created: ["created-1"],
      updated: ["updated-1"],
      destroyed: ["gone-1"],
      updatedProperties: null,
      changedMailboxes: [
        { id: "created-1", name: "Created renamed" },
        { id: "updated-1", name: "Updated" }
      ]
    });
    expect(getServerState("/jmap", "cache-acc", "Mailbox")).toBe("mbx-change-2");

    const calls = vi.mocked(jmapRequest).mock.calls;
    const batch = asArray(calls[1]?.[3]);
    expect(asArray(batch[0])[0]).toBe("Mailbox/changes");
    expect(asArray(batch[0])[2]).toBe("c1");
    expect(asRecord(asArray(batch[1])[1])["#ids"]).toEqual({
      resultOf: "c1",
      name: "Mailbox/changes",
      path: "/created"
    });
    expect(asRecord(asArray(batch[2])[1])["#ids"]).toEqual({
      resultOf: "c1",
      name: "Mailbox/changes",
      path: "/updated"
    });

    await getMailboxes(params);
    expect(vi.mocked(jmapRequest)).toHaveBeenCalledTimes(3);
  });

  test("mailboxChanges throws JmapCannotCalculateChangesError and does not include the auth header", async () => {
    nextError = { type: "cannotCalculateChanges" };
    const pending = mailboxChanges({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "err-acc",
      sinceState: "old"
    });
    await expect(pending).rejects.toBeInstanceOf(JmapCannotCalculateChangesError);
    await expect(pending).rejects.toThrow(/^JMAP server cannot calculate changes$/);
  });

  test("createMailbox records the new mailbox state as a local mutation", async () => {
    const created = await createMailbox({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "create-acc",
      name: "Projects"
    });
    expect(created.mailboxId).toBe("created-box");
    expect(created.newState).toBe("mbx-set-1");
    expect(isSelfEcho("/jmap", "create-acc", "Mailbox", "mbx-set-1")).toBe(true);
  });

  test("renameMailbox records the new mailbox state as a local mutation", async () => {
    const renamed = await renameMailbox({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "rename-acc",
      mailboxId: "inbox",
      name: "Incoming"
    });
    expect(renamed.newState).toBe("mbx-set-1");
    expect(isSelfEcho("/jmap", "rename-acc", "Mailbox", "mbx-set-1")).toBe(true);
  });

  test("moveMailbox records the new mailbox state as a local mutation", async () => {
    const moved = await moveMailbox({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "move-acc",
      mailboxId: "inbox",
      parentId: "archive"
    });
    expect(moved.newState).toBe("mbx-set-1");
    expect(isSelfEcho("/jmap", "move-acc", "Mailbox", "mbx-set-1")).toBe(true);
  });

  test("deleteMailbox records the new mailbox state as a local mutation", async () => {
    const deleted = await deleteMailbox({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "delete-acc",
      mailboxId: "inbox"
    });
    expect(deleted.newState).toBe("mbx-set-1");
    expect(isSelfEcho("/jmap", "delete-acc", "Mailbox", "mbx-set-1")).toBe(true);
  });
});
