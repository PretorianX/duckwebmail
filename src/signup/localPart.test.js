import { execFileSync } from "node:child_process";
import { describe, expect, it } from "vitest";
import { collapseLocalPart, isReservedLocalPart, localPartProblem, passwordProblem } from "./localPart";
import { RESERVED_LOCAL_PART_NAMES } from "./reservedNames";
describe("personal mailbox names", () => {
    it.each(["postmaster", "hostmaster", "abuse", "webmaster", "mailer-daemon", "no-reply", "info", "sales", "support"])("reserves %s", (name) => {
        expect(isReservedLocalPart(name)).toBe(true);
        expect(localPartProblem(name)).toBe("reserved");
    });
    it("reserves numbered copies and role tokens inside a longer name", () => {
        expect(isReservedLocalPart("sales1")).toBe(true);
        expect(isReservedLocalPart("info.desk")).toBe(true);
        expect(isReservedLocalPart("post.master")).toBe(true);
        expect(isReservedLocalPart("admin+me")).toBe(true);
    });
    it.each(["alex", "maria", "john.doe", "sam-lee", "allen", "italy", "prince"])("allows %s", (name) => {
        expect(isReservedLocalPart(name)).toBe(false);
        expect(localPartProblem(name)).toBeNull();
    });
    it("rejects a short name as a format error", () => {
        expect(localPartProblem("a")).toBe("format");
    });
    it("rejects a password that is missing a digit or copies the address", () => {
        expect(passwordProblem("riverstone", "alex", "aelo.email")).toBe("password");
        expect(passwordProblem("alex@aelo.email", "alex", "aelo.email")).toBe("password");
        expect(passwordProblem("River-stone-1", "alex", "aelo.email")).toBeNull();
    });
    it("uses the same reserved names as the signup service", () => {
        const raw = execFileSync("python3", [
            "-c",
            "from signup_service.reserved_localparts import collapsed_names; print('\\n'.join(collapsed_names()))"
        ], { encoding: "utf8" });
        const fromService = raw.trim().split("\n");
        const fromUi = [...new Set(RESERVED_LOCAL_PART_NAMES.map(collapseLocalPart))].sort();
        expect(fromUi).toEqual(fromService);
    });
});
