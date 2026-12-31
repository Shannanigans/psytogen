import {
	createContext,
	createElement,
	type ReactNode,
	useContext,
	useEffect,
	useMemo,
	useState,
} from "react";
import { useParams, useSearchParams } from "react-router";
import { failedAs, READING, type Reading, readAs } from "../reading.js";
import { readAddress, type Where, whereOf } from "./addresses.js";
import { pageSource, WRITTEN } from "./source.js";

export type Watch =
	| { readonly state: "watching" }
	| { readonly state: "unwatched"; readonly line: string };

export const unwatchedLine = (watch: Watch): string | undefined =>
	watch.state === "unwatched" ? watch.line : undefined;

export function useWhere(): Where {
	const { project = "" } = useParams();
	const worktree = useSearchParams()[0].get("worktree");
	return useMemo(() => whereOf(project, worktree), [project, worktree]);
}

export async function answered(
	where: Where,
	rest: readonly [string, ...string[]],
	query = "",
): Promise<Response> {
	const [name, ...more] = rest;
	const source = pageSource();
	if (source.kind === "written") {
		const held = source.held(rest, query);
		if (held === undefined)
			throw new Error(`a written page holds no ${name} read`);
		return new Response(typeof held === "string" ? held : JSON.stringify(held));
	}
	const address = readAddress(where, name, ...more);
	const answer = await fetch(
		query === ""
			? address
			: `${address}${address.includes("?") ? "&" : "?"}${query}`,
	);
	if (!answer.ok) {
		const told = (await answer.text()).trim();
		throw new Error(`the ${name} read answered ${answer.status} ${told}`);
	}
	return answer;
}

const blobs = new Map<string, string>();

export function themeHref(
	project: string,
	name: string,
	generation: number,
): string {
	const source = pageSource();
	if (source.kind === "served")
		return `${readAddress(whereOf(project), "theme", name)}${generation > 0 ? `?v=${generation}` : ""}`;
	const kept = blobs.get(name);
	if (kept !== undefined) return kept;
	const css = source.held(["theme", name], "");
	const made = URL.createObjectURL(
		new Blob([typeof css === "string" ? css : ""], { type: "text/css" }),
	);
	blobs.set(name, made);
	return made;
}

const failedRead = (
	answer: unknown,
): answer is { readonly state: "failed"; readonly line: string } =>
	typeof answer === "object" &&
	answer !== null &&
	"state" in answer &&
	answer.state === "failed" &&
	"line" in answer &&
	typeof answer.line === "string";

export async function read<T>(
	where: Where,
	rest: readonly [string, ...string[]],
	query = "",
): Promise<T> {
	const answer: unknown = await (await answered(where, rest, query)).json();
	if (failedRead(answer)) throw new Error(answer.line);
	return answer as T;
}

export const lineOf = (error: unknown) =>
	error instanceof Error ? error.message : String(error);

type Heard = { readonly changes: number; readonly watch: Watch };

const HeardContext = createContext<Heard>({
	changes: 0,
	watch: { state: "watching" },
});

const JournalContext = createContext(0);

const EvalsContext = createContext(0);

export function EventsProvider({
	project,
	children,
}: {
	project: string;
	children: ReactNode;
}) {
	const [changes, setChanges] = useState(0);
	const [journal, setJournal] = useState(0);
	const [evals, setEvals] = useState(0);
	const [watch, setWatch] = useState<Watch>({ state: "watching" });
	useEffect(() => {
		if (WRITTEN) return;
		let stream: EventSource | undefined;
		const open = () => {
			stream?.close();
			stream = new EventSource(readAddress(whereOf(project), "events"));
			stream.addEventListener("changed", () => setChanges((g) => g + 1));
			stream.addEventListener("journal", () => setJournal((g) => g + 1));
			stream.addEventListener("evals", () => setEvals((g) => g + 1));
			stream.addEventListener("unwatched", (e) => {
				const { line } = JSON.parse((e as MessageEvent<string>).data) as {
					line: string;
				};
				setWatch({ state: "unwatched", line });
			});
		};
		const shown = () => {
			if (document.visibilityState === "hidden") {
				stream?.close();
				stream = undefined;
			} else if (stream === undefined) {
				open();
				setChanges((g) => g + 1);
			}
		};
		if (document.visibilityState !== "hidden") open();
		document.addEventListener("visibilitychange", shown);
		return () => {
			document.removeEventListener("visibilitychange", shown);
			stream?.close();
		};
	}, [project]);
	const heard = useMemo(() => ({ changes, watch }), [changes, watch]);
	return createElement(
		HeardContext.Provider,
		{ value: heard },
		createElement(
			JournalContext.Provider,
			{ value: journal },
			createElement(EvalsContext.Provider, { value: evals }, children),
		),
	);
}

export const useEvents = (): Heard => useContext(HeardContext);

export const useJournal = (): number => useContext(JournalContext);

export const useEvalsTold = (): number => useContext(EvalsContext);

export function useRead<T>(
	where: Where,
	changes: number,
	rest: readonly [string, ...string[]] | undefined,
	query = "",
): Reading<T> {
	const [reading, setReading] = useState<Reading<T>>(READING);
	const asked = rest === undefined ? undefined : JSON.stringify(rest);
	const question = `${asked} ${query}`;
	const [answering, setAnswering] = useState(question);
	if (asked !== undefined && answering !== question) {
		setAnswering(question);
		setReading(READING);
	}
	useEffect(() => {
		if (asked === undefined || changes < 0) return;
		let live = true;
		const parts = JSON.parse(asked) as [string, ...string[]];
		read<T>(where, parts, query).then(
			(answer) => live && setReading(readAs(answer)),
			(error) => live && setReading(failedAs(lineOf(error))),
		);
		return () => {
			live = false;
		};
	}, [where, asked, query, changes]);
	return reading;
}
