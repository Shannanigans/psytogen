import type { Auth } from "./auth.ts";

export type Credentials = {
	readonly lengths: { readonly min: number; readonly max: number };
	readonly id: (model: "user" | "account") => string | false;
	readonly hash: (password: string) => Promise<string>;
};

let held:
	| { readonly make: () => Auth; readonly reach: "whole" | "credentials" }
	| undefined;

export function useSignInLibrary(
	make: (() => Auth) | undefined,
	reach: "whole" | "credentials" = "whole",
): void {
	held = make === undefined ? undefined : { make, reach };
}

export function signInLibrary(): Auth {
	if (held?.reach !== "whole") {
		throw new Error("no sign-in library: run the command through pnpm command");
	}
	return held.make();
}

export async function credentials(): Promise<Credentials> {
	if (held === undefined) {
		throw new Error(
			"no sign-in library: run it through pnpm command or the server",
		);
	}
	const library = await held.make().$context;
	const { minPasswordLength: min, maxPasswordLength: max } =
		library.password.config;
	return {
		lengths: { min, max },
		id: (model) => library.generateId({ model }),
		hash: (password) => library.password.hash(password),
	};
}
