export const ASSETS = "_assets";

export const PAGE = "dist/page";

export const SCREENS = [
	{ path: "map", title: "Map", place: "project" },
	{ path: "flows", title: "Flows", place: "project" },
	{ path: "instances", title: "Instances", place: "project" },
	{ path: "instance", title: "Instance", place: "inside", within: "instances" },
	{ path: "agents", title: "Agents", place: "project" },
	{ path: "users", title: "Users", place: "project" },
	{ path: "evals", title: "Evals", place: "project" },
	{ path: "settings", title: "Settings", place: "end" },
] as const;

export type Screen = (typeof SCREENS)[number]["path"];

export const ENDED_STATES = ["completed", "failed", "ended", "closed"] as const;

export type EndedState = (typeof ENDED_STATES)[number];

export const RUNNING_STATES = [
	"open",
	"running",
	"retrying",
	"waiting",
	"failing",
	"held",
	...ENDED_STATES,
] as const;

export type RunningState = (typeof RUNNING_STATES)[number];

export const HOLD_REASONS = [
	"failures",
	"definition",
	"body",
	"step",
	"budget",
] as const;

export type HoldReason = (typeof HOLD_REASONS)[number];

export const EVAL_RUNS_A_PAGE = 50;

/** The most the project's `users` takes. */
export const USERS_A_PAGE = 50;

/** The most the project's `agent.list` takes. */
export const AGENTS_A_PAGE = 50;

export const STANDINGS = [
	"unconfigured",
	"usable",
	"retired",
	"unmodelled",
] as const;

export type Standing = (typeof STANDINGS)[number];

export const DIALOGS = [
	"keys",
	"worktrees",
	"act",
	"palette",
	"project",
] as const;

export type Dialog = (typeof DIALOGS)[number];

export type Key = {
	readonly act: string;
	readonly press: readonly string[];
	readonly on: Screen | "everywhere" | Dialog;
	readonly group?: string;
	readonly help: string;
	readonly bar?: string;
	readonly right?: true;
	readonly over?: true;
	readonly synonyms?: true;
	readonly written?: { readonly help: string; readonly bar?: string };
};

export type Gesture = {
	readonly gesture: string;
	readonly on: Screen;
	readonly group: string;
	readonly help: string;
	readonly drawn?: "pass fail none" | "chip";
};

const KEY_LIST = [
	{
		act: "map",
		press: ["g m"],
		on: "everywhere",
		help: "the map",
	},
	{
		act: "flows",
		press: ["g f"],
		on: "everywhere",
		help: "the flows",
	},
	{
		act: "instances",
		press: ["g i"],
		on: "everywhere",
		help: "the instances: the running system",
	},
	{
		act: "agents",
		press: ["g a"],
		on: "everywhere",
		help: "the agents, as the project's own read lists them",
	},
	{
		act: "users",
		press: ["g u"],
		on: "everywhere",
		help: "the users, as the project's own read lists them",
	},
	{
		act: "evals",
		press: ["g e"],
		on: "everywhere",
		help: "the evals: each one's committed result and its runs",
		written: { help: "the evals: each one's committed result" },
	},
	{
		act: "settings",
		press: ["g s"],
		on: "everywhere",
		help: "settings: the theme",
	},
	{
		act: "project",
		press: ["p"],
		on: "everywhere",
		help: "the project",
	},
	{
		act: "watching",
		press: ["w"],
		on: "everywhere",
		help: "the worktree watched",
	},
	{
		act: "mode",
		press: ["n"],
		on: "everywhere",
		help: "light, dark or system, in turn",
	},
	{
		act: "sidebar",
		press: ["\\"],
		on: "everywhere",
		help: "the sidebar: the screens by name, or by letter",
	},
	{
		act: "keys",
		press: ["?"],
		on: "everywhere",
		help: "these keys",
		bar: "keys",
		right: true,
	},
	{
		act: "palette",
		press: ["mod+k", ":"],
		on: "everywhere",
		help: "the palette: go to a screen, a card, a flow, an eval or an instance, or act",
		written: { help: "the palette: go to a screen or a card, or act" },
		bar: "palette",
		right: true,
	},
	{
		act: "move",
		press: ["arrowup", "arrowdown", "arrowleft", "arrowright"],
		on: "map",
		group: "select",
		help: "the nearest card that way",
		bar: "move",
	},
	{
		act: "walk",
		press: ["]", "["],
		on: "map",
		group: "select",
		help: "walk the cards connected to it",
		bar: "walk",
	},
	{
		act: "open",
		press: ["enter"],
		on: "map",
		group: "select",
		help: "open: a flow's diagram",
		bar: "open",
	},
	{
		act: "back",
		press: ["escape"],
		on: "map",
		group: "select",
		help: "back, then nothing selected",
		bar: "back",
	},
	{
		act: "find",
		press: ["/"],
		on: "map",
		group: "select",
		help: "find a card, a client or an outside system by name",
		bar: "find",
	},
	{
		act: "jump",
		press: [";"],
		on: "map",
		group: "select",
		help: "jump to a card on screen",
		bar: "jump",
	},
	{
		act: "copy",
		press: ["y"],
		on: "map",
		group: "select",
		help: "copy its name",
	},
	{
		act: "tables",
		press: ["t"],
		on: "map",
		group: "select",
		help: "the tables: lit, every relation drawn; again, the next store",
		bar: "tables",
	},
	{
		act: "open-file",
		press: ["o"],
		on: "map",
		group: "select",
		help: "open its file in your editor; with none chosen, copy its path",
		written: { help: "copy its file's path" },
	},
	{
		act: "pan",
		press: [
			"shift+arrowup",
			"shift+arrowdown",
			"shift+arrowleft",
			"shift+arrowright",
		],
		on: "map",
		group: "move",
		help: "move the map",
	},
	{
		act: "zoom-in",
		press: ["+", "="],
		synonyms: true,
		on: "map",
		group: "move",
		help: "zoom in; or + by the zoom",
	},
	{
		act: "zoom-out",
		press: ["-"],
		on: "map",
		group: "move",
		help: "zoom out; or − by the zoom",
	},
	{
		act: "whole",
		press: ["0"],
		on: "map",
		group: "move",
		help: "the whole map; or Fit",
		bar: "fit",
	},
	{
		act: "frame",
		press: ["z"],
		on: "map",
		group: "move",
		help: "frame the selection and what it reaches",
		bar: "frame",
	},
	{
		act: "module",
		press: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
		on: "map",
		group: "move",
		help: "a module, by its number",
	},
	{
		act: "arrangement",
		press: ["b"],
		on: "map",
		group: "show",
		help: "bands or rings",
		bar: "bands · rings",
	},
	{
		act: "changes",
		press: ["d"],
		on: "map",
		group: "show",
		help: "the changes against the main branch",
		written: { help: "the changes between the two commits diff compared" },
		bar: "changes",
	},
	{
		act: "coverage",
		press: ["v"],
		on: "map",
		group: "show",
		help: "coverage: the files the map holds, and the opt-outs",
		bar: "coverage",
	},
	{
		act: "check",
		press: ["c"],
		on: "map",
		group: "show",
		help: "what check reports: each deviation, and where the map draws it",
		bar: "check",
	},
	{
		act: "flow-up",
		press: ["arrowup", "k"],
		on: "flows",
		group: "flows",
		help: "a flow",
		bar: "flow",
	},
	{
		act: "flow-down",
		press: ["arrowdown", "j"],
		on: "flows",
		group: "flows",
		help: "a flow",
		bar: "flow",
	},
	{
		act: "numbered",
		press: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
		on: "flows",
		group: "flows",
		help: "the flow numbered so",
	},
	{
		act: "flow-instances",
		press: ["enter"],
		on: "flows",
		group: "flows",
		help: "its instances on Instances",
		bar: "its instances",
	},
	{
		act: "to-map",
		press: ["escape"],
		on: "flows",
		group: "flows",
		help: "back to the map, as it was",
		bar: "the map",
	},
	{
		act: "instance-up",
		press: ["arrowup", "k"],
		on: "instances",
		group: "instances",
		help: "an instance; in the flows, a flow; in Coming up, a label",
		bar: "move",
	},
	{
		act: "instance-down",
		press: ["arrowdown", "j"],
		on: "instances",
		group: "instances",
		help: "an instance; in the flows, a flow; in Coming up, a label",
		bar: "move",
	},
	{
		act: "open-instance",
		press: ["enter"],
		on: "instances",
		group: "instances",
		help: "open the instance selected; in Coming up, the one labelled",
		bar: "open",
		over: true,
	},
	{
		act: "to-list",
		press: ["tab"],
		on: "instances",
		group: "instances",
		help: "the keys to the list of instances, from the flows, Coming up or a filter",
		bar: "list",
	},
	{
		act: "flows-rail",
		press: ["f"],
		on: "instances",
		group: "instances",
		help: "the flows, or back to the instances",
		bar: "flows",
	},
	{
		act: "coming-up",
		press: ["c"],
		on: "instances",
		group: "instances",
		help: "Coming up's labels, or back to the instances",
	},
	{
		act: "state",
		press: ["0", "1", "2", "3", "4", "5", "6", "7"],
		on: "instances",
		group: "find",
		help: "0 every open state, 1–6 one, 6 again each hold reason in turn, 7 every one over, again completed, failed, ended, closed in turn",
		bar: "state",
	},
	{
		act: "failed",
		press: ["x"],
		on: "instances",
		group: "find",
		help: "the failed instances, newest first",
		bar: "failed",
	},
	{
		act: "find-party",
		press: ["/"],
		on: "instances",
		group: "find",
		help: "name a party: its messages in Latest",
		bar: "a party",
	},
	{
		act: "pause",
		press: ["space"],
		on: "instances",
		group: "find",
		help: "pause the screen's updates, or read again and go on",
		bar: "pause",
	},
	{
		act: "latest-messages",
		press: ["m"],
		on: "instances",
		group: "find",
		help: "Latest: the facts, or a party's messages",
		bar: "facts or messages",
	},
	{
		act: "copy-id",
		press: ["y"],
		on: "instances",
		group: "acts",
		help: "copy the instance's id",
		bar: "copy id",
	},
	{
		act: "agent-up",
		press: ["arrowup", "k"],
		on: "agents",
		group: "move",
		help: "an agent; above the page's first, the page before",
		bar: "move",
	},
	{
		act: "agent-down",
		press: ["arrowdown", "j"],
		on: "agents",
		group: "move",
		help: "an agent; below the page's last, the page after",
		bar: "move",
	},
	{
		act: "agent-flow",
		press: ["enter"],
		on: "agents",
		group: "see",
		help: "its flow on the Instance screen",
		bar: "its flow",
	},
	{
		act: "agent-messages",
		press: ["m"],
		on: "agents",
		group: "see",
		help: "the agent's messages: Instances' Latest at its party id",
		bar: "messages",
	},
	{
		act: "copy-agent",
		press: ["y"],
		on: "agents",
		group: "see",
		help: "copy the agent's party id",
		bar: "copy id",
	},
	{
		act: "user-up",
		press: ["arrowup", "k"],
		on: "users",
		group: "move",
		help: "a user; above the page's first, the newer page",
		bar: "move",
	},
	{
		act: "user-down",
		press: ["arrowdown", "j"],
		on: "users",
		group: "move",
		help: "a user; below the page's last, the older page",
		bar: "move",
	},
	{
		act: "user-messages",
		press: ["m"],
		on: "users",
		group: "see",
		help: "the user's messages: Instances' Latest at their party id",
		bar: "messages",
	},
	{
		act: "copy-user",
		press: ["y"],
		on: "users",
		group: "see",
		help: "copy the user's party id",
		bar: "copy id",
	},
	{
		act: "resume-instance",
		press: ["R"],
		on: "instances",
		group: "acts",
		help: "resume the instance selected, a held one, asking first",
		bar: "resume…",
	},
	{
		act: "end-instance",
		press: ["E"],
		on: "instances",
		group: "acts",
		help: "end the instance selected for good, one not over, asking first",
		bar: "end…",
	},
	{
		act: "fact-up",
		press: ["arrowup", "k"],
		on: "instance",
		group: "move",
		help: "a fact, above the page's first the page before; in Inbox, Related or Acts, a message, a party or an act",
		bar: "fact",
	},
	{
		act: "fact-down",
		press: ["arrowdown", "j"],
		on: "instance",
		group: "move",
		help: "a fact, below the page's last the page after; in Inbox, Related or Acts, a message, a party or an act",
		bar: "fact",
	},
	{
		act: "step",
		press: ["]", "["],
		on: "instance",
		group: "move",
		help: "the next step on the page, or the last",
		bar: "step",
	},
	{
		act: "head",
		press: ["."],
		on: "instance",
		group: "move",
		help: "the head: its newest fact",
		bar: "head",
	},
	{
		act: "open-party",
		press: ["enter"],
		on: "instance",
		group: "move",
		help: "a child's fact's instance; in Related, a child's instance, or a party's messages on Instances",
		bar: "open",
	},
	{
		act: "to-instances",
		press: ["escape"],
		on: "instance",
		group: "move",
		help: "back to Instances, as it was",
		bar: "back",
	},
	{
		act: "time-in",
		press: ["+", "="],
		synonyms: true,
		on: "instance",
		group: "time",
		help: "zoom the timeline in",
		bar: "zoom",
	},
	{
		act: "time-out",
		press: ["-"],
		on: "instance",
		group: "time",
		help: "zoom the timeline out",
		bar: "zoom",
	},
	{
		act: "time-whole",
		press: ["0"],
		on: "instance",
		group: "time",
		help: "the whole timeline",
	},
	{
		act: "timeline-or-diagram",
		press: ["t"],
		on: "instance",
		group: "time",
		help: "the timeline or its flow's diagram, the timeline first",
		bar: "timeline",
	},
	{
		act: "children",
		press: ["c"],
		on: "instance",
		group: "open",
		help: "the children's facts, or not: in Facts and as lanes on the timeline",
		bar: "children",
	},
	{
		act: "parent",
		press: ["u"],
		on: "instance",
		group: "open",
		help: "the instance whose step started it",
		bar: "parent",
	},
	{
		act: "instance-flow",
		press: ["f"],
		on: "instance",
		group: "open",
		help: "its flow on Flows",
		bar: "flow",
	},
	{
		act: "segment",
		press: ["1", "2", "3", "4", "5", "6", "7", "8", "9"],
		on: "instance",
		group: "open",
		help: "a segment of its thread, the newest 1",
		bar: "segment",
	},
	{
		act: "inbox",
		press: ["i"],
		on: "instance",
		group: "open",
		help: "its inbox, or back to the journal",
		bar: "inbox",
	},
	{
		act: "related",
		press: ["r"],
		on: "instance",
		group: "open",
		help: "the parties it wrote to and its children, or back to the journal",
		bar: "related",
	},
	{
		act: "acts",
		press: ["a"],
		on: "instance",
		group: "open",
		help: "the acts on it from outside and who each records, or back to the journal",
		bar: "acts",
	},
	{
		act: "add-case",
		press: ["C"],
		on: "instance",
		group: "act, after asking",
		help: "add this instance as a case of an eval of its flow",
		bar: "case…",
	},
	{
		act: "resume-instance",
		press: ["R"],
		on: "instance",
		group: "act, after asking",
		help: "resume it, a held instance",
	},
	{
		act: "end-instance",
		press: ["E"],
		on: "instance",
		group: "act, after asking",
		help: "end it for good, an instance not over",
	},
	{
		act: "hold-still",
		press: ["space"],
		on: "instance",
		group: "live",
		help: "pause the screen's updates, or read again and go on",
		bar: "pause",
	},
	{
		act: "copy-instance",
		press: ["y"],
		on: "instance",
		group: "live",
		help: "copy the instance's id",
		bar: "copy id",
	},
	{
		act: "eval-up",
		press: ["arrowup", "k"],
		on: "evals",
		group: "evals",
		help: "an eval; in the results, a case or a cell; in the history, a fact",
		bar: "case, cell",
	},
	{
		act: "eval-down",
		press: ["arrowdown", "j"],
		on: "evals",
		group: "evals",
		help: "an eval; in the results, a case or a cell; in the history, a fact",
		bar: "case, cell",
	},
	{
		act: "run-left",
		press: ["arrowleft", "h"],
		on: "evals",
		group: "evals",
		help: "a run, the committed result first; left of it, the list",
		written: {
			help: "the committed result; left of it, the list",
			bar: "result",
		},
		bar: "run",
	},
	{
		act: "run-right",
		press: ["arrowright", "l"],
		on: "evals",
		group: "evals",
		help: "a run; right of the last, the older runs",
		written: { help: "from the list, the committed result", bar: "result" },
		bar: "run",
	},
	{
		act: "open-eval",
		press: ["enter"],
		on: "evals",
		group: "evals",
		help: "open the eval chosen; in the results, the history of the cell's case",
		bar: "open",
	},
	{
		act: "eval-fact",
		press: ["]", "["],
		on: "evals",
		group: "evals",
		help: "the history fact by fact, the next or the last",
		bar: "fact by fact",
	},
	{
		act: "fold-case",
		press: ["space"],
		on: "evals",
		group: "evals",
		help: "fold or unfold the case chosen",
		bar: "fold case",
	},
	{
		act: "open-result",
		press: ["o"],
		on: "evals",
		group: "evals",
		help: "open its committed result in your editor; with none chosen, copy its path",
		written: { help: "copy its committed result's path" },
	},
	{
		act: "eval-back",
		press: ["escape"],
		on: "evals",
		group: "evals",
		help: "back out: the history to the results, the results to the list",
		bar: "back",
	},
	{
		act: "run-eval",
		press: ["R"],
		on: "evals",
		group: "acts",
		help: "run this cell, a case at a point under a change, asking first",
		bar: "run cell…",
	},
	{
		act: "accept-run",
		press: ["A"],
		on: "evals",
		group: "acts",
		help: "accept this run as the committed result, asking first",
		bar: "accept run…",
	},
	{
		act: "stop-run",
		press: ["S"],
		on: "evals",
		group: "acts",
		help: "stop the run this page started, asking first",
		bar: "stop run…",
	},
	{
		act: "theme-up",
		press: ["arrowup", "k"],
		on: "settings",
		group: "appearance",
		help: "a theme",
		bar: "theme",
	},
	{
		act: "theme-down",
		press: ["arrowdown", "j"],
		on: "settings",
		group: "appearance",
		help: "a theme",
		bar: "theme",
	},
	{
		act: "choose",
		press: ["enter"],
		on: "settings",
		group: "appearance",
		help: "draw every screen in it",
		bar: "choose",
	},
	{
		act: "close",
		press: ["?", "escape"],
		on: "keys",
		help: "close",
	},
	{
		act: "act-confirm",
		press: ["enter"],
		on: "act",
		help: "act, writing to the database named",
		bar: "act",
	},
	{
		act: "act-cancel",
		press: ["escape"],
		on: "act",
		help: "cancel, writing nothing",
		bar: "cancel",
	},
	{
		act: "project-choose",
		press: ["enter"],
		on: "project",
		help: "go to it, on the same screen",
		bar: "choose",
	},
	{
		act: "project-close",
		press: ["escape", "p"],
		on: "project",
		help: "close",
		bar: "close",
	},
	{
		act: "worktree-up",
		press: ["arrowup", "k"],
		on: "worktrees",
		help: "a worktree",
		bar: "move",
	},
	{
		act: "worktree-down",
		press: ["arrowdown", "j"],
		on: "worktrees",
		help: "a worktree",
		bar: "move",
	},
	{
		act: "watch",
		press: ["enter"],
		on: "worktrees",
		help: "watch it: every screen read from it",
		bar: "choose",
	},
	{
		act: "unchosen",
		press: ["escape", "w"],
		on: "worktrees",
		help: "close",
		bar: "close",
	},
] as const satisfies readonly Key[];

export type Act = (typeof KEY_LIST)[number]["act"];

export const ASKING_FIRST: readonly Act[] = [
	"end-instance",
	"resume-instance",
	"run-eval",
	"accept-run",
	"stop-run",
	"add-case",
];

export type ActOn<P extends Key["on"]> = Extract<
	(typeof KEY_LIST)[number],
	{ on: P }
>["act"];

export const KEYS: readonly (Key & { readonly act: Act })[] = KEY_LIST;

export const GESTURES: readonly Gesture[] = [
	{ gesture: "click", on: "map", group: "select", help: "a card" },
	{ gesture: "scroll", on: "map", group: "move", help: "up and down" },
	{ gesture: "⇧ scroll", on: "map", group: "move", help: "left and right" },
	{
		gesture: "ctrl scroll",
		on: "map",
		group: "move",
		help: "zoom; pinch too",
	},
	{ gesture: "drag", on: "map", group: "move", help: "move the map" },
	{ gesture: "click", on: "flows", group: "flows", help: "a flow" },
	{
		gesture: "click",
		on: "instances",
		group: "instances",
		help: "a state, a flow or an instance",
	},
	{
		gesture: "double click",
		on: "instances",
		group: "instances",
		help: "open an instance",
	},
	{
		gesture: "click",
		on: "evals",
		group: "evals",
		help: "an eval, a case, a cell or a fact",
	},
	{
		gesture: "● ▲ ○",
		on: "evals",
		group: "marks",
		help: "pass, fail, none committed",
		drawn: "pass fail none",
	},
	{
		gesture: "by outcome",
		on: "evals",
		group: "marks",
		help: "ruled by the judge against the case's outcome",
		drawn: "chip",
	},
];

export const FACES: Readonly<Record<string, string>> = {
	arrowup: "↑",
	arrowdown: "↓",
	arrowleft: "←",
	arrowright: "→",
	enter: "⏎",
	escape: "esc",
	"mod+k": "⌘K",
};

export const THEME_PROPERTIES = [
	"--theme-name",
	"--theme-about",
	"--scheme",
	"--ground",
	"--field",
	"--pane",
	"--pane-edge",
	"--raised",
	"--seam",
	"--seam-strong",
	"--overlay",
	"--scrim",
	"--text-bright",
	"--text",
	"--text-dim",
	"--text-low",
	"--text-on-accent",
	"--accent",
	"--red",
	"--red-text",
	"--blue",
	"--amber",
	"--select-wash",
	"--red-wash",
	"--blue-wash",
	"--flash",
	"--band-a",
	"--band-b",
	"--card",
	"--card-edge",
	"--surface-edge",
	"--flow-card",
	"--enclosure",
	"--enclosure-edge",
	"--client-edge",
	"--system-edge",
	"--client-bar",
	"--system-wash",
	"--fence",
	"--line",
	"--line-selected",
	"--line-write",
	"--line-under",
	"--line-under-selected",
	"--line-over-text",
	"--line-over-text-selected",
	"--hatch",
	"--blur",
	"--pane-shadow",
	"--glow",
	"--brackets-rest",
	"--brackets-focus",
	"--unit",
	"--radius",
	"--card-radius",
	"--chamfer",
	"--font-mono",
	"--font-sans",
	"--font-body",
	"--font-title",
	"--title-weight",
	"--title-tracking",
	"--title-case",
	"--t-fast",
	"--t-move",
	"--t-panel",
	"--t-beat",
	"--t-glide",
	"--ease",
] as const;

export const THEME_PLACES = ["project", "user", "psytogen"] as const;

export type ThemePlace = (typeof THEME_PLACES)[number];

export const THEME_DIRECTORIES = {
	project: ".psytogen/themes",
	user: ".config/psytogen/themes",
} as const;

export const CONNECTORS = {
	styles: [
		{ style: "square", name: "Square", what: "right-angle corners", radius: 0 },
		{
			style: "rounded",
			name: "Rounded",
			what: "right angles with a small radius",
			radius: 5,
		},
		{
			style: "curved",
			name: "Curved",
			what: "the same routes with wide, soft corners",
			radius: 30,
		},
		{
			style: "flowing",
			name: "Flowing",
			what: "free curves from end to end, passing under cards and titles",
			free: true,
		},
	],
	default: "rounded",
} as const;

export type ConnectorStyle = (typeof CONNECTORS.styles)[number]["style"];

export const runsFree = (style: ConnectorStyle): boolean =>
	CONNECTORS.styles.some((s) => s.style === style && "free" in s);

export const ARRANGEMENTS = ["bands", "rings"] as const;

export type Overlay = "changes" | "coverage" | "check";

export type Arrangement = (typeof ARRANGEMENTS)[number];
