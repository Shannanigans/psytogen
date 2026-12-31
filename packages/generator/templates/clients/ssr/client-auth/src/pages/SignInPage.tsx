import { urls } from "@{{name}}/backend/paths/{{client}}";
import { type FormEvent, useState } from "react";
import { Link, useNavigate } from "react-router";
import { authClient } from "../auth.ts";
import { unavailable } from "../live.ts";
import { headersFor, pageMeta } from "../seo/site.ts";

export const meta = pageMeta("Sign in", "Sign in with email and password.");

export const headers = headersFor("anyone");

export default function SignInPage() {
	const navigate = useNavigate();
	const [error, setError] = useState<{ message?: string | undefined }>();
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const result = await authClient.signIn.email({
			email: String(form.get("email")),
			password: String(form.get("password")),
		});
		if (result.error) setError(result.error);
		else navigate(urls.home());
	}
	return (
		<main>
			<h1>Sign in</h1>
			<form method="post" onSubmit={submit}>
				<label>
					Email
					<input name="email" type="email" autoComplete="email" required />
				</label>
				<label>
					Password
					<input
						name="password"
						type="password"
						autoComplete="current-password"
						required
					/>
				</label>
				<button type="submit">Sign in</button>
			</form>
			{error === undefined ? null : (
				<p role="alert">
					{unavailable(error) ?? (
						<>
							{error.message || "sign-in failed"}.{" "}
							<Link to={urls.verifyEmail()}>Send me another link</Link>
						</>
					)}
				</p>
			)}
			<p>
				<Link to={urls.resetPassword()}>Forgot your password?</Link>
			</p>
			<p>
				No account yet? <Link to={urls.signUp()}>Sign up</Link>
			</p>
		</main>
	);
}
