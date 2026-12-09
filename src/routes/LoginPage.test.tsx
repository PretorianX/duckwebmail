import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, beforeEach, vi } from "vitest";

import LoginPage from "./LoginPage";
import { ThemeProvider } from "../theme/ThemeContext";
import { AuthError, type AuthErrorKind, type AuthState } from "../auth/AuthContext";

vi.mock("../shared/useMediaQuery", () => ({
  useMediaQuery: () => false
}));

vi.mock("../theme/ThemeToggle", () => ({
  default: () => null
}));

vi.mock("../shared/ProfileMenu", () => ({
  default: () => null
}));

const profile = { id: "personal", name: "Personal" };

let signInMock: (email: string, password: string) => Promise<void>;
let mockActiveAuth: AuthState | null = null;
let mockRehydrating = false;
let mockAuthByProfile: Record<string, AuthState | undefined> = {};

vi.mock("../auth/AuthContext", async () => {
  const actual = await vi.importActual<typeof import("../auth/AuthContext")>("../auth/AuthContext");
  return {
    ...actual,
    useAuth: () => ({
      profiles: [profile],
      activeProfileId: profile.id,
      activeProfile: profile,
      setActiveProfileId: vi.fn(),
      authByProfile: mockAuthByProfile,
      activeAuth: mockActiveAuth,
      rehydrating: mockRehydrating,
      signIn: signInMock,
      signOut: vi.fn()
    })
  };
});

function renderLogin(initialPath = "/login") {
  return render(
    <MemoryRouter initialEntries={[initialPath]}>
      <ThemeProvider>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/mail" element={<div>Mail inbox</div>} />
        </Routes>
      </ThemeProvider>
    </MemoryRouter>
  );
}

function expectNoForbiddenCopy(text: string) {
  expect(text).not.toMatch(/domain\.ote/i);
  expect(text).not.toMatch(/\bdev\b/i);
  expect(text).not.toMatch(/docker-compose/i);
  expect(text).not.toMatch(/config\.toml/i);
}

async function submitForm(user: ReturnType<typeof userEvent.setup>) {
  await user.type(screen.getByLabelText(/email/i), "duck@mail-duck.com");
  await user.type(screen.getByLabelText(/^password$/i), "pw");
  await user.click(screen.getByRole("button", { name: /continue/i }));
}

describe("LoginPage", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    mockActiveAuth = null;
    mockRehydrating = false;
    mockAuthByProfile = {};
    signInMock = vi.fn(async () => {});
    delete window.__DUCKWEBMAIL_ENV__;
    window.history.replaceState(null, "", "/login");
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    window.history.replaceState(null, "", "/login");
    delete window.__DUCKWEBMAIL_ENV__;
  });

  test("redirects authenticated users from /login to /mail", async () => {
    mockActiveAuth = {
      authHeader: "Basic abc",
      session: { apiUrl: "/jmap" } as AuthState["session"],
      accountId: "acc1"
    };
    mockAuthByProfile = { personal: mockActiveAuth };

    renderLogin();

    await waitFor(() => {
      expect(screen.getByText("Mail inbox")).toBeInTheDocument();
    });
    expect(screen.queryByRole("heading", { name: /sign in/i })).not.toBeInTheDocument();
  });

  test("waits for rehydration before redirecting", () => {
    mockRehydrating = true;
    mockActiveAuth = {
      authHeader: "Basic abc",
      session: { apiUrl: "/jmap" } as AuthState["session"],
      accountId: "acc1"
    };

    renderLogin();

    expect(screen.getByText(/restoring session/i)).toBeInTheDocument();
    expect(screen.queryByText("Mail inbox")).not.toBeInTheDocument();
  });

  test("uses neutral placeholder copy (no test/domain hints)", () => {
    renderLogin();
    expect(screen.getByPlaceholderText(/duck@mail-duck\.com/i)).toBeInTheDocument();
  });

  test("uses the deploy email placeholder when it is set", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_LOGIN_EMAIL_PLACEHOLDER: "e.g. yourmail@pure-email.com"
    };

    renderLogin();

    expect(screen.getByPlaceholderText("e.g. yourmail@pure-email.com")).toBeInTheDocument();
  });

  test("keeps the default email placeholder when the deploy value is blank", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_LOGIN_EMAIL_PLACEHOLDER: "   "
    };

    renderLogin();

    expect(screen.getByPlaceholderText("e.g. duck@mail-duck.com")).toBeInTheDocument();
  });

  test.each([
    ["invalid_credentials", /email\/username and password/i],
    ["network", /couldn’t reach the server/i],
    ["server", /server returned an error/i],
    ["unexpected", /please try again/i]
  ] as Array<[AuthErrorKind, RegExp]>)("shows safe, actionable error message: %s", async (kind, expected) => {
    signInMock = vi.fn(async () => {
      throw new AuthError("internal", { kind });
    });
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderLogin();

    await submitForm(user);

    const alert = await screen.findByRole("alert");
    expect(alert).toBeVisible();
    expect(alert).toHaveTextContent(expected);
    expectNoForbiddenCopy(alert.textContent ?? "");
  });

  test("shows a signing-in splash while a handoff token is exchanged", async () => {
    window.__DUCKWEBMAIL_ENV__ = { VITE_AUTH_HANDOFF_URL: "/api/auth/handoff" };
    window.history.replaceState(null, "", "/login#handoff=tok_123");
    globalThis.fetch = vi.fn(() => new Promise(() => undefined)) as unknown as typeof fetch;

    renderLogin();

    const status = screen.getByText(/signing in/i);
    expect(status).toBeInTheDocument();
    expect(status.closest("[aria-live='polite']") ?? status).toHaveAttribute("aria-live", "polite");
    expect(screen.getByText("DuckWebmail")).toBeInTheDocument();
    expect(screen.getByText("🦆")).toBeInTheDocument();
    expect(screen.queryByLabelText(/email/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/^password$/i)).not.toBeInTheDocument();
  });

  test("shows the login form with an error when handoff exchange fails", async () => {
    window.__DUCKWEBMAIL_ENV__ = { VITE_AUTH_HANDOFF_URL: "/api/auth/handoff" };
    window.history.replaceState(null, "", "/login#handoff=bad_tok");
    globalThis.fetch = vi.fn().mockResolvedValue({ ok: false, status: 404 }) as unknown as typeof fetch;

    renderLogin();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/please try again/i);
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /continue/i })).toBeInTheDocument();
    expect(signInMock).not.toHaveBeenCalled();
  });

  test("shows the login form with an error when handoff credentials are missing", async () => {
    window.__DUCKWEBMAIL_ENV__ = { VITE_AUTH_HANDOFF_URL: "/api/auth/handoff" };
    window.history.replaceState(null, "", "/login#handoff=tok_empty");
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ email: "  " })
    }) as unknown as typeof fetch;

    renderLogin();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/please try again/i);
    expect(screen.getByLabelText(/email/i)).toBeInTheDocument();
    expect(signInMock).not.toHaveBeenCalled();
  });

  test("shows the mapped sign-in error when handoff sign-in throws", async () => {
    window.__DUCKWEBMAIL_ENV__ = { VITE_AUTH_HANDOFF_URL: "https://auth.example/handoff" };
    window.history.replaceState(null, "", "/login#handoff=tok_123");
    signInMock = vi.fn(async () => {
      throw new AuthError("internal", { kind: "invalid_credentials" });
    });
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ email: "duck@mail-duck.com", password: "pw" })
    }) as unknown as typeof fetch;

    renderLogin();

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent(/email\/username and password/i);
    expect(screen.getByLabelText(/^password$/i)).toBeInTheDocument();
    expect(screen.queryByText(/signing in/i)).not.toBeInTheDocument();
  });

  test("password show/hide toggle changes input type", async () => {
    const user = userEvent.setup({ pointerEventsCheck: 0 });
    renderLogin();

    const password = screen.getByLabelText(/^password$/i);
    expect(password).toHaveAttribute("type", "password");

    await user.click(screen.getByRole("button", { name: /show password/i }));
    expect(password).toHaveAttribute("type", "text");

    await user.click(screen.getByRole("button", { name: /hide password/i }));
    expect(password).toHaveAttribute("type", "password");
  });
});
