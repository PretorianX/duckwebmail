import { afterEach, describe, expect, it, vi } from "vitest";
import type { AuthState } from "../auth/AuthContext";
import { sendCalendarMessages } from "./sendInvite";

function auth(): AuthState {
  return {
    authHeader: "Basic dGVzdDp0ZXN0",
    accountId: "acc1",
    session: {
      apiUrl: "/jmap",
      downloadUrl: "/jmap/download",
      uploadUrl: "/jmap/upload",
      accounts: { acc1: { name: "owner@shop.test", accountCapabilities: {} } },
      capabilities: {}
    }
  };
}

describe("sendCalendarMessages", () => {
  afterEach(() => {
    vi.restoreAllMocks();
    document.body.dataset.scheme = "";
  });

  it("sends the style layout and the calendar file, with no reply link", async () => {
    document.body.dataset.scheme = "pure-email";
    const emails: Array<Record<string, unknown>> = [];

    vi.spyOn(globalThis, "fetch").mockImplementation(async (_url, init) => {
      const body = JSON.parse(String(init?.body ?? "{}"));
      const calls = body.methodCalls as Array<[string, Record<string, unknown>, string]>;
      const responses = calls.map(([name, args, callId]) => {
        if (name === "Identity/get") {
          return [name, { accountId: "acc1", list: [{ id: "idn1", email: "owner@shop.test", name: "Pure Email" }] }, callId];
        }
        if (name === "Mailbox/get") {
          return [
            name,
            {
              accountId: "acc1",
              list: [
                { id: "drafts", name: "Drafts", role: "drafts" },
                { id: "sent", name: "Sent", role: "sent" }
              ]
            },
            callId
          ];
        }
        if (name === "Email/set") {
          const create = args.create as Record<string, Record<string, unknown>>;
          const key = Object.keys(create)[0];
          emails.push(create[key]);
          return [name, { accountId: "acc1", created: { [key]: { id: "mail-1" } } }, callId];
        }
        if (name === "EmailSubmission/set") {
          const create = args.create as Record<string, Record<string, unknown>>;
          const key = Object.keys(create)[0];
          return [name, { accountId: "acc1", created: { [key]: { id: "sub-1" } } }, callId];
        }
        return [name, { accountId: "acc1" }, callId];
      });
      return new Response(JSON.stringify({ methodResponses: responses }), { status: 200 });
    });

    await sendCalendarMessages(
      auth(),
      {
        uid: "meet-1@shop.test",
        title: "meeting about project future",
        start: "2026-12-03T17:00:00",
        end: "2026-12-03T18:00:00",
        allDay: false,
        organizerEmail: "owner@shop.test",
        guests: ["guest@example.com"],
        sequence: 0
      },
      "REQUEST"
    );

    const mail = emails[0];
    const values = mail?.bodyValues as Record<string, { value: string }>;
    expect(values["2"].value).toContain("Pure Email");
    expect(values["2"].value).not.toContain("/calendar/rsvp");
    expect(values["3"].value).toContain("METHOD:REQUEST");
    expect(values["3"].value).toContain("ATTENDEE;RSVP=TRUE:mailto:guest@example.com");
    expect(mail?.to).toEqual([{ email: "guest@example.com" }]);
  });
});
