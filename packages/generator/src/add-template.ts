import type { Formatting } from "./add-module.js";
import { MODULES, moduleNameProblem, needsModule } from "./add-module.js";
import { definerNameProblem } from "./add-service.js";
import { fit } from "./templates.js";
import { type WriteResult, writeTree } from "./write.js";

export type AddTemplateOptions = Formatting & { module: string; name: string };

export function templatePath(module: string, name: string): string {
	return `${MODULES}/${module}/templates/${name}/${name}.ts`;
}

export function templateText(name: string): string {
	return `${[
		'import { template } from "@psytogen/flow";',
		'import { Schema } from "effect";',
		"",
		`export const ${name} = template({`,
		`\tname: "${name}",`,
		"\tslots: Schema.Struct({ name: Schema.String }),",
		'\ttext: "Hello {{name}}.\\n",',
		"});",
	].join("\n")}\n`;
}

export function templateTestText(name: string): string {
	return `${[
		'import { expect, test } from "vitest";',
		`import { ${name} } from "./${name}.ts";`,
		"",
		'test("the template fills each hole from its slot", () => {',
		...fit(`\texpect(${name}.render({ name: "Ada" })).toBe("Hello Ada.\\n");`, [
			`\texpect(${name}.render({ name: "Ada" })).toBe(`,
			'\t\t"Hello Ada.\\n",',
			"\t);",
		]),
		"});",
	].join("\n")}\n`;
}

export function templateOptionsProblem(
	options: AddTemplateOptions,
): string | undefined {
	return (
		moduleNameProblem(options.module, options) ??
		definerNameProblem("template", options.name, options)
	);
}

export function addTemplate(
	root: string,
	options: AddTemplateOptions,
): WriteResult {
	const problem = templateOptionsProblem(options);
	if (problem !== undefined) throw new Error(problem);
	const { module, name } = options;
	needsModule(root, "add template", module);
	const path = templatePath(module, name);
	return writeTree(root, {
		[path]: templateText(name),
		[path.replace(/\.ts$/, ".test.ts")]: templateTestText(name),
	});
}
