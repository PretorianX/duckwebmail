import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, test } from "vitest";

import {
  AUTO_TIMEZONE,
  STORAGE_EXTRA_TIMEZONES,
  STORAGE_TIMEZONE,
  TimezoneProvider,
  useTimezone
} from "./TimezoneContext";
import { STORAGE_WORKING_HOURS } from "./workingHours";
import { browserTimeZone } from "./timezones";

function Probe() {
  const tz = useTimezone();
  return (
    <div>
      <div data-testid="preference">{tz.timeZonePreference}</div>
      <div data-testid="zone">{tz.timeZone}</div>
      <div data-testid="browser">{tz.browserTimeZone}</div>
      <div data-testid="extra">{tz.additionalTimeZones.join(",")}</div>
      <div data-testid="hours">{`${tz.workingHours.startHour}-${tz.workingHours.endHour}`}</div>
      <button type="button" onClick={() => tz.setTimeZone(AUTO_TIMEZONE)}>
        auto
      </button>
      <button type="button" onClick={() => tz.setTimeZone("Europe/London")}>
        london
      </button>
      <button type="button" onClick={() => tz.setTimeZone("Asia/Kolkata")}>
        kolkata
      </button>
      <button type="button" onClick={() => tz.addAdditionalTimeZone("Asia/Kolkata")}>
        add kolkata
      </button>
      <button type="button" onClick={() => tz.addAdditionalTimeZone("America/New_York")}>
        add ny
      </button>
      <button type="button" onClick={() => tz.addAdditionalTimeZone("Asia/Tokyo")}>
        add tokyo
      </button>
      <button type="button" onClick={() => tz.removeAdditionalTimeZone("Asia/Kolkata")}>
        remove kolkata
      </button>
      <button
        type="button"
        onClick={() =>
          tz.setWorkingHours({ enabled: true, startHour: 8, endHour: 16, days: [1, 2, 3, 4, 5] })
        }
      >
        hours
      </button>
    </div>
  );
}

describe("TimezoneContext", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("defaults to auto and the browser time zone", () => {
    render(
      <TimezoneProvider>
        <Probe />
      </TimezoneProvider>
    );
    expect(screen.getByTestId("preference")).toHaveTextContent("auto");
    expect(screen.getByTestId("zone")).toHaveTextContent(browserTimeZone());
    expect(screen.getByTestId("browser")).toHaveTextContent(browserTimeZone());
  });

  test("switches between auto and an explicit time zone", async () => {
    const user = userEvent.setup();
    render(
      <TimezoneProvider>
        <Probe />
      </TimezoneProvider>
    );
    await user.click(screen.getByRole("button", { name: "london" }));
    expect(screen.getByTestId("preference")).toHaveTextContent("Europe/London");
    expect(screen.getByTestId("zone")).toHaveTextContent("Europe/London");
    expect(localStorage.getItem(STORAGE_TIMEZONE)).toBe("Europe/London");

    await user.click(screen.getByRole("button", { name: "auto" }));
    expect(screen.getByTestId("preference")).toHaveTextContent("auto");
    expect(screen.getByTestId("zone")).toHaveTextContent(browserTimeZone());
    expect(localStorage.getItem(STORAGE_TIMEZONE)).toBe("auto");
  });

  test("adds and removes extra time zones", async () => {
    const user = userEvent.setup();
    render(
      <TimezoneProvider>
        <Probe />
      </TimezoneProvider>
    );
    await user.click(screen.getByRole("button", { name: "add kolkata" }));
    await user.click(screen.getByRole("button", { name: "add ny" }));
    expect(screen.getByTestId("extra")).toHaveTextContent("Asia/Kolkata,America/New_York");
    expect(JSON.parse(localStorage.getItem(STORAGE_EXTRA_TIMEZONES) ?? "[]")).toEqual([
      "Asia/Kolkata",
      "America/New_York"
    ]);

    await user.click(screen.getByRole("button", { name: "remove kolkata" }));
    expect(screen.getByTestId("extra")).toHaveTextContent("America/New_York");
  });

  test("hides an extra zone while it is primary and restores it afterwards", async () => {
    const user = userEvent.setup();
    render(
      <TimezoneProvider>
        <Probe />
      </TimezoneProvider>
    );
    await user.click(screen.getByRole("button", { name: "london" }));
    await user.click(screen.getByRole("button", { name: "add kolkata" }));
    await user.click(screen.getByRole("button", { name: "add ny" }));
    expect(screen.getByTestId("extra")).toHaveTextContent("Asia/Kolkata,America/New_York");

    await user.click(screen.getByRole("button", { name: "kolkata" }));
    expect(screen.getByTestId("zone")).toHaveTextContent("Asia/Kolkata");
    expect(screen.getByTestId("extra")).toHaveTextContent("America/New_York");
    expect(JSON.parse(localStorage.getItem(STORAGE_EXTRA_TIMEZONES) ?? "[]")).toEqual([
      "Asia/Kolkata",
      "America/New_York"
    ]);

    await user.click(screen.getByRole("button", { name: "london" }));
    expect(screen.getByTestId("zone")).toHaveTextContent("Europe/London");
    expect(screen.getByTestId("extra")).toHaveTextContent("Asia/Kolkata,America/New_York");
    expect(JSON.parse(localStorage.getItem(STORAGE_EXTRA_TIMEZONES) ?? "[]")).toEqual([
      "Asia/Kolkata",
      "America/New_York"
    ]);
  });

  test("allows adding a fourth visible extra zone when a fifth is hidden as primary", async () => {
    localStorage.setItem(STORAGE_TIMEZONE, "Europe/London");
    localStorage.setItem(
      STORAGE_EXTRA_TIMEZONES,
      JSON.stringify(["Europe/London", "Asia/Kolkata", "America/New_York", "Europe/Paris"])
    );
    const user = userEvent.setup();
    render(
      <TimezoneProvider>
        <Probe />
      </TimezoneProvider>
    );
    await user.click(screen.getByRole("button", { name: "add tokyo" }));
    expect(screen.getByTestId("extra")).toHaveTextContent(
      "Asia/Kolkata,America/New_York,Europe/Paris,Asia/Tokyo"
    );
  });

  test("stores working hours from the context", async () => {
    const user = userEvent.setup();
    render(
      <TimezoneProvider>
        <Probe />
      </TimezoneProvider>
    );
    await user.click(screen.getByRole("button", { name: "hours" }));
    expect(screen.getByTestId("hours")).toHaveTextContent("8-16");
    expect(JSON.parse(localStorage.getItem(STORAGE_WORKING_HOURS) ?? "{}")).toMatchObject({
      startHour: 8,
      endHour: 16
    });
  });
});
