import type { Listed } from "./registration.js";

export type Retention = {
	readonly kind: string;
	readonly days: number;
};

const PERIOD = /^([1-9]\d{0,4}) days$/;

export function retention(stated: {
	readonly kind: string;
	readonly after: `${number} days`;
}): Retention {
	const days = PERIOD.exec(stated.after)?.[1];
	if (days === undefined) {
		throw new Error(
			`the retention of ${stated.kind}: "${stated.after}" is no period: write whole days from 1, as "365 days"`,
		);
	}
	return { kind: stated.kind, days: Number(days) };
}

export interface StreamKinds {
	readonly flows: readonly string[];
	readonly entities: readonly string[];
}

export const streamKinds = (registrations: readonly Listed[]): StreamKinds => ({
	flows: registrations.flatMap(({ flows }) => flows.map(({ name }) => name)),
	entities: registrations.flatMap(
		({ facts }) => facts?.entityId?.("").split(":", 1)[0] ?? [],
	),
});

const NAMES =
	"name an entry of holdings.ts, a flow or an agent type, as Order.fulfil, or an entity, as Order";

export const kindProblem = (
	kind: string,
	entries: Readonly<Record<string, { readonly stays?: string }>>,
	streams?: StreamKinds,
): string | undefined => {
	if (Object.hasOwn(entries, kind)) return entries[kind]?.stays;
	if (streams === undefined) return undefined;
	return [...streams.flows, ...streams.entities].includes(kind)
		? undefined
		: `it names nothing this project holds: ${NAMES}`;
};
