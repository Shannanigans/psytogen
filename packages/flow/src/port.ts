import { type Config, Effect } from "effect";
import { environmentConfigProvider } from "./config.js";

type Member = (...args: never[]) => Effect.Effect<unknown, unknown, never>;

export type Members<P> = { readonly [K in keyof P]: Member };

export type Port<P extends Members<P>> = {
	readonly name: string;
	readonly contract: (adapter: P) => Effect.Effect<void, unknown>;
};

export type Adapter<P extends Members<P>> = {
	readonly port: Port<P>;
	readonly name: string;
	readonly make: () => P;
};

export const port = <P extends Members<P>>(
	name: string,
	contract: (adapter: P) => Effect.Effect<void, unknown>,
): Port<P> => ({ name, contract });

export const adapter = <P extends Members<P>>(
	of: Port<P>,
	name: string,
	make: () => P,
): Adapter<P> => ({ port: of, name, make });

export const bind = <P extends Members<P>>(
	of: Port<P>,
	adapters: Readonly<Record<string, Adapter<P>>>,
	chosen: Config.Config<string>,
): P => {
	const made = new Map<string, P>();
	const refused = (why: string) =>
		Effect.die(
			new Error(
				`the port ${of.name} ${why}; next: choose one of ${Object.keys(adapters).join(", ")}`,
			),
		);
	const answering = chosen.parse(environmentConfigProvider).pipe(
		Effect.catch((error) => {
			const key = /at \[([^\]]*)\]/.exec(error.message)?.[1];
			return refused(
				`has no adapter chosen: ${key ?? "its config value"} is unset`,
			);
		}),
		Effect.flatMap((name) =>
			Effect.suspend(() => {
				const held = made.get(name);
				if (held !== undefined) return Effect.succeed(held);
				const named = Object.hasOwn(adapters, name)
					? adapters[name]
					: undefined;
				if (named === undefined) {
					return refused("has no adapter by the name its config value holds");
				}
				const answer = named.make();
				made.set(name, answer);
				return Effect.succeed(answer);
			}),
		),
	);
	return new Proxy({} as P, {
		get: (_, member) =>
			typeof member === "symbol" || member === "then"
				? undefined
				: (...args: never[]) =>
						Effect.flatMap(answering, (answer) => {
							const call = answer[member as keyof P];
							return typeof call === "function"
								? (call as Member)(...args)
								: refused(`has no member "${member}"`);
						}),
	});
};
