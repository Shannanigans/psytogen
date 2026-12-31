import { MESSAGE_WAIT, RETRY } from "./constants.js";
import type { Calling, WaitAnswer } from "./door.js";
import { userParty } from "./id.js";
import type { Refusal } from "./tool.js";

export type Rule<R = unknown> = (caller: Calling, record?: R) => boolean;

export const rule =
	<R>(admits: Rule<R>): Rule<R> =>
	(caller, record) => {
		try {
			return admits(caller, record) === true;
		} catch {
			return false;
		}
	};

export const anyone: Rule = () => true;

export const signedIn: Rule = (caller) => caller.user !== undefined;

export const hasRole = (role: string): Rule => {
	if (role === "") throw new Error("hasRole: a role has a name");
	return (caller) =>
		caller.user !== undefined
			? caller.user.role === role
			: caller.agent?.acts === "itself" && caller.agent.role === role;
};

export const isOwner: Rule<{ readonly owner: string | undefined }> = (
	caller,
	record,
) => caller.user !== undefined && record?.owner === caller.user.id;

export const isStarter: Rule<{ readonly starter: string | undefined }> = (
	caller,
	flow,
) => caller.user !== undefined && flow?.starter === userParty(caller.user.id);

export const agents: Rule<{ readonly agent?: boolean }> = (_caller, read) =>
	read?.agent === true;

export const isListed: Rule<{ readonly callers: readonly string[] }> = (
	caller,
	record,
) => {
	const { user } = caller;
	if (user === undefined || record === undefined) return false;
	const held = [
		userParty(user.id),
		"signed-in",
		...(user.role ? [`role:${user.role}`] : []),
	];
	return held.some((address) => record.callers.includes(address));
};

export const anyOf =
	<R>(...rules: ReadonlyArray<Rule<R>>): Rule<R> =>
	(caller, record) =>
		rules.some((each) => each(caller, record));

export const allOf =
	<R>(...rules: ReadonlyArray<Rule<R>>): Rule<R> =>
	(caller, record) =>
		rules.length > 0 && rules.every((each) => each(caller, record));

export const isWaitAnswer = (value: unknown): boolean =>
	value === "starter" ||
	value === "flow" ||
	value === "anyone" ||
	value === "signed-in" ||
	(typeof value === "string" &&
		value.startsWith("role:") &&
		value.length > "role:".length);

export const answeredBySignal = (answer: WaitAnswer): boolean =>
	answer !== "flow";

export const roleIn = (answer: WaitAnswer): string | undefined =>
	answer.startsWith("role:") ? answer.slice("role:".length) : undefined;

export const answers = (
	answer: WaitAnswer,
): Rule<{ readonly starter: string | undefined }> => {
	const role = roleIn(answer);
	if (role !== undefined) return hasRole(role);
	if (!answeredBySignal(answer)) return anyOf();
	return answer === "starter"
		? isStarter
		: answer === "signed-in"
			? signedIn
			: anyone;
};

const CONTROL_WAITS: ReadonlyArray<string> = ["end", RETRY];

export interface Reporting {
	readonly report: string;
	readonly parent: string | undefined;
	readonly to: string;
	readonly toParent: string | undefined;
}

const reportRefused = (
	of: string,
	name: string,
	answer: WaitAnswer,
	{ report, parent, to, toParent }: Reporting,
): Refusal | undefined => {
	if (to !== parent && toParent !== report) {
		return {
			reason: `${report} reports to ${to}, which neither started it nor was started by it`,
			next: "report to the flow whose step started this one or to a flow this one's step started; signal any other",
		};
	}
	if (CONTROL_WAITS.includes(name)) {
		return {
			reason: `${of} is a control signal, sent by a person or a service, never by a flow's report`,
			next: "report under a wait the flow answers flow",
			kind: "invalid",
		};
	}
	if (name === MESSAGE_WAIT) {
		return {
			reason: `${of} takes the messages sent to the flow's party`,
			next: "send it as a message to the flow's party with stageMessage",
			kind: "invalid",
		};
	}
	return answer === "flow" || answer === "anyone"
		? undefined
		: {
				reason: `${of} is answered by ${answer}, never by a flow's report`,
				next: "report under a wait the flow answers flow",
				kind: "invalid",
			};
};

export const answerRefused = (
	wait: {
		readonly flow: string;
		readonly name: string;
		readonly answer: WaitAnswer;
	},
	caller: Calling | Reporting,
	starter: string | undefined,
	admits?: Rule<{ readonly starter: string | undefined }>,
): Refusal | undefined => {
	const { flow, name, answer } = wait;
	const of = `${flow}'s wait "${name}"`;
	if ("report" in caller) return reportRefused(of, name, answer, caller);
	if (caller.source === "agent") {
		return {
			reason:
				"a wait is answered by a person or a flow's step, never by an agent's tool",
			next: "ask the person to answer it",
		};
	}
	if (!answeredBySignal(answer)) {
		return name === MESSAGE_WAIT
			? {
					reason: `${of} takes the messages sent to the flow's party`,
					next: "send it as a message to the flow's party, flow:<id> or agent:<id>",
					kind: "invalid",
				}
			: {
					reason: `${of} is answered by flow, a step's report`,
					next: "leave it to the step that reports; a signal never answers it",
					kind: "invalid",
				};
	}
	if (admits !== undefined) {
		if (!CONTROL_WAITS.includes(name)) {
			return {
				reason: `${of} is no control signal, so it is answered by ${answer} whichever service sends it`,
				next: `send it with no rule of the service's; a service states its own only for ${CONTROL_WAITS.join(" or ")}`,
				kind: "invalid",
			};
		}
		return admits(caller, { starter })
			? undefined
			: {
					reason: `${of} is sent by a service whose rule does not admit this caller`,
					next: "ask a caller the service's rule admits",
				};
	}
	if (answers(answer)(caller, { starter })) return undefined;
	if (caller.user === undefined) {
		return {
			reason: `${of} is answered by ${answer}, and nobody is signed in`,
			next: "sign in first",
		};
	}
	const role = roleIn(answer);
	return role === undefined
		? {
				reason: `${of} is answered by its starter, the user who started it`,
				next: "sign in as the user who started it",
			}
		: {
				reason: `${of} is answered by ${answer}`,
				next: `sign in as a user holding the role ${role}`,
			};
};
