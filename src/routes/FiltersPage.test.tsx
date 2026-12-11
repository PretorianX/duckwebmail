import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";
import { describe, expect, test, vi } from "vitest";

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

describe("FiltersPage", () => {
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

    // The desktop header is display:none until a min-width query. jsdom does not apply it.
    expect(
      screen.getByRole("button", { name: "test@example.com", hidden: true })
    ).toBeInTheDocument();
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
});
