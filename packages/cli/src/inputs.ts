import { HARNESSES, type Harness } from "@psytogen/generator";
import { CLIENT_FORMS, READERS, WEBHOOK_SCHEMES } from "@psytogen/mapper";
import { Schema } from "effect";

export const TERMINAL = Schema.Struct({
	tty: Schema.Boolean,
	NO_COLOR: Schema.optional(Schema.String),
	COLORTERM: Schema.optional(Schema.String),
	COLORFGBG: Schema.optional(Schema.String),
});

export type Terminal = typeof TERMINAL.Type;

export const MAPPING_OPTIONS = Schema.Struct({
	service: Schema.optional(Schema.String),
	include: Schema.optional(Schema.Array(Schema.String)),
	external: Schema.optional(Schema.Array(Schema.String)),
	reader: Schema.optional(Schema.Literals(READERS)),
});

export const TEXT_OR_JSON = ["text", "json"] as const;

export type TextOrJson = (typeof TEXT_OR_JSON)[number];

export const ENVIRONMENT = Schema.Record(
	Schema.String,
	Schema.UndefinedOr(Schema.String),
);

export type Environment = typeof ENVIRONMENT.Type;

const CLIENT = Schema.Struct({
	client: Schema.String,
	form: Schema.Literals(CLIENT_FORMS),
	base: Schema.String,
});

export const NEW_PROJECT = Schema.Struct({
	name: Schema.String,
	target: Schema.String,
	dir: Schema.String,
	here: Schema.Boolean,
	release: Schema.UndefinedOr(Schema.String),
	psytogen: Schema.UndefinedOr(Schema.String),
	auth: Schema.Boolean,
	server: Schema.Boolean,
	harness: Schema.Literals(Object.keys(HARNESSES) as Harness[]),
	client: Schema.UndefinedOr(CLIENT),
	env: Schema.optional(ENVIRONMENT),
	line: Schema.Array(Schema.String),
});

export type NewProject = typeof NEW_PROJECT.Type;

const MODULE_AND_NAME = { module: Schema.String, name: Schema.String };

const MAYBE = Schema.UndefinedOr(Schema.String);

const WORDS = Schema.Array(Schema.String);

export const ADD_FORM = Schema.Union([
	Schema.Struct({
		kind: Schema.Literal("module"),
		name: Schema.String,
	}),
	Schema.Struct({
		kind: Schema.Literal("entity"),
		name: Schema.String,
	}),
	Schema.Struct({
		kind: Schema.Literal("service"),
		service: Schema.Struct({
			...MODULE_AND_NAME,
			access: Schema.optional(Schema.String),
			stream: Schema.optional(Schema.Boolean),
		}),
	}),
	Schema.Struct({
		kind: Schema.Literal("gateway"),
		gateway: Schema.Struct({
			...MODULE_AND_NAME,
			reaches: Schema.String,
			delivers: Schema.optionalKey(Schema.Literal(true)),
			receives: Schema.optionalKey(Schema.Literals(WEBHOOK_SCHEMES)),
			mcp: Schema.optionalKey(Schema.Array(Schema.String)),
		}),
	}),
	Schema.Struct({
		kind: Schema.Literal("surface"),
		surface: Schema.Struct({
			...MODULE_AND_NAME,
			binding: Schema.String,
			kind: Schema.optionalKey(Schema.String),
			method: Schema.optionalKey(Schema.String),
			path: Schema.optionalKey(Schema.String),
			access: Schema.optionalKey(Schema.String),
			offers: Schema.optionalKey(Schema.String),
			flow: Schema.optionalKey(Schema.String),
		}),
	}),
	Schema.Struct({ kind: Schema.Literal("client"), ...CLIENT.fields }),
	Schema.Struct({
		kind: Schema.Literal("page"),
		name: Schema.String,
		path: MAYBE,
		reads: WORDS,
		tools: WORDS,
		streams: WORDS,
		render: WORDS,
		policy: WORDS,
		access: MAYBE,
		client: MAYBE,
	}),
	Schema.Struct({ kind: Schema.Literal("ways-of-working") }),
	Schema.Struct({
		kind: Schema.Literal("flow"),
		...MODULE_AND_NAME,
		startOnly: Schema.optionalKey(Schema.Literal(true)),
		on: Schema.optionalKey(WORDS),
	}),
	Schema.Struct({
		kind: Schema.Literal("eval"),
		module: Schema.String,
		flow: Schema.String,
	}),
	Schema.Struct({
		kind: Schema.Literal("migration"),
		module: Schema.String,
		flow: Schema.String,
		from: MAYBE,
	}),
	Schema.Struct({
		kind: Schema.Literal("read-model"),
		...MODULE_AND_NAME,
		from: MAYBE,
		kept: WORDS,
		tables: MAYBE,
	}),
	Schema.Struct({ kind: Schema.Literal("seo"), module: Schema.String }),
	Schema.Struct({ kind: Schema.Literal("agent"), access: MAYBE }),
	Schema.Struct({
		kind: Schema.Literal("corpus"),
		module: Schema.String,
		dims: Schema.UndefinedOr(Schema.Number),
		read: MAYBE,
		write: MAYBE,
	}),
	Schema.Struct({
		kind: Schema.Literal("agent-type"),
		...MODULE_AND_NAME,
		model: MAYBE,
	}),
	Schema.Struct({ kind: Schema.Literal("provisioning") }),
	Schema.Struct({ kind: Schema.Literal("files") }),
	Schema.Struct({ kind: Schema.Literal("policies") }),
	Schema.Struct({ kind: Schema.Literal("gdpr") }),
	Schema.Struct({ kind: Schema.Literal("backup") }),
	Schema.Struct({ kind: Schema.Literal("deploy"), target: Schema.String }),
	Schema.Struct({
		kind: Schema.Literal("table"),
		table: Schema.Struct(MODULE_AND_NAME),
	}),
	Schema.Struct({
		kind: Schema.Literal("port"),
		port: Schema.Struct(MODULE_AND_NAME),
	}),
	Schema.Struct({
		kind: Schema.Literal("adapter"),
		adapter: Schema.Struct({ ...MODULE_AND_NAME, port: Schema.String }),
	}),
	Schema.Struct({
		kind: Schema.Literal("template"),
		template: Schema.Struct(MODULE_AND_NAME),
	}),
]);

export type AddForm = typeof ADD_FORM.Type;

export const ADDS_AFTER_A_CHANGE: ReadonlySet<string> = new Set<
	AddForm["kind"]
>(["migration"]);
