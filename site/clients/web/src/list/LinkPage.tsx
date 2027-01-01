import type { ReactNode } from "react";
import { Form, useLocation, useNavigation } from "react-router";
import type { Answer } from "./answer.ts";

/** The page a mailed link opens: opening it does nothing, since a mail scanner opens links too. */
export function LinkPage(props: {
	readonly answer: Answer | undefined;
	readonly title: string;
	readonly says: ReactNode;
	readonly press: string;
	readonly done: { readonly title: string; readonly says: ReactNode };
	readonly spent: { readonly title: string; readonly says: ReactNode };
}) {
	const { answer, press, done, spent } = props;
	const { search } = useLocation();
	const sending = useNavigation().state !== "idle";
	const shown = answer === "done" ? done : answer === "invalid" ? spent : props;
	return (
		<main className="link-page">
			<h1>{shown.title}</h1>
			<p>{shown.says}</p>
			{shown === props && (
				<Form method="post" action={search === "" ? "?" : search}>
					<span className="control press">
						<button type="submit" disabled={sending}>
							{press}
						</button>
					</span>
				</Form>
			)}
			{(answer === "failed" || answer === "tooMany") && (
				<p className="join-answer" role="status">
					That did not work. Try again in a moment.
				</p>
			)}
		</main>
	);
}
