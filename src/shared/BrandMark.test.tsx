import { render, screen } from "@testing-library/react";
import { afterEach, describe, expect, test, vi } from "vitest";

import { BrandMark } from "./BrandMark";

vi.mock("../config/deployEnv", async () => {
  const actual = await vi.importActual<typeof import("../config/deployEnv")>("../config/deployEnv");
  return {
    ...actual,
    getBrandLogoUrl: vi.fn(() => undefined),
    getBrandMark: vi.fn(() => "🦆")
  };
});

import { getBrandLogoUrl, getBrandMark } from "../config/deployEnv";

describe("BrandMark", () => {
  afterEach(() => {
    vi.mocked(getBrandLogoUrl).mockReturnValue(undefined);
    vi.mocked(getBrandMark).mockReturnValue("🦆");
  });

  test("renders mark glyph by default", () => {
    render(<BrandMark />);
    expect(screen.getByText("🦆")).toBeInTheDocument();
  });

  test("renders logo image when URL is set", () => {
    vi.mocked(getBrandLogoUrl).mockReturnValue("https://cdn.test/logo.svg");
    render(<BrandMark />);
    const img = screen.getByRole("presentation", { hidden: true });
    expect(img).toHaveAttribute("src", "https://cdn.test/logo.svg");
    expect(screen.queryByText("🦆")).not.toBeInTheDocument();
  });

  test("markOnly ignores logo URL", () => {
    vi.mocked(getBrandLogoUrl).mockReturnValue("https://cdn.test/logo.svg");
    render(<BrandMark markOnly />);
    expect(screen.getByText("🦆")).toBeInTheDocument();
    expect(screen.queryByRole("presentation", { hidden: true })).not.toBeInTheDocument();
  });

  test("renders nothing when mark is empty and no logo", () => {
    vi.mocked(getBrandMark).mockReturnValue("");
    const { container } = render(<BrandMark />);
    expect(container).toBeEmptyDOMElement();
  });
});
