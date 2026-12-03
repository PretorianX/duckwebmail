import { describe, expect, test, vi } from "vitest";

import { collectInboxNotices, mailNotificationContent } from "./mailNotice";

const hiddenGranted = {
  enabled: true,
  permission: "granted" as const,
  documentHidden: true,
  windowFocused: false
};

const message = {
  id: "m1",
  from: [{ name: "Ada Lovelace", email: "ada@example.com" }],
  subject: "Hello",
  preview: "secret preview",
  text: "secret text",
  html: "<p>secret html</p>"
};

describe("mail notification content", () => {
  test("uses the sender name and the subject only", () => {
    expect(mailNotificationContent(message)).toEqual({ title: "Ada Lovelace", body: "Hello" });
  });

  test("uses the address when the name is blank", () => {
    expect(
      mailNotificationContent({
        id: "m2",
        from: [{ name: "  ", email: "ada@example.com" }],
        subject: "Hello"
      })
    ).toEqual({ title: "ada@example.com", body: "Hello" });
  });

  test("does not put the message body in the notice", () => {
    const notice = mailNotificationContent(message);
    expect(notice.body).toBe("Hello");
    expect(JSON.stringify(notice)).not.toContain("secret");
  });
});

describe("collectInboxNotices", () => {
  test("shows one notice for a new inbox message when the tab is in the background", () => {
    const show = vi.fn();
    const notifiedIds = new Set<string>();

    collectInboxNotices({
      mailboxRole: "inbox",
      messages: [message],
      gate: hiddenGranted,
      notifiedIds,
      show
    });

    expect(show).toHaveBeenCalledOnce();
    expect(show).toHaveBeenCalledWith({ title: "Ada Lovelace", body: "Hello" });

    collectInboxNotices({
      mailboxRole: "inbox",
      messages: [message],
      gate: hiddenGranted,
      notifiedIds,
      show
    });
    expect(show).toHaveBeenCalledOnce();
  });

  test("does not show for another folder, a focused tab, or a denied permission", () => {
    const show = vi.fn();
    const notifiedIds = new Set<string>();

    collectInboxNotices({
      mailboxRole: "archive",
      messages: [message],
      gate: hiddenGranted,
      notifiedIds,
      show
    });
    collectInboxNotices({
      mailboxRole: "inbox",
      messages: [message],
      gate: { ...hiddenGranted, documentHidden: false, windowFocused: true },
      notifiedIds,
      show
    });
    collectInboxNotices({
      mailboxRole: "Inbox",
      messages: [message],
      gate: { ...hiddenGranted, permission: "denied" },
      notifiedIds,
      show
    });

    expect(show).not.toHaveBeenCalled();
    expect(notifiedIds.size).toBe(0);
  });

  test("can show later when a focused arrival is seen again in the background", () => {
    const show = vi.fn();
    const notifiedIds = new Set<string>();
    const focused = { ...hiddenGranted, documentHidden: false, windowFocused: true };

    collectInboxNotices({ mailboxRole: "inbox", messages: [message], gate: focused, notifiedIds, show });
    collectInboxNotices({ mailboxRole: "inbox", messages: [message], gate: hiddenGranted, notifiedIds, show });

    expect(show).toHaveBeenCalledOnce();
  });
});
