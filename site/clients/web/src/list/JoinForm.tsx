import { urls } from "@site/backend/paths/web";
import { useCallback, useEffect, useMemo, useRef } from "react";
import { Link, useFetcher, useLocation } from "react-router";
import { type Bound, usePageKeys } from "../keys/bound.ts";
import { type Answer, LIST } from "./answer.ts";

const REFUSED: Readonly<Record<Exclude<Answer, "done">, string>> = {
	invalid: "That is not an email address.",
	tooMany: "Too many tries from your network. Try again in an hour.",
	failed: "It was not sent. Try again in a moment.",
};

/** What is said once an address was sent is the same whether it is new, waiting or on the list. */
export function JoinForm({ given }: { given?: Answer | undefined }) {
	const fetcher = useFetcher<{ answer: Answer }>();
	const input = useRef<HTMLInputElement>(null);
	const location = useLocation();
	const sending = fetcher.state !== "idle";
	const answer = sending ? undefined : (fetcher.data?.answer ?? given);
	const refused =
		answer === undefined || answer === "done" ? undefined : REFUSED[answer];
	const go = useCallback(() => {
		document.getElementById(LIST)?.scrollIntoView();
		input.current?.focus({ preventScroll: true });
	}, []);
	useEffect(() => {
		if (location.hash === `#${LIST}`) go();
	}, [location, go]);
	usePageKeys(
		useMemo(
			(): readonly Bound[] => [
				{ press: "l", help: "join the mailing list", run: go },
			],
			[go],
		),
	);
	return (
		<section className="join" id={LIST} aria-labelledby="join-title">
			<div>
				<h2 id="join-title">Get Psytogen's news by email</h2>
				<p>
					We email you when there is a release, a new article or other Psytogen
					news.
				</p>
				<p>
					You are on the list once you use the link that we email you. We delete
					an address after seven days if nobody confirms it. We keep yours until
					you take it off with the link in any email, or until we have sent
					nothing for a year.{" "}
					<Link to={urls.privacy()}>What this site keeps about you</Link>
				</p>
			</div>
			<div className="join-side">
				{answer === "done" ? (
					<div className="join-done" role="status">
						<strong>Look in your inbox.</strong>
						<p>
							If this address is not on the list yet, a link is on its way. Open
							it to confirm.
						</p>
						<p>
							If you find nothing there, look in your spam folder. We email an
							address at most once per day, and you can ask again tomorrow.
						</p>
					</div>
				) : (
					<fetcher.Form method="post" action={urls.mailinglist()} noValidate>
						<label htmlFor="email">Email address</label>
						<div className="join-row">
							<span className={refused ? "control bad" : "control"}>
								<input
									ref={input}
									id="email"
									name="email"
									type="email"
									autoComplete="email"
									maxLength={254}
									placeholder="you@example.com"
									readOnly={sending}
									aria-invalid={answer === "invalid"}
									aria-describedby="join-answer"
								/>
							</span>
							<span className="control press">
								<button type="submit" disabled={sending}>
									{sending ? "Sending…" : "Join the list"}
								</button>
							</span>
						</div>
						<p id="join-answer" className="join-answer" role="status">
							{refused}
						</p>
					</fetcher.Form>
				)}
			</div>
		</section>
	);
}
