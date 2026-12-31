import { Unavailable } from "@psytogen/flow";
import type { Page } from "@psytogen/mapper/declare";
import { Effect } from "effect";
import { describe, expect, test } from "vitest";
import { type DeclaredPage, declaredPages } from "./declared.ts";
import {
	Destinations,
	destinationOf,
	NOT_A_DESTINATION,
	navigate,
	navigationOf,
} from "./navigate.ts";
import * as declarations from "./pages.ts";
import { URLS } from "./urls.ts";

const declared: Readonly<Record<string, Page>> = declarations;

const pagesOf = (...pages: DeclaredPage[]) =>
	new Map(pages.map((page) => [page.name, page]));

const HOME: DeclaredPage = { name: "/", path: "/", reads: [], tools: [] };
const ORDER: DeclaredPage = {
	name: "/orders/:id",
	path: "/orders/:id",
	reads: ["Order"],
	tools: [],
};
const PAGES = pagesOf(ORDER, HOME);

const to = (
	pages: ReadonlyMap<string, DeclaredPage>,
	page: string,
	id?: string,
) => destinationOf(pages, id === undefined ? { page } : { page, id });

describe("navigate", () => {
	test("a declared page's address: its path, the id filling its :id as one segment, encoded", () => {
		expect(to(PAGES, "/orders/:id", "o-1")).toEqual({
			page: "/orders/:id",
			id: "o-1",
			path: "/orders/o-1",
		});
		expect(to(PAGES, "/")).toEqual({ page: "/", path: "/" });
		expect(
			to(PAGES, "/orders/:id", "../../admin?x=1#y//evil.example"),
		).toMatchObject({
			path: "/orders/..%2F..%2Fadmin%3Fx%3D1%23y%2F%2Fevil.example",
		});
	});

	test("a page no declaration names is refused, never repeated, the declared pages named in the order of their names; an address is never taken", () => {
		for (const page of [
			"/admin",
			"https://evil.example/",
			"//evil.example",
			"javascript:alert(1)",
			"/orders/o-1",
		]) {
			const refused = to(PAGES, page, "o-1");
			expect(refused).toEqual(
				new Unavailable(
					NOT_A_DESTINATION.undeclared,
					NOT_A_DESTINATION.declared(["/", "/orders/:id"]),
				),
			);
			expect(JSON.stringify(refused)).not.toContain(page);
		}
	});

	test("an id is refused where the page takes none, asked for where it takes one, and refused empty, . or ..", () => {
		expect(to(PAGES, "/", "7")).toMatchObject({
			reason: NOT_A_DESTINATION.takesNone("/"),
		});
		expect(to(PAGES, "/orders/:id")).toMatchObject({
			reason: NOT_A_DESTINATION.needsId("/orders/:id"),
		});
		for (const id of ["", ".", ".."]) {
			expect(to(PAGES, "/orders/:id", id)).toMatchObject({
				reason: NOT_A_DESTINATION.badId,
			});
		}
	});

	test("a declaration whose path the application does not own, or that holds a parameter but :id, is no destination: its path is never answered", () => {
		for (const path of [
			"//evil.example",
			"https://evil.example/",
			"/\\evil.example",
			"/\t/evil.example",
			"/files/*",
			"/a/:slug",
			"/a/:id/:id",
			"/a?b",
		]) {
			const page = { name: "/odd", path, reads: [], tools: [] };
			expect(to(pagesOf(page), "/odd", "x")).toEqual(
				new Unavailable(
					NOT_A_DESTINATION.unreachable("/odd"),
					NOT_A_DESTINATION.another,
				),
			);
		}
	});

	test("every page this project declares is a destination at its own path or refused, never another address; with no pages handed it, navigate answers that nobody follows", async () => {
		for (const page of declaredPages.values()) {
			for (const input of [{ page: page.name, id: "x" }, { page: page.name }]) {
				const answer = await Effect.runPromise(
					navigate
						.run(input)
						.pipe(Effect.provideService(Destinations, declaredPages)),
				);
				if (!(answer instanceof Unavailable)) {
					expect(answer.path).toBe(page.path.replace(":id", "x"));
				}
			}
		}
		expect(
			await Effect.runPromise(navigate.run({ page: "/", id: "x" })),
		).toEqual(
			new Unavailable(NOT_A_DESTINATION.nobody, NOT_A_DESTINATION.inWords),
		);
	});

	test("each page pages.ts declares is a destination at its client's url of its name, the path its route is written with", () => {
		for (const page of Object.values(declared)) {
			const path = URLS[page.client]?.[page.name]?.(":id");
			expect(path, `${page.client} ${page.name}`).toBeDefined();
			expect(declaredPages.get(path ?? "")).toEqual({
				name: path,
				path,
				reads: page.reads,
				tools: page.tools,
			});
		}
	});

	test("navigationOf: a completed call of navigate sends the person to the path it answered, never to its input; another tool's answer, a refused call, any other fact and a path not the application's own send nobody", () => {
		const called = (name: string, output: unknown, input: unknown = {}) => ({
			kind: "step_completed",
			payload: {
				type: "step_completed",
				step: `turn-1-1/${name}`,
				result: { type: "tool_called", name, input, output },
			},
		});
		expect(
			navigationOf(
				called(
					navigate.name,
					{ page: "/orders/:id", id: "o-1", path: "/orders/o-1" },
					{ page: "/elsewhere", path: "/elsewhere" },
				),
			),
		).toBe("/orders/o-1");
		for (const name of ["get", "delegate", "describe"]) {
			expect(navigationOf(called(name, { path: "/orders/o-1" }))).toBe(
				undefined,
			);
		}
		expect(
			navigationOf({
				kind: "step_completed",
				payload: {
					type: "step_completed",
					result: {
						type: "tool_unavailable",
						name: navigate.name,
						reason: "r",
						next: "n",
					},
				},
			}),
		).toBeUndefined();
		expect(
			navigationOf({
				kind: "step_started",
				payload: {
					type: "step_started",
					result: called(navigate.name, { path: "/x" }).payload.result,
				},
			}),
		).toBeUndefined();
		for (const path of [
			"//evil.example",
			"/\\evil.example",
			"/\t/evil.example",
			"/\n/evil.example",
			"https://evil.example/",
			"orders/o-1",
			"",
			7,
		]) {
			expect(navigationOf(called(navigate.name, { path }))).toBeUndefined();
		}
		expect(navigationOf(called(navigate.name, undefined))).toBeUndefined();
	});
});
