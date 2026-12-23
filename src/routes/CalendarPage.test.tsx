import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import adStyles from "../ads/adSlot.module.css";
import CalendarPage from "./CalendarPage";
import { ThemeProvider } from "../theme/ThemeContext";
import { LanguageProvider } from "../i18n/LanguageContext";
import { TimezoneProvider } from "../time/TimezoneContext";
import { STORAGE_EXTRA_TIMEZONES, STORAGE_TIMEZONE, browserTimeZone } from "../time/timezones";
import { STORAGE_WORKING_HOURS } from "../time/workingHours";

vi.mock("../auth/AuthContext", () => {
  const activeAuth = {
    authHeader: "Basic " + btoa("test@example.com:pw"),
    accountId: "acc1",
    session: {
      apiUrl: "/jmap",
      downloadUrl: "/jmap/download/{accountId}/{blobId}/{name}",
      uploadUrl: "/jmap/upload/{accountId}",
      accounts: { acc1: { name: "test@example.com", accountCapabilities: {} } },
      capabilities: {}
    }
  };
  const profile = { id: "personal", name: "Personal" };
  return {
    AuthProvider: ({ children }: { children: unknown }) => children,
    useAuth: () => ({
      profiles: [profile],
      activeProfileId: profile.id,
      activeProfile: profile,
      setActiveProfileId: vi.fn(),
      authByProfile: { [profile.id]: activeAuth },
      activeAuth,
      rehydrating: false,
      signIn: vi.fn(async () => {}),
      signOut: vi.fn()
    })
  };
});

function advertisementSlots() {
  return Array.from(document.querySelectorAll("aside")).filter(
    (el) => el.getAttribute("aria-label") === "Advertisement"
  );
}

function renderCalendarPage() {
  return render(
    <LanguageProvider>
      <ThemeProvider>
        <MailDuckThemeProvider mode="light">
          <TimezoneProvider>
            <MemoryRouter initialEntries={["/calendar"]}>
              <CalendarPage />
            </MemoryRouter>
          </TimezoneProvider>
        </MailDuckThemeProvider>
      </ThemeProvider>
    </LanguageProvider>
  );
}

describe("CalendarPage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    delete window.__DUCKWEBMAIL_ENV__;
    vi.useRealTimers();
  });

  test("shows the signed-in email in the header", async () => {
    const user = userEvent.setup();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });
    renderCalendarPage();
    const chip = screen.getByTestId("webmail-account-email");
    expect(chip.tagName).toBe("BUTTON");
    expect(chip).toHaveTextContent("test@example.com");
    await user.click(chip);
    expect(writeText).toHaveBeenCalledWith("test@example.com");
  });

  test("renders design-system calendar shell and supports create, inspect, edit, delete event and add calendar", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderCalendarPage();

    expect(screen.getByRole("button", { name: "Calendar" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(screen.getByLabelText("Search calendar")).toBeInTheDocument();

    // Switch across Week -> Month -> Day -> Agenda views
    await user.click(screen.getByRole("button", { name: "Month" }));
    expect(screen.getByRole("grid", { name: "Month view" })).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Week" }));

    // Create event
    await user.click(
      screen.getByRole("button", { name: /create event/i, hidden: true })
    );
    const createDialog = await screen.findByRole("dialog", { name: /create event/i });
    await user.type(within(createDialog).getByLabelText("Title"), "Architecture Review");
    await user.click(within(createDialog).getByRole("button", { name: "Save" }));

    const evBtn = await screen.findByRole("button", { name: /Architecture Review/ });
    await user.click(evBtn);

    // Event details modal
    const detailsDialog = await screen.findByRole("dialog", { name: /event details/i });
    expect(within(detailsDialog).getByRole("heading", { name: "Architecture Review" })).toBeInTheDocument();

    // Edit event
    await user.click(within(detailsDialog).getByRole("button", { name: "Edit" }));
    const editDialog = await screen.findByRole("dialog", { name: /edit event/i });
    const titleInput = within(editDialog).getByLabelText("Title");
    await user.clear(titleInput);
    await user.type(titleInput, "Architecture Review v2");
    await user.click(within(editDialog).getByRole("button", { name: "Save" }));

    const updatedBtn = await screen.findByRole("button", { name: /Architecture Review v2/ });
    await user.click(updatedBtn);

    const updatedDetails = await screen.findByRole("dialog", { name: /event details/i });
    await user.click(within(updatedDetails).getByRole("button", { name: "Delete" }));

    const confirmDialog = await screen.findByRole("alertdialog", { name: /delete event/i });
    await user.click(within(confirmDialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /Architecture Review v2/ })).not.toBeInTheDocument();
    });

    // Add calendar
    await user.click(
      screen.getByRole("button", { name: /add calendar/i, hidden: true })
    );
    const calDialog = await screen.findByRole("dialog", { name: /new calendar/i });
    await user.type(within(calDialog).getByLabelText(/calendar name/i), "Holidays Custom");
    await user.click(within(calDialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(screen.getByLabelText("Holidays Custom")).toBeInTheDocument();
    });
  });

  test("hides invitation buttons on a meeting the user organizes", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderCalendarPage();

    await user.click(screen.getByRole("button", { name: /create event/i, hidden: true }));
    const createDialog = await screen.findByRole("dialog", { name: /create event/i });
    await user.type(within(createDialog).getByLabelText("Title"), "Planning");
    await user.type(within(createDialog).getByLabelText("Add attendee"), "grace@example.com");
    await user.click(within(createDialog).getByRole("button", { name: "Add" }));
    await user.click(within(createDialog).getByRole("button", { name: "Save" }));

    await user.click(await screen.findByRole("button", { name: /Planning/ }));
    const details = await screen.findByRole("dialog", { name: /event details/i });
    expect(within(details).queryByRole("button", { name: "Accept" })).not.toBeInTheDocument();
    expect(within(details).queryByRole("button", { name: "Maybe" })).not.toBeInTheDocument();
    expect(within(details).queryByRole("button", { name: "Decline" })).not.toBeInTheDocument();
    expect(within(details).getByText("grace@example.com")).toBeInTheDocument();
  });

  test("renders the ad slot when the ad env is set", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_HREF: "https://example.com/offer",
      VITE_AD_TITLE: "More space",
      VITE_AD_BODY: "Upgrade your mailbox."
    };
    renderCalendarPage();

    const mobile = advertisementSlots().find((el) => el.classList.contains(adStyles.mobile));
    expect(mobile).toBeTruthy();
    expect(within(mobile as HTMLElement).getByRole("link", { name: /more space/i, hidden: true })).toHaveAttribute(
      "href",
      "https://example.com/offer"
    );
  });

  test("renders nothing when the ad env is blank", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_HREF: "",
      VITE_AD_TITLE: "",
      VITE_AD_BODY: ""
    };
    renderCalendarPage();

    expect(advertisementSlots()).toEqual([]);
  });

  test("paints the default calendar mark with the Pure Email accent", async () => {
    localStorage.setItem("duckwebmail:themeScheme", "pure-email");
    localStorage.setItem("duckwebmail:theme", "dark");
    renderCalendarPage();

    await waitFor(() => {
      const mark = document.querySelector("aside input[type='checkbox']");
      const accent = mark ? window.getComputedStyle(mark).accentColor : "";
      expect(accent === "#a9d690" || accent === "rgb(169, 214, 144)").toBe(true);
    });
  });

  test("renders extra time zone gutters in week and day views", async () => {
    localStorage.setItem(STORAGE_TIMEZONE, "UTC");
    localStorage.setItem(STORAGE_EXTRA_TIMEZONES, JSON.stringify(["Asia/Kolkata"]));
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderCalendarPage();

    await user.click(screen.getByRole("button", { name: /create event/i, hidden: true }));
    const createDialog = await screen.findByRole("dialog", { name: /create event/i });
    await user.type(within(createDialog).getByLabelText("Title"), "Standup");
    await user.click(within(createDialog).getByRole("button", { name: "Save" }));
    await screen.findByRole("button", { name: /Standup/ });

    expect(screen.getByTestId("tz-gutter-Asia/Kolkata")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Day" }));
    expect(screen.getByTestId("tz-gutter-Asia/Kolkata")).toBeInTheDocument();
  });

  test("passes working hours into the week grid", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderCalendarPage();

    await user.click(screen.getByRole("button", { name: /create event/i, hidden: true }));
    const createDialog = await screen.findByRole("dialog", { name: /create event/i });
    await user.type(within(createDialog).getByLabelText("Title"), "Focus block");
    await user.click(within(createDialog).getByRole("button", { name: "Save" }));
    await screen.findByRole("button", { name: /Focus block/ });

    expect(screen.getAllByTestId("non-working-hours").length).toBeGreaterThan(0);
  });

  test("defaults a new event to the selected time zone wall clock", async () => {
    const displayZone =
      browserTimeZone() === "America/New_York" ? "Asia/Tokyo" : "America/New_York";
    localStorage.setItem(STORAGE_TIMEZONE, displayZone);
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-15T15:30:00.000Z"));
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderCalendarPage();

    await user.click(screen.getByRole("button", { name: /create event/i, hidden: true }));
    const createDialog = await screen.findByRole("dialog", { name: /create event/i });
    const expectedStart =
      displayZone === "America/New_York" ? "2026-01-15T11:00" : "2026-01-16T10:00";
    expect(within(createDialog).getByLabelText("Starts")).toHaveValue(expectedStart);
  });

  test("shows and edits a foreign-zone event in the selected time zone", async () => {
    localStorage.setItem(STORAGE_TIMEZONE, "UTC");
    localStorage.setItem(
      "duckwebmail:calendar:acc1",
      JSON.stringify({
        calendars: [
          {
            id: "personal",
            name: "Main",
            color: "#e67e22",
            kind: "personal",
            hidden: false,
            writable: true
          }
        ],
        events: [
          {
            id: "ev-ny",
            calendarId: "personal",
            title: "New York standup",
            start: "2026-01-15T10:00:00",
            end: "2026-01-15T11:00:00",
            allDay: false,
            timeZone: "America/New_York"
          }
        ]
      })
    );
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-01-15T15:30:00.000Z"));
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderCalendarPage();

    await user.click(await screen.findByRole("button", { name: /New York standup/ }));
    const details = await screen.findByRole("dialog", { name: /event details/i });
    expect(within(details).getByText(/15:00/)).toBeInTheDocument();

    await user.click(within(details).getByRole("button", { name: "Edit" }));
    const editDialog = await screen.findByRole("dialog", { name: /edit event/i });
    expect(within(editDialog).getByLabelText("Starts")).toHaveValue("2026-01-15T15:00");
    expect(within(editDialog).getByLabelText("Ends")).toHaveValue("2026-01-15T16:00");

    await user.click(within(editDialog).getByRole("button", { name: "Save" }));
    await waitFor(() => {
      const cached = JSON.parse(localStorage.getItem("duckwebmail:calendar:acc1") ?? "{}") as {
        events?: Array<{ start?: string; end?: string; timeZone?: string }>;
      };
      expect(cached.events?.[0]).toMatchObject({
        start: "2026-01-15T15:00:00",
        end: "2026-01-15T16:00:00",
        timeZone: "UTC"
      });
    });
  });

  test("hides working hours shading when the setting is off", async () => {
    localStorage.setItem(
      STORAGE_WORKING_HOURS,
      JSON.stringify({ enabled: false, startHour: 9, endHour: 18, days: [1, 2, 3, 4, 5] })
    );
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderCalendarPage();

    await user.click(screen.getByRole("button", { name: /create event/i, hidden: true }));
    const createDialog = await screen.findByRole("dialog", { name: /create event/i });
    await user.type(within(createDialog).getByLabelText("Title"), "Late call");
    await user.click(within(createDialog).getByRole("button", { name: "Save" }));
    await screen.findByRole("button", { name: /Late call/ });

    expect(screen.queryByTestId("non-working-hours")).not.toBeInTheDocument();
  });
});
