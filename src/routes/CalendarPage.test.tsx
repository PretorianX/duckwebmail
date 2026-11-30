import { render, screen } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";

import CalendarPage from "./CalendarPage";

describe("CalendarPage", () => {
  test("renders the design-system calendar shell inside the module rail", () => {
    render(
      <MailDuckThemeProvider mode="light">
        <MemoryRouter initialEntries={["/calendar"]}>
          <CalendarPage />
        </MemoryRouter>
      </MailDuckThemeProvider>
    );

    expect(screen.getByRole("button", { name: "Calendar" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByLabelText("Search calendar")).toBeInTheDocument();
    expect(screen.getByText("Weekly planning")).toBeInTheDocument();
  });
});
