import { act, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { PLUS_AD_ROTATE_MS } from "./plusAds";
import { PlusAdSlot } from "./PlusAdSlot";

describe("PlusAdSlot", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  test("shows one labeled Plus ad that opens pricing", () => {
    vi.useFakeTimers();
    render(<PlusAdSlot hostname="webmail.aelomail.com" />);

    const link = screen.getByRole("link", { name: /remove this ad/i });
    expect(link).toHaveAttribute("href", "https://aelomail.com/#pricing");
    expect(link).toHaveAttribute("target", "_blank");
    expect(screen.getByRole("complementary", { name: "Advertisement" })).toBeInTheDocument();
    expect(screen.queryByText(/25 GB of space/i)).not.toBeInTheDocument();
    expect(document.querySelector("script, iframe")).toBeNull();
  });

  test("rotates to the next Plus creative and wraps to the first", () => {
    vi.useFakeTimers();
    render(<PlusAdSlot hostname="webmail.aelomail.com" />);

    act(() => {
      vi.advanceTimersByTime(PLUS_AD_ROTATE_MS);
    });
    expect(screen.getByText("25 GB of space")).toBeInTheDocument();
    expect(screen.queryByText("Remove this ad")).not.toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(PLUS_AD_ROTATE_MS * 4);
    });
    expect(screen.getByText("Remove this ad")).toBeInTheDocument();
    expect(screen.queryByText("$35.88 a year, or $3.99 each month.")).not.toBeInTheDocument();
  });

  test("shows the yearly and monthly Plus prices on the last creative", () => {
    vi.useFakeTimers();
    render(<PlusAdSlot hostname="localhost" />);

    act(() => {
      vi.advanceTimersByTime(PLUS_AD_ROTATE_MS * 4);
    });
    expect(screen.getByText("Plus from $2.99/mo")).toBeInTheDocument();
    expect(screen.getByText("$35.88 a year, or $3.99 each month.")).toBeInTheDocument();
  });

  test("renders nothing on a host that is not AeloMail", () => {
    render(<PlusAdSlot hostname="webmail.mail-duck.com" />);
    expect(screen.queryByRole("complementary", { name: "Advertisement" })).not.toBeInTheDocument();
    expect(screen.queryByRole("link")).not.toBeInTheDocument();
  });
});
