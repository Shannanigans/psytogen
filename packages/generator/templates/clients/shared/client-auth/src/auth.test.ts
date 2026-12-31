import { afterEach, expect, test, vi } from "vitest";
import { authClient } from "./auth.ts";
import { UNREACHED, unavailable } from "./live.ts";

afterEach(() => {
	vi.unstubAllGlobals();
});

test("a form is answered, never thrown at, when the server is not reached: every call of the sign-in library's resolves to an error the page says", async () => {
	vi.stubGlobal("fetch", async () => {
		throw new TypeError("Failed to fetch");
	});
	const email = "ada@example.com";
	const asked = [
		authClient.signIn.email({ email, password: "a" }),
		authClient.signUp.email({ name: "Ada", email, password: "a" }),
		authClient.sendVerificationEmail({ email }),
		authClient.requestPasswordReset({ email }),
		authClient.resetPassword({ newPassword: "a", token: "t" }),
		authClient.$fetch("/confirm-email", { method: "POST" }),
		authClient.signOut(),
	];
	for (const { error } of await Promise.all<{ error: unknown }>(asked)) {
		expect(unavailable(error)).toBe(UNREACHED);
	}
});

test("a refusal of the server's own keeps its status and its words", async () => {
	vi.stubGlobal("fetch", async () =>
		Response.json({ code: "INVALID", message: "Not it" }, { status: 401 }),
	);
	const { error } = await authClient.signIn.email({
		email: "ada@example.com",
		password: "a",
	});
	expect(error).toMatchObject({ status: 401, message: "Not it" });
});
