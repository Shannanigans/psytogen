import { READERS, type ReaderName } from "@psytogen/mapper";
import { refusedRef } from "../against.js";
import { personIn } from "../resume.js";
import { runView } from "../run.js";
import type { CommandRecord } from "./index.js";
import { oneOf, UsageError } from "./parse.js";

export type ViewParsed = {
	help: false;
	command: "view";
	root: string;
	port: number | undefined;
	against: string | undefined;
	database: string | undefined;
	by: string | undefined;
	options: {
		service: string | undefined;
		include: string[] | undefined;
		external: string[] | undefined;
		reader: ReaderName | undefined;
	};
};

function portOf(value: string): number {
	const port = /^\d{1,5}$/.test(value) ? Number(value) : 0;
	if (port < 1 || port > 65535) {
		throw new UsageError(`--port takes a port from 1 to 65535, got "${value}"`);
	}
	return port;
}

export const viewCommand = {
	name: "view",
	summary: "serve the map as a page on this machine and open it",
	options: [
		"port",
		"against",
		"database",
		"by",
		"service",
		"include",
		"external",
		"reader",
	],
	parse(values, args): ViewParsed {
		const [root = ".", ...more] = args;
		if (more.length > 0) {
			throw new UsageError(`unexpected argument "${more[0]}"`);
		}
		const refused =
			values.against === undefined ? undefined : refusedRef(values.against);
		if (refused !== undefined) throw new UsageError(refused);
		if (values.by !== undefined && personIn(values.by) === undefined) {
			throw new UsageError(
				`view's --by must be a person's party id, user:<id>, recorded on each act and the one the project's reads run as`,
			);
		}
		return {
			help: false,
			command: "view",
			root,
			port: values.port === undefined ? undefined : portOf(values.port),
			against: values.against,
			database: values.database,
			by: values.by,
			options: {
				service: values.service,
				include: values.include,
				external: values.external,
				reader:
					values.reader === undefined
						? undefined
						: oneOf("reader", values.reader, READERS),
			},
		};
	},
	run: runView,
} satisfies CommandRecord<ViewParsed>;
