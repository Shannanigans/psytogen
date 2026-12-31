const RECEIVES = { spa: "stripe", ssr: "github", noauth: "standard" } as const;

export function recipe(
	kind: "spa" | "ssr" | "noauth",
	release: string,
): readonly (readonly string[])[] {
	const auth = kind !== "noauth";
	const ssr = kind === "ssr";
	const render = (how: string) => (ssr ? ["--render", how] : []);
	const role = (name: string) => (auth ? ["--access", `role:${name}`] : []);
	const web = ssr ? ["--client", "web"] : [];
	return [
		kind === "spa"
			? [
					"new",
					"demo",
					"--dir",
					kind,
					"--client",
					"web",
					"--kind",
					"spa",
					"--base",
					"/",
					"--psytogen",
					release,
				]
			: [
					...["new", "demo", "--dir", kind],
					...(auth ? [] : ["--no-auth"]),
					...["--psytogen", release],
				],
		...(kind === "spa"
			? []
			: [
					[
						...["add", "client", "web", "--kind", ssr ? "ssr" : "spa"],
						...["--base", "/"],
					],
				]),
		...(ssr
			? [["add", "client", "admin", "--kind", "spa", "--base", "/admin"]]
			: []),
		["add", "ways-of-working"],
		["add", "module", "Order"],
		["add", "entity", "Order"],
		["add", "flow", "Order.fulfil"],
		[
			...["add", "flow", "Order.noted", "--on", "OrderCreated"],
			...["--on", "message_received"],
		],
		...(auth
			? [["add", "agent", "--access", ssr ? "signed-in" : "role:admin"]]
			: [
					["add", "module", "Waitlist"],
					["add", "entity", "Waitlist"],
					["add", "flow", "Waitlist.join", "--start-only"],
				]),
		...(auth
			? [
					[
						"add",
						"agent-type",
						"Order.triage",
						...(ssr ? [] : ["--model", "fast"]),
					],
				]
			: []),
		["add", "surface", "Order.list", "--binding", "trpc"],
		[
			...["add", "surface", "Order.ping", "--binding", "http"],
			...["--method", "get", "--path", "/ping"],
		],
		[
			...["add", "surface", "Order.lookup", "--binding", "mcp"],
			...["--offers", "list"],
		],
		...(auth
			? [
					[
						...["add", "surface", "Order.lookupAdmin", "--binding", "mcp"],
						...["--access", "role:admin"],
					],
				]
			: []),
		["add", "service", "Order.paid"],
		["add", "surface", "Order.paid", "--binding", "http", "--method", "post"],
		[
			...["add", "surface", "Order.amend", "--binding", "http"],
			...["--method", "put", "--access", "anyone"],
		],
		[
			...["add", "surface", "Order.touch", "--binding", "http"],
			...["--method", "patch", ...role("auditor")],
		],
		["add", "surface", "Order.drop", "--binding", "http", "--method", "delete"],
		[
			...["add", "surface", "Order.mark", "--binding", "trpc"],
			...["--kind", "mutation", ...(auth ? ["--access", "signed-in"] : [])],
		],
		["add", "service", "Order.tick", "--stream"],
		[
			...["add", "surface", "Order.tick", "--binding", "trpc"],
			...["--kind", "subscription"],
		],
		["add", "service", "Order.audit", ...role("auditor")],
		[
			...["add", "surface", "Order.audit", "--binding", "trpc"],
			...["--kind", "query"],
		],
		...(auth
			? [
					[
						...["add", "surface", "Order.refund", "--binding", "agent"],
						...["--flow", "Order.triage"],
					],
					[
						...["add", "surface", "Order.get", "--binding", "agent"],
						...["--flow", "Order.triage"],
					],
				]
			: []),
		[
			...["add", "read-model", "Order.totals", "--from", "Order"],
			...["--kept", "after"],
		],
		// A table whose name SQL reserves: its statements must quote it.
		[
			...["add", "read-model", "Order.select", "--from", "Order"],
			...["--kept", "inline"],
		],
		[
			...["add", "read-model", "Order.recent", "--from", "Order"],
			...["--kept", "on-read"],
		],
		[
			...["add", "read-model", "Order.ledger", "--from", "Order"],
			...["--kept", "snapshot", "--tables", "order_ledger"],
		],
		["add", "eval", "Order.fulfil"],
		["add", "eval", auth ? "Order.triage" : "Order.noted"],
		["add", "migration", "Order.fulfil", "--from", "0"],
		...(auth ? [["add", "migration", "Order.triage", "--from", "8"]] : []),
		[
			...["add", "page", "chat", "--path", "/chat/:id"],
			...["--streams", "Order.fulfil", ...render("client"), ...web],
		],
		...(auth
			? [
					[
						...["add", "page", "talk", "--path", "/talk/:id"],
						...["--streams", "Order.triage"],
						...["--tools", "get", ...render("client"), ...web],
					],
				]
			: []),
		[
			...["add", "page", "order", "--path", "/order/:id"],
			...["--reads", "Order", ...render("server"), ...web],
		],
		[
			...["add", "page", "about", "--path", "/about"],
			...["--access", "anyone", ...render("static"), ...web],
		],
		["add", "policies"],
		...(auth ? [["add", "gdpr"]] : []),
		[
			...["add", "page", "terms", "--path", "/terms"],
			...["--policy", "terms", ...render("server"), ...web],
		],
		...(ssr
			? [
					["add", "seo", "Order"],
					[
						...["add", "page", "orders", "--path", "/admin/orders/:id"],
						...["--reads", "Order", "--client", "admin"],
					],
				]
			: []),
		["add", "surface", "Order.hello", "--binding", "command"],
		[
			...["add", "surface", "Order.list", "--binding", "command"],
			...["--offers", "list"],
		],
		...(auth
			? [
					["add", "provisioning"],
					["add", "files"],
					["add", "backup"],
					[
						...["add", "surface", "Auth.setRole", "--binding", "trpc"],
						...["--kind", "mutation", "--offers", "setRole"],
					],
					[
						...["add", "surface", "Auth.changeRole", "--binding", "http"],
						...["--method", "post", "--offers", "setRole"],
					],
				]
			: []),
		["add", "gateway", "Order.rates", "--reaches", "a rates API"],
		[
			...["add", "gateway", "Order.sms", "--reaches", "an SMS API"],
			...["--delivers", "--receives", RECEIVES[kind]],
		],
		[
			...["add", "surface", "Order.smsSend", "--binding", "trpc"],
			...["--kind", "mutation", "--offers", "smsSend"],
		],
		[
			...["add", "surface", "Order.smsOutbox", "--binding", "trpc"],
			...["--kind", "query", "--offers", "smsOutbox"],
		],
		["add", "module", "Tool"],
		...(auth ? [["add", "agent-type", "Tool.helper"]] : []),
		["add", "service", "Tool.inspect", ...role("reviewer")],
		[
			...["add", "surface", "Tool.inspect", "--binding", "command"],
			...["--offers", "inspect"],
		],
		...(auth
			? [
					[
						...["add", "surface", "Tool.inspect", "--binding", "agent"],
						...["--flow", "Order.triage"],
					],
					[
						...[
							"add",
							"gateway",
							"Order.wiki",
							"--reaches",
							"a wiki's MCP server",
						],
						...["--mcp", "search_pages"],
					],
					[
						...[
							"add",
							"surface",
							"Order.wikiSearchPages",
							"--binding",
							"agent",
						],
						...["--flow", "Order.triage"],
					],
				]
			: []),
		["add", "port", "Order.payments"],
		["add", "adapter", "Order.payments.card"],
		["add", "template", "Order.welcome"],
		["add", "table", "Order.note"],
		[
			"add",
			"surface",
			"Order.addNote",
			"--binding",
			"trpc",
			"--kind",
			"mutation",
		],
		auth
			? [
					...["add", "corpus", "Document", "--read", "owner"],
					...["--write", "signed-in", ...(ssr ? ["--dims", "1536"] : [])],
				]
			: ["add", "corpus", "Document", "--read", "anyone", "--write", "anyone"],
		["add", "deploy", "--target", "railway"],
	];
}
