import { place } from "@psytogen/mapper";
import {
	by,
	type InsertOutcome,
	joinedImport,
	joinedImports,
	type PlannedInsertion,
	type Served,
} from "./write.js";

export const HOOKS = place("hooks");

export const ROLES = place("roles");

export const ASK = "ask whoever runs this project to let you";

export const ROLES_FROM_MODULE = "../../providers/procedures/roles.ts";

const ROLE_MAX = 16;

export function roleNameProblem(role: string): string | undefined {
	if (!/^[a-z][A-Za-z0-9]*$/.test(role)) {
		return `the role name "${role}" must start with a lower-case letter and hold only letters and digits`;
	}
	if (role.length > ROLE_MAX) {
		return `the role name "${role}" is longer than ${ROLE_MAX} characters`;
	}
	const constant = roleConstant(role);
	if (constant === "ROLES" || /(^|_)REFUSED$/.test(constant)) {
		return `the role name "${role}" is refused: its name in roles.ts, ${constant}, is ${constant === "ROLES" ? "the list of roles there" : "a rule's words, which a module's rule.ts declares"}; give the role another name`;
	}
	return undefined;
}

export function roleConstant(role: string): string {
	return role.replace(/[A-Z]/g, (letter) => `_${letter}`).toUpperCase();
}

export function roleHeld(constant: string, text: string): string | undefined {
	const role = new RegExp(
		`^export const ${constant} = (["'])([^"'\\n]*)\\1;?$`,
		"m",
	).exec(text)?.[2];
	return role !== undefined && roleConstant(role) === constant
		? role
		: undefined;
}

export function roleRule(role: string): string {
	return `holds${role.charAt(0).toUpperCase()}${role.slice(1)}`;
}

export function roleRefused(role: string): string {
	return `HOLDS_${roleConstant(role)}_REFUSED`;
}

export type RoleInsertion = PlannedInsertion & {
	file: string;
	anchor: string;
	lines: string[];
};

export type RoleInserted = {
	file: string;
	anchor: string;
	lines: string[];
	outcome: InsertOutcome;
};

export function roleInsertions(role: string): RoleInsertion[] {
	const name = roleConstant(role);
	return [
		{
			file: ROLES,
			anchor: "roles",
			lines: [`export const ${name} = "${role}";`],
			key: by.declared(name),
		},
		{
			file: ROLES,
			anchor: "role-list",
			lines: [`${name},`],
			key: by.element(name),
		},
	];
}

export function hasRoleRuleInsertions(
	file: string,
	held: string | undefined,
	ruleName: string,
	roleName: string,
	lines: string[],
): RoleInsertion[] {
	const asked: Served = { anchor: "rules", key: by.declared(ruleName) };
	const roleImport = joinedImport(
		held,
		"role-imports",
		roleName,
		ROLES_FROM_MODULE,
	);
	return [
		{ file, ...roleImport, usedBy: [asked] },
		...joinedImports(
			file,
			held,
			"rule-imports",
			["hasRole", "rule"].map((name) => [name, [asked]] as const),
			"@psytogen/flow",
		),
		{ file, anchor: "rules", lines, key: asked.key },
	];
}

export function roleRuleInsertions(
	role: string,
	file: string,
	held: string | undefined,
): RoleInsertion[] {
	const name = roleConstant(role);
	return hasRoleRuleInsertions(file, held, roleRule(role), name, [
		"",
		`export const ${roleRule(role)} = rule(hasRole(${name}));`,
		"",
		`export const ${roleRefused(role)} = {`,
		`\treason: \`this service is for a person holding the role \${${name}}\`,`,
		'\tnext: "ask an admin for the role",',
		"};",
	]);
}
