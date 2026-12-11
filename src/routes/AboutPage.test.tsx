import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";
import { vi } from "vitest";

import AboutPage from "./AboutPage";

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

describe("AboutPage", () => {
  test("renders about copy", () => {
    render(
      <MailDuckThemeProvider mode="light">
        <MemoryRouter initialEntries={["/about"]}>
          <AboutPage />
        </MemoryRouter>
      </MailDuckThemeProvider>
    );

    expect(screen.getByRole("heading", { name: /about duckwebmail/i })).toBeInTheDocument();
  });

  test("shows the signed-in email in the header", () => {
    render(
      <MailDuckThemeProvider mode="light">
        <MemoryRouter initialEntries={["/about"]}>
          <AboutPage />
        </MemoryRouter>
      </MailDuckThemeProvider>
    );

    expect(screen.getByTestId("webmail-account-email")).toHaveTextContent("test@example.com");
  });
});


