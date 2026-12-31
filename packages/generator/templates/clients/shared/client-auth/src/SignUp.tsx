import { urls } from "@{{name}}/backend/paths/{{client}}";
import { type FormEvent, useState } from "react";
import { Link } from "react-router";
import { AnotherLink, linkPage } from "./AnotherLink.tsx";
import { authClient } from "./auth.ts";

export function SignUp() {
	const [error, setError] = useState<string>();
	const [sentTo, setSentTo] = useState<string>();
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const email = String(form.get("email"));
		const result = await authClient.signUp.email({
			name: String(form.get("name")),
			email,
			password: String(form.get("password")),
			callbackURL: linkPage(),
		});
		if (result.error) setError(result.error.message || "sign-up failed");
		else setSentTo(email);
	}
	if (sentTo !== undefined) {
		return (
			<main>
				<h1>Look at your email</h1>
				<p>
					An email is on its way to {sentTo}. Open the link in it within the
					hour and enter the password you just chose, then sign in.
				</p>
				<h2>Nothing there?</h2>
				<p>Look among the junk, or ask for another.</p>
				<AnotherLink />
			</main>
		);
	}
	return (
		<main>
			<h1>Sign up</h1>
			<form method="post" onSubmit={submit}>
				<label>
					Name
					<input name="name" autoComplete="name" required />
				</label>
				<label>
					Email
					<input name="email" type="email" autoComplete="email" required />
				</label>
				<label>
					Password
					<input
						name="password"
						type="password"
						autoComplete="new-password"
						required
					/>
				</label>
				<button type="submit">Sign up</button>
			</form>
			{error === undefined ? null : <p role="alert">{error}</p>}
			<p>
				Have an account? <Link to={urls.signIn()}>Sign in</Link>
			</p>
		</main>
	);
}
