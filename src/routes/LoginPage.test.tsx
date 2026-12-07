import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, vi } from "vitest";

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
  beforeEach(() => {
    mockActiveAuth = null;
    mockRehydrating = false;
    mockAuthByProfile = {};
    signInMock = vi.fn(async () => {});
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
