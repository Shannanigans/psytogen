import { urls } from "@{{name}}/backend/paths/{{client}}";
import { type FormEvent, useState, useSyncExternalStore } from "react";
import { Link } from "react-router";
import { authClient } from "./auth.ts";
import { unavailable } from "./live.ts";

function onHash(changed: () => void) {
	window.addEventListener("hashchange", changed);
	return () => window.removeEventListener("hashchange", changed);
}

const tokenHere = () =>
	new URLSearchParams(window.location.hash.slice(1)).get("token");

function AskForLink() {
	const [error, setError] = useState<string>();
	const [sentTo, setSentTo] = useState<string>();
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const email = String(new FormData(event.currentTarget).get("email"));
		const result = await authClient.requestPasswordReset({
			email,
			redirectTo: new URL(urls.resetPassword(), window.location.origin).href,
		});
		if (result.error)
			setError(
				unavailable(result.error) ??
					"The link could not be asked for. Try again in a minute.",
			);
		else setSentTo(email);
	}
	if (sentTo !== undefined) {
		return (
			<>
				<h2>Look at your email</h2>
				<p role="status">
					If {sentTo} has an account, a message is on its way to it. Open its
					link within the hour.
				</p>
				<p>
					Nothing there? Look among the junk. If you have no account,{" "}
					<Link to={urls.signUp()}>sign up</Link>.
				</p>
			</>
		);
	}
	return (
		<>
			<form method="post" onSubmit={submit}>
				<label>
					Email
					<input name="email" type="email" autoComplete="email" required />
				</label>
				<button type="submit">Send me a link</button>
			</form>
			{error === undefined ? null : <p role="alert">{error}</p>}
		</>
	);
}

function ChoosePassword({ token }: { readonly token: string }) {
	const [at, setAt] = useState<"asked" | "changed" | "refused">("asked");
	const [error, setError] = useState<string>();
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const result = await authClient.resetPassword({
			newPassword: String(form.get("password")),
			token,
		});
		if (result.error === null) setAt("changed");
		else if (
			result.error.code === "INVALID_TOKEN" ||
			result.error.code === "USER_NOT_FOUND"
		)
			setAt("refused");
		else
			setError(
				result.error.status === 400 && result.error.message
					? `${result.error.message}. Choose another.`
					: (unavailable(result.error) ??
							"The password could not be changed. Try again in a minute."),
			);
	}
	if (at === "changed") {
		return (
			<main>
				<h1>Your password is changed</h1>
				<p>
					The account is signed out everywhere, and any key it had has ended.
				</p>
				<p>
					<Link to={urls.signIn()}>Sign in</Link>
				</p>
			</main>
		);
	}
	if (at === "refused") {
		return (
			<main>
				<h1>This link no longer works</h1>
				<p>A link works once, and for an hour. Ask for another.</p>
				<AskForLink />
			</main>
		);
	}
	return (
		<main>
			<h1>Choose a new password</h1>
			<form method="post" onSubmit={submit}>
				<label>
					New password
					<input
						name="password"
						type="password"
						autoComplete="new-password"
						required
					/>
				</label>
				<button type="submit">Change my password</button>
			</form>
			{error === undefined ? null : <p role="alert">{error}</p>}
			<p>This signs the account out everywhere and ends every key it has.</p>
		</main>
	);
}

export function ResetPassword() {
	const token = useSyncExternalStore(onHash, tokenHere, () => undefined);
	if (token) return <ChoosePassword key={token} token={token} />;
	return (
		<main>
			<h1>Reset your password</h1>
			{token === undefined ? null : <AskForLink />}
			<p>
				<Link to={urls.signIn()}>Back to sign in</Link>
			</p>
		</main>
	);
}
