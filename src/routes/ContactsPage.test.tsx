import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

import adStyles from "../ads/adSlot.module.css";
import ContactsPage from "./ContactsPage";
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

function MailRouteSpy() {
  const loc = useLocation();
  const state = loc.state as { composeDraft?: { to?: string } } | null;
  return <div>mail-compose-to:{state?.composeDraft?.to ?? "none"}</div>;
}

function advertisementSlots() {
  return Array.from(document.querySelectorAll("aside")).filter(
    (el) => el.getAttribute("aria-label") === "Advertisement"
  );
}

function renderContactsPage() {
  return render(
    <LanguageProvider>
      <ThemeProvider>
        <MailDuckThemeProvider mode="light">
          <MemoryRouter initialEntries={["/contacts"]}>
            <Routes>
              <Route path="/contacts" element={<ContactsPage />} />
              <Route path="/mail" element={<MailRouteSpy />} />
            </Routes>
          </MemoryRouter>
        </MailDuckThemeProvider>
      </ThemeProvider>
    </LanguageProvider>
  );
}

describe("ContactsPage", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  afterEach(() => {
    delete window.__DUCKWEBMAIL_ENV__;
  });

  test("shows the signed-in email in the header", () => {
    renderContactsPage();
    expect(screen.getByTestId("webmail-account-email")).toHaveTextContent("test@example.com");
  });

  test("renders design-system address book shell and supports create, edit, compose, delete, and add book", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderContactsPage();

    expect(screen.getByRole("button", { name: "Contacts" })).toHaveAttribute(
      "aria-current",
      "page"
    );
    expect(screen.getByLabelText("Search contacts")).toBeInTheDocument();

    // Create contact
    await user.click(
      screen.getByRole("button", { name: /create contact/i, hidden: true })
    );
    const createDialog = await screen.findByRole("dialog", { name: /create contact/i });
    await user.type(within(createDialog).getByLabelText("Display name"), "Alex Rivera");
    await user.type(within(createDialog).getByLabelText("Email"), "alex@acme.io");
    await user.click(within(createDialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(screen.getByRole("option", { name: /Alex Rivera/ })).toBeInTheDocument();
    });

    // Details should show created contact & Edit
    const details = screen.getByRole("region", { name: "Contact details" });
    expect(within(details).getByRole("heading", { name: "Alex Rivera" })).toBeInTheDocument();

    await user.click(within(details).getByRole("button", { name: "Edit" }));
    const editDialog = await screen.findByRole("dialog", { name: /edit contact/i });
    const orgInput = within(editDialog).getByLabelText("Organization");
    await user.type(orgInput, "Acme Corp");
    await user.click(within(editDialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(within(details).getByText("Acme Corp")).toBeInTheDocument();
    });

    // Delete contact
    await user.click(within(details).getByRole("button", { name: "Delete" }));
    const confirmDialog = await screen.findByRole("alertdialog", { name: /delete contact/i });
    await user.click(within(confirmDialog).getByRole("button", { name: "Delete" }));

    await waitFor(() => {
      expect(screen.queryByRole("option", { name: /Alex Rivera/ })).not.toBeInTheDocument();
    });

    // Add address book
    await user.click(
      screen.getByRole("button", { name: /add address book/i, hidden: true })
    );
    const bookDialog = await screen.findByRole("dialog", { name: /new address book/i });
    await user.type(within(bookDialog).getByLabelText(/book name/i), "Vendors");
    await user.click(within(bookDialog).getByRole("button", { name: "Save" }));

    await waitFor(() => {
      expect(screen.getByRole("button", { name: "Vendors", hidden: true })).toBeInTheDocument();
    });
  });

  test("Write message navigates to /mail with composeDraft state", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderContactsPage();

    await user.click(
      screen.getByRole("button", { name: /create contact/i, hidden: true })
    );
    const dialog = await screen.findByRole("dialog", { name: /create contact/i });
    await user.type(within(dialog).getByLabelText("Display name"), "Maya Chen");
    await user.type(within(dialog).getByLabelText("Email"), "maya@atelier.studio");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    const details = await screen.findByRole("region", { name: "Contact details" });
    await user.click(within(details).getByRole("button", { name: "Write message" }));

    expect(
      await screen.findByText("mail-compose-to:maya@atelier.studio")
    ).toBeInTheDocument();
  });

  test("renders the ad slot when the ad env is set", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_HREF: "https://example.com/offer",
      VITE_AD_TITLE: "More space",
      VITE_AD_BODY: "Upgrade your mailbox."
    };
    renderContactsPage();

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
    renderContactsPage();

    expect(advertisementSlots()).toEqual([]);
  });
});
