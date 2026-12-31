import type { Flow } from "@psytogen/mapper";
import { expect, test } from "vitest";
import { flowRow, servicesOf } from "../flow-layout.js";
import { offerWords } from "./agents-screen.js";

const AGENT_TYPE: Flow = {
	kind: "flow",
	name: "Order.triage",
	module: "Order",
	waits: {
		message: { answer: "flow" },
		request: { answer: "flow", notifies: 50 },
	},
	asks: [{ name: "turn" }],
	actsFor: "sender",
	offers: ["Order.lookup", "Tool.inspect", "access", "delegate"],
	approval: { "Tool.inspect": true, access: true, delegate: true },
	approvers: {
		"Order.lookup": "the person it acts for or role:admin",
		"Tool.inspect": "role:reviewer",
		delegate: "the person it acts for",
	},
	steps: [
		{
			kind: "ask",
			name: "turn-*",
			text: "agentType(…)",
			model: "m",
			tools: "TOOLS",
		},
	],
};

const SERVICES = servicesOf({
	modules: [
		{
			kind: "module",
			name: "Order",
			path: "o",
			layer: "modules",
			pages: [],
			tables: [],
			entities: [],
			surfaces: [],
			services: [
				{
					kind: "service",
					name: "lookup",
					module: "Order",
					file: "o/lookup.ts",
					services: [],
					gateways: [],
					admits: "owner or role:admin",
				},
			],
		},
		{
			kind: "module",
			name: "Tool",
			path: "t",
			layer: "modules",
			pages: [],
			tables: [],
			entities: [],
			surfaces: [],
			services: [
				{
					kind: "service",
					name: "inspect",
					module: "Tool",
					file: "t/inspect.ts",
					services: [],
					gateways: [],
					admits: "role:reviewer",
				},
			],
		},
	],
});

test("an agent type's row names each tool as its configuration does, with what its service admits and who may answer a request for it, and the most people a request notifies on its request wait", () => {
	const row = flowRow(AGENT_TYPE, SERVICES);
	expect(row.offers).toEqual([
		{
			name: "Order.lookup",
			tool: "lookup",
			approval: false,
			always: false,
			rule: "owner or role:admin",
			answers: "the person it acts for or role:admin",
		},
		{
			name: "Tool.inspect",
			tool: "inspect",
			approval: true,
			always: false,
			rule: "role:reviewer",
			answers: "role:reviewer",
		},
		{ name: "access", tool: "access", approval: true, always: true },
		{
			name: "delegate",
			tool: "delegate",
			approval: true,
			always: false,
			answers: "the person it acts for",
		},
	]);
	expect(row.waits.find((w) => w.name === "request")).toEqual({
		name: "request",
		who: "anyone its tool's rule names",
		timer: false,
		notifies: 50,
	});
});

test("the Offered pane says whether the agent's configuration names each tool and to whom a marked tool's request goes, Flows a refused call's request too, and the agent type's own access the most people a request notifies", () => {
	const offers = flowRow(AGENT_TYPE, SERVICES).offers ?? [];
	expect(offers.map((tool) => offerWords(tool, ["lookup"], 50))).toEqual([
		{ offered: true, words: "in its configuration" },
		{ offered: false, words: "not in its configuration: never offered" },
		{
			offered: true,
			words:
				"the agent type's own: every start offers it; a request notifies whom the agent names, at most 50 people",
		},
		{ offered: false, words: "not in its configuration: never offered" },
	]);
	expect(offers.map((tool) => offerWords(tool, undefined).words)).toEqual([
		"a call its rule refuses may be asked for: a request to the person it acts for or role:admin",
		"a request to role:reviewer",
		"the agent type's own: every start offers it",
		"a request to the person it acts for",
	]);
});
