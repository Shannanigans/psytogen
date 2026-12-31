import {
	type Fact,
	type NotEnded,
	noJournal,
	type PartyId,
	replaceGateway,
	runService,
	type StaleWrite,
	type StoreError,
} from "@psytogen/flow";
import type { Effect } from "effect";
import { flowEnded } from "./gateways/flowEnded.js";
import { reached } from "./segments.js";
import { AS_NOBODY, served } from "./served.js";
import { end } from "./services/end.js";

export type EndOptions = {
	readonly by?: string | undefined;
	readonly reason: string;
};

export type EndInstance = (
	databaseUrl: string,
	flowId: string,
	options: { readonly by?: PartyId | undefined; readonly reason: string },
) => Effect.Effect<Fact, NotEnded | StaleWrite | StoreError>;

export type EndAnswer =
	| { readonly code: 0; readonly stdout: string }
	| { readonly code: 2; readonly stderr: string };

export async function endAnswer(
	flowId: string,
	options: EndOptions,
	databaseUrl: string,
	ending?: EndInstance,
): Promise<EndAnswer> {
	const ran = runService(
		end,
		{ flowId, ...options, database: databaseUrl },
		AS_NOBODY,
		noJournal,
	);
	let stderr = "";
	const answered = await served(
		"end",
		ending === undefined ? ran : replaceGateway(ran, flowEnded, ending),
		{ stderr: { write: (text: string) => (stderr += text) } },
	);
	if (answered === undefined) return { code: 2, stderr };
	const { segment, seq, next } = answered.answer;
	const on = next === undefined ? "" : `, its thread going on as ${next}`;
	return {
		code: 0,
		stdout: `ended ${reached(flowId, segment)} at seq ${seq}${on}: ${options.reason}\n`,
	};
}
