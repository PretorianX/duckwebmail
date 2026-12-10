import type { ReactNode } from "react";
import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";

import ModuleShell from "./ModuleShell";
import { ThemeProvider } from "../theme/ThemeContext";
import { DsThemeBridge } from "../theme/DsThemeBridge";

function LocationProbe() {
  const { pathname } = useLocation();
  return <div data-testid="pathname">{pathname}</div>;
}

function renderShell(active: "mail" | "calendar" | "contacts" | "filters", wrapper?: ReactNode) {
  return render(
    <MailDuckThemeProvider mode="light">
      <MemoryRouter initialEntries={["/start"]}>
        <Routes>
          <Route
            path="*"
            element={
              <>
                <ModuleShell active={active}>{wrapper ?? <p>shell child</p>}</ModuleShell>
                <LocationProbe />
              </>
            }
          />
        </Routes>
      </MemoryRouter>
    </MailDuckThemeProvider>
  );
}

describe("ModuleShell", () => {
  test("renders children", () => {
    renderShell("mail");
    expect(screen.getByText("shell child")).toBeInTheDocument();
  });

  test("renders a button per module", () => {
    renderShell("mail");
    expect(screen.getByRole("button", { name: "Mail" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Calendar" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Contacts" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Filters" })).toBeInTheDocument();
  });

  test("marks the active module as current page", () => {
    renderShell("calendar");
    expect(screen.getByRole("button", { name: "Calendar" })).toHaveAttribute("aria-current", "page");
    expect(screen.getByRole("button", { name: "Mail" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("button", { name: "Contacts" })).not.toHaveAttribute("aria-current");
    expect(screen.getByRole("button", { name: "Filters" })).not.toHaveAttribute("aria-current");
  });

  test.each([
    ["Mail", "/mail"],
    ["Calendar", "/calendar"],
    ["Contacts", "/contacts"],
    ["Filters", "/filters"]
  ])("selecting %s navigates to %s", async (name, path) => {
    const user = userEvent.setup();
    renderShell("mail");
    await user.click(screen.getByRole("button", { name }));
    expect(screen.getByTestId("pathname")).toHaveTextContent(path);
  });

  describe("theme switch in the rail", () => {
    function renderInApp(scheme: string) {
      localStorage.setItem("duckwebmail:themeScheme", scheme);
      localStorage.setItem("duckwebmail:theme", "light");
      return render(
        <ThemeProvider>
          <DsThemeBridge>
            <MemoryRouter initialEntries={["/mail"]}>
              <ModuleShell active="mail">
                <p>shell child</p>
              </ModuleShell>
            </MemoryRouter>
          </DsThemeBridge>
        </ThemeProvider>
      );
    }

    afterEach(() => {
      localStorage.removeItem("duckwebmail:themeScheme");
      localStorage.removeItem("duckwebmail:theme");
    });

    test("pure-email shows module labels and a theme toggle that switches the theme", async () => {
      const user = userEvent.setup();
      renderInApp("pure-email");

      expect(screen.getByRole("navigation")).toHaveAttribute("data-variant", "labeled");
      expect(screen.getByText("Calendar")).toBeInTheDocument();
      const toggle = screen.getByRole("button", { name: "Theme" });
      expect(toggle).toHaveAttribute("aria-pressed", "false");

      await user.click(toggle);
      expect(document.body.dataset.theme).toBe("dark");
      expect(screen.getByRole("button", { name: "Theme" })).toHaveAttribute("aria-pressed", "true");
    });

    test("other schemes keep the icon-only rail without a theme toggle", () => {
      renderInApp("duck");

      expect(screen.getByRole("navigation")).toHaveAttribute("data-variant", "compact");
      expect(screen.getByRole("button", { name: "Mail" })).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Theme" })).not.toBeInTheDocument();
    });
  });
});
