import { render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, test, vi } from "vitest";

const signInMock = vi.fn();
const navigateMock = vi.fn();

vi.mock("react-router-dom", async () => {
  const actual = await vi.importActual<typeof import("react-router-dom")>("react-router-dom");
  return {
    ...actual,
    useNavigate: () => navigateMock
  };
});

vi.mock("../auth/AuthContext", async () => {
  const actual = await vi.importActual<typeof import("../auth/AuthContext")>("../auth/AuthContext");
  return {
    ...actual,
    useAuth: () => ({
      signIn: signInMock,
      activeProfile: { id: "default", name: "Default" },
      activeAuth: null,
      profiles: [{ id: "default", name: "Default" }],
      authByProfile: {},
      setActiveProfileId: vi.fn(),
      rehydrating: false
    })
  };
});

import "../i18n/i18n";
import LoginPage from "./LoginPage";
import { ThemeProvider } from "../theme/ThemeContext";

function renderLogin() {
  return render(
    <ThemeProvider>
      <MemoryRouter>
        <LoginPage />
      </MemoryRouter>
    </ThemeProvider>
  );
}

describe("LoginPage handoff", () => {
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    signInMock.mockReset();
    navigateMock.mockReset();
    window.history.replaceState(null, "", "/login");
    delete window.__DUCKWEBMAIL_ENV__;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    window.history.replaceState(null, "", "/login");
    delete window.__DUCKWEBMAIL_ENV__;
  });

  test("consumes #handoff token when VITE_AUTH_HANDOFF_URL is configured and signs in", async () => {
    window.__DUCKWEBMAIL_ENV__ = { VITE_AUTH_HANDOFF_URL: "/api/auth/handoff" };
    window.history.replaceState(null, "", "/login#handoff=tok_123");
    signInMock.mockResolvedValue(undefined);
    const fetchMock = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({ email: "alex@aelo.email", password: "correct horse 1" })
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    renderLogin();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith("/api/auth/handoff", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ token: "tok_123" })
      });
    });
    await waitFor(() => {
      expect(signInMock).toHaveBeenCalledWith("alex@aelo.email", "correct horse 1");
      expect(navigateMock).toHaveBeenCalledWith("/mail", { replace: true });
    });
    expect(window.location.hash).toBe("");
  });

  test("does not call fetch when VITE_AUTH_HANDOFF_URL is unset", () => {
    window.history.replaceState(null, "", "/login#handoff=tok_123");
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    renderLogin();

    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /continue/i })).toBeInTheDocument();
  });

  test("stays on login form cleanly when handoff endpoint returns 404", async () => {
    window.__DUCKWEBMAIL_ENV__ = { VITE_AUTH_HANDOFF_URL: "/api/auth/handoff" };
    window.history.replaceState(null, "", "/login#handoff=bad_tok");
    const fetchMock = vi.fn().mockResolvedValue({ ok: false, status: 404 });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    renderLogin();

    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(signInMock).not.toHaveBeenCalled();
    expect(navigateMock).not.toHaveBeenCalled();
    expect(screen.getByRole("button", { name: /continue/i })).toBeInTheDocument();
  });
});
