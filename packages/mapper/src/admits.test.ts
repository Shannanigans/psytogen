import { describe, expect, test } from "vitest";
import { accessAdmits, admitsOf, and, atom, narrower, or } from "./admits.js";

const S = atom("S");
const admin = atom("R:admin");
const staff = atom("R:staff");
const owner = atom("F:owner@1");

describe("what a formula admits, in the map's words", () => {
	test("true is anyone, false no one, a session signed-in, a role its name", () => {
		expect(admitsOf(true)).toBe("anyone");
		expect(admitsOf(false)).toBe("no one");
		expect(admitsOf(S)).toBe("signed-in");
		expect(admitsOf(and(S, admin))).toBe("role:admin");
		expect(admitsOf(admin)).toBe("role:admin");
	});

	test("the owner or a role, however the formula is written", () => {
		const written = [
			and(S, or(admin, owner)),
			or(owner, admin),
			and(or(owner, admin), S),
		];
		for (const f of written) expect(admitsOf(f)).toBe("owner or role:admin");
	});

	test("the words in their order, roles by name; a role absorbed by signed-in", () => {
		expect(admitsOf(or(staff, admin))).toBe("role:admin or role:staff");
		expect(admitsOf(or(atom("B:agent@2"), admin))).toBe("agents or role:admin");
		expect(admitsOf(or(atom("F:starter@3"), admin))).toBe(
			"starter or role:admin",
		);
		expect(admitsOf(or(S, admin))).toBe("signed-in");
	});

	test("a caller holds one role at most", () => {
		expect(admitsOf(and(admin, staff))).toBe("no one");
	});

	test("what the words cannot say is a custom rule: two owners, the owner holding a role", () => {
		expect(admitsOf(or(owner, atom("F:owner@2")))).toBe("custom rule");
		expect(admitsOf(and(owner, staff))).toBe("custom rule");
		expect(admitsOf(or(atom("F:assignee@1"), admin))).toBe("custom rule");
		expect(admitsOf(atom("R:two words"))).toBe("custom rule");
	});
});

describe("narrower", () => {
	test("a service admitting fewer than a gate lets through: any word but anyone under anyone; under signed-in, words without signed-in; under a role, words without signed-in or that role; no one and a custom rule always", () => {
		const rows: [string, string, boolean][] = [
			["anyone", "anyone", false],
			["anyone", "signed-in", true],
			["signed-in", "anyone", false],
			["signed-in", "signed-in", false],
			["signed-in", "role:admin", true],
			["signed-in", "owner or role:admin", true],
			["signed-in", "starter or role:admin", true],
			["role:admin", "signed-in", false],
			["role:admin", "role:admin", false],
			["role:admin", "role:admin or role:staff", false],
			["role:admin", "owner or role:staff", true],
			["role:staff", "role:admin", true],
			["signed-in", "no one", true],
			["role:admin", "custom rule", true],
			["anyone", "custom rule", true],
		];
		for (const [access, admits, fewer] of rows) {
			expect([access, admits, narrower(access, admits)]).toEqual([
				access,
				admits,
				fewer,
			]);
		}
		expect(accessAdmits("signed-in", "role:admin")).toBe(
			"signed-in admits role:admin",
		);
		expect(accessAdmits("signed-in", "anyone")).toBe("signed-in");
		expect(accessAdmits("signed-in", undefined)).toBe("signed-in");
	});
});
