import type { FollowEvent } from "@psytogen/runtime";
import {
	type DragEvent,
	type FormEvent,
	type ReactNode,
	useCallback,
	useRef,
	useState,
} from "react";
import { useNavigate } from "react-router";
import {
	type Answering,
	answered,
	answering,
	type ChatFrom,
	chatView,
	ERASED_FILE,
	erasedOn,
	keyFor,
	MESSAGE,
	NO_CONVERSATION,
	navigations,
	REQUEST,
	sizeOf,
	startedAlready,
	withFrom,
} from "./chat.ts";
import {
	type Handlers,
	problemOf,
	refused,
	type Trouble,
	useReload,
} from "./live.ts";

const STEP_STATES = {
	completed: "done",
	failed: "failed",
	refused: "refused",
	running: "running",
} as const;

type Sent = { id: string; data: FollowEvent };

export type ChatFlow = Answering & {
	start?: {
		mutate(input: { id: string; from: ChatFrom }): Promise<unknown>;
	};
	follow: {
		subscribe(
			input: { id: string; lastEventId?: string },
			handlers: Handlers<Sent>,
		): { unsubscribe(): void };
	};
};

export type KeptFile = { sha256: string; mediaType: string; size: number };

export type Upload = (file: File) => Promise<KeptFile>;

export function ChatPanel({
	title,
	id,
	page,
	flow,
	conversation = false,
	upload,
	children,
}: {
	title: string;
	id: string;
	page: string;
	flow: ChatFlow;
	conversation?: boolean;
	upload?: Upload | undefined;
	children?: ReactNode;
}) {
	const [events, setEvents] = useState<FollowEvent[]>([]);
	const [text, setText] = useState("");
	const [picked, setPicked] = useState<{ key: number; file: File }[]>([]);
	const counted = useRef(0);
	const names = useRef(new Map<string, string>());
	const [payload, setPayload] = useState("{}");
	const [missing, setMissing] = useState(false);
	const [begun, setBegun] = useState<{ id: string; error?: unknown }>();
	const [problem, setProblem] = useState<string>();
	const [trouble, setTrouble] = useState<string>();
	const sending = useRef(false);
	const go = useNavigate();
	const navigate = useRef(go);
	navigate.current = go;
	const [navigating] = useState(navigations);
	const { follow } = flow;
	const startsHere = flow.start !== undefined;
	const subscribe = useCallback(
		(handlers: Handlers<Sent>, lastEventId: string | undefined) => {
			if (lastEventId !== undefined) {
				return follow.subscribe({ id, lastEventId }, handlers);
			}
			setEvents([]);
			setMissing(false);
			navigating.began();
			return follow.subscribe({ id }, handlers);
		},
		[follow, id, navigating],
	);
	const onTrouble = useCallback(
		(told: Trouble | undefined) => {
			const unstarted =
				startsHere && (begun?.id !== id || begun.error !== undefined);
			const none = conversation || (unstarted && seen.current.length === 0);
			if (none && told !== undefined && refused(told.error)) setMissing(true);
			else setTrouble(told?.words);
		},
		[id, conversation, startsHere, begun],
	);
	const onEvent = useCallback(
		({ data: event }: Sent) => {
			setEvents((held) => [...held, event]);
			const to = navigating.saw(event);
			if (to !== undefined) navigate.current(to);
		},
		[navigating],
	);
	useReload(subscribe, onEvent, onTrouble);
	const view = chatView(events);
	const over = view.end !== undefined;
	const named = answering(view);
	const seen = useRef(events);
	seen.current = events;
	const from: ChatFrom = conversation ? { page } : { page, entity: id };
	const start = () => {
		if (flow.start === undefined) return;
		setProblem(undefined);
		flow.start
			.mutate({ id, from })
			.then((answer) => {
				if (conversation) {
					navigate.current(page.replace(":id", (answer as { id: string }).id));
				} else {
					setBegun({ id });
				}
			})
			.catch((error: unknown) => {
				if (conversation) setProblem(problemOf(error));
				else setBegun({ id, error });
			});
	};
	const send = (name: string, body: unknown, sent: () => void) => {
		if (sending.current) return;
		sending.current = true;
		setProblem(undefined);
		const key = keyFor(view.wait, name);
		const unsent = navigating.sending(events);
		answered(flow, id, name, withFrom(body, from), key)
			.then(sent, (error: unknown) => {
				unsent();
				setProblem(problemOf(error));
			})
			.finally(() => {
				sending.current = false;
			});
	};
	const say = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (text.trim() === "" && picked.length === 0) return;
		if (upload === undefined || picked.length === 0) {
			send(MESSAGE, { text }, () => setText(""));
			return;
		}
		if (sending.current) return;
		sending.current = true;
		setProblem(undefined);
		const keep = async () => {
			const files = new Map<string, KeptFile>();
			for (const { file } of picked) {
				try {
					const kept = await upload(file);
					files.set(kept.sha256, kept);
					names.current.set(kept.sha256, file.name);
				} catch (error) {
					throw new Error(`${file.name}: ${problemOf(error)}`);
				}
			}
			return [...files.values()];
		};
		keep().then(
			(files) => {
				sending.current = false;
				send(MESSAGE, { text, files }, () => {
					setText("");
					setPicked([]);
				});
			},
			(error: unknown) => {
				sending.current = false;
				setProblem(error instanceof Error ? error.message : String(error));
			},
		);
	};
	const pick = (files: FileList | null) => {
		const chosen = [...(files ?? [])].map((file) => ({
			key: counted.current++,
			file,
		}));
		setPicked((held) => [...held, ...chosen]);
	};
	const drop = (event: DragEvent<HTMLFormElement>) => {
		if (upload === undefined) return;
		event.preventDefault();
		pick(event.dataTransfer.files);
	};
	const answer = (event: FormEvent<HTMLFormElement>) => {
		event.preventDefault();
		if (named === undefined) return;
		let parsed: unknown;
		try {
			parsed = JSON.parse(payload);
		} catch {
			setProblem("the answer is not JSON");
			return;
		}
		send(named, parsed, () => setPayload("{}"));
	};
	const going = events.length > 0 && !missing && !over;
	const talking = going && (conversation || view.answers === MESSAGE);
	const refusal =
		begun?.id !== id ||
		begun.error === undefined ||
		startedAlready(events, begun.error)
			? undefined
			: problemOf(begun.error);
	const alert = problem ?? refusal ?? trouble;
	const open = conversation ? missing || over : events.length === 0;
	const startable = open && flow.start !== undefined;
	const reason =
		view.wait?.reason === undefined ? "" : ` (${view.wait.reason})`;
	const waits =
		view.wait === undefined || named !== undefined
			? undefined
			: view.wait.kind === "timer"
				? `It waits for its timer, ${view.wait.name}.`
				: view.wait.name === REQUEST
					? "It waits for its request to be answered."
					: "It waits for your message.";
	const ended = view.why ?? (over ? "It has ended." : undefined);
	return (
		<main>
			<h1>{title}</h1>
			<section>
				<h2>{conversation ? "The conversation" : "The flow's steps"}</h2>
				{conversation && missing && startable ? <p>{NO_CONVERSATION}</p> : null}
				{view.lines.length > 0 ? (
					<ol>
						{view.lines.map((line) => (
							<li key={line.key}>
								{line.from === "tool" ? (
									line.done ? (
										`The agent used ${line.text}.`
									) : (
										`The agent could not use ${line.text}.`
									)
								) : (
									<>
										<strong>{line.from === "person" ? "You" : "Agent"}:</strong>{" "}
										{line.text}
										{line.erased === undefined ? null : (
											<small>{erasedOn("This message", line.erased)}</small>
										)}
										{line.done ? "" : " …"}
										{line.files === undefined ? null : (
											<ul aria-label="Files sent">
												{line.files.map((file) => (
													<li key={file.sha256}>
														{file.erased
															? ERASED_FILE
															: `${names.current.get(file.sha256) ?? file.mediaType}, ${sizeOf(file.size)}`}
													</li>
												))}
											</ul>
										)}
									</>
								)}
							</li>
						))}
					</ol>
				) : conversation ? null : (
					<ol>
						{view.steps.map((step) => (
							<li key={`${step.flow} ${step.step}`}>
								{step.step}: {STEP_STATES[step.state]}
								{step.erased === undefined ? null : (
									<small> {erasedOn("Its answer", step.erased)}</small>
								)}
							</li>
						))}
					</ol>
				)}
				{waits === undefined ? null : <p>{waits}</p>}
				{ended === undefined ? null : <p>{ended}</p>}
				{talking ? (
					<form
						onSubmit={say}
						onDragOver={(event) => {
							if (upload !== undefined) event.preventDefault();
						}}
						onDrop={drop}
					>
						<label>
							Your message
							<input
								value={text}
								autoComplete="off"
								onChange={(event) => setText(event.target.value)}
							/>
						</label>
						{upload === undefined ? null : (
							<>
								<label>
									Files to send, or drop them here
									<input
										type="file"
										multiple
										value=""
										onChange={(event) => pick(event.target.files)}
									/>
								</label>
								{picked.length === 0 ? null : (
									<ul aria-label="Files to send">
										{picked.map(({ key, file }) => (
											<li key={key}>
												{file.name}, {sizeOf(file.size)}{" "}
												<button
													type="button"
													aria-label={`Remove ${file.name}`}
													onClick={() =>
														setPicked((held) =>
															held.filter((other) => other.key !== key),
														)
													}
												>
													Remove
												</button>
											</li>
										))}
									</ul>
								)}
							</>
						)}
						<button type="submit">Send</button>
					</form>
				) : null}
				{named === undefined || !going ? null : (
					<form onSubmit={answer}>
						<p>
							It waits for an answer named {named}
							{reason}. What you write here is sent to it as that answer, as
							JSON.
						</p>
						<label>
							Your answer to {named}
							<textarea
								value={payload}
								onChange={(event) => setPayload(event.target.value)}
							/>
						</label>
						<button type="submit">Send the answer</button>
					</form>
				)}
				{open ? children : null}
				{startable ? (
					<button type="button" onClick={start}>
						{conversation ? "Start a new conversation" : "Start"}
					</button>
				) : null}
				{alert === undefined ? null : <p role="alert">{alert}</p>}
			</section>
		</main>
	);
}
