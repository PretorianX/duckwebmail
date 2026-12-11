import { render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";
import { afterEach, describe, expect, test, vi } from "vitest";

import adStyles from "../ads/adSlot.module.css";
import FiltersPage, { buildFolderOptions } from "./FiltersPage";
import { ThemeProvider } from "../theme/ThemeContext";
import { LanguageProvider } from "../i18n/LanguageContext";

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

vi.mock("../jmap/mailbox", () => ({
  getMailboxes: vi.fn(async () => ({
    mailboxes: [
      { id: "inbox", name: "Inbox", role: "inbox" },
      { id: "billing", name: "Billing", role: null }
    ]
  }))
}));

function advertisementSlots() {
  return Array.from(document.querySelectorAll("aside")).filter(
    (el) => el.getAttribute("aria-label") === "Advertisement"
  );
}

function renderFiltersPage() {
  return render(
    <LanguageProvider>
      <ThemeProvider>
        <MailDuckThemeProvider mode="light">
          <MemoryRouter initialEntries={["/filters"]}>
            <FiltersPage />
          </MemoryRouter>
        </MailDuckThemeProvider>
      </ThemeProvider>
    </LanguageProvider>
  );
}

describe("FiltersPage", () => {
  afterEach(() => {
    delete window.__DUCKWEBMAIL_ENV__;
  });

  test("shows the signed-in email in the header", () => {
    render(
      <LanguageProvider>
        <ThemeProvider>
          <MailDuckThemeProvider mode="light">
            <MemoryRouter initialEntries={["/filters"]}>
              <FiltersPage />
            </MemoryRouter>
          </MailDuckThemeProvider>
        </ThemeProvider>
      </LanguageProvider>
    );

    expect(screen.getByTestId("webmail-account-email")).toHaveTextContent("test@example.com");
  });

  test("renders WebmailFilters inside ModuleShell with Filters active and loads JMAP folders", async () => {
    render(
      <LanguageProvider>
        <ThemeProvider>
          <MailDuckThemeProvider mode="light">
            <MemoryRouter initialEntries={["/filters"]}>
              <FiltersPage />
            </MemoryRouter>
          </MailDuckThemeProvider>
        </ThemeProvider>
      </LanguageProvider>
    );

    expect(screen.getByRole("button", { name: "Filters" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    await waitFor(() => {
      expect(
        screen.getByRole("heading", { name: /Incoming mail filters/i })
      ).toBeInTheDocument();
    });
  });

  test("opens pre-seeded Create filter modal when navigated from a message action", async () => {
    render(
      <LanguageProvider>
        <ThemeProvider>
          <MailDuckThemeProvider mode="light">
            <MemoryRouter
              initialEntries={[
                {
                  pathname: "/filters",
                  state: {
                    seedMessage: {
                      from: "Stripe <receipts@stripe.com>",
                      subject: "Invoice #99"
                    }
                  }
                }
              ]}
            >
              <FiltersPage />
            </MemoryRouter>
          </MailDuckThemeProvider>
        </ThemeProvider>
      </LanguageProvider>
    );

    await waitFor(() => {
      expect(
        screen.getByRole("dialog", { name: /Create filter/i })
      ).toBeInTheDocument();
    });
    expect(screen.getByDisplayValue("receipts@stripe.com")).toBeInTheDocument();
  });

  test("preserves full hierarchical mailbox paths for nested folders in Sieve fileinto options", () => {
    const options = buildFolderOptions([
      { id: "m-inbox", name: "Inbox", role: "inbox", parentId: null },
      { id: "m-support", name: "Support", role: null, parentId: null },
      { id: "m-tickets", name: "Tickets", role: null, parentId: "m-support" },
      { id: "m-subinbox", name: "Receipts", role: null, parentId: "m-inbox" }
    ]);

    expect(options).toEqual([
      { id: "INBOX", name: "Inbox", depth: 0 },
      { id: "Support", name: "Support", depth: 0 },
      { id: "Support/Tickets", name: "Tickets", depth: 1 },
      { id: "INBOX/Receipts", name: "Receipts", depth: 1 }
    ]);
  });

  test("renders the ad slot when the ad env is set", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_HREF: "https://example.com/offer",
      VITE_AD_TITLE: "More space",
      VITE_AD_BODY: "Upgrade your mailbox."
    };
    renderFiltersPage();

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
    renderFiltersPage();

    expect(advertisementSlots()).toEqual([]);
  });
});
