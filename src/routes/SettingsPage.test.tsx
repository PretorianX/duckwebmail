import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";
import { afterEach, vi } from "vitest";

import { STORAGE_ACTIVE_PROFILE, STORAGE_PROFILES } from "../shared/profileStorage";
import { SIGNATURE_STORAGE_KEY } from "../shared/signatures";
import SettingsPage from "./SettingsPage";
import { LanguageProvider } from "../i18n/LanguageContext";
import { STORAGE_LANG } from "../i18n/i18n";
import { STORAGE_TIMEZONE, TimezoneProvider } from "../time/TimezoneContext";
import { STORAGE_EXTRA_TIMEZONES } from "../time/timezones";
import { STORAGE_WORKING_HOURS } from "../time/workingHours";
import { browserTimeZone } from "../time/timezones";
import { ThemeProvider } from "../theme/ThemeContext";

vi.mock("../auth/AuthContext", () => {
  const activeAuth = {
    authHeader: "Basic " + btoa("test@example.com:pw"),
    accountId: "acc1",
    session: { apiUrl: "/jmap", accounts: {}, capabilities: {} }
  };
  return {
    useAuth: () => ({
      activeAuth,
      activeProfile: { id: "personal", name: "Personal" },
      profiles: [{ id: "personal", name: "Personal" }],
      activeProfileId: "personal",
      setActiveProfileId: vi.fn(),
      authByProfile: { personal: activeAuth },
      rehydrating: false,
      signIn: vi.fn(async () => {}),
      signOut: vi.fn()
    })
  };
});

vi.mock("../shared/ProfileMenu", () => ({
  default: () => null
}));

function renderSettings() {
  return render(
    <MemoryRouter initialEntries={["/settings"]}>
      <MailDuckThemeProvider mode="light">
        <ThemeProvider>
          <LanguageProvider>
            <TimezoneProvider>
              <SettingsPage />
            </TimezoneProvider>
          </LanguageProvider>
        </ThemeProvider>
      </MailDuckThemeProvider>
    </MemoryRouter>
  );
}

describe("SettingsPage", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test("shows the signed-in email in the header", () => {
    renderSettings();
    expect(screen.getByTestId("webmail-account-email")).toHaveTextContent("test@example.com");
  });

  test("persists theme, language, and timezone selections", async () => {
    localStorage.clear();
    localStorage.setItem(STORAGE_TIMEZONE, "UTC");
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    renderSettings();

    await user.selectOptions(screen.getByLabelText(/theme/i), "dark");
    await waitFor(() => expect(localStorage.getItem("duckwebmail:theme")).toBe("dark"));

    await user.selectOptions(screen.getByLabelText(/^time zone$/i), "Europe/London");
    await waitFor(() => expect(localStorage.getItem(STORAGE_TIMEZONE)).toBe("Europe/London"));

    // Change language last; it updates label text and could break subsequent queries.
    await user.selectOptions(screen.getByLabelText(/language/i), "es");
    await waitFor(() => expect(localStorage.getItem(STORAGE_LANG)).toBe("es"));
  });

  test("requests permission and stores the choice when the toggle is turned on", async () => {
    localStorage.clear();
    const requestPermission = vi.fn(async () => "granted" as NotificationPermission);
    function NotificationApi() {}
    NotificationApi.requestPermission = requestPermission;
    NotificationApi.permission = "default" as NotificationPermission;
    vi.stubGlobal("Notification", NotificationApi);
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    renderSettings();
    const toggle = screen.getByLabelText(/notify me about new mail/i);
    expect(toggle).not.toBeChecked();

    await user.click(toggle);

    expect(requestPermission).toHaveBeenCalledOnce();
    await waitFor(() => expect(localStorage.getItem("duckwebmail:notifications")).toBe("on"));
    expect(toggle).toBeChecked();
  });

  test("stays off when permission is denied", async () => {
    localStorage.clear();
    const requestPermission = vi.fn(async () => "denied" as NotificationPermission);
    vi.stubGlobal("Notification", { permission: "default", requestPermission });
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    renderSettings();
    const toggle = screen.getByLabelText(/notify me about new mail/i);
    await user.click(toggle);

    await waitFor(() => expect(localStorage.getItem("duckwebmail:notifications")).toBe("off"));
    expect(toggle).not.toBeChecked();
  });

  test("stays off and says notifications are unavailable when the API is missing", () => {
    localStorage.clear();
    localStorage.setItem("duckwebmail:notifications", "on");
    vi.stubGlobal("Notification", undefined);

    renderSettings();

    const toggle = screen.getByLabelText(/notify me about new mail/i);
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeDisabled();
    expect(screen.getByText(/notifications are unavailable/i)).toBeInTheDocument();
    expect(localStorage.getItem("duckwebmail:notifications")).toBe("on");
  });

  test("stores off when the toggle is turned off", async () => {
    localStorage.clear();
    localStorage.setItem("duckwebmail:notifications", "on");
    const requestPermission = vi.fn(async () => "granted" as NotificationPermission);
    vi.stubGlobal("Notification", { permission: "granted", requestPermission });
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    renderSettings();
    const toggle = screen.getByLabelText(/notify me about new mail/i);
    expect(toggle).toBeChecked();

    await user.click(toggle);

    expect(requestPermission).not.toHaveBeenCalled();
    expect(localStorage.getItem("duckwebmail:notifications")).toBe("off");
    expect(toggle).not.toBeChecked();
  });

  test("stores the given name and the family name on the active profile", async () => {
    localStorage.clear();
    localStorage.setItem(STORAGE_PROFILES, JSON.stringify([{ id: "personal", name: "Personal", givenName: "", familyName: "" }]));
    localStorage.setItem(STORAGE_ACTIVE_PROFILE, "personal");
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    renderSettings();
    await user.type(screen.getByLabelText(/^given name$/i), "Ada");
    await user.type(screen.getByLabelText(/^family name$/i), "Lovelace");

    const stored = JSON.parse(localStorage.getItem(STORAGE_PROFILES) ?? "[]") as Array<{
      name: string;
      givenName: string;
      familyName: string;
    }>;
    expect(stored[0]?.name).toBe("Personal");
    expect(stored[0]?.givenName).toBe("Ada");
    expect(stored[0]?.familyName).toBe("Lovelace");
  });

  test("allows an empty given name and an empty family name", async () => {
    localStorage.clear();
    localStorage.setItem(
      STORAGE_PROFILES,
      JSON.stringify([{ id: "personal", name: "Personal", givenName: "Ada", familyName: "Lovelace" }])
    );
    localStorage.setItem(STORAGE_ACTIVE_PROFILE, "personal");
    const user = userEvent.setup({ pointerEventsCheck: 0 });

    renderSettings();
    await user.clear(screen.getByLabelText(/^given name$/i));
    await user.clear(screen.getByLabelText(/^family name$/i));

    const stored = JSON.parse(localStorage.getItem(STORAGE_PROFILES) ?? "[]") as Array<{
      name: string;
      givenName: string;
      familyName: string;
    }>;
    expect(stored[0]?.name).toBe("Personal");
    expect(stored[0]?.givenName).toBe("");
    expect(stored[0]?.familyName).toBe("");
  });

  test("rejects a signature larger than 4096 UTF-8 bytes and does not truncate", async () => {
    localStorage.clear();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderSettings();

    fireEvent.change(screen.getByLabelText("Signature name"), { target: { value: "Short" } });
    fireEvent.change(screen.getByLabelText("Plain text"), { target: { value: "Ok" } });
    fireEvent.change(screen.getByLabelText("HTML"), { target: { value: "<p>Ok</p>" } });
    await user.click(screen.getByRole("button", { name: "Save signature" }));
    await waitFor(() => expect(screen.getByText("Short")).toBeInTheDocument());

    fireEvent.change(screen.getByLabelText("Signature name"), { target: { value: "Huge" } });
    fireEvent.change(screen.getByLabelText("Plain text"), { target: { value: "a".repeat(4097) } });
    fireEvent.change(screen.getByLabelText("HTML"), { target: { value: "<p>Ok</p>" } });
    await user.click(screen.getByRole("button", { name: "Save signature" }));

    expect(screen.getByRole("alert")).toHaveTextContent("4096");
    const stored = JSON.parse(localStorage.getItem(SIGNATURE_STORAGE_KEY) ?? "{}") as {
      items: Array<{ name: string; text: string; html: string }>;
    };
    expect(stored.items).toHaveLength(1);
    expect(stored.items[0]?.name).toBe("Short");
    expect(stored.items[0]?.text).toBe("Ok");
    expect(stored.items[0]?.text).not.toHaveLength(4096);
    expect(screen.queryByText("Huge")).not.toBeInTheDocument();
  });

  test("defaults the primary time zone to auto and can switch to an explicit zone", async () => {
    localStorage.clear();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderSettings();

    const select = screen.getByLabelText(/^time zone$/i);
    expect(select).toHaveValue("auto");
    expect(screen.getByRole("option", { name: `Auto (${browserTimeZone()})` })).toBeInTheDocument();

    await user.selectOptions(select, "Europe/London");
    await waitFor(() => expect(localStorage.getItem(STORAGE_TIMEZONE)).toBe("Europe/London"));
    expect(select).toHaveValue("Europe/London");

    await user.selectOptions(select, "auto");
    await waitFor(() => expect(localStorage.getItem(STORAGE_TIMEZONE)).toBe("auto"));
    expect(select).toHaveValue("auto");
  });

  test("adds and removes additional calendar time zones", async () => {
    localStorage.clear();
    localStorage.setItem(STORAGE_TIMEZONE, "UTC");
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderSettings();

    await user.selectOptions(screen.getByLabelText(/additional calendar time zones/i), "Asia/Kolkata");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(screen.getByRole("button", { name: "Remove Asia/Kolkata" })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(STORAGE_EXTRA_TIMEZONES) ?? "[]")).toEqual(["Asia/Kolkata"]);

    await user.selectOptions(screen.getByLabelText(/additional calendar time zones/i), "America/New_York");
    await user.click(screen.getByRole("button", { name: "Add" }));
    expect(JSON.parse(localStorage.getItem(STORAGE_EXTRA_TIMEZONES) ?? "[]")).toEqual([
      "Asia/Kolkata",
      "America/New_York"
    ]);

    await user.click(screen.getByRole("button", { name: "Remove Asia/Kolkata" }));
    expect(screen.queryByRole("button", { name: "Remove Asia/Kolkata" })).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Remove America/New_York" })).toBeInTheDocument();
    expect(JSON.parse(localStorage.getItem(STORAGE_EXTRA_TIMEZONES) ?? "[]")).toEqual(["America/New_York"]);
  });

  test("stores working hours changes", async () => {
    localStorage.clear();
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderSettings();

    const toggle = screen.getByLabelText(/show working hours/i);
    expect(toggle).toBeChecked();
    await user.click(toggle);
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(STORAGE_WORKING_HOURS) ?? "{}")).toMatchObject({
        enabled: false
      })
    );

    await user.selectOptions(screen.getByLabelText(/^start$/i), "8");
    await user.selectOptions(screen.getByLabelText(/^end$/i), "16");
    await user.click(screen.getByRole("button", { name: "Sat" }));
    await waitFor(() =>
      expect(JSON.parse(localStorage.getItem(STORAGE_WORKING_HOURS) ?? "{}")).toMatchObject({
        startHour: 8,
        endHour: 16,
        days: [1, 2, 3, 4, 5, 6]
      })
    );
  });
});


