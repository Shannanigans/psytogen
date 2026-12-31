import { urls } from "@{{name}}/backend/paths/{{client}}";
import { type FormEvent, useState } from "react";
import { Link, useSearchParams } from "react-router";
import { AnotherLink } from "./AnotherLink.tsx";
import { authClient } from "./auth.ts";
import { unavailable } from "./live.ts";

/** The password proves the address, not the opening of the page: its owner may be reading a stranger's sign-up. */
export function VerifyEmail() {
	const [query] = useSearchParams();
	const token = query.get("token");
	const [at, setAt] = useState<"asked" | "confirmed" | "refused">("asked");
	const [error, setError] = useState<string>();
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const result = await authClient.$fetch<{ status: boolean }>(
			"/confirm-email",
			{
				method: "POST",
				body: { token, password: String(form.get("password")) },
			},
		);
		if (result.error === null) setAt("confirmed");
		else if (result.error.status === 400) setAt("refused");
		else
			setError(
				result.error.status === 401
					? "The address is not confirmed with that password."
					: (unavailable(result.error) ??
							"The address could not be confirmed. Try again in a minute."),
			);
	}
	if (at === "confirmed") {
		return (
			<main>
				<h1>Your address is confirmed</h1>
				<p>
					<Link to={urls.signIn()}>Sign in</Link>
				</p>
			</main>
		);
	}
	if (token === null || at === "refused") {
		return (
			<main>
				<h1>
					{token === null
						? "Confirm your address"
						: "This link no longer works"}
				</h1>
				<p>
					A link works for an hour, and until somebody signs up with the address
					again. Ask for another, and open the newest.
				</p>
				<AnotherLink />
			</main>
		);
	}
	return (
		<main>
			<h1>Confirm your address</h1>
			<form method="post" onSubmit={submit}>
				<label>
					The password you signed up with
					<input
						name="password"
						type="password"
						autoComplete="current-password"
						required
					/>
				</label>
				<button type="submit">Confirm my address</button>
			</form>
			{error === undefined ? null : <p role="alert">{error}</p>}
			<p>
				Not you, or not the password you know?{" "}
				<Link to={urls.signUp()}>Sign up again</Link>, and the new sign-up takes
				the place of this one.
			</p>
		</main>
	);
}
