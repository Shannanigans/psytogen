import { Data, type Schema } from "effect";

type TextSlots = Schema.Top & {
	readonly Type: { readonly [slot: string]: string };
};

export type Template<S extends TextSlots> = {
	readonly name: string;
	readonly slots: S;
	readonly text: string;
	readonly render: (values: Required<S["Type"]>) => string;
};

export class HoleUnfilled extends Data.TaggedError("HoleUnfilled")<{
	readonly template: string;
	readonly slot: string;
	readonly reason: "no value" | "not text";
}> {
	override get message(): string {
		return this.reason === "no value"
			? `the template ${this.template} has no value for {{${this.slot}}}; next: give its slot ${this.slot} a value`
			: `the template ${this.template} has a value for {{${this.slot}}} that is not text; next: give its slot ${this.slot} a string`;
	}
}

const HOLE = /\{\{(\w+)\}\}/g;

export const template = <S extends TextSlots>(definition: {
	readonly name: string;
	readonly slots: S;
	readonly text: string;
}): Template<S> => ({
	name: definition.name,
	slots: definition.slots,
	text: definition.text,
	render: (values) =>
		definition.text.replace(HOLE, (_, slot: string) => {
			const given = (values ?? {}) as Record<string, unknown>;
			const value = Object.hasOwn(given, slot) ? given[slot] : undefined;
			if (typeof value === "string") return value;
			throw new HoleUnfilled({
				template: definition.name,
				slot,
				reason: value === undefined || value === null ? "no value" : "not text",
			});
		}),
});
