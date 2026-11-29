import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";

import ContactsPage from "./ContactsPage";

describe("ContactsPage", () => {
  test("renders stub title and description inside the module shell", () => {
    render(
      <MailDuckThemeProvider mode="light">
        <MemoryRouter initialEntries={["/contacts"]}>
          <ContactsPage />
        </MemoryRouter>
      </MailDuckThemeProvider>
    );

    expect(screen.getByRole("heading", { name: "Contacts" })).toBeInTheDocument();
    expect(screen.getByText(/contacts are coming soon/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Contacts" })).toHaveAttribute("aria-current", "page");
  });
});
