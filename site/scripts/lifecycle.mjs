/** What a journal has open: at most one of a step and a wait; `trying`, the step was begun by the present run. */
const NOTHING = { step: false, wait: false, trying: false };

const between = (open) => !open.step && !open.wait;

/** Each fact that moves a flow, when a body that does one thing at a time meets it, and what it leaves open. */
const WRITTEN = [
	{
		kind: "step_started",
		payload: { step: "a" },
		cause: "a step starts",
		when: (open) => !open.wait,
		leaves: () => ({ step: true, wait: false, trying: true }),
	},
	{
		kind: "step_attempted",
		payload: { step: "a", attempt: 1 },
		cause: "a try of the step fails, and it has another",
		when: (open) => open.trying,
	},
	{
		kind: "step_completed",
		payload: { step: "a" },
		cause: "the step's result is recorded",
		when: (open) => open.trying,
		leaves: () => NOTHING,
	},
	{
		kind: "step_failed",
		payload: { step: "a", attempts: 1 },
		cause: "the step has no try left",
		when: (open) => open.trying,
		leaves: () => NOTHING,
	},
	{
		kind: "wait_started",
		payload: { name: "w", kind: "timer" },
		cause: "a wait opens",
		when: between,
		leaves: (open) => ({ ...open, wait: true }),
	},
	{
		kind: "wait_ended",
		payload: { name: "w" },
		cause: "the time comes, or the signal does",
		when: (open) => open.wait,
		leaves: () => NOTHING,
	},
	{
		kind: "run_failed",
		payload: {},
		cause: "a run of the flow fails",
		when: () => true,
		leaves: (open) => ({ ...open, trying: false }),
	},
	{
		kind: "flow_held",
		payload: {},
		cause: "the fifth run in a row fails, or the code cannot go on",
		when: () => true,
		leaves: (open) => ({ ...open, trying: false }),
	},
	{
		kind: "flow_completed",
		payload: {},
		cause: "the body returns",
		when: between,
		over: true,
	},
	{
		kind: "flow_failed",
		payload: { error: "x" },
		cause: "the body fails for good",
		when: between,
		over: true,
	},
	{
		kind: "flow_failed",
		payload: { error: "x", reason: "x" },
		cause: "psytogen end",
		when: () => true,
		over: true,
	},
	{
		kind: "flow_closed",
		payload: { to: "f#2" },
		cause: "the last step starts the next segment",
		when: between,
		over: true,
	},
	{
		kind: "flow_closed",
		payload: { to: "f#2", reason: "x" },
		cause: "psytogen migrate",
		when: () => true,
		over: true,
	},
];

const RESUMED = {
	kind: "flow_resumed",
	payload: {},
	cause: "psytogen resume",
};

/** A second step beside the first, as a body that runs two at once starts it. */
const BESIDE = {
	kind: "step_started",
	payload: { step: "b" },
	cause: "a step starts",
};

const LONGEST = 6;

function collected() {
	const moves = new Map();
	const move = (from, to, cause) => {
		if (from === to) return;
		const key = `${from} ${to}`;
		moves.set(key, (moves.get(key) ?? new Set()).add(cause));
	};
	return { moves, move };
}

/** Every move the engine's reading admits: each fact put after a journal in each state, whatever is open. */
function admitted({ beginLife, advanceLife, lifeOf, instanceState }) {
	const { moves, move } = collected();
	const read = (facts) => {
		const fold = beginLife();
		facts.forEach(({ kind, payload }, at) => {
			const fact = { seq: at + 1, kind, payload };
			advanceLife(fold, fact, fact);
		});
		const open = [fold.waits, fold.steps, fold.attempts];
		const state = instanceState(lifeOf(fold));
		return {
			state,
			stands: [state, ...open.map((each) => [...each.keys()].join())].join(" "),
		};
	};
	const seen = new Set();
	let journals = [[{ kind: "flow_started", payload: {} }]];
	while (journals.length > 0) {
		const next = [];
		for (const facts of journals) {
			const { state, stands } = read(facts);
			if (seen.has(stands)) continue;
			seen.add(stands);
			for (const { kind, payload, cause } of [...WRITTEN, RESUMED, BESIDE]) {
				const after = [...facts, { kind, payload }];
				move(state, read(after).state, cause);
				next.push(after);
			}
		}
		journals = next;
	}
	return moves;
}

/**
 * Each state the installed engine names, and each move between two that its own reading of a journal admits;
 * `usual`, a body that does one thing at a time can make it.
 */
export function lifecycle({ INSTANCE_STATES, OPEN_STATES }, engine) {
	const stateOf = (facts) =>
		engine.instanceState(
			engine.lifecycleOf(
				facts.map(({ kind, payload }, at) => ({ seq: at + 1, kind, payload })),
			),
		);
	const { moves, move } = collected();
	let journals = [
		{ facts: [{ kind: "flow_started", payload: {} }], open: NOTHING },
	];
	while (journals.length > 0) {
		const next = [];
		for (const { facts, open } of journals) {
			const from = stateOf(facts);
			const held = from === "held";
			const writes = held
				? [RESUMED, ...WRITTEN.filter(({ payload }) => "reason" in payload)]
				: WRITTEN.filter(({ when }) => when(open));
			for (const { kind, payload, cause, leaves, over } of writes) {
				const after = [...facts, { kind, payload }];
				move(from, stateOf(after), cause);
				if (!over && after.length < LONGEST)
					next.push({ facts: after, open: leaves?.(open) ?? open });
			}
		}
		journals = next;
	}
	/** A migration carries on what failed, and a standing flow that was ended. */
	for (const payload of [{ error: "x" }, { error: "x", reason: "x" }]) {
		const facts = [
			{ kind: "flow_started", payload: {} },
			{ kind: "flow_failed", payload },
		];
		const closed = { kind: "flow_closed", payload: { to: "f#2", reason: "x" } };
		move(stateOf(facts), stateOf([...facts, closed]), "psytogen migrate");
	}
	const every = admitted(engine);
	const missed = [...moves.keys()].filter((key) => !every.has(key));
	if (missed.length > 0)
		throw new Error(`moves the engine does not admit: ${missed.join(", ")}`);
	return {
		states: INSTANCE_STATES.map((state) => ({
			state,
			open: OPEN_STATES.includes(state),
		})),
		moves: INSTANCE_STATES.flatMap((from) =>
			INSTANCE_STATES.flatMap((to) => {
				const key = `${from} ${to}`;
				const causes = moves.get(key) ?? every.get(key);
				return causes === undefined
					? []
					: [{ from, to, usual: moves.has(key), causes: [...causes] }];
			}),
		),
	};
}
