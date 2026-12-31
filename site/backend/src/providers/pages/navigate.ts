import {
	type Fact,
	flowFactOf,
	tool,
	type Unavailable,
	unavailable,
} from "@psytogen/flow";
import { Context, Effect, Option, Schema } from "effect";
import type { DeclaredPage } from "./declared.ts";

export class Destinations extends Context.Service<
	Destinations,
	ReadonlyMap<string, DeclaredPage>
>()("Pages/Destinations") {}

export interface Destination {
	readonly page: string;
	readonly id?: string;
	readonly path: string;
}

/** A name no declaration holds is never repeated: the model chose it, and what it reads can steer it. */
export const NOT_A_DESTINATION = {
	undeclared: "the page you named is not one this application declares",
	declared: (pages: readonly string[]) =>
		`name one of its pages, as you were told them: ${pages.join(", ")}`,
	unreachable: (page: string) =>
		`the page ${page} has a path navigate cannot fill`,
	another: "name another page",
	needsId: (page: string) => `the page ${page} opens one record`,
	giveId: "give the id of the record to open there",
	takesNone: (page: string) => `the page ${page} takes no id`,
	noId: "call navigate again with no id",
	badId: "an id is one part of an address: it is never empty, . or ..",
	ownId: "give the record's own id",
	nobody: "no person follows this conversation to a page",
	inWords: "answer in words",
};

const own = (path: string): boolean =>
	/^\/(?![/\\])/.test(path) && !/[\t\n\r]/.test(path);

const fillable = (path: string): boolean =>
	own(path) &&
	path.split("/").every((part) => part === ":id" || !/[:*?#\\]/.test(part)) &&
	path.split("/").filter((part) => part === ":id").length <= 1;

export const destinationOf = (
	pages: ReadonlyMap<string, DeclaredPage>,
	{ page, id }: { readonly page: string; readonly id?: string | undefined },
): Destination | Unavailable => {
	const declared = pages.get(page);
	if (declared === undefined) {
		return unavailable(
			NOT_A_DESTINATION.undeclared,
			NOT_A_DESTINATION.declared([...pages.keys()].sort()),
		);
	}
	if (!fillable(declared.path)) {
		return unavailable(
			NOT_A_DESTINATION.unreachable(declared.name),
			NOT_A_DESTINATION.another,
		);
	}
	const parts = declared.path.split("/");
	if (!parts.includes(":id")) {
		return id === undefined
			? { page: declared.name, path: declared.path }
			: unavailable(
					NOT_A_DESTINATION.takesNone(declared.name),
					NOT_A_DESTINATION.noId,
				);
	}
	if (id === undefined) {
		return unavailable(
			NOT_A_DESTINATION.needsId(declared.name),
			NOT_A_DESTINATION.giveId,
		);
	}
	if (id === "" || id === "." || id === "..") {
		return unavailable(NOT_A_DESTINATION.badId, NOT_A_DESTINATION.ownId);
	}
	return {
		page: declared.name,
		id,
		path: parts
			.map((part) => (part === ":id" ? encodeURIComponent(id) : part))
			.join("/"),
	};
};

export const navigate = tool({
	name: "navigate",
	description:
		"Takes the person to one page of this application: the page by its name as you were told it (such as /orders/:id) and, for a page that opens one record, that record's id. The chat the person wrote from moves there.",
	input: Schema.Struct({
		page: Schema.String,
		id: Schema.optional(Schema.String),
	}),
	run: (input) =>
		Effect.map(Effect.serviceOption(Destinations), (pages) =>
			Option.isNone(pages)
				? unavailable(NOT_A_DESTINATION.nobody, NOT_A_DESTINATION.inWords)
				: destinationOf(pages.value, input),
		),
});

export const navigationOf = (
	fact: Pick<Fact, "kind" | "payload">,
): string | undefined => {
	const read = flowFactOf(fact);
	const call = read?.kind === "step_completed" ? read.call : undefined;
	if (call?.ran !== true || call.name !== navigate.name) return undefined;
	const { path } = (call.output ?? {}) as { readonly path?: unknown };
	return typeof path === "string" && own(path) ? path : undefined;
};
