import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, vi } from "vitest";

import PlusPage from "./PlusPage";

const checkout = vi.hoisted(() => vi.fn(async () => ({ url: "https://checkout.stripe.com/c/pay/cs_test" })));
const auth = vi.hoisted(() => ({ header: "" }));

vi.mock("../plus/startCheckout", () => ({
  startPlusCheckout: checkout
}));

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    activeAuth: auth.header ? { authHeader: auth.header } : null,
    rehydrating: false
  })
}));

function renderPlus(path = "/plus?handle=alex&domain=aelo.email&billing=annual") {
  return render(
    <MailDuckThemeProvider mode="light">
      <MemoryRouter initialEntries={[path]}>
        <PlusPage />
      </MemoryRouter>
    </MailDuckThemeProvider>
  );
}

describe("PlusPage", () => {
  beforeEach(() => {
    checkout.mockClear();
    auth.header = "";
  });

  test("asks for the person, the phone, the restoration mailbox, and a password", () => {
    renderPlus();
    expect(screen.getByLabelText("Name")).toBeInTheDocument();
    expect(screen.getByLabelText("Surname")).toBeInTheDocument();
    expect(screen.getByLabelText("Phone number")).toBeInTheDocument();
    expect(screen.getByLabelText("Restoration mailbox")).toBeInTheDocument();
    expect(screen.getByLabelText("Password")).toBeInTheDocument();
  });

  test("sends the form to Stripe", async () => {
    const user = userEvent.setup();
    const assign = vi.fn();
    vi.stubGlobal("location", { ...window.location, hostname: "localhost", assign });
    renderPlus();
    await user.type(screen.getByLabelText("Name"), "Alex");
    await user.type(screen.getByLabelText("Surname"), "Martin");
    await user.type(screen.getByLabelText("Phone number"), "+15551234567");
    await user.type(screen.getByLabelText("Restoration mailbox"), "alex@example.com");
    await user.type(screen.getByLabelText("Password"), "correct horse 1");
    await user.type(screen.getByLabelText("Confirm password"), "correct horse 1");
    await user.click(screen.getByRole("button", { name: "Continue to Stripe" }));
    expect(checkout).toHaveBeenCalledWith(
      expect.objectContaining({
        mailbox: "alex@aelo.email",
        givenName: "Alex",
        surname: "Martin",
        phone: "+15551234567",
        restorationMailbox: "alex@example.com",
        billing: "annual",
        password: "correct horse 1"
      })
    );
  });

  test("hides the password when the mailbox is already signed in", () => {
    auth.header = `Basic ${btoa("alex@aelo.email:secret")}`;
    renderPlus();
    expect(screen.getByText("alex@aelo.email")).toBeInTheDocument();
    expect(screen.queryByLabelText("Password")).not.toBeInTheDocument();
  });
});
