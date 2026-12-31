const TOLD_EVERY = 3_600_000;

export interface Trouble {
	readonly found: (why: string, since?: Date) => void;
	readonly over: () => void;
	readonly drop: () => void;
}

export function troubleOf(
	subject: string,
	{ ended = "well again, after a trouble", every = TOLD_EVERY } = {},
): Trouble {
	let began: string | undefined;
	let last = "";
	let again: NodeJS.Timeout | undefined;
	const told = new Set<string>();
	const tell = () => {
		told.add(last);
		console.error(`${subject}: since ${began}: ${last}`);
	};
	const drop = () => {
		clearInterval(again);
		began = undefined;
		told.clear();
	};
	return {
		found: (why, since = new Date()) => {
			last = why;
			if (began === undefined) {
				began = since.toISOString();
				again = setInterval(() => {
					told.clear();
					tell();
				}, every);
				again.unref();
			}
			if (!told.has(why)) tell();
		},
		over: () => {
			if (began !== undefined)
				console.error(`${subject}: ${ended} since ${began}`);
			drop();
		},
		drop,
	};
}
