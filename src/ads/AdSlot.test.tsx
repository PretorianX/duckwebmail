import { act, render, screen } from "@testing-library/react";
import { MailDuckThemeProvider } from "@pretorianx/mailduck-design-system";
import { afterEach, describe, expect, test, vi } from "vitest";

import { AdSlot } from "./AdSlot";

afterEach(() => {
  vi.useRealTimers();
  delete window.__DUCKWEBMAIL_ENV__;
});

function renderSlot(props: { placement?: "sidebar" | "mobile"; storageLimitBytes?: number | null } = {}) {
  return render(
    <MailDuckThemeProvider mode="light">
      <AdSlot {...props} />
    </MailDuckThemeProvider>
  );
}

describe("AdSlot", () => {
  test("renders nothing when no ad is configured", () => {
    const { container } = renderSlot();
    expect(container).toBeEmptyDOMElement();
  });

  test("renders one card for a single ad", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_HREF: "https://example.com/offer",
      VITE_AD_TITLE: "More space",
      VITE_AD_BODY: "Upgrade your mailbox."
    };

    renderSlot();

    const link = screen.getByRole("link", { name: /more space/i });
    expect(link).toHaveAttribute("href", "https://example.com/offer");
    expect(link).toHaveAttribute("target", "_blank");
    expect(link).toHaveAttribute("rel", "noopener noreferrer");
    expect(screen.getByText("Upgrade your mailbox.")).toBeInTheDocument();
    expect(screen.getByRole("complementary", { name: "Advertisement" })).toBeInTheDocument();
  });

  test("rotates multiple ads on the configured interval", () => {
    vi.useFakeTimers();
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_ROTATE_MS: "5000",
      VITE_AD_ITEMS: JSON.stringify([
        { title: "First", body: "One", href: "https://example.com/1" },
        { title: "Second", body: "Two", href: "https://example.com/2" }
      ])
    };

    renderSlot();

    expect(screen.getByText("First")).toBeInTheDocument();
    expect(screen.queryByText("Second")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(5000);
    });

    expect(screen.getByText("Second")).toBeInTheDocument();
    expect(screen.queryByText("First")).not.toBeInTheDocument();
  });

  test("renders nothing when storage is above the quota threshold", () => {
    window.__DUCKWEBMAIL_ENV__ = {
      VITE_AD_HREF: "https://example.com/offer",
      VITE_AD_TITLE: "More space",
      VITE_AD_BODY: "Upgrade your mailbox.",
      VITE_AD_HIDE_ABOVE_QUOTA_BYTES: "1000"
    };

    const { container } = renderSlot({ storageLimitBytes: 1001 });
    expect(container).toBeEmptyDOMElement();
  });
});
