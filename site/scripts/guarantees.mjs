import { readFileSync } from "node:fs";
import { join } from "node:path";

/** What each case asserts, in plain words: no more than the test does. */
const SAID = {
	G1: "A flow whose run dies inside its second step is finished by another worker, and the first step, already recorded, does not run again.",
	G2: "A flow waiting for a signal has no run going: its run ends at the wait, and another begins when the signal has come.",
	G3: "A timer outlives the worker that started it: another worker carries the flow on once the time has passed, and not before.",
	G4: "A signal sent after a flow is started and before it first runs is kept, and the flow takes it.",
	G5: "A signal to a flow that has completed is refused, and nothing is recorded.",
	G6a: "Code of another version does not run a flow: one started and waiting at version 1 is refused by version 2.",
	G6b: "The same holds for a flow that offers tools to a model.",
	G7: "A signal sent twice with one key is recorded once, so it answers one wait and not two.",
	G8: "A flow that lists a cancel signal can take it at a wait, run a clean-up step and return.",
	G9: "A flow ended from outside runs nothing more and records nothing more.",
	G10: "A long flow can go on in a new segment with a journal of its own, and signals sent to the first id reach it.",
	G11: "A step can start a child flow, and the child can send its answer to a wait of its parent.",
	G12: "A recorded flow can be replayed: the same code follows its journal, and code that no longer does is found.",
	G13: "A step given three tries that fails twice succeeds on the third, and both failures are recorded. This case tests retries alone.",
	G14: "A wait with a deadline tells the flow that time ran out, and a signal cannot pass itself off as that.",
};

/** What is missing from each that does not hold in full. */
const LACKS = {
	G9: "A step already running when the flow is ended is not stopped. On Postgres the command to end a flow is refused while a worker is running it, and you give it again.",
};

export const SUITE = "packages/flow/src/guarantees";

const text = (written) =>
	written.startsWith("'") ? written.slice(1, -1) : JSON.parse(written);

const STRING = String.raw`("(?:[^"\\]|\\.)*"|'[^']*')`;

/** The suite's cases, each with its committed verdict: read from the repository, since no package holds the suite. */
export function guarantees(repository) {
	const read = (file) => readFileSync(join(repository, SUITE, file), "utf8");
	const cases = [
		...read("guarantees.parity.ts").matchAll(
			new RegExp(
				String.raw`code: "(\w+)",\s*source:\s*${STRING},\s*sentence:\s*${STRING}`,
				"g",
			),
		),
	].map(([, code, source, sentence]) => ({
		code,
		source: text(source),
		sentence: text(sentence),
	}));
	const { leader, guarantees: verdicts } = JSON.parse(read("guarantees.json"));
	const codes = [
		cases.map(({ code }) => code),
		verdicts.map(({ code }) => code),
		Object.keys(SAID),
	].map((each) => each.join(" "));
	if (new Set(codes).size !== 1)
		throw new Error(
			`the suite's cases, its verdicts and the sentences differ:\n${codes.join("\n")}`,
		);
	const partial = verdicts.filter(({ verdict }) => verdict !== "PASS");
	const said = Object.keys(LACKS).join(" ");
	if (partial.map(({ code }) => code).join(" ") !== said)
		throw new Error(`the cases that do not hold in full are not ${said}`);
	return {
		leader,
		cases: cases.map((each, at) => ({
			...each,
			says: SAID[each.code],
			verdict: verdicts[at].verdict,
			...(verdicts[at].reason === undefined
				? {}
				: { reason: verdicts[at].reason, lacks: LACKS[each.code] }),
		})),
	};
}
