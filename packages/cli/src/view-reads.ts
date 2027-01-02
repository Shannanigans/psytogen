import { watch as watchTree } from "node:fs";
import { dirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { noJournal, runService } from "@psytogen/flow";
import { type DiffSide, serialiseCheckOutput } from "@psytogen/mapper";
import {
	type Answered,
	type Changes,
	type Compared,
	changesOf,
	coverageRead,
	type FlowAnswers,
	failedAs,
	flowAnswers,
	isArrangement,
	isConnectorStyle,
	type MapAnswers,
	mapAnswers,
	mapModel,
	PAGE,
	readAs,
	readOf,
} from "@psytogen/observatory/model";
import { Effect } from "effect";
import { reasonOf } from "./against.js";
import { stopChildren } from "./child.js";
import { differenceBetween, WORKTREE } from "./diff.js";
import { changeLines } from "./diff-text.js";
import {
	type PipelineOptions,
	type PipelineResult,
	runPipeline,
} from "./pipeline.js";
import { COALESCE_MS, remaps } from "./remaps.js";
import { retryAnswers, rulesOf } from "./resume.js";
import { AS_NOBODY } from "./served.js";
import { against } from "./services/against.js";
import { mapAt } from "./services/mapAt.js";
import { themes } from "./services/themes.js";
import { worktrees } from "./services/worktrees.js";
import { firstLineOf, messageOf } from "./text.js";
import { themeDirectories } from "./themes.js";
import { actsOf, caseAct, evalActs, instanceActs } from "./view-acts.js";
import { commandsOf } from "./view-commands.js";
import { type DeclaredEval, declaredEvals, evalReads } from "./view-evals.js";
import { type ProjectRunner, projectReads, runnerAt } from "./view-project.js";
import { openRunning } from "./view-running.js";
import { type ReadAnswer, serveView, type ViewServer } from "./view-server.js";
import { rowsOf, WORKTREE_ID, type Worktree } from "./worktrees.js";

export type TreeWatch = (
	root: string,
	listener: (file: string | null) => void,
	failed: (error: unknown) => void,
) => { close(): void };

export const OBSERVATORY = dirname(
	dirname(fileURLToPath(import.meta.resolve("@psytogen/observatory/model"))),
);

export const OBSERVATORY_PAGE = join(OBSERVATORY, PAGE);
export const OBSERVATORY_THEMES = join(OBSERVATORY, "themes");

const watched: TreeWatch = (root, listener, failed) => {
	const watcher = watchTree(root, { recursive: true }, (_event, file) =>
		listener(file),
	);
	watcher.on("error", (error) => {
		watcher.close();
		failed(error);
	});
	return watcher;
};

const KEPT_SIDES = 2;

export type ViewStart = {
	root: string;
	options: PipelineOptions;
	against?: string;
	page: string;
	home: string;
	psytogen: string;
	properties: readonly string[];
	port?: number;
	token?: string;
	watch?: TreeWatch;
	database?: string | undefined;
	shell?: string | undefined;
	by?: string | undefined;
	said?: (line: string) => void;
	env?: Readonly<Record<string, string | undefined>>;
	wrote?: (text: string) => void;
	runner?: ProjectRunner;
};

export async function startView(start: ViewStart): Promise<ViewServer> {
	const map = () => runPipeline(start.root, start.options);
	let mapped = await map();
	let latest: Promise<PipelineResult> = Promise.resolve(mapped);
	type Answers = {
		mapped: number;
		map(): MapAnswers;
		flows(): FlowAnswers;
		evals(): readonly DeclaredEval[];
	};
	const answers = new WeakMap<PipelineResult, Answers>();
	let mappings = 0;
	const answersOf = (result: PipelineResult): Answers => {
		const kept = answers.get(result);
		if (kept !== undefined) return kept;
		const mapped = ++mappings;
		let map: MapAnswers | undefined;
		let flows: FlowAnswers | undefined;
		let evals: readonly DeclaredEval[] | undefined;
		const made: Answers = {
			mapped,
			map: () =>
				(map ??= mapAnswers(mapModel(result.manifest, result.output), mapped)),
			flows: () => (flows ??= flowAnswers(result.manifest, mapped)),
			evals: () =>
				(evals ??= declaredEvals(
					result.manifest,
					result.output.report.unaccepted,
				)),
		};
		answers.set(result, made);
		return made;
	};
	const json = (value: unknown): ReadAnswer => ({
		kind: "json",
		text: JSON.stringify(value),
	});
	const asNobody = <A>(effect: Effect.Effect<A, unknown, never>) =>
		Effect.runPromise(effect);
	const follow = (
		root: string,
		now: () => Parameters<typeof remaps>[1],
		changed: () => void,
		failed: (error: unknown) => void,
	): { close(): void } => {
		let gathered: ReturnType<typeof setTimeout> | undefined;
		const kept = (file: string | null) => {
			if (file === null || gathered !== undefined) return;
			if (!remaps(file, now())) return;
			gathered = setTimeout(() => {
				gathered = undefined;
				changed();
			}, COALESCE_MS);
		};
		let watcher: { close(): void } | undefined;
		try {
			watcher = (start.watch ?? watched)(root, kept, failed);
		} catch (error) {
			failed(error);
		}
		return {
			close: () => {
				clearTimeout(gathered);
				watcher?.close();
			},
		};
	};
	const based = () =>
		asNobody(
			runService(
				against,
				{
					root: start.root,
					...(start.against === undefined ? {} : { against: start.against }),
				},
				AS_NOBODY,
				noJournal,
			),
		);
	type Kept = {
		readonly side: Promise<Answered<DiffSide>>;
		followed?: { close(): void };
	};
	const sides = new Map<string, Kept>();
	let mapping: Promise<unknown> = Promise.resolve();
	const forget = (key: string) => {
		sides.get(key)?.followed?.close();
		sides.delete(key);
	};
	const sideOf = (key: string, root: string, ref: string): Kept => {
		const kept = sides.get(key);
		if (kept !== undefined) {
			sides.delete(key);
			sides.set(key, kept);
			return kept;
		}
		const side = mapping.then(() =>
			asNobody(
				runService(
					mapAt,
					{ root, ref, options: start.options },
					AS_NOBODY,
					noJournal,
				),
			),
		);
		mapping = side.catch(() => undefined);
		const made: Kept = { side };
		sides.set(key, made);
		for (const old of sides.keys()) {
			if (sides.size <= KEPT_SIDES) break;
			forget(old);
		}
		return made;
	};
	const sideAt = (commit: string) => sideOf(commit, start.root, commit).side;
	const listed = () =>
		asNobody(runService(worktrees, { root: start.root }, AS_NOBODY, noJournal));
	const results = new WeakMap<DiffSide, PipelineResult>();
	const branches = new WeakMap<PipelineResult, string | null>();
	const sideIn = async (tree: Worktree): Promise<Answered<PipelineResult>> => {
		const key = `worktree ${tree.id}`;
		const kept = sideOf(key, tree.root, WORKTREE);
		const side = await kept.side;
		const read = readOf(side);
		const check = read?.check;
		const filter = {
			manifest:
				read === undefined || check === undefined
					? mapped.manifest
					: read.manifest,
			check: check ?? mapped.output,
		};
		if (kept.followed === undefined && sides.get(key) === kept)
			kept.followed = follow(
				tree.root,
				() => filter,
				() => {
					if (sides.get(key) === kept) forget(key);
					server.changed();
				},
				() => undefined,
			);
		if (side.state === "failed") return failedAs(`${tree.name}: ${side.line}`);
		if (check === undefined)
			return failedAs(`${tree.name}: it holds no psytogen.ts`);
		const made = results.get(side.read) ?? {
			manifest: side.read.manifest,
			output: check,
		};
		results.set(side.read, made);
		branches.set(made, tree.branch);
		return readAs(made);
	};
	const treeAt = async (
		worktree: string | undefined,
	): Promise<Answered<PipelineResult> | undefined> => {
		if (worktree === undefined) return readAs(await latest);
		const tree = readOf(await listed())?.find((t) => t.id === worktree);
		if (tree === undefined || tree.checkout === "gone") return undefined;
		return tree.checkout === "here" ? readAs(await latest) : sideIn(tree);
	};
	type Answer = (
		result: PipelineResult,
	) => ReadAnswer | undefined | Promise<ReadAnswer | undefined>;
	const atTree =
		(shaped: (rest: readonly string[]) => Answer | undefined) =>
		async (
			rest: readonly string[],
			query: URLSearchParams,
		): Promise<ReadAnswer | undefined> => {
			const answer = shaped(rest);
			const [chosen, ...more] = query.getAll("worktree");
			if (
				answer === undefined ||
				more.length > 0 ||
				(chosen !== undefined && !WORKTREE_ID.test(chosen))
			)
				return undefined;
			const tree = await treeAt(chosen);
			if (tree === undefined) return undefined;
			return tree.state === "failed" ? json(tree) : answer(tree.read);
		};
	const sideFor = async (
		base: Answered<Compared>,
	): Promise<Answered<Compared & { side: DiffSide }>> => {
		if (base.state === "failed") return base;
		const side = await sideAt(base.read.commit);
		return side.state === "failed"
			? failedAs(`the ${base.read.name} side: ${side.line}`)
			: readAs({ ...base.read, side: side.read });
	};
	type Drawn = { map: MapAnswers; changes: Answered<Changes> };
	const comparing = async (
		result: PipelineResult,
		mapped: number,
		base: Answered<Compared>,
	): Promise<Drawn> => {
		const plain = (line: string): Drawn => ({
			map: answersOf(result).map(),
			changes: failedAs(line),
		});
		const found = await sideFor(base);
		if (found.state === "failed") return plain(found.line);
		const { side, ...compared } = found.read;
		try {
			const diff = differenceBetween(side, {
				ref: WORKTREE,
				commit: null,
				manifest: result.manifest,
				check: result.output,
			});
			const { model, changes } = changesOf(diff, changeLines(diff), compared);
			return { map: mapAnswers(model, mapped), changes: readAs(changes) };
		} catch (error) {
			return plain(reasonOf(messageOf(error), start.root));
		}
	};
	let compared: { key: string; answer: Promise<Drawn> } | undefined;
	const comparison = async (result: PipelineResult): Promise<Drawn> => {
		const { mapped } = answersOf(result);
		const named = await based();
		const branch = branches.get(result);
		const base =
			branch === undefined || named.state === "failed"
				? named
				: readAs({ ...named.read, head: branch });
		const key = `${mapped} ${readOf(base)?.commit ?? ""}`;
		if (compared?.key !== key)
			compared = { key, answer: comparing(result, mapped, base) };
		return compared.answer;
	};
	if (start.against !== undefined) {
		const base = await based();
		if (base.state === "failed") throw new Error(base.line);
	}
	const directories = themeDirectories(start.root, start.home, start.psytogen);
	const themed = () =>
		Effect.runPromise(
			runService(
				themes,
				{ directories, properties: [...start.properties] },
				AS_NOBODY,
				noJournal,
			),
		);
	let journal = () => {};
	let evalsChanged = () => {};
	const running = await openRunning({
		root: start.root,
		manifest: mapped.manifest,
		database: start.database,
		shell: start.shell,
		tell: () => journal(),
		actsOf: (row) =>
			actsOf(
				row,
				retryAnswers(mapped.manifest),
				new Set(
					answersOf(mapped)
						.evals()
						.map((e) => e.flow),
				),
			),
	});
	let actingMoved = () => {};
	const commands = commandsOf({
		root: start.root,
		manifest: () => mapped.manifest,
		url: running.url,
		held: running.held,
		said: start.said ?? (() => {}),
		told: () => actingMoved(),
	});
	const server = await serveView({
		key: mapped.manifest.service.name,
		page: start.page,
		...(start.port === undefined ? {} : { port: start.port }),
		...(start.token === undefined ? {} : { token: start.token }),
		reads: {
			map: atTree(([arrangement, style, ...more]) => {
				if (!isArrangement(arrangement) || more.length > 0) return undefined;
				if (style !== undefined && !isConnectorStyle(style)) return undefined;
				return (result) => {
					const answered = answersOf(result).map();
					return json(
						style === undefined
							? answered.placed(arrangement)
							: answered.routed(arrangement, style),
					);
				};
			}),
			flows: atTree((rest) =>
				rest.length > 0
					? undefined
					: (result) => json(answersOf(result).flows().list()),
			),
			flow: atTree(([name, ...more]) => {
				if (name === undefined || more.length > 0) return undefined;
				return (result) => {
					const one = answersOf(result).flows().one(name);
					return one === undefined ? undefined : json(one);
				};
			}),
			changes: atTree(([arrangement, style, ...more]) => {
				if (arrangement === undefined)
					return async (result) => json((await comparison(result)).changes);
				if (!isArrangement(arrangement) || more.length > 0) return undefined;
				if (style !== undefined && !isConnectorStyle(style)) return undefined;
				return async (result) => {
					const { map, changes } = await comparison(result);
					return json(
						style === undefined
							? { ...map.placed(arrangement), changes }
							: map.routed(arrangement, style),
					);
				};
			}),
			coverage: atTree((rest) =>
				rest.length > 0
					? undefined
					: async (result) =>
							json(
								coverageRead(
									result.manifest,
									result.output,
									await sideFor(await based()),
								),
							),
			),
			check: atTree((rest) =>
				rest.length > 0
					? undefined
					: (result) => ({
							kind: "json",
							text: serialiseCheckOutput(result.output),
						}),
			),
			root: async (rest, query) => {
				const [chosen, ...more] = query.getAll("worktree");
				if (
					rest.length > 0 ||
					more.length > 0 ||
					(chosen !== undefined && !WORKTREE_ID.test(chosen))
				)
					return undefined;
				const rooted = (root: string) =>
					json({
						root,
						shown:
							root === start.home || root.startsWith(`${start.home}${sep}`)
								? `~${root.slice(start.home.length)}`
								: root,
					});
				if (chosen === undefined) return rooted(start.root);
				const tree = readOf(await listed())?.find((t) => t.id === chosen);
				return tree === undefined || tree.checkout === "gone"
					? undefined
					: rooted(tree.root);
			},
			worktrees: async (rest) => {
				if (rest.length > 0) return undefined;
				const trees = await listed();
				return json(trees.state === "failed" ? trees : rowsOf(trees.read));
			},
			themes: async (rest) =>
				rest.length > 0
					? undefined
					: {
							kind: "json",
							text: JSON.stringify(
								(await themed()).map(({ name, place }) => ({ name, place })),
							),
						},
			theme: async ([name, ...more]) => {
				const found =
					more.length > 0
						? undefined
						: (await themed()).find((t) => t.name === name);
				return found === undefined
					? undefined
					: { kind: "css", text: found.css };
			},
			...running.reads,
			...commands.reads,
			...projectReads({
				run: start.runner ?? runnerAt(start.root),
				url: running.url,
				by: start.by,
				commands: () =>
					(mapped.output.reading?.commands ?? []).map((c) => c.name),
			}),
			...evalReads({
				root: start.root,
				declared: () => answersOf(mapped).evals(),
			}),
		},
		...(start.by === undefined ? {} : { by: start.by }),
		acts: {
			...(running.url === undefined
				? {}
				: {
						...instanceActs({
							url: running.url,
							seen: running.seen,
							rules: () => rulesOf(mapped.manifest),
							said: start.said ?? (() => {}),
						}),
						...caseAct({
							root: start.root,
							seen: running.seen,
							history: running.history,
							declared: () => answersOf(mapped).evals(),
							said: start.said ?? (() => {}),
							told: () => evalsChanged(),
						}),
					}),
			...commands.acts,
			...evalActs({
				root: start.root,
				stopAct: commands.stopAct,
				declared: () => answersOf(mapped).evals(),
				env: start.env ?? {},
				said: start.said ?? (() => {}),
				wrote: start.wrote ?? (() => {}),
				told: () => evalsChanged(),
				signals: process,
			}),
		},
	}).catch(async (error: unknown) => {
		await running.close();
		throw error;
	});
	journal = () => server.journal();
	actingMoved = () => server.acting();
	const remap = () => {
		latest = latest.then(map, map);
		latest
			.then(
				(next) => {
					mapped = next;
				},
				() => undefined,
			)
			.then(() => server.changed());
	};
	evalsChanged = () => {
		server.evals();
		remap();
	};
	const here = follow(
		start.root,
		() => ({ manifest: mapped.manifest, check: mapped.output }),
		remap,
		(error) => server.unwatched(firstLineOf(error)),
	);
	return {
		...server,
		close: async () => {
			here.close();
			for (const key of [...sides.keys()]) forget(key);
			await server.close();
			const acted = commands.close();
			stopChildren();
			await acted;
			await running.close();
		},
	};
}
