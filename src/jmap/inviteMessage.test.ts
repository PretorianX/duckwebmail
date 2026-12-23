import { describe, expect, it } from "vitest";
import { INVITE_SCHEMES, buildInviteIcs, buildInviteHtml } from "./inviteMessage";

const event = {
  uid: "meet-1@shop.test",
  title: "meeting about project future",
  start: "2026-12-03T17:00:00",
  end: "2026-12-03T18:00:00",
  allDay: false,
  location: "https://meet.google.com/amd-cxrp-nxw",
  description: "Roadmap",
  organizerEmail: "owner@shop.test",
  guests: ["guest@example.com"],
  sequence: 0
};

describe("invite message", () => {
  it("builds one layout for every webmail style", () => {
    expect(INVITE_SCHEMES).toEqual(["duck", "duck2", "paper", "mono", "pure-email"]);
    const html = INVITE_SCHEMES.map((scheme) => buildInviteHtml(event, scheme, "REQUEST"));
    expect(new Set(html).size).toBe(INVITE_SCHEMES.length);
  });

  it("uses the style name as the brand and has no reply link", () => {
    const html = buildInviteHtml(event, "pure-email", "REQUEST");
    expect(html).toContain("Pure Email");
    expect(html).toContain("#145b47");
    expect(html).toContain("#fbfcf9");
    expect(html).toContain("#172e29");
    expect(html).toContain("meeting about project future");
    expect(html).toContain("owner@shop.test");
    expect(html).not.toContain("/calendar/rsvp");
    expect(html).not.toContain(">Yes<");
    expect(html).not.toContain(">No<");
    expect(html).not.toContain(">Maybe<");
  });

  it("puts the reply action in the calendar file", () => {
    const ics = buildInviteIcs(event, "REQUEST");
    expect(ics).toContain("METHOD:REQUEST");
    expect(ics).toContain("UID:meet-1@shop.test");
    expect(ics).toContain("ORGANIZER:mailto:owner@shop.test");
    expect(ics).toContain("ATTENDEE;RSVP=TRUE:mailto:guest@example.com");
    expect(ics).toContain("SUMMARY:meeting about project future");
  });

  it("marks a cancellation in the calendar file", () => {
    const ics = buildInviteIcs(event, "CANCEL");
    expect(ics).toContain("METHOD:CANCEL");
    expect(ics).toContain("STATUS:CANCELLED");
  });

  it("converts wall times using event.timeZone in DTSTART and DTEND", () => {
    const ics = buildInviteIcs({ ...event, timeZone: "America/New_York" }, "REQUEST");
    expect(ics).toContain("DTSTART:20261203T220000Z");
    expect(ics).toContain("DTEND:20261203T230000Z");
  });
});
