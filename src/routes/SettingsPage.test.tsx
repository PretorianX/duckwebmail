import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";
import { afterEach, vi } from "vitest";

import SettingsPage from "./SettingsPage";
import { LanguageProvider } from "../i18n/LanguageContext";
import { STORAGE_LANG } from "../i18n/i18n";
import { STORAGE_TIMEZONE, TimezoneProvider } from "../time/TimezoneContext";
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

    await user.selectOptions(screen.getByLabelText(/time zone/i), "Europe/London");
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
});


