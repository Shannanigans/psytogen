import { connect, createServer, type Socket } from "node:net";

export interface Wire {
	readonly url: string;
	readonly refused: ReadonlyArray<string>;
	readonly silence: (
		at:
			| ((
					statement: string,
					bytes: string,
			  ) => boolean | "lost" | "cancelled" | number | undefined)
			| undefined,
	) => void;
	readonly silenced: () => number;
}

const CANCEL = 80877102;

const cancelled = () => {
	const fields = Buffer.from(
		"SERROR\0VERROR\0C57014\0Mcanceling statement due to user request\0\0",
	);
	const head = Buffer.from([0x45, 0, 0, 0, 0]);
	head.writeInt32BE(4 + fields.length, 1);
	return Buffer.concat([head, fields]);
};

const wordsEnd = (bytes: Buffer, from: number) => bytes.indexOf(0, from);

const framed = (
	startup: boolean,
	each: (letter: string, body: Buffer, whole: Buffer) => void,
) => {
	let held: Buffer = Buffer.alloc(0);
	let first = startup;
	return (chunk: Buffer) => {
		held = Buffer.concat([held, chunk]);
		for (;;) {
			const at = first ? 0 : 1;
			if (held.length < at + 4) return;
			const size = at + held.readInt32BE(at);
			if (held.length < size) return;
			const whole = held.subarray(0, size);
			held = held.subarray(size);
			const letter = first ? "" : String.fromCharCode(whole[0] ?? 0);
			first = false;
			each(letter, whole.subarray(at + 4), whole);
		}
	};
};

export const withWire = async <A>(
	database: string,
	use: (wire: Wire) => Promise<A>,
): Promise<A> => {
	const to = new URL(database);
	const refused: Array<string> = [];
	const sockets = new Set<Socket>();
	let at: Parameters<Wire["silence"]>[0];
	let silenced = 0;
	let cancel: (() => void) | undefined;
	const server = createServer((client) => {
		const server = connect(Number(to.port || 5432), to.hostname);
		for (const [one, other] of [
			[client, server],
			[server, client],
		] as const) {
			sockets.add(one);
			one.on("error", () => other.destroy());
			one.on("close", () => {
				sockets.delete(one);
				other.destroy();
			});
		}
		const named = new Map<string, string>();
		let silent = false;
		let lost = false;
		let late: Array<Buffer> | undefined;
		let unrun = false;
		const asked = framed(true, (letter, body, whole) => {
			if (silent && !lost) return;
			if (letter === "" && body.readInt32BE(0) === CANCEL && cancel) {
				cancel();
				client.end();
				return;
			}
			if (unrun && letter !== "S") return;
			unrun = false;
			if (letter === "P") {
				const name = wordsEnd(body, 0);
				named.set(
					body.toString("utf8", 0, name),
					body.toString("utf8", name + 1, wordsEnd(body, name + 1)),
				);
			}
			if (letter === "B") {
				const from = wordsEnd(body, 0) + 1;
				const statement =
					named.get(body.toString("utf8", from, wordsEnd(body, from))) ?? "";
				const how = at?.(statement, body.toString("utf8"));
				if (typeof how === "number") {
					const kept: Array<Buffer> = [];
					late = kept;
					silenced += 1;
					setTimeout(() => {
						late = undefined;
						for (const each of kept) client.write(each);
					}, how);
				}
				if (how === "cancelled") {
					const kept: Array<Buffer> = [];
					late = kept;
					unrun = true;
					silenced += 1;
					cancel = () => {
						cancel = undefined;
						late = undefined;
						const ready = kept.pop();
						client.write(
							Buffer.concat([...kept, cancelled(), ready ?? Buffer.alloc(0)]),
						);
					};
					return;
				}
				if (how === true || how === "lost") {
					silent = true;
					silenced += 1;
					if (how === true) return;
					lost = true;
				}
			}
			server.write(whole);
		});
		const answered = framed(false, (letter, body, whole) => {
			if (silent) return;
			if (letter === "E") refused.push(body.toString("utf8"));
			if (late === undefined) client.write(whole);
			else late.push(Buffer.from(whole));
		});
		client.on("data", asked);
		server.on("data", answered);
	});
	await new Promise<void>((listening) =>
		server.listen(0, "127.0.0.1", listening),
	);
	const address = server.address();
	const url = new URL(database);
	url.hostname = "127.0.0.1";
	url.port = String(typeof address === "object" ? address?.port : "");
	try {
		return await use({
			url: url.toString(),
			refused,
			silence: (named) => {
				at = named;
			},
			silenced: () => silenced,
		});
	} finally {
		for (const socket of sockets) socket.destroy();
		await new Promise((closed) => server.close(closed));
	}
};
