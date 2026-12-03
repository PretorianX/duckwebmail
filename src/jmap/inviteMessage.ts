export const INVITE_SCHEMES = ["duck", "duck2", "paper", "mono", "pure-email"] as const;

export type InviteScheme = (typeof INVITE_SCHEMES)[number];
export type InviteMethod = "REQUEST" | "CANCEL";

export type InviteEvent = {
  uid: string;
  title: string;
  start: string;
  end: string;
  allDay: boolean;
  location?: string;
  description?: string;
  organizerEmail: string;
  guests: string[];
  sequence: number;
  recurrence?: "daily" | "weekly" | "monthly";
};

type SchemeStyle = {
  name: string;
  accent: string;
  background: string;
  text: string;
  muted: string;
  font: string;
};

const STYLES: Record<InviteScheme, SchemeStyle> = {
  duck: {
    name: "Duck",
    accent: "#ffcc00",
    background: "#ffffff",
    text: "#1c1917",
    muted: "#57534e",
    font: "system-ui, sans-serif"
  },
  duck2: {
    name: "Duck 2.0",
    accent: "#f4a261",
    background: "#0d1b2a",
    text: "#ccd6e0",
    muted: "#7a8ca7",
    font: "system-ui, sans-serif"
  },
  paper: {
    name: "Paper",
    accent: "#0f766e",
    background: "#f6f1e7",
    text: "#1f2937",
    muted: "#4b5563",
    font: "Georgia, serif"
  },
  mono: {
    name: "Mono",
    accent: "#2563eb",
    background: "#ffffff",
    text: "#222222",
    muted: "#555555",
    font: "ui-monospace, monospace"
  },
  "pure-email": {
    name: "Pure Email",
    accent: "#0d9488",
    background: "#ffffff",
    text: "#111827",
    muted: "#6b7280",
    font: "system-ui, sans-serif"
  }
};

export function inviteBrandName(scheme: InviteScheme): string {
  return STYLES[scheme].name;
}

export function isInviteScheme(value: string | undefined): value is InviteScheme {
  return INVITE_SCHEMES.includes(value as InviteScheme);
}

function escapeHtml(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

function escapeIcs(value: string): string {
  return value.replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll(",", "\\,").replaceAll(";", "\\;");
}

function formatWhen(event: InviteEvent): string {
  if (event.allDay) return event.start.slice(0, 10);
  const start = event.start.replace("T", " ").slice(0, 16);
  const end = event.end.replace("T", " ").slice(0, 16);
  return `${start} – ${end}`;
}

function utcStamp(local: string): string {
  const date = new Date(local);
  return date.toISOString().replace(/[-:]/g, "").replace(/\.\d{3}Z$/, "Z");
}

function dateStamp(local: string): string {
  return local.slice(0, 10).replaceAll("-", "");
}

export function buildInviteHtml(event: InviteEvent, scheme: InviteScheme, method: InviteMethod): string {
  const style = STYLES[scheme];
  const heading = method === "CANCEL" ? "This meeting is cancelled" : event.title.trim();
  const rows = [
    ["When", formatWhen(event)],
    ["Where", event.location?.trim() ?? ""],
    ["Organizer", event.organizerEmail],
    ["Details", event.description?.trim() ?? ""]
  ].filter(([, value]) => value !== "");

  const facts = rows
    .map(
      ([label, value]) =>
        `<tr><td style="padding:8px 0;color:${style.muted};font-size:13px;">${escapeHtml(label)}</td></tr>` +
        `<tr><td style="padding:0 0 12px;color:${style.text};font-size:16px;">${escapeHtml(value)}</td></tr>`
    )
    .join("");

  return (
    `<div style="background:${style.background};color:${style.text};font-family:${style.font};padding:24px;">` +
    `<p style="margin:0 0 16px;color:${style.accent};font-size:14px;font-weight:700;">${escapeHtml(style.name)}</p>` +
    `<h1 style="margin:0 0 16px;font-size:22px;">${escapeHtml(heading)}</h1>` +
    `<table role="presentation" style="border-collapse:collapse;">${facts}</table>` +
    `</div>`
  );
}

export function buildInviteIcs(event: InviteEvent, method: InviteMethod): string {
  const stamp = utcStamp(new Date().toISOString());
  const timeLines = event.allDay
    ? [
        `DTSTART;VALUE=DATE:${dateStamp(event.start)}`,
        `DTEND;VALUE=DATE:${(() => {
          const endDate = new Date(event.end);
          endDate.setDate(endDate.getDate() + 1);
          return dateStamp(endDate.toISOString());
        })()}`
      ]
    : [`DTSTART:${utcStamp(event.start)}`, `DTEND:${utcStamp(event.end)}`];
  const attendees = event.guests.map((guest) => `ATTENDEE;RSVP=TRUE:mailto:${guest.trim()}`);
  const rrule = event.recurrence ? [`RRULE:FREQ=${event.recurrence.toUpperCase()}`] : [];
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//DuckWebmail//Calendar//EN",
    "CALSCALE:GREGORIAN",
    `METHOD:${method}`,
    "BEGIN:VEVENT",
    `UID:${event.uid}`,
    `DTSTAMP:${stamp}`,
    `SEQUENCE:${event.sequence}`,
    ...timeLines,
    `SUMMARY:${escapeIcs(event.title.trim())}`,
    `ORGANIZER:mailto:${event.organizerEmail}`,
    ...attendees,
    ...rrule,
    ...(event.location?.trim() ? [`LOCATION:${escapeIcs(event.location.trim())}`] : []),
    ...(event.description?.trim() ? [`DESCRIPTION:${escapeIcs(event.description.trim())}`] : []),
    ...(method === "CANCEL" ? ["STATUS:CANCELLED"] : []),
    "END:VEVENT",
    "END:VCALENDAR"
  ];
  return lines.join("\r\n");
}

export function invitePlainText(event: InviteEvent, scheme: InviteScheme, method: InviteMethod): string {
  const style = STYLES[scheme];
  const heading = method === "CANCEL" ? "This meeting is cancelled" : event.title.trim();
  return [style.name, heading, formatWhen(event), event.location?.trim() ?? "", event.organizerEmail, event.description?.trim() ?? ""]
    .filter(Boolean)
    .join("\n");
}
