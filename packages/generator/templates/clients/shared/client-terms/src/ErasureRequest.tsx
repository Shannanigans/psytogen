import { unavailable } from "./live.ts";
import { trpc } from "./trpc.ts";

export type Asking =
	| {
			readonly at: "offered";
			readonly problem?: string;
			readonly calledOff?: boolean;
	  }
	| { readonly at: "confirming" | "filing" | "begun" }
	| {
			readonly at: "filed" | "doubting" | "cancelling";
			readonly runsAt: string;
			readonly problem?: string;
	  };

export type Requested = {
	readonly runsAt: string;
	readonly open: boolean;
	readonly mayCancel: boolean;
} | null;

export function askingOf(request: Requested): Asking {
	if (request === null) return { at: "offered" };
	if (!request.open) return { at: "offered", calledOff: true };
	return request.mayCancel
		? { at: "filed", runsAt: request.runsAt }
		: { at: "begun" };
}

/** In UTC, so a page the server draws says the same day as the browser's. */
const dayOf = (at: string): string =>
	`${new Date(at).toLocaleDateString("en-GB", { dateStyle: "long", timeZone: "UTC" })} (UTC)`;

export function ErasureRequest({
	asking,
	onAsking,
}: {
	asking: Asking;
	onAsking: (asking: Asking) => void;
}) {
	async function file() {
		onAsking({ at: "filing" });
		try {
			const { runsAt } = await trpc.erasure.ask.mutate({});
			onAsking({ at: "filed", runsAt });
		} catch (error) {
			const problem =
				unavailable(error) ??
				"Your request may not have been filed. Ask again: asking twice changes nothing.";
			onAsking({ at: "offered", problem });
		}
	}
	async function callOff(runsAt: string) {
		onAsking({ at: "cancelling", runsAt });
		try {
			await trpc.erasure.cancel.mutate({});
			onAsking({ at: "offered", calledOff: true });
		} catch (error) {
			const problem =
				unavailable(error) ??
				"Your request may not have been called off. Load the page again to see where it stands.";
			onAsking({ at: "filed", runsAt, problem });
		}
	}
	if (asking.at === "begun") {
		return (
			<span role="status">
				Your account and your data are being erased. This cannot be called off.
			</span>
		);
	}
	if (asking.at !== "offered" && "runsAt" in asking) {
		const { at, runsAt, problem } = asking;
		const filed = at === "filed";
		return (
			<>
				<p role="status">
					{`Your request is filed. Your account and your data will be erased after ${dayOf(runsAt)}, unless you call it off.`}
				</p>
				<button
					key="call-off"
					type="button"
					disabled={at === "cancelling"}
					onClick={() => onAsking({ at: filed ? "doubting" : "filed", runsAt })}
				>
					{filed ? "Call off my request" : "Keep my request"}
				</button>{" "}
				{filed ? null : (
					<button
						type="button"
						disabled={at === "cancelling"}
						onClick={() => callOff(runsAt)}
					>
						Yes, call it off
					</button>
				)}
				{problem === undefined ? null : <p role="alert">{problem}</p>}
			</>
		);
	}
	const offered = asking.at === "offered";
	return (
		<>
			{offered && asking.calledOff === true ? (
				<p role="status">
					Your request is called off, and nothing will be erased. If you still
					want your data erased, ask again.
				</p>
			) : null}
			<p>
				{offered
					? "Have your account and your data erased."
					: "Erase your account and all your data, once a waiting period is over?"}
			</p>
			<button
				type="button"
				disabled={asking.at === "filing"}
				onClick={() => onAsking({ at: offered ? "confirming" : "offered" })}
			>
				{offered ? "Ask to be erased" : "Keep my data"}
			</button>{" "}
			{offered ? null : (
				<button type="button" disabled={asking.at === "filing"} onClick={file}>
					Yes, erase my data
				</button>
			)}
			{offered && asking.problem !== undefined ? (
				<p role="alert">{asking.problem}</p>
			) : null}
		</>
	);
}
