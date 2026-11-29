import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";

import ContactsPage from "./ContactsPage";

describe("ContactsPage", () => {
  test("renders the design-system address book shell inside the module rail", () => {
    render(
      <MailDuckThemeProvider mode="light">
        <MemoryRouter initialEntries={["/contacts"]}>
          <ContactsPage />
        </MemoryRouter>
      </MailDuckThemeProvider>
    );

    expect(screen.getByRole("button", { name: "Contacts" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByLabelText("Search contacts")).toBeInTheDocument();
    expect(screen.getByText("Maya Chen")).toBeInTheDocument();
  });
});
