import { describe, expect, it } from "vitest";
import { AT } from "../test/fixtures/callers.ts";
import type { Calling } from "./door.js";
import {
	agents,
	allOf,
	answerRefused,
	anyOf,
	anyone,
	hasRole,
	isListed,
	isOwner,
	isStarter,
	type Reporting,
	rule,
	signedIn,
} from "./rule.js";

const nobody: Calling = { source: "trpc", address: AT, user: undefined };
const ada: Calling = {
	source: "trpc",
	address: AT,
	user: { id: "ada", role: null },
};
const root: Calling = {
	source: "trpc",
	address: AT,
	user: { id: "root", role: "admin" },
};

describe("the words a rule is written in", () => {
	it("each word admits as it says, a role only as spelt, and a word reading the record refuses a caller given none", () => {
		const record = { owner: "ada", starter: "user:ada", agent: false };
		const rows = [
			[anyone, [true, true, true]],
			[signedIn, [false, true, true]],
			[hasRole("admin"), [false, false, true]],
			[hasRole("Admin"), [false, false, false]],
			[hasRole("auditor"), [false, false, false]],
			[isOwner, [false, true, false]],
			[isStarter, [false, true, false]],
			[agents, [false, false, false]],
		] as const;
		for (const [word, expected] of rows) {
			expect([nobody, ada, root].map((caller) => word(caller, record))).toEqual(
				expected,
			);
		}
		expect([isOwner(ada), isStarter(ada), agents(ada)]).toEqual([
			false,
			false,
			false,
		]);
		expect(agents(nobody, { agent: true })).toBe(true);
		expect(isOwner(ada, { owner: undefined })).toBe(false);
	});

	it("isListed admits a caller holding an address the record lists, and nobody without a session", () => {
		const listed = (callers: readonly string[]) =>
			[nobody, ada, root].map((caller) => isListed(caller, { callers }));
		expect(listed(["user:ada"])).toEqual([false, true, false]);
		expect(listed(["signed-in"])).toEqual([false, true, true]);
		expect(listed(["role:admin"])).toEqual([false, false, true]);
		expect(listed([])).toEqual([false, false, false]);
	});

	it("anyOf and allOf of no rule admit no one; a rule that throws refuses; a role has a name", () => {
		expect(anyOf()(root)).toBe(false);
		expect(allOf()(root)).toBe(false);
		const owned = { owner: "ada" };
		expect(rule(anyOf(hasRole("admin"), isOwner))(root, owned)).toBe(true);
		expect(rule(allOf(hasRole("admin"), isOwner))(root, owned)).toBe(false);
		expect(
			rule(() => {
				throw new Error("a rule that fails");
			})(root),
		).toBe(false);
		expect(() => hasRole("")).toThrow("a role has a name");
	});
});

describe("who answers a wait", () => {
	const alice: Calling = { source: "trpc", address: AT, user: { id: "alice" } };
	const asAgent: Calling = {
		source: "agent",
		user: { id: "root", role: "admin" },
	};
	const said = (refusal: ReturnType<typeof answerRefused>) =>
		refusal === undefined
			? "✓"
			: `${refusal.kind ?? "forbidden"}: ${refusal.reason}`;

	it("each answer admits the callers its word does, an agent's tool none, a wait answered flow no caller, the starter read from the row", () => {
		const answers = [
			"anyone",
			"signed-in",
			"starter",
			"role:admin",
			"flow",
		] as const;
		const table = answers.map((answer) =>
			[nobody, alice, ada, root, asAgent].map((caller) =>
				said(
					answerRefused(
						{ flow: "Shop.order", name: "go", answer },
						caller,
						"user:alice",
					),
				),
			),
		);
		expect(table).toEqual([
			[
				"✓",
				"✓",
				"✓",
				"✓",
				"forbidden: a wait is answered by a person or a flow's step, never by an agent's tool",
			],
			[
				'forbidden: Shop.order\'s wait "go" is answered by signed-in, and nobody is signed in',
				"✓",
				"✓",
				"✓",
				"forbidden: a wait is answered by a person or a flow's step, never by an agent's tool",
			],
			[
				'forbidden: Shop.order\'s wait "go" is answered by starter, and nobody is signed in',
				"✓",
				'forbidden: Shop.order\'s wait "go" is answered by its starter, the user who started it',
				'forbidden: Shop.order\'s wait "go" is answered by its starter, the user who started it',
				"forbidden: a wait is answered by a person or a flow's step, never by an agent's tool",
			],
			[
				'forbidden: Shop.order\'s wait "go" is answered by role:admin, and nobody is signed in',
				'forbidden: Shop.order\'s wait "go" is answered by role:admin',
				'forbidden: Shop.order\'s wait "go" is answered by role:admin',
				"✓",
				"forbidden: a wait is answered by a person or a flow's step, never by an agent's tool",
			],
			Array.from(
				{ length: 4 },
				() =>
					"invalid: Shop.order's wait \"go\" is answered by flow, a step's report",
			).concat(
				"forbidden: a wait is answered by a person or a flow's step, never by an agent's tool",
			),
		]);
		expect(
			said(
				answerRefused(
					{ flow: "Shop.order", name: "go", answer: "starter" },
					alice,
					undefined,
				),
			),
		).toBe(
			'forbidden: Shop.order\'s wait "go" is answered by its starter, the user who started it',
		);
	});

	it("a flow's report reaches its parent or a flow it started, under a wait answered flow or anyone alone, never a control signal nor the wait message", () => {
		const child: Reporting = {
			report: "c",
			parent: "p",
			to: "p",
			toParent: undefined,
		};
		const parent: Reporting = {
			report: "p",
			parent: undefined,
			to: "c",
			toParent: "p",
		};
		const stranger: Reporting = {
			report: "x",
			parent: "q",
			to: "p",
			toParent: "r",
		};
		const table = (
			["anyone", "signed-in", "starter", "role:admin", "flow"] as const
		).map((answer) =>
			[child, parent, stranger].map((caller) =>
				said(
					answerRefused(
						{ flow: "Shop.order", name: "go", answer },
						caller,
						"user:alice",
					),
				),
			),
		);
		const refused = (answer: string) =>
			`invalid: Shop.order's wait "go" is answered by ${answer}, never by a flow's report`;
		const strangers =
			"forbidden: x reports to p, which neither started it nor was started by it";
		expect(table).toEqual([
			["✓", "✓", strangers],
			[refused("signed-in"), refused("signed-in"), strangers],
			[refused("starter"), refused("starter"), strangers],
			[refused("role:admin"), refused("role:admin"), strangers],
			["✓", "✓", strangers],
		]);
		expect(
			(["end", "retry", "message"] as const).map((name) =>
				said(
					answerRefused(
						{
							flow: "Shop.order",
							name,
							answer: name === "message" ? "flow" : "anyone",
						},
						child,
						undefined,
					),
				),
			),
		).toEqual([
			`invalid: Shop.order's wait "end" is a control signal, sent by a person or a service, never by a flow's report`,
			`invalid: Shop.order's wait "retry" is a control signal, sent by a person or a service, never by a flow's report`,
			`invalid: Shop.order's wait "message" takes the messages sent to the flow's party`,
		]);
	});
});
