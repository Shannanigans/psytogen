import { urls } from "@{{name}}/backend/paths/{{client}}";
import { type FormEvent, useState } from "react";
import { authClient } from "./auth.ts";
import { unavailable } from "./live.ts";

export const linkPage = (): string =>
	new URL(urls.verifyEmail(), window.location.origin).href;

export function AnotherLink() {
	const [said, setSaid] = useState<string>();
	async function submit(event: FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const { error } = await authClient.sendVerificationEmail({
			email: String(form.get("email")),
			callbackURL: linkPage(),
		});
		setSaid(
			error === null
				? "If that address has an account waiting to be confirmed, a new link is on its way to it."
				: (unavailable(error) ??
						"The link could not be asked for. Try again in a minute."),
		);
	}
	return (
		<>
			<form onSubmit={submit}>
				<label>
					Email
					<input name="email" type="email" autoComplete="email" required />
				</label>
				<button type="submit">Send me another link</button>
			</form>
			{said === undefined ? null : <p role="status">{said}</p>}
		</>
	);
}
