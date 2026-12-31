export type Reading<T> =
	| { readonly state: "reading" }
	| { readonly state: "failed"; readonly line: string }
	| { readonly state: "read"; readonly read: T };

export type Answered<T> = Exclude<Reading<T>, { readonly state: "reading" }>;

export const READING: Reading<never> = { state: "reading" };

export const readAs = <T>(read: T): Answered<T> => ({ state: "read", read });

export const failedAs = (line: string): Answered<never> => ({
	state: "failed",
	line,
});

export const readOf = <T>(reading: Reading<T>): T | undefined =>
	reading.state === "read" ? reading.read : undefined;

export function said<T, A>(
	reading: Reading<T>,
	on: {
		readonly reading: () => A;
		readonly failed: (line: string) => A;
		readonly read: (read: T) => A;
	},
): A {
	switch (reading.state) {
		case "reading":
			return on.reading();
		case "failed":
			return on.failed(reading.line);
		case "read":
			return on.read(reading.read);
	}
}

export const inner = <T>(reading: Reading<Answered<T>>): Reading<T> =>
	said<Answered<T>, Reading<T>>(reading, {
		reading: () => READING,
		failed: failedAs,
		read: (answer) => answer,
	});
