import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";

import CalendarPage from "./CalendarPage";

describe("CalendarPage", () => {
  test("renders stub title and description inside the module shell", () => {
    render(
      <MailDuckThemeProvider mode="light">
        <MemoryRouter initialEntries={["/calendar"]}>
          <CalendarPage />
        </MemoryRouter>
      </MailDuckThemeProvider>
    );

    expect(screen.getByRole("heading", { name: "Calendar" })).toBeInTheDocument();
    expect(screen.getByText(/calendar is coming soon/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Calendar" })).toHaveAttribute("aria-current", "page");
  });
});
