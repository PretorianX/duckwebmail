import { act, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { LanguageProvider } from "../i18n/LanguageContext";
import AccountChip from "./AccountChip";

vi.mock("../auth/AuthContext", () => ({
  useAuth: () => ({
    activeAuth: {
      authHeader: "Basic " + btoa("owner@example.com:pw")
    }
  })
}));

function renderChip() {
  return render(
    <LanguageProvider>
      <AccountChip />
    </LanguageProvider>
  );
}

describe("AccountChip", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("shows the signed-in email and copies it", () => {
    vi.useFakeTimers();
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(window.navigator, "clipboard", {
      configurable: true,
      value: { writeText }
    });

    renderChip();
    fireEvent.click(screen.getByRole("button", { name: "owner@example.com" }));

    expect(writeText).toHaveBeenCalledWith("owner@example.com");
    expect(screen.getByRole("button", { name: "Copied to clipboard" })).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(screen.getByRole("button", { name: "owner@example.com" })).toBeInTheDocument();
  });
});
