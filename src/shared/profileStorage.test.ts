import { beforeEach, describe, expect, test } from "vitest";

import { readProfiles, saveProfilePersonName, STORAGE_PROFILES } from "./profileStorage";

describe("profile person name", () => {
  beforeEach(() => {
    localStorage.clear();
  });

  test("keeps the profile label separate from the person name", () => {
    const [profile] = readProfiles();
    expect(profile?.name).toBe("Personal");
    expect(profile?.givenName).toBe("");
    expect(profile?.familyName).toBe("");
  });

  test("reads a stored profile that has no person name as empty strings", () => {
    localStorage.setItem(STORAGE_PROFILES, JSON.stringify([{ id: "personal", name: "Personal" }]));

    expect(readProfiles()).toEqual([{ id: "personal", name: "Personal", givenName: "", familyName: "" }]);
  });

  test("stores a given name and a family name, and allows both to be empty", () => {
    localStorage.setItem(STORAGE_PROFILES, JSON.stringify([{ id: "personal", name: "Personal" }]));

    saveProfilePersonName("personal", "Ada", "Lovelace");
    expect(readProfiles()).toEqual([
      { id: "personal", name: "Personal", givenName: "Ada", familyName: "Lovelace" }
    ]);

    saveProfilePersonName("personal", "", "");
    expect(readProfiles()).toEqual([{ id: "personal", name: "Personal", givenName: "", familyName: "" }]);
  });
});
