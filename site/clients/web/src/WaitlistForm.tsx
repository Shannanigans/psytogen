import { urls } from "@site/backend/paths/web";
import { TRPCClientError } from "@trpc/client";
import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { Link } from "react-router";
import { trpc } from "./trpc.ts";

export type Status = "idle" | "sending" | "done" | "refused" | "failed";

export type Settled = Exclude<Status, "idle" | "sending">;

export function flowId(
	fill: (bytes: Uint8Array<ArrayBuffer>) => unknown = (bytes) =>
		crypto.getRandomValues(bytes),
): string {
	const bytes = new Uint8Array(16);
	fill(bytes);
	return [...bytes].map((byte) => byte.toString(16).padStart(2, "0")).join("");
}

/** What the server answers is never read: the forms must not say whether an address is held. */
export async function settled(press: () => Promise<unknown>): Promise<Settled> {
	try {
		await press();
		return "done";
	} catch (error) {
		return error instanceof TRPCClientError &&
			error.data?.code === "BAD_REQUEST"
			? "refused"
			: "failed";
	}
}

export type Words = {
	readonly label: string;
	readonly lead: string;
	readonly note: ReactNode;
	readonly press: string;
	readonly done: string;
};

export const JOIN: Words = {
	label: "Waitlist",
	lead: "Hear when Psytogen opens.",
	note: (
		<>
			Your address is kept to tell you when Psytogen opens, and for nothing
			else.{" "}
			<Link to={urls.privacy()}>What is kept, and how to take it off</Link>.
		</>
	),
	press: "Join the waitlist",
	done: "Thank you. You are on the list.",
};

export const LEAVE: Words = {
	label: "Take an address off",
	lead: "Take an address off the waitlist.",
	note: "Type the address you joined with.",
	press: "Take it off",
	done: "Done. If that address was on the list, it has been taken off.",
};

export function AddressBand(props: {
	words: Words;
	status: Status;
	ready: boolean;
	email: string;
	onEmail: (email: string) => void;
	onSubmit: (event: FormEvent<HTMLFormElement>) => void;
}) {
	const { words, status, ready, email, onEmail, onSubmit } = props;
	return (
		<section className="waitlist" aria-labelledby="waitlist">
			<div className="wrap">
				<div className="waitlist-says">
					<div className="label" id="waitlist">
						{words.label}
					</div>
					<p className="waitlist-lead">{words.lead}</p>
					<p className="waitlist-note">{words.note}</p>
				</div>
				<form noValidate onSubmit={onSubmit}>
					<label className="label" htmlFor="email">
						Email address
					</label>
					<div className="waitlist-fields">
						<input
							id="email"
							type="email"
							autoComplete="email"
							placeholder="you@example.com"
							value={email}
							onChange={(event) => onEmail(event.target.value)}
						/>
						<button
							className="primary"
							type="submit"
							disabled={!ready || status === "sending"}
						>
							{words.press}
						</button>
					</div>
					<div className="waitlist-answer" aria-live="polite">
						{status === "done" && (
							<span>
								<span role="img" aria-label="holds" className="holds">
									●
								</span>{" "}
								{words.done}
							</span>
						)}
						{status === "refused" && (
							<span className="fails">
								<span role="img" aria-label="fails">
									▲
								</span>{" "}
								That is not an email address.
							</span>
						)}
						{status === "failed" && (
							<span className="fails">
								<span role="img" aria-label="fails">
									▲
								</span>{" "}
								The address was not sent. Try again in a moment.
							</span>
						)}
					</div>
					<noscript>This form needs JavaScript.</noscript>
				</form>
			</div>
		</section>
	);
}

/** The server renders nothing of a visitor: shared caches keep the pages. */
function AddressForm({
	words,
	send,
}: {
	words: Words;
	send: (email: string) => Promise<unknown>;
}) {
	const [email, setEmail] = useState("");
	const [status, setStatus] = useState<Status>("idle");
	// Before the page runs, a press would send the address in the page's URL.
	const [ready, setReady] = useState(false);
	useEffect(() => setReady(true), []);
	return (
		<AddressBand
			words={words}
			status={status}
			ready={ready}
			email={email}
			onEmail={(next) => {
				setEmail(next);
				setStatus("idle");
			}}
			onSubmit={(event) => {
				event.preventDefault();
				if (status === "sending") return;
				setStatus("sending");
				void settled(() => send(email)).then(setStatus);
			}}
		/>
	);
}

export const WaitlistForm = () => (
	<AddressForm
		words={JOIN}
		send={(email) => trpc.waitlist.joinStart.mutate({ id: flowId(), email })}
	/>
);

export const LeaveForm = () => (
	<AddressForm
		words={LEAVE}
		send={(email) => trpc.waitlist.leave.mutate({ email })}
	/>
);
