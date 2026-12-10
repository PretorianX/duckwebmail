import { describe, expect, test, vi, beforeEach } from "vitest";

function asArray(value: unknown): unknown[] {
  return Array.isArray(value) ? value : [];
}

function asRecord(value: unknown): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

let nextError: { type: string; description?: string } | null = null;
let nextNewState: string | undefined;
let responseOverride: ((methodCalls: unknown[]) => { methodResponses: unknown[][] }) | null = null;
let callSeq = 0;

vi.mock("./client", () => {
  const jmapRequest = vi.fn(async (_apiUrl: string, _authHeader: string, _caps: string[], methodCalls: unknown[]) => {
    if (responseOverride) {
      const build = responseOverride;
      responseOverride = null;
      return build(methodCalls);
    }

    const call = asArray(methodCalls)[0];
    const callArr = asArray(call);
    const methodName = typeof callArr[0] === "string" ? callArr[0] : "";
    const args = asRecord(callArr[1]);
    const callId = typeof callArr[2] === "string" ? callArr[2] : "c1";

    if (nextError) {
      const err = nextError;
      nextError = null;
      return { methodResponses: [["error", { type: err.type, description: err.description }, callId]] };
    }

    const payload: Record<string, unknown> = { accountId: String(args.accountId ?? "") };
    if (typeof nextNewState === "string") {
      payload.newState = nextNewState;
      nextNewState = undefined;
    }
    if (methodName === "Email/get") {
      payload.state = "email-get-state";
      payload.list = [{ id: "e1", subject: "Hello" }];
    }
    if (methodName === "Email/changes") {
      payload.oldState = String(args.sinceState ?? "");
      payload.newState = typeof payload.newState === "string" ? payload.newState : "email-changes-state";
      payload.hasMoreChanges = false;
      payload.created = ["created-1"];
      payload.updated = ["updated-1"];
      payload.destroyed = ["destroyed-1"];
    }

    return {
      methodResponses: [[methodName, payload, callId]]
    };
  });

  return {
    jmapRequest,
    generateCallId: (prefix = "c") => `${prefix}${++callSeq}`,
    isErrorResponse: (r: unknown) => asArray(r)[0] === "error",
    findResponse: (methodResponses: unknown[], callId: string) =>
      asArray(methodResponses).find((r) => asArray(r)[2] === callId)?.[1]
  };
});

import {
  destroyEmail,
  emailChanges,
  emailGetMutableProps,
  emailGetSummariesByIds,
  emailGetSummariesWithState,
  emailQueryChanges,
  emailSummaryListState,
  getEmailBody,
  JmapCannotCalculateChangesError,
  markEmailAsRead,
  markEmailAsUnread,
  moveEmailToMailbox,
  setEmailStarred
} from "./email";
import { clearAllStates, getServerState, isSelfEcho } from "./stateTracker";

beforeEach(() => {
  nextError = null;
  nextNewState = undefined;
  responseOverride = null;
  callSeq = 0;
  clearAllStates();
});

describe("email.ts JMAP operations", () => {
  test("markEmailAsRead sets keywords/$seen=true", async () => {
    const ok = await markEmailAsRead({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    expect(ok).toBe(true);

    const { jmapRequest } = await import("./client");
    const methodCalls = vi.mocked(jmapRequest).mock.calls.at(-1)?.[3];
    const args = asRecord(asArray(asArray(methodCalls)[0])[1]);
    const update = asRecord(asRecord(args.update)["e1"]);
    expect(update["keywords/$seen"]).toBe(true);
  });

  test("markEmailAsUnread removes keywords/$seen via null patch", async () => {
    const ok = await markEmailAsUnread({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    expect(ok).toBe(true);

    const { jmapRequest } = await import("./client");
    const methodCalls = vi.mocked(jmapRequest).mock.calls.at(-1)?.[3];
    const args = asRecord(asArray(asArray(methodCalls)[0])[1]);
    const update = asRecord(asRecord(args.update)["e1"]);
    expect(update["keywords/$seen"]).toBe(null);
  });

  test("setEmailStarred toggles keywords/$flagged", async () => {
    const ok1 = await setEmailStarred({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      emailId: "e1",
      starred: true
    });
    expect(ok1).toBe(true);

    const { jmapRequest } = await import("./client");
    let methodCalls = vi.mocked(jmapRequest).mock.calls.at(-1)?.[3];
    let args = asRecord(asArray(asArray(methodCalls)[0])[1]);
    let update = asRecord(asRecord(args.update)["e1"]);
    expect(update["keywords/$flagged"]).toBe(true);

    const ok2 = await setEmailStarred({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      emailId: "e1",
      starred: false
    });
    expect(ok2).toBe(true);

    methodCalls = vi.mocked(jmapRequest).mock.calls.at(-1)?.[3];
    args = asRecord(asArray(asArray(methodCalls)[0])[1]);
    update = asRecord(asRecord(args.update)["e1"]);
    expect(update["keywords/$flagged"]).toBe(null);
  });

  test("destroyEmail uses destroy: [emailId]", async () => {
    const ok = await destroyEmail({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    expect(ok).toBe(true);

    const { jmapRequest } = await import("./client");
    const methodCalls = vi.mocked(jmapRequest).mock.calls.at(-1)?.[3];
    const args = asRecord(asArray(asArray(methodCalls)[0])[1]);
    expect(args.destroy).toEqual(["e1"]);
  });

  test("moveEmailToMailbox patches mailboxIds/from=null and mailboxIds/to=true", async () => {
    await moveEmailToMailbox({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      emailId: "e1",
      fromMailboxId: "inbox",
      toMailboxId: "archive"
    });

    const { jmapRequest } = await import("./client");
    const methodCalls = vi.mocked(jmapRequest).mock.calls.at(-1)?.[3];
    const args = asRecord(asArray(asArray(methodCalls)[0])[1]);
    const update = asRecord(asRecord(args.update)["e1"]);
    expect(update["mailboxIds/inbox"]).toBe(null);
    expect(update["mailboxIds/archive"]).toBe(true);
  });

  test("returns false (not throw) when server returns an error response", async () => {
    nextError = { type: "serverFail", description: "nope" };
    const ok = await markEmailAsRead({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    expect(ok).toBe(false);
  });

  test("markEmailAsRead records Email newState as a local mutation", async () => {
    nextNewState = "set-read";
    const ok = await markEmailAsRead({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    expect(ok).toBe(true);
    expect(isSelfEcho("/jmap", "acc", "Email", "set-read")).toBe(true);
  });

  test("markEmailAsUnread records Email newState as a local mutation", async () => {
    nextNewState = "set-unread";
    const ok = await markEmailAsUnread({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    expect(ok).toBe(true);
    expect(isSelfEcho("/jmap", "acc", "Email", "set-unread")).toBe(true);
  });

  test("setEmailStarred records Email newState as a local mutation", async () => {
    nextNewState = "set-star";
    const ok = await setEmailStarred({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      emailId: "e1",
      starred: true
    });
    expect(ok).toBe(true);
    expect(isSelfEcho("/jmap", "acc", "Email", "set-star")).toBe(true);
  });

  test("destroyEmail records Email newState as a local mutation", async () => {
    nextNewState = "set-destroy";
    const ok = await destroyEmail({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    expect(ok).toBe(true);
    expect(isSelfEcho("/jmap", "acc", "Email", "set-destroy")).toBe(true);
  });

  test("moveEmailToMailbox records Email newState as a local mutation", async () => {
    nextNewState = "set-move";
    await moveEmailToMailbox({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      emailId: "e1",
      fromMailboxId: "inbox",
      toMailboxId: "archive"
    });
    expect(isSelfEcho("/jmap", "acc", "Email", "set-move")).toBe(true);
  });

  test("markEmailAsRead does not record a local mutation when the server returns an error", async () => {
    nextError = { type: "serverFail", description: "nope" };
    nextNewState = "set-ignored";
    const ok = await markEmailAsRead({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    expect(ok).toBe(false);
    expect(isSelfEcho("/jmap", "acc", "Email", "set-ignored")).toBe(false);
  });

  test("emailChanges calls Email/changes and records the new server state", async () => {
    const result = await emailChanges({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      sinceState: "old-email",
      maxChanges: 50
    });

    expect(result).toEqual({
      oldState: "old-email",
      newState: "email-changes-state",
      hasMoreChanges: false,
      created: ["created-1"],
      updated: ["updated-1"],
      destroyed: ["destroyed-1"]
    });
    expect(getServerState("/jmap", "acc", "Email")).toBe("email-changes-state");

    const { jmapRequest } = await import("./client");
    const call = asArray(vi.mocked(jmapRequest).mock.calls.at(-1)?.[3])[0];
    const args = asRecord(asArray(call)[1]);
    expect(asArray(call)[0]).toBe("Email/changes");
    expect(args.accountId).toBe("acc");
    expect(args.sinceState).toBe("old-email");
    expect(args.maxChanges).toBe(50);
  });

  test("emailChanges throws JmapCannotCalculateChangesError when the server cannot calculate changes", async () => {
    nextError = { type: "cannotCalculateChanges" };
    const pending = emailChanges({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      sinceState: "old-email"
    });
    await expect(pending).rejects.toBeInstanceOf(JmapCannotCalculateChangesError);
    await expect(pending).rejects.toThrow(/^JMAP server cannot calculate changes$/);
  });

  test("emailChanges throws a normal Error for other JMAP failures", async () => {
    nextError = { type: "serverFail", description: "nope" };
    await expect(
      emailChanges({
        apiUrl: "/jmap",
        authHeader: "Basic abc",
        accountId: "acc",
        sinceState: "old-email"
      })
    ).rejects.toThrow(/serverFail/);
  });

  test("emailQueryChanges throws JmapCannotCalculateChangesError when the server cannot calculate changes", async () => {
    nextError = { type: "cannotCalculateChanges" };
    await expect(
      emailQueryChanges({
        apiUrl: "/jmap",
        authHeader: "Basic abc",
        accountId: "acc",
        mailboxId: "inbox",
        queryState: "qs1"
      })
    ).rejects.toBeInstanceOf(JmapCannotCalculateChangesError);
  });

  test("emailGetMutableProps requests id, keywords, and mailboxIds and records state", async () => {
    responseOverride = (methodCalls) => {
      const callId = asArray(asArray(methodCalls)[0])[2];
      return {
        methodResponses: [
          [
            "Email/get",
            {
              accountId: "acc",
              state: "mut-1",
              list: [{ id: "e1", keywords: { $seen: true }, mailboxIds: { inbox: true } }]
            },
            callId
          ]
        ]
      };
    };

    const result = await emailGetMutableProps({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      ids: ["e1"]
    });

    expect(result).toEqual({
      state: "mut-1",
      list: [{ id: "e1", keywords: { $seen: true }, mailboxIds: { inbox: true } }]
    });
    expect(getServerState("/jmap", "acc", "Email")).toBe("mut-1");

    const { jmapRequest } = await import("./client");
    const call = asArray(vi.mocked(jmapRequest).mock.calls.at(-1)?.[3])[0];
    const args = asRecord(asArray(call)[1]);
    expect(asArray(call)[0]).toBe("Email/get");
    expect(args.properties).toEqual(["id", "keywords", "mailboxIds"]);
    expect(args.ids).toEqual(["e1"]);
  });

  test("emailGetMutableProps returns an empty list without a request when ids are empty", async () => {
    const { jmapRequest } = await import("./client");
    vi.mocked(jmapRequest).mockClear();
    const result = await emailGetMutableProps({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      ids: []
    });
    expect(result).toEqual({ list: [] });
    expect(jmapRequest).not.toHaveBeenCalled();
  });

  test("emailGetSummariesWithState returns state and list and records both", async () => {
    responseOverride = (methodCalls) => {
      const callId = asArray(asArray(methodCalls)[0])[2];
      return {
        methodResponses: [
          [
            "Email/get",
            {
              accountId: "acc",
              state: "sum-1",
              list: [{ id: "e1", subject: "Hello" }]
            },
            callId
          ]
        ]
      };
    };

    const result = await emailGetSummariesWithState({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      ids: ["e1"]
    });

    expect(result).toEqual({ state: "sum-1", list: [{ id: "e1", subject: "Hello" }] });
    expect(getServerState("/jmap", "acc", "Email")).toBe("sum-1");
    expect(emailSummaryListState(result.list)).toBe("sum-1");
  });

  test("emailGetSummariesByIds still returns the summary array and keeps the list state", async () => {
    responseOverride = (methodCalls) => {
      const callId = asArray(asArray(methodCalls)[0])[2];
      return {
        methodResponses: [
          [
            "Email/get",
            {
              accountId: "acc",
              state: "sum-2",
              list: [{ id: "e1", subject: "Hello" }]
            },
            callId
          ]
        ]
      };
    };

    const list = await emailGetSummariesByIds({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      ids: ["e1"]
    });

    expect(Array.isArray(list)).toBe(true);
    expect(list).toEqual([{ id: "e1", subject: "Hello" }]);
    expect(emailSummaryListState(list)).toBe("sum-2");
    expect(getServerState("/jmap", "acc", "Email")).toBe("sum-2");
  });

  test("clearEmailBodyCacheForAccount drops cached bodies for that account only", async () => {
    await getEmailBody({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    await getEmailBody({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc-2", emailId: "e1" });
    await getEmailBody({ apiUrl: "/other", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });

    const email = await import("./email");
    const clear = (email as { clearEmailBodyCacheForAccount?: (params: { apiUrl: string; accountId: string }) => void })
      .clearEmailBodyCacheForAccount;
    expect(typeof clear).toBe("function");
    clear?.({ apiUrl: "/jmap", accountId: "acc" });

    const { jmapRequest } = await import("./client");
    vi.mocked(jmapRequest).mockClear();
    await getEmailBody({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    expect(jmapRequest).toHaveBeenCalledTimes(1);

    vi.mocked(jmapRequest).mockClear();
    await getEmailBody({ apiUrl: "/jmap", authHeader: "Basic abc", accountId: "acc-2", emailId: "e1" });
    await getEmailBody({ apiUrl: "/other", authHeader: "Basic abc", accountId: "acc", emailId: "e1" });
    expect(jmapRequest).not.toHaveBeenCalled();
  });

  test("emailQueryChanges normalizes RFC 8620 added.index into position", async () => {
    responseOverride = (methodCalls) => {
      const callId = asArray(asArray(methodCalls)[0])[2];
      return {
        methodResponses: [
          [
            "Email/queryChanges",
            {
              accountId: "acc",
              oldQueryState: "q1",
              newQueryState: "q2",
              added: [{ id: "e-new", index: 0 }],
              removed: []
            },
            callId
          ]
        ]
      };
    };

    const { emailQueryChanges } = await import("./email");
    const res = await emailQueryChanges({
      apiUrl: "/jmap",
      authHeader: "Basic abc",
      accountId: "acc",
      mailboxId: "inbox",
      queryState: "q1"
    });

    expect(res.added).toEqual([{ id: "e-new", index: 0, position: 0 }]);
  });
});


