import { readFileSync } from "node:fs";
import { join, posix } from "node:path";
import { resolveImport } from "../checker.js";
import { compareText } from "../tree.js";
import type { UnreadText } from "./prisma.js";
import { cachedBy, TEST_FILE } from "./shapes.js";
import {
	asCall,
	asObject,
	ENGINE,
	identifierName,
	keyName,
	literalText,
	staticMember,
} from "./syntax.js";
import { HOLE, type TemplateSighting, templates } from "./templates.js";
import type { ReaderUnit } from "./unit.js";
import { eachExportCall, firstLineOf, moduleFiles } from "./walk.js";

export const TEMPLATE_FORM =
	'a template is export const <name> = template({ name: "<name>", slots: Schema.Struct({ … }), text: "…" }), in its directory <templates root>/<name>/';

export const templateCalls: ReaderUnit = {
	name: "template-calls",
	read(input) {
		const answer = templates.read(input);
		const { root, tree } = input;
		const inModules = moduleFiles(input);
		const { sourceOf, bindingsOf } = inModules;
		const files = inModules.files.filter((f) => !TEST_FILE.test(f));
		const texts = new Map<string, string>();
		const textOf = (file: string) =>
			cachedBy(texts, file, () => readFileSync(join(root, file), "utf8"));
		const sighted = new Map(
			(answer.reading.templates ?? []).map((t) => [t.directory, t]),
		);
		const unresolved: UnreadText[] = [...answer.reading.unresolved];
		const read: { sighting: TemplateSighting; exported: string }[] = [];
		const withCall = new Set<string>();

		for (const file of files) {
			const text = textOf(file);
			if (!text.includes(ENGINE) || !/\btemplate\b/.test(text)) continue;
			const b = bindingsOf(file);
			const source = sourceOf(file);
			eachExportCall(source, b, ENGINE, (call, called, bound) => {
				if (called !== "template") return;
				const local = bound ?? "";
				const exported = b.exported.get(local) === local;
				const properties =
					(call.arguments as unknown[]).length === 1
						? (asObject((call.arguments as unknown[])[0])?.properties ?? [])
						: [];
				const fields = new Map(
					properties.flatMap((p) =>
						p.type === "Property" ? [[keyName(p), p.value] as const] : [],
					),
				);
				const name = literalText(fields.get("name"));
				const struct = asCall(fields.get("slots"));
				const member = staticMember(struct?.callee);
				const slots =
					b.imports.get(identifierName(member?.object) ?? "")?.specifier ===
						"effect" &&
					identifierName(member?.object) === "Schema" &&
					identifierName(member?.property) === "Struct" &&
					struct?.arguments.length === 1
						? asObject(struct.arguments[0])?.properties.map((p) =>
								p.type === "Property" ? keyName(p) : undefined,
							)
						: undefined;
				const written = literalText(fields.get("text"));
				withCall.add(posix.dirname(file));
				const sighting = sighted.get(posix.dirname(file));
				if (
					!exported ||
					properties.length !== 3 ||
					fields.size !== 3 ||
					name === undefined ||
					slots === undefined ||
					slots.some((s) => s === undefined) ||
					written === undefined ||
					sighting?.name !== name ||
					sighting.file !== undefined
				) {
					unresolved.push({
						file,
						text: `${TEMPLATE_FORM}: ${firstLineOf(source, call)}`,
					});
					return;
				}
				sighting.file = file;
				sighting.slots = slots as string[];
				sighting.holes = [
					...new Set([...written.matchAll(HOLE)].map((m) => m[1] as string)),
				].sort(compareText);
				read.push({ sighting, exported: local });
			});
		}

		for (const { sighting, exported } of read) {
			sighting.importedBy = files
				.filter(
					(file) =>
						file !== sighting.file &&
						textOf(file).includes(exported) &&
						[...bindingsOf(file).imports.values()].some(
							(i) =>
								i.form === "named" &&
								!i.typeOnly &&
								i.name === exported &&
								resolveImport(tree, file, i.specifier) === sighting.file,
						),
				)
				.sort(compareText);
		}
		for (const t of sighted.values()) {
			if (withCall.has(t.directory)) continue;
			unresolved.push({ file: t.directory, text: `${TEMPLATE_FORM}: no call` });
		}
		unresolved.sort(
			(a, b) => compareText(a.file, b.file) || compareText(a.text, b.text),
		);
		return {
			...answer,
			reading: { ...answer.reading, unresolved },
		};
	},
};
