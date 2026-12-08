import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";
import { vi } from "vitest";

import App from "./App";
import { ThemeProvider } from "./theme/ThemeContext";

const authState = vi.hoisted(() => ({ activeAuth: null as object | null }));

vi.mock("./auth/AuthContext", async () => {
  const { Navigate, useLocation } = await import("react-router-dom");
  return {
    AuthProvider: ({ children }: { children: ReactNode }) => children,
    useAuth: () => ({ activeAuth: authState.activeAuth, rehydrating: false }),
    RequireAuth: ({ children }: { children: ReactNode }) => {
      const location = useLocation();
      return authState.activeAuth ? children : <Navigate to="/login" state={{ from: location }} replace />;
    }
  };
});

vi.mock("./routes/LoginPage", () => ({ default: () => <div>login page</div> }));
vi.mock("./routes/SignupPage", () => ({ default: () => <div>signup page</div> }));
vi.mock("./routes/MailPage", () => ({ default: () => <div>mail page</div> }));
vi.mock("./routes/SettingsPage", () => ({ default: () => <div>settings page</div> }));
vi.mock("./routes/AboutPage", () => ({ default: () => <div>about page</div> }));

function renderApp(path: string) {
  return render(
    <ThemeProvider>
      <MailDuckThemeProvider mode="light">
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>
      </MailDuckThemeProvider>
    </ThemeProvider>
  );
}

describe("App module routes", () => {
  afterEach(() => {
    authState.activeAuth = null;
  });

  test("signup route shows the mailbox form", () => {
    renderApp("/signup?handle=alex&domain=aelo.email");
    expect(screen.getByText("signup page")).toBeInTheDocument();
  });

  test.each(["/calendar", "/contacts", "/filters"])("unauthenticated %s redirects to login", (path) => {
    renderApp(path);
    expect(screen.getByText("login page")).toBeInTheDocument();
  });

  test("authenticated /filters renders the filters module", async () => {
    authState.activeAuth = {
      authHeader: "Basic dGVzdDp0ZXN0",
      accountId: "acc1",
      session: {
        apiUrl: "/jmap",
        downloadUrl: "/jmap/download/{accountId}/{blobId}/{name}",
        uploadUrl: "/jmap/upload/{accountId}",
        accounts: { acc1: { name: "acc1", accountCapabilities: {} } },
        capabilities: {}
      }
    };
    renderApp("/filters");
    expect(screen.getByRole("button", { name: "Filters" })).toHaveAttribute("aria-current", "page");
    expect(await screen.findByRole("heading", { name: /Incoming mail filters/i })).toBeInTheDocument();
  });

  test("authenticated /calendar renders the calendar module", () => {
    authState.activeAuth = {};
    renderApp("/calendar");
    expect(screen.getByRole("button", { name: "Calendar" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("toolbar", { name: "Calendar controls" })).toBeInTheDocument();
  });

  test("authenticated /contacts renders the contacts module", () => {
    authState.activeAuth = {};
    renderApp("/contacts");
    expect(screen.getByRole("button", { name: "Contacts" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByLabelText("Search contacts")).toBeInTheDocument();
  });

  test("rail navigates between calendar and contacts", async () => {
    authState.activeAuth = {};
    const user = userEvent.setup();
    renderApp("/calendar");

    await user.click(screen.getByRole("button", { name: "Contacts" }));

    expect(screen.getByLabelText("Search contacts")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Contacts" })).toHaveAttribute("aria-current", "page");
  });
});
