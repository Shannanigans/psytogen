import { type FormEvent, useEffect, useRef, useState } from "react";
import { type Asking, ErasureRequest } from "./ErasureRequest.tsx";
import { codeOf, unavailable } from "./live.ts";
import { PolicyLink, titleOf } from "./PolicyLink.tsx";
import { markShown } from "./terms.ts";
import { trpc } from "./trpc.ts";

export type Asked = {
	readonly policy: string;
	readonly asks: "acceptance" | "consent" | "nothing";
	readonly version: number;
	readonly again: boolean;
};

export function answersOf(asked: readonly Asked[], form: FormData) {
	const answered = (answer: string) =>
		asked
			.filter(({ asks, policy }) =>
				asks === "consent"
					? form.get(policy) === answer
					: asks === "acceptance" && answer === "agree",
			)
			.map(({ policy, version }) => ({ policy, version }));
	return { policies: answered("agree"), declined: answered("decline") };
}

export const saidOf = (error: unknown): string =>
	codeOf(error) === "NOT_FOUND"
		? "The policies have changed since this page was opened, so nothing was saved. Read the list again, and answer it as it stands now."
		: (unavailable(error) ?? "Your answer was not saved. Try again.");

export const mayHaveChanged = (error: unknown): boolean =>
	codeOf(error) !== undefined && unavailable(error) === undefined;

export function AskedPolicies({
	asked,
	onward,
	onAnswered,
	onRefused,
	signOut,
	onSignedOut,
}: {
	asked: readonly Asked[];
	onward: string;
	onAnswered: () => void;
	onRefused: () => void;
	signOut: () => Promise<{ readonly error: unknown }>;
	onSignedOut: () => void;
}) {
	const heading = useRef<HTMLHeadingElement>(null);
	const [sending, setSending] = useState(false);
	const [problem, setProblem] = useState<string>();
	const [staying, setStaying] = useState<string>();
	const [asking, setAsking] = useState<Asking>({ at: "offered" });
	useEffect(() => heading.current?.focus(), []);
	useEffect(markShown, []);
	const terms = asked.filter(({ asks }) => asks === "acceptance");
	const consents = asked.filter(({ asks }) => asks === "consent");
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		setSending(true);
		setProblem(undefined);
		try {
			await trpc.acceptance.accept.mutate(answersOf(asked, form));
			onAnswered();
		} catch (error) {
			setProblem(saidOf(error));
			setSending(false);
			if (mayHaveChanged(error)) onRefused();
		}
	}
	async function leave() {
		setStaying(undefined);
		const { error } = await signOut();
		if (error === null) onSignedOut();
		else {
			setStaying(unavailable(error) ?? "You are still signed in. Try again.");
		}
	}
	return (
		<main>
			<h1 ref={heading} tabIndex={-1}>
				Before you go on
			</h1>
			<form onSubmit={submit}>
				{terms.length === 0 ? null : (
					<>
						<p>Read and accept these to go on:</p>
						<ul>
							{terms.map((each) => (
								<li key={each.policy}>
									<PolicyLink {...each} />
								</li>
							))}
						</ul>
					</>
				)}
				{consents.length === 0 ? null : (
					<>
						<p>These are your choice, and you may go on either way:</p>
						<ul>
							{consents.map((each) => (
								<li key={`${each.policy} ${each.version}`}>
									<PolicyLink {...each} />
									<label>
										{`Your answer on ${titleOf(each.policy)}`}
										<select name={each.policy} defaultValue="" required>
											<option value="" disabled>
												Choose
											</option>
											<option value="agree">I agree</option>
											<option value="decline">I decline</option>
										</select>
									</label>
								</li>
							))}
						</ul>
					</>
				)}
				<button type="submit" disabled={sending}>
					{terms.length === 0 ? "Save and go on" : "Accept and go on"}
				</button>
			</form>
			{problem === undefined ? null : <p role="alert">{problem}</p>}
			{terms.length === 0 ? (
				<p>
					<a href={onward}>Go on without answering</a>, and be asked again at
					your next sign-in.
				</p>
			) : (
				<>
					<p>If you do not want to accept, you can instead:</p>
					<ul>
						<li>
							Leave, and answer another time.
							<button type="button" onClick={leave}>
								Sign out
							</button>
							{staying === undefined ? null : <p role="alert">{staying}</p>}
						</li>
						<li>
							<ErasureRequest asking={asking} onAsking={setAsking} />
						</li>
					</ul>
				</>
			)}
		</main>
	);
}
