import { join } from "node:path";
import { refuse, service } from "@psytogen/flow";
import { endsTooSoon, migrationForm } from "@psytogen/mapper";
import { Effect, Schema } from "effect";
import { deployRead } from "../gateways/deployRead.js";
import { flowsPlanned } from "../gateways/flowsPlanned.js";
import { journalAt } from "../gateways/journalAt.js";
import { mappedProject } from "../gateways/mappedProject.js";
import { migrationLeft } from "../gateways/migrationLeft.js";
import { migrationMarked } from "../gateways/migrationMarked.js";
import { migrationsPending } from "../gateways/migrationsPending.js";
import { migrationsRead } from "../gateways/migrationsRead.js";
import { migrationTried } from "../gateways/migrationTried.js";
import { outFile } from "../gateways/outFile.js";
import { packageVersions } from "../gateways/packageVersions.js";
import { registrationsOf } from "../migrate.js";
import {
	type FailedBefore,
	mendable,
	rebuildsIn,
	TRIED_WITHIN,
} from "../plan.js";
import { oneLine } from "../text.js";

type Asked = {
	readonly service: string;
	readonly url: string;
	readonly mark: boolean;
	readonly ms: number;
};

type Migration = { readonly name: string; readonly sql: string };

const markedIn = <Left extends string>(
	left: Left,
	name: string,
	asked: Asked,
) =>
	Effect.gen(function* () {
		if (left !== "nothing" || !asked.mark) return left;
		yield* migrationMarked(asked.service, asked.url, name);
		return "nothing, marked" as const;
	});

const whyFailed = (migration: Migration | undefined, asked: Asked) =>
	Effect.gen(function* () {
		if (migration === undefined) return undefined;
		const { name, sql } = migration;
		const left = yield* migrationLeft(asked.url, migration, asked.ms);
		if (left === "all") return undefined;
		if (left === "another text") {
			return yield* refuse(
				`the migration ${oneLine(name)} failed, and this code does not hold it as it was applied; next: run it from the code that does`,
				"run it from the code that holds the migration",
				"unavailable",
			);
		}
		const form = migrationForm(sql);
		if (left === "at work" || form.form === "loose" || form.within.length === 0)
			return { name, form, left };
		const tried = yield* migrationTried(asked.url, form.within, asked.ms);
		return { name, form, left: yield* markedIn(left, name, asked), tried };
	});

const failedBefore = (migrations: readonly Migration[], asked: Asked) =>
	Effect.gen(function* () {
		const failed: FailedBefore[] = [];
		for (const each of migrations) {
			const { name } = each;
			const left = yield* migrationLeft(asked.url, each, asked.ms);
			if (left !== "all")
				failed.push({ name, left: yield* markedIn(left, name, asked) });
		}
		return failed;
	});

export const plan = service({
	name: "plan",
	description:
		"What a deploy of a project's code would meet on the database it is deployed to: each flow with instances open at another version and whether a migration carries them, the facts it cannot read, the database's migrations to apply and those of them that would leave part of themselves where they fail, what is left of one that failed before, each flow changed with its version the same and instances open since the last deploy, the read models to rebuild, the settings not set, and the deploy's steps. In a deploy it leaves what this code's flows are in the file the deploy names, for the next to compare with. Or, asked why the last one failed, what Postgres answers the failed migration's statements, run once more in a transaction that is always undone. Asked to, it marks a failed one of which nothing is left as rolled back, so that it is applied again.",
	input: Schema.Struct({
		root: Schema.String,
		service: Schema.optional(Schema.String),
		database: Schema.optional(Schema.String),
		shell: Schema.optional(Schema.String),
		leaveWaiting: Schema.Array(Schema.String),
		stayPaused: Schema.optional(Schema.String),
		outlineFile: Schema.optional(Schema.String),
		whyFailed: Schema.Boolean,
		markUndone: Schema.Boolean,
		inDeploy: Schema.Boolean,
	}),
	run: (input) =>
		Effect.gen(function* () {
			const { root } = input;
			const mapped = yield* mappedProject(root, { service: input.service });
			const { manifest } = mapped;
			const url = yield* journalAt(input.database, input.shell, root, manifest);
			if (url === undefined) {
				return yield* refuse(
					"plan needs a database: --database <url>, DATABASE_URL in the shell, or, where the project has a journal, DATABASE_URL in the project root's .env",
					"name the database being deployed to",
					"invalid",
				);
			}
			const service = join(root, manifest.service.path);
			const migrations = yield* migrationsPending(service, url);
			const begun = (yield* migrationsRead(service, migrations.failed)).texts;
			const asked: Asked = {
				service,
				url,
				mark: input.markUndone,
				ms: TRIED_WITHIN[input.inDeploy ? "deploy" : "byHand"],
			};
			if (input.whyFailed) {
				return {
					asked: "why" as const,
					failed: yield* whyFailed(begun[0], asked),
				};
			}
			const failed = yield* failedBefore(begun, asked);
			const toApply = [
				...failed.flatMap(({ name, left }) =>
					left.startsWith("nothing") ? [name] : [],
				),
				...migrations.toApply,
			].sort();
			const packages = yield* packageVersions(root, manifest);
			const journal = yield* flowsPlanned(
				url,
				root,
				mapped,
				packages,
				toApply.length > 0,
			);
			const flows = journal?.flows ?? [];
			const known = new Set([
				...Object.keys(registrationsOf(manifest)),
				...flows.map(({ flow }) => flow),
			]);
			const unknown = input.leaveWaiting.find((name) => !known.has(name));
			if (unknown !== undefined) {
				return yield* refuse(
					`--leave-waiting ${oneLine(unknown)}: neither this code nor an open instance names such a flow; next: give <Module>.<flow>, or take it out`,
					"name a flow, <Module>.<flow>",
					"invalid",
				);
			}
			const { written, texts } = yield* migrationsRead(service, toApply);
			const { stayPaused } = input;
			if (stayPaused !== undefined && !written.includes(stayPaused)) {
				return yield* refuse(
					`--stay-paused ${oneLine(stayPaused)}: this code has no such migration of the database, so it would stay paused itself; next: give the name of a directory of prisma/migrations, or take it out`,
					"name a migration of the database",
					"invalid",
				);
			}
			if (input.outlineFile !== undefined && journal !== undefined)
				yield* outFile(input.outlineFile, JSON.stringify(journal.outline));
			const projected = journal?.projections ?? [];
			const altered =
				journal === undefined
					? []
					: rebuildsIn(manifest, texts.map(({ sql }) => sql).join("\n"));
			return {
				asked: "plan" as const,
				flows,
				changed: journal?.changed ?? [],
				uncompared: journal?.uncompared ?? [],
				unreadable: journal?.unreadable ?? [],
				toApply,
				failed,
				tooSoon: texts.flatMap(({ name, sql }) =>
					endsTooSoon(sql) ? [name] : [],
				),
				left: texts.flatMap(({ name, sql }) => {
					const form = mendable(migrationForm(sql));
					return form === undefined ? [] : [{ name, form }];
				}),
				rebuilds: [...new Set([...altered, ...projected])],
				projected,
				...(yield* deployRead(root)),
			};
		}),
});
