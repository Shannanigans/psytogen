export type Note =
	| { readonly person: string; readonly state: "erased" }
	| RequestNote;

export const REQUEST_NOTED = ["asked", "cancelled"] as const;

export type RequestNote = {
	readonly person: string;
	readonly state: (typeof REQUEST_NOTED)[number];
	readonly askedAt: string;
	readonly runsAt: string;
};

export const erasureOf = (person: string): Note => ({
	person,
	state: "erased",
});

export const waitingOf = (
	request: Omit<RequestNote, "state">,
): RequestNote => ({
	...request,
	state: "asked",
});

export const isOfRequest = (note: Note): note is RequestNote =>
	note.state !== "erased";

/** The later by the requests themselves, never by when a note landed: nobody is asked for after their erasure, and one request is called off after it was asked. */
export const laterOf = (one: Note, other: Note): Note => {
	if (!isOfRequest(one)) return one;
	if (!isOfRequest(other)) return other;
	if (one.askedAt !== other.askedAt) {
		return one.askedAt > other.askedAt ? one : other;
	}
	return one.state === "cancelled" ? one : other;
};

export const linesOf = (note: Note): readonly string[] =>
	isOfRequest(note)
		? [note.person, note.state, note.askedAt, note.runsAt]
		: [note.person];

export const noteOf = (lines: readonly string[]): Note | undefined => {
	const [person = "", state, askedAt, runsAt] = lines;
	if (lines.length === 1) return erasureOf(person);
	return (state === "asked" || state === "cancelled") &&
		askedAt !== undefined &&
		runsAt !== undefined
		? { person, state, askedAt, runsAt }
		: undefined;
};
