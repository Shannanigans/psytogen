import { placeUnder } from "./layout.js";

export const PLATFORM_LAYERS = ["providers", "wiring"] as const;

export type PlatformLayer = (typeof PLATFORM_LAYERS)[number];

export const isPlatform = (module: { readonly layer: string }): boolean =>
	(PLATFORM_LAYERS as readonly string[]).includes(module.layer);

export const SHARED_LAYERS = ["paths", "api"] as const;

export const isShared = (module: { readonly layer: string }): boolean =>
	(SHARED_LAYERS as readonly string[]).includes(module.layer);

export const GENERATED_PARTS: readonly {
	readonly name: string;
	readonly layer: PlatformLayer;
	readonly path: string;
	readonly purpose: string;
}[] = [
	{
		name: "Env",
		layer: "providers",
		path: "providers/env",
		purpose:
			"Reads the server's settings and secrets from the environment, filling any the shell leaves unset from the project's .env file, checks them before the server starts and hands each module the values it reads.",
	},
	{
		name: "Database",
		layer: "providers",
		path: "providers/database",
		purpose:
			"Opens a Prisma client and a connection pool on the database the environment names, which the sign-in library and the server's check of its migrations use where the project has sign-in; services reach their tables through the journal's store, which Offers opens, not through it.",
	},
	{
		name: "Offers",
		layer: "providers",
		path: "providers/offers",
		purpose:
			"Runs a module's service for each surface that offers it, with its caller and the journal's store, and opens that store when the server or a command starts.",
	},
	{
		name: "Procedures",
		layer: "providers",
		path: "providers/procedures",
		purpose:
			"Sets up tRPC: the context each call carries, a procedure for each access a surface may ask (anyone, signed in, one of the project's roles) and how a refusal is answered; every module's tRPC router is built from them.",
	},
	{
		name: "Csp",
		layer: "providers",
		path: "providers/csp",
		purpose:
			"Builds the content-security policy that the server's security headers and an ssr client's pages send, so a browser runs only the scripts and styles the project serves.",
	},
	{
		name: "Pages",
		layer: "providers",
		path: "providers/pages",
		purpose:
			"Declares every client's pages, each page's path and what it reads, and the links an agent uses to send a person to one; the server's code may import it, a client's code may not.",
	},
	{
		name: "Purge",
		layer: "providers",
		path: "providers/purge",
		purpose:
			"Tells a cache in front of the ssr client which pages a write changed, so a visitor gets the new facts and not a stale page; until the project gives it a cache, it tells none.",
	},
	{
		name: "Command",
		layer: "providers",
		path: "providers/command",
		purpose:
			"States what a command is, a name and a run given a shell's input and output that ends with an exit code, so every module's commands have the one shape the command runner runs.",
	},
	{
		name: "Models",
		layer: "providers",
		path: "providers/models",
		purpose:
			"Names the models the project's agents ask and what each costs, each reached through its provider's API with that provider's key from the environment, or, in development with no key, a free offline stand-in.",
	},
	{
		name: "Server",
		layer: "wiring",
		path: "wiring/server",
		purpose:
			"Builds the HTTP server and starts it: its security headers, the sign-in library, every module's routes, the tRPC router, the MCP endpoint and the clients, each where the project has it, then opens the journal's store, and the worker where flows run, before it listens.",
	},
	{
		name: "Worker",
		layer: "wiring",
		path: "wiring/worker",
		purpose:
			"Lists each module's registration with the journal, its flows, reactions, read models and facts, which the server, the worker it mounts, the command runner and a read model's rebuild take.",
	},
	{
		name: "Trpc",
		layer: "wiring",
		path: "wiring/trpc",
		purpose:
			"Composes every module's tRPC router into the one router the server mounts, from which the clients take their types.",
	},
	{
		name: "CommandRunner",
		layer: "wiring",
		path: "wiring/command-runner",
		purpose:
			"Runs a module's command from a shell by its name, opening the journal's store with the modules' registrations, and the sign-in library where the project has sign-in.",
	},
	{
		name: "Mcp",
		layer: "wiring",
		path: "wiring/mcp",
		purpose:
			"Serves the MCP endpoint and its tools, through which an agent outside the project calls the project's services.",
	},
	{
		name: "<Client>Client",
		layer: "wiring",
		path: "wiring/clients/<client>",
		purpose:
			"Serves the <client> client at its base: its built files, and for an ssr client each page rendered on the server.",
	},
];

const capitalised = (name: string) =>
	name.slice(0, 1).toUpperCase() + name.slice(1);

export function generatedPurpose(
	module: {
		readonly name: string;
		readonly layer: string;
		readonly path: string;
	},
	servicePath: string,
): string | undefined {
	const source = [servicePath, placeUnder("source", "service")]
		.filter((p) => p !== "")
		.join("/");
	if (!module.path.startsWith(`${source}/`)) return undefined;
	const under = module.path.slice(source.length + 1);
	for (const part of GENERATED_PARTS) {
		if (part.layer !== module.layer) continue;
		const [head, hole] = part.path.split("<client>");
		const client =
			hole === undefined
				? under === part.path
					? ""
					: undefined
				: under.startsWith(head ?? "") &&
						!under.slice(head?.length).includes("/")
					? under.slice(head?.length)
					: undefined;
		if (client === undefined || (hole !== undefined && client === "")) continue;
		const name = part.name.replace("<Client>", capitalised(client));
		if (name === module.name)
			return part.purpose.replaceAll("<client>", client);
	}
	return undefined;
}

export const purposeMissing = (module: {
	readonly layer: string;
	readonly purpose?: string | undefined;
}): boolean => isPlatform(module) && (module.purpose ?? "").trim() === "";
