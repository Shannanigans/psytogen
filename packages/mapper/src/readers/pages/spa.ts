import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { JSXAttribute, JSXOpeningElement } from "oxc-parser";
import type { Access } from "../../vocabulary.js";
import { type AnyNode, isNode, listFiles, parse, unwrap } from "../syntax.js";
import { PageCalls } from "./calls.js";
import { Helpers, helperImports, type RoutePath } from "./helper.js";
import type { PageReading, ReadPage } from "./rule.js";

const FORM =
	"an spa page's route is <Route path={urls.<name>(…)} element={…} />, the path <name> returns in the back end's src/paths/<client>.ts beginning with /";

function isRoute(opening: JSXOpeningElement): boolean {
	const name = opening.name;
	if (name.type === "JSXIdentifier") return name.name === "Route";
	if (name.type === "JSXMemberExpression")
		return name.property.name === "Route";
	return false;
}

function attribute(
	opening: JSXOpeningElement,
	name: string,
): JSXAttribute | undefined {
	return opening.attributes.find(
		(a): a is JSXAttribute =>
			a.type === "JSXAttribute" &&
			a.name.type === "JSXIdentifier" &&
			a.name.name === name,
	);
}

export function readSpaPages(
	root: string,
	client: string,
	paths: string,
	reading: PageReading,
): ReadPage[] {
	const pages: ReadPage[] = [];
	const helpers = new Helpers(root, paths, reading);
	const calls = new PageCalls(root, client, reading);
	for (const file of listFiles(root, client, ["**/*.tsx"])) {
		const text = readFileSync(join(root, file), "utf8");
		if (!text.includes("<Route")) continue;
		const source = parse(root, file);
		const imports = helperImports(source);
		const found: ({
			node: AnyNode;
			access?: Access;
			module?: string;
		} & RoutePath)[] = [];

		const elementOf = (
			opening: JSXOpeningElement,
		): (JSXOpeningElement & { selfClosing?: boolean }) | "none" | "unknown" => {
			const element = attribute(opening, "element");
			if (element === undefined) return "none";
			const value: unknown =
				element.value?.type === "JSXExpressionContainer"
					? unwrap(element.value.expression)
					: element.value;
			if (!isNode(value) || value.type !== "JSXElement") return "unknown";
			return (
				value as unknown as {
					openingElement: JSXOpeningElement & { selfClosing?: boolean };
				}
			).openingElement;
		};

		const ownGuard = (
			opening: JSXOpeningElement,
		): Access | "none" | "plain" | "unknown" => {
			const opened = elementOf(opening);
			if (typeof opened === "string") return opened;
			const name = opened.name;
			if (name.type !== "JSXIdentifier") return "unknown";
			const guard = reading.accesses.component(
				source.file,
				source.text.slice(name.start, name.end),
			);
			if (guard !== undefined) return guard;
			return opened.selfClosing === true ? "plain" : "unknown";
		};

		const moduleOf = (opening: JSXOpeningElement): string | undefined => {
			const opened = elementOf(opening);
			if (typeof opened === "string" || opened.name.type !== "JSXIdentifier")
				return undefined;
			const imported = imports.get(opened.name.name);
			return imported?.specifier.startsWith(".") === true
				? reading.resolve(source.file, imported.specifier)
				: undefined;
		};

		const pathOf = (
			opening: JSXOpeningElement,
		): RoutePath | null | undefined => {
			const path = attribute(opening, "path");
			if (path === undefined && attribute(opening, "index") === undefined) {
				return null;
			}
			const read =
				path?.value?.type === "JSXExpressionContainer"
					? helpers.resolve(source, imports, path.value.expression)
					: undefined;
			if (read?.path.startsWith("/") === true) return read;
			reading.unread(source, opening, FORM);
			return undefined;
		};

		const descend = (
			value: unknown,
			guards: readonly (Access | "unknown")[],
		): void => {
			if (Array.isArray(value)) {
				for (const item of value) descend(item, guards);
				return;
			}
			if (!isNode(value)) return;
			if (value.type === "JSXElement") {
				const element = value as unknown as {
					openingElement: JSXOpeningElement;
					children: unknown[];
				};
				const opening = element.openingElement;
				if (isRoute(opening)) {
					const path = pathOf(opening);
					if (path === undefined) return;
					descend(opening, guards);
					const offered = ownGuard(opening);
					const guard =
						offered === "none" || offered === "plain" ? undefined : offered;
					const nearest = guard ?? guards[guards.length - 1] ?? "anyone";
					if (path !== null) {
						const module = offered === "plain" ? moduleOf(opening) : undefined;
						found.push({
							node: opening as unknown as AnyNode,
							...path,
							...(nearest === "unknown" ? {} : { access: nearest }),
							...(module === undefined ? {} : { module }),
						});
					}
					descend(
						element.children,
						offered === "none"
							? guards
							: [...guards, offered === "plain" ? "unknown" : offered],
					);
					return;
				}
			}
			for (const [key, child] of Object.entries(value)) {
				if (key !== "parent" && typeof child === "object" && child !== null) {
					descend(child, guards);
				}
			}
		};
		descend(source.program, []);

		found.sort((a, b) => a.node.start - b.node.start);
		for (const { name, path, resolved, access, module } of found) {
			reading.route(source.file, path);
			const called = module === undefined ? undefined : calls.of(module);
			const files = module === undefined ? undefined : calls.filesOf(module);
			pages.push({
				kind: "page",
				name,
				client,
				path,
				reads: [],
				tools: [],
				resolved,
				...(access === undefined ? {} : { access }),
				...(called === undefined ? {} : { calls: called }),
				...(files === undefined ? {} : { files }),
			});
		}
	}
	return pages;
}
