import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { beforeEach, vi } from "vitest";

import SignupPage from "./SignupPage";
import { ThemeProvider } from "../theme/ThemeContext";

vi.mock("../theme/ThemeToggle", () => ({
  default: () => null
}));

const signInMock = vi.fn(async () => undefined);

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    signIn: signInMock,
    activeAuth: null,
    rehydrating: false
  })
}));

function renderSignup(path = "/signup?handle=alex&domain=aelo.email") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ThemeProvider>
        <Routes>
          <Route path="/signup" element={<SignupPage />} />
          <Route path="/mail" element={<div>Mail inbox</div>} />
        </Routes>
      </ThemeProvider>
    </MemoryRouter>
  );
}

describe("SignupPage", () => {
  beforeEach(() => {
    signInMock.mockClear();
    vi.unstubAllGlobals();
  });

  test("asks for a password and creates the mailbox", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ email: "alex@aelo.email" }), { status: 201 }));
    vi.stubGlobal("fetch", fetchMock);
    renderSignup();

    expect(screen.getByRole("heading", { name: "Create your mailbox" })).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
    expect(screen.getByLabelText("Confirm password")).toBeInTheDocument();
    expect(screen.getByText("alex@aelo.email")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Password"), "River-stone-1");
    await user.type(screen.getByLabelText("Confirm password"), "River-stone-1");
    await user.click(screen.getByRole("button", { name: "Create mailbox" }));

    expect(await screen.findByText("Mail inbox")).toBeInTheDocument();
    expect(signInMock).toHaveBeenCalledWith("alex@aelo.email", "River-stone-1");
    const [, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body)).password).toBe("River-stone-1");
  });

  test("does not create a mailbox for a reserved name", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderSignup("/signup?handle=postmaster&domain=aelomail.com");

    expect(screen.getByRole("alert")).toHaveTextContent(/reserved/i);
    await user.type(screen.getByLabelText("Password"), "River-stone-1");
    await user.type(screen.getByLabelText("Confirm password"), "River-stone-1");
    await user.click(screen.getByRole("button", { name: "Create mailbox" }));

    expect(fetchMock).not.toHaveBeenCalled();
    expect(signInMock).not.toHaveBeenCalled();
  });

  test("does not create a mailbox when the passwords differ", async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    renderSignup();

    await user.type(screen.getByLabelText("Password"), "River-stone-1");
    await user.type(screen.getByLabelText("Confirm password"), "River-stone-2");
    await user.click(screen.getByRole("button", { name: "Create mailbox" }));

    expect(screen.getByRole("alert")).toHaveTextContent(/do not match/i);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
