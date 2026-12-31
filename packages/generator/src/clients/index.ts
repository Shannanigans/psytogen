import {
	AT_ROOT,
	BASE_FORM,
	BASE_SHAPE,
	baseIn,
	type ClientForm,
	webProvider,
} from "@psytogen/mapper";
import { DECLARATION, SOURCE } from "../add-module.js";
import { type Declaration, readerOf } from "../write.js";
import { CLIENTS, type ClientKind, clientDirectory } from "./kind.js";
import { spa } from "./spa.js";
import { ssr } from "./ssr.js";

export * from "./kind.js";

export const KINDS: readonly ClientKind[] = [spa, ssr];

export const KIND_FORMS: readonly ClientForm[] = KINDS.map((kind) => kind.form);

export function kindOf(form: string): ClientKind | undefined {
	return KINDS.find((kind) => kind.form === form);
}

export function formsList(): string {
	return KIND_FORMS.join(", ");
}

export function clientFormProblem(
	option: string,
	form: string,
): string | undefined {
	return kindOf(form) === undefined
		? `${option} ${form}: no such client form; the forms are ${formsList()}`
		: undefined;
}

const RESERVED = ["backend", "client", "compose", "modulePaths"];

export const CLIENT_NAME_MAX = 12;

export function clientNameProblem(name: string): string | undefined {
	if (!/^[a-z][a-z0-9]*$/.test(name)) {
		return `the client name "${name}" must start with a lower-case letter and hold only lower-case letters and digits`;
	}
	if (name.length > CLIENT_NAME_MAX) {
		return `the client name "${name}" is longer than ${CLIENT_NAME_MAX} characters`;
	}
	if (RESERVED.includes(name)) {
		return `the client name "${name}" is refused: ${RESERVED.join(", ")} name other things of the project`;
	}
	return undefined;
}

const SERVER_PATHS = ["/trpc", "/api", "/mcp", "/health"];

export function baseProblem(base: string): string | undefined {
	if (!BASE_SHAPE.test(base)) {
		return `--base must be "/" or "/"-led segments of lower-case letters, digits and "-", got "${base}"`;
	}
	const server = SERVER_PATHS.find(
		(path) => base === path || base.startsWith(`${path}/`),
	);
	return server === undefined
		? undefined
		: `--base ${base} is refused: the server answers ${server} itself`;
}

export function declaredClients(
	root: string,
	command = "add client",
): Declaration[] {
	return readerOf(command, root)
		.declarations(DECLARATION)
		.filter((each) => each.callee === "defineClient");
}

export function olderClientProblem(client: Declaration): string | undefined {
	const name = client.fields.get("name");
	const path = client.fields.get("path");
	const form = client.fields.get("form");
	if (
		name !== client.identifier ||
		typeof name !== "string" ||
		path !== clientDirectory(name) ||
		typeof form !== "string"
	) {
		return `${DECLARATION} declares the client ${client.identifier} at ${String(path)}${typeof form === "string" ? "" : " with no form"}; a client is named, lives at ${CLIENTS}/<name>/ and states its form`;
	}
	if (kindOf(form) === undefined) {
		return `${DECLARATION} declares the client ${name} with form "${form}", which has no client kind here; the forms are ${formsList()}`;
	}
	return undefined;
}

export function clientBase(
	root: string,
	name: string,
	kind: ClientKind,
	command = "add page",
): string | undefined {
	if (AT_ROOT.includes(kind.form)) return "/";
	const text = readerOf(command, root).text(`${SOURCE}/${webProvider(name)}`);
	return text === undefined ? undefined : baseIn(text);
}

export function baseUnread(name: string): string {
	return `${SOURCE}/${webProvider(name)} states no base for the client ${name} in its one form, a line ${BASE_FORM}`;
}

export function servedClients(
	root: string,
	command: string,
): { name: string; kind: ClientKind; base: string | undefined }[] {
	return declaredClients(root, command).map((client) => {
		const kind = kindOf(client.fields.get("form") as string) as ClientKind;
		return {
			name: client.identifier,
			kind,
			base: clientBase(root, client.identifier, kind, command),
		};
	});
}

export type ChosenClient = {
	name: string;
	kind: ClientKind;
	base: string | undefined;
};

export function chosenClient(
	root: string,
	command: string,
	name: string | undefined,
): ChosenClient {
	const clients = declaredClients(root, command);
	for (const client of clients) {
		const older = olderClientProblem(client);
		if (older !== undefined) throw new Error(`${command} is refused: ${older}`);
	}
	const names = clients.map((client) => client.identifier);
	if (clients.length === 0) {
		throw new Error(
			`${command} needs a client: ${DECLARATION} declares none (add one with psytogen add client <name> --kind <form> --base </p>)`,
		);
	}
	if (name === undefined && clients.length > 1) {
		throw new Error(
			`${command} needs --client <name>: ${DECLARATION} declares ${names.join(", ")}`,
		);
	}
	const client =
		name === undefined
			? clients[0]
			: clients.find((each) => each.identifier === name);
	if (client === undefined) {
		throw new Error(
			`--client ${name} names no client ${DECLARATION} declares; it declares ${names.join(", ")}`,
		);
	}
	const kind = kindOf(client.fields.get("form") as string) as ClientKind;
	return {
		name: client.identifier,
		kind,
		base: clientBase(root, client.identifier, kind, command),
	};
}
