import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import {
	type AddCommandResult,
	addCommand,
	commandPlan,
} from "./add-command.js";
import { gatewayPath } from "./add-gateway.js";
import { DECLARATION, type Formatting, MODULES } from "./add-module.js";
import { servicePath, serviceTestPath } from "./add-service.js";
import { HOOKS, hasRoleRuleInsertions } from "./roles.js";
import { readTemplates, templateDirectory } from "./templates.js";
import {
	checkAnchors,
	insertAtAnchor,
	readerOf,
	shownOf,
	wantedOf,
	writeTree,
} from "./write.js";

const sorted = (paths: Iterable<string>): string[] =>
	[...new Set(paths)].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

const RULES = `${MODULES}/Auth/rule.ts`;

function adminRuleLines(held: string | undefined) {
	const set = readTemplates(templateDirectory("provisioning"));
	return (
		[
			["maySetRole", "rule.ts"],
			["mayListUsers", "users-rule.ts"],
		] as const
	).flatMap(([name, file]) =>
		hasRoleRuleInsertions(RULES, held, name, "ADMIN", [
			"",
			...(set[file] as string).replace(/\n$/, "").split("\n"),
		]),
	);
}

export function addProvisioning(
	root: string,
	formatting: Formatting = {},
): AddCommandResult {
	const at = (path: string) => join(root, ...path.split("/"));
	if (!existsSync(at(DECLARATION))) {
		throw new Error(
			`add provisioning needs ${DECLARATION} under the root, as psytogen new writes it`,
		);
	}
	if (!existsSync(at(HOOKS))) {
		throw new Error(
			"add provisioning needs a project with sign-in: this one was written --no-auth, so it has no users to provision",
		);
	}
	if (!existsSync(at(RULES))) {
		throw new Error(
			`add provisioning is refused, nothing written: ${RULES} is absent, where maySetRole is inserted; Auth's rule.ts as psytogen new writes it holds the anchors`,
		);
	}
	const held = readFileSync(at(RULES), "utf8");
	const reader = readerOf("add provisioning", root);
	const roleInsertions = adminRuleLines(held);
	const planned = wantedOf(reader, roleInsertions);
	checkAnchors("add provisioning", root, {}, planned);
	const set = readTemplates(templateDirectory("provisioning"));
	const own: Record<string, string> = {
		[servicePath("Auth", "setRole")]: set["service.ts"] as string,
		[servicePath("Auth", "provision")]: set["provision.ts"] as string,
		[serviceTestPath("Auth", "provision")]: set["provision.test.ts"] as string,
		[gatewayPath("Auth", "credential")]: set["credential.ts"] as string,
		[serviceTestPath("Auth", "setRole")]: set["service.test.ts"] as string,
		[servicePath("Auth", "users")]: set["users.ts"] as string,
		[serviceTestPath("Auth", "users")]: set["users.test.ts"] as string,
		[`${MODULES}/Auth/users.ts`]: set["users-read.ts"] as string,
		"backend/test/integrated/Auth.users.test.ts": set[
			"users.integrated.test.ts"
		] as string,
		"backend/test/integrated/Auth.provision.test.ts": set[
			"integrated.test.ts"
		] as string,
		"backend/test/integrated/Auth.setRole.test.ts": set[
			"service.integrated.test.ts"
		] as string,
	};
	const provision = {
		...formatting,
		module: "Auth",
		name: "provision",
		template: "provisioning" as const,
		add: "add provisioning",
	};
	const setRole = {
		...formatting,
		module: "Auth",
		name: "setRole",
		offers: "setRole",
		add: "add provisioning",
	};
	const users = {
		...formatting,
		module: "Auth",
		name: "users",
		offers: "users",
		add: "add provisioning",
	};
	commandPlan(root, provision, own);
	commandPlan(root, setRole, own);
	commandPlan(root, users, own);
	const files = writeTree(root, own);
	const insertions = planned.map((i) => ({
		...shownOf(i),
		outcome: insertAtAnchor(at(i.file), i.anchor, i.lines, i.key),
	}));
	const commands = [
		addCommand(root, provision),
		addCommand(root, setRole),
		addCommand(root, users),
	];
	const written = sorted([
		...files.written,
		...commands.flatMap((each) => each.written),
	]);
	return {
		written,
		skipped: sorted(
			[...files.skipped, ...commands.flatMap((each) => each.skipped)].filter(
				(path) => !written.includes(path),
			),
		),
		insertions: [...insertions, ...commands.flatMap((each) => each.insertions)],
		byHand: sorted(commands.flatMap((each) => each.byHand)),
	};
}
