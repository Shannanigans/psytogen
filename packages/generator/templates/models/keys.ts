import { apiKeyProblem } from "@psytogen/model";
import { type Config, Option, type Redacted } from "effect";
import { environment, needs, readConfig, unset } from "../env/env.ts";

const USED = new Map<unknown, () => unknown>();

const SAID = new Set<string>();

let naming = false;

class KeyUnset extends Error {
	readonly variable: string;
	constructor(variable: string) {
		super(`${variable} is not set`);
		this.variable = variable;
	}
}

export function use(adapter: unknown, ask: () => unknown): void {
	USED.set(adapter, ask);
}

export function used(adapter: unknown): boolean {
	return USED.has(adapter);
}

export function keyed<A extends readonly unknown[], R>(
	key: Readonly<
		Record<string, Config.Config<Option.Option<Redacted.Redacted<string>>>>
	>,
	development: (...args: A) => R,
	asked: (apiKey: Redacted.Redacted<string>) => (...args: A) => R,
): (...args: A) => R {
	return (...args) => {
		const [entry] = Object.entries(key);
		if (entry === undefined) throw new Error("models: keyed is given no key");
		const [variable, config] = entry;
		if (naming) throw new KeyUnset(variable);
		const held = readConfig(config);
		if (Option.isSome(held)) {
			const problem = apiKeyProblem(held.value);
			if (problem !== undefined) {
				throw new Error(`models: ${variable} is refused: ${problem}`);
			}
			return asked(held.value)(...args);
		}
		if (environment() !== "development") throw new KeyUnset(variable);
		if (!SAID.has(variable)) {
			SAID.add(variable);
			process.stderr.write(
				`models: ${variable} is not set, so under NODE_ENV=development the development model or embedder answers for it: no real model, deterministic, offline and free\n`,
			);
		}
		return development(...args);
	};
}

export function answering<R>(ask: () => R): R {
	try {
		return ask();
	} catch (error) {
		throw error instanceof KeyUnset ? new Error(unset(error.variable)) : error;
	}
}

export function announce(): void {
	for (const ask of USED.values()) answering(ask);
}

needs(() => {
	if (naming) return [];
	naming = true;
	try {
		return [...USED.values()].flatMap((ask) => {
			try {
				ask();
				return [];
			} catch (error) {
				return error instanceof KeyUnset ? [error.variable] : [];
			}
		});
	} finally {
		naming = false;
	}
});
