import {
	type Calling,
	flowOn,
	type PostgresStore,
	postgresStore,
	replaceGateway,
	runFlow,
	runService,
} from "@psytogen/flow";
import { Effect } from "effect";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { deps } from "../../src/modules/MailingList/deps.ts";
import {
	definition,
	type Input,
	NAME,
} from "../../src/modules/MailingList/flows/issue.ts";
import { definition as join } from "../../src/modules/MailingList/flows/join.ts";
import { linkTo } from "../../src/modules/MailingList/gateways/links.ts";
import { mail } from "../../src/modules/MailingList/gateways/mail.ts";
import type {
	Message,
	Sent,
} from "../../src/modules/MailingList/ports/mail.ts";
import { ask } from "../../src/modules/MailingList/services/ask.ts";
import { confirm } from "../../src/modules/MailingList/services/confirm.ts";
import { issue } from "../../src/modules/MailingList/services/issue.ts";
import { issueStart } from "../../src/modules/MailingList/services/issueStart.ts";
import { issueState } from "../../src/modules/MailingList/services/issueState.ts";
import { joinStart } from "../../src/modules/MailingList/services/joinStart.ts";
import { leave } from "../../src/modules/MailingList/services/leave.ts";
import { tidy } from "../../src/modules/MailingList/services/tidy.ts";
import { useFlowStore, useFlows } from "../../src/providers/offers/offers.ts";
import { callerOn } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

/** Ids rise in the order they are made, and an issue is sent in the order of its entries' ids. */
vi.mock("node:crypto", async (original) => {
	const crypto = await original<typeof import("node:crypto")>();
	let made = 0;
	return {
		...crypto,
		randomBytes: (size: number) => {
			const bytes = crypto.randomBytes(size);
			made += 1;
			bytes.writeUInt32BE(made);
			return bytes;
		},
	};
});

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;
const ISSUE = {
	id: "1.2.3",
	subject: "Psytogen 1.2.3",
	text: "Words of the issue.\n\nhttps://site.example.com/changes\n",
};
const flow = definition(deps);
const OPERATOR: Calling = { source: "command", user: undefined };

beforeEach(() => {
	vi.stubEnv(
		"MAILING_LIST_SECRET",
		"not-a-real-secret-of-more-than-32-characters",
	);
	vi.stubEnv("SITE_ORIGIN", "https://site.example.com");
	vi.stubEnv("MAILING_LIST_MAIL", "development");
});

afterEach(() => {
	vi.unstubAllEnvs();
});

function onSite(use: (site: ReturnType<typeof siteOn>) => Promise<void>) {
	return withTestDatabase((url) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.flatMap(postgresStore(url), (store) =>
					Effect.promise(async () => {
						try {
							await use(siteOn(store));
						} finally {
							useFlowStore(undefined);
							useFlows(undefined);
						}
					}),
				),
			),
		),
	);
}

function siteOn(real: PostgresStore) {
	const run = Effect.runPromise;
	let ahead = 0;
	const store: PostgresStore = {
		...real,
		clock: Effect.map(real.clock, (at) => at + ahead),
	};
	useFlows([join(deps), flow]);
	useFlowStore(store);
	const visitor = callerOn("trpc", undefined);
	/** Each message Resend would have delivered: one for a key, as it drops a repeat for a day. */
	const delivered = new Map<string, Message>();
	let tries = 0;
	let answer: (message: Message, nth: number) => Sent | "crash" = () => "sent";
	const double = (message: Message) =>
		Effect.suspend(() => {
			tries += 1;
			const came = answer(message, tries);
			if (came === "sent" || came === "crash" || came === "unreachable") {
				delivered.set(
					delivered.has(message.key) && ahead >= DAY
						? `${message.key} again`
						: message.key,
					message,
				);
			}
			return came === "crash"
				? Effect.die("the worker died")
				: Effect.succeed(came);
		});
	const open = () =>
		run(
			real.sql<{
				id: string;
				input: Input;
			}>`SELECT i.id, f.payload -> 'input' AS input FROM instances AS i JOIN facts AS f ON f.entity_id = i.id AND f.kind = 'flow_started' WHERE i.flow = ${NAME} AND i.state NOT IN ('completed', 'failed', 'ended', 'closed')`,
		);
	const issued = (
		act: typeof issue.input.Type.act,
		given: Partial<typeof issue.input.Type> = {},
		caller = OPERATOR,
	) =>
		run(
			Effect.match(
				runService(issue, { ...ISSUE, act, ...given }, caller, store).pipe(
					replaceGateway(mail, double),
				),
				{
					onSuccess: (done) => ({ done, refused: undefined }),
					onFailure: (error) => ({
						done: undefined,
						refused: "reason" in error ? error.reason : "broken",
					}),
				},
			),
		);
	return {
		issued,
		/** What the two services the offered one runs refuse a caller who reaches them some other way. */
		within: (caller: Calling) =>
			Promise.all(
				[
					runService(issueStart, ISSUE, caller, store),
					runService(issueState, { id: ISSUE.id }, caller, store),
				].map((ran) =>
					run(
						Effect.match(ran as Effect.Effect<unknown, { reason?: string }>, {
							onSuccess: () => "done",
							onFailure: ({ reason }) => reason,
						}),
					),
				),
			),
		delivered: () => [...delivered.values()],
		to: () => [...delivered.values()].map(({ to }) => to).sort(),
		tries: () => tries,
		answers: (next: typeof answer) => {
			answer = next;
		},
		pass: (ms: number) => {
			ahead += ms;
		},
		tidy: () => run(runService(tidy, {}, visitor, store)),
		asks: async (email: string) => {
			await run(runService(joinStart, { email }, visitor, store));
			const [row] = await run(
				real.sql<{
					id: string;
				}>`SELECT id FROM "subscriber" WHERE email = ${email}`,
			);
			const id = row?.id ?? "";
			await run(runService(ask, { id }, visitor, store));
			return id;
		},
		confirms: async (id: string) => {
			const link = await run(linkTo("confirm", id));
			const token = new URL(link).searchParams.get("token") ?? "";
			await run(runService(confirm, { token }, visitor, store));
		},
		leaves: async (text: string) => {
			const token = /leave\?token=(\S+)/.exec(text)?.at(1) ?? "";
			await run(runService(leave, { token }, visitor, store));
		},
		/** Runs the sending as a worker would, run after run, as far as it goes now. */
		work: async () => {
			let before = "";
			for (;;) {
				const rows = await open();
				const now = rows.map(({ id }) => id).join();
				if (now === before) return;
				before = now;
				for (const { id, input } of rows) {
					await run(
						runFlow(flow, {
							store,
							id,
							input,
							worker: "test",
							interval: 1_000,
						}).pipe(replaceGateway(mail, double), Effect.exit),
					);
				}
			}
		},
		state: async () => {
			const { done } = await issued("state");
			return done !== undefined && "state" in done ? done.state : undefined;
		},
		addresses: async () =>
			(
				await run(
					real.sql<{
						email: string;
					}>`SELECT email FROM "subscriber" ORDER BY email`,
				)
			).map(({ email }) => email),
		sendings: () =>
			run(
				real.sql<{
					text: string | null;
					at: Date | null;
				}>`SELECT text, at FROM "sending"`,
			),
		journal: async () =>
			JSON.stringify(await run(real.sql`SELECT entity_id, payload FROM facts`)),
		started: async () =>
			(
				await run(
					real.sql`SELECT 1 FROM instances WHERE id = ${flowOn(NAME, "")} OR flow = ${NAME}`,
				)
			).length,
	};
}

const listed = async (
	site: ReturnType<typeof siteOn>,
	...names: readonly string[]
) => {
	for (const name of names) {
		await site.confirms(await site.asks(`${name}@example.com`));
	}
};

test("each confirmed address and no other is mailed once, through a crash after a mail and before it was recorded, one between two mails, and the command run twice", () =>
	onSite(async (site) => {
		await listed(site, "ada", "bob", "cyd");
		await site.asks("dan@example.com");
		site.answers((_, nth) => (nth === 2 || nth === 4 ? "crash" : "sent"));
		await site.issued("send");
		await site.work();
		expect(site.delivered()).toHaveLength(2);
		await site.issued("send");
		await site.work();
		await site.work();
		await site.work();
		await site.issued("send");
		await site.work();
		expect(site.to()).toEqual([
			"ada@example.com",
			"bob@example.com",
			"cyd@example.com",
		]);
		expect(await site.state()).toMatchObject({
			stage: "done",
			sent: 3,
			refused: 0,
			unknown: 0,
			unsent: 0,
		});
		const links = site.delivered().map(({ text, headers, subject }) => {
			const link = /^https:\S+\/mailing-list\/leave\?token=\S+$/m.exec(
				text,
			)?.[0];
			expect(subject).toBe(ISSUE.subject);
			expect(text).toContain("because you asked");
			expect(headers).toEqual({
				"List-Unsubscribe": `<${link}>`,
				"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
			});
			return link ?? "";
		});
		expect(new Set(links).size).toBe(3);
		const journal = await site.journal();
		for (const secret of ["@example", "Words of the issue", "token="]) {
			expect(journal).not.toContain(secret);
		}
		for (const link of links) {
			expect(journal).not.toContain(link.split(".").at(-1));
		}
		expect(await site.sendings()).toMatchObject([{ text: null }]);
		await site.leaves(site.delivered()[0]?.text ?? "");
		expect(await site.addresses()).toHaveLength(3);
	}));

test("an address taken off while a sending runs is mailed nothing more, nor is one that left and joined again meanwhile", () =>
	onSite(async (site) => {
		const ids: string[] = [];
		const joins = async (name: string) => {
			const id = await site.asks(`${name}@example.com`);
			await site.confirms(id);
			ids.push(id);
		};
		for (const name of ["ada", "bob", "cyd"]) await joins(name);
		site.answers((_, nth) => (nth === 1 ? "sent" : "held"));
		await site.issued("send");
		await site.work();
		expect(site.to()).toEqual(["ada@example.com"]);
		await site.leaves(await Effect.runPromise(linkTo("leave", ids[1] ?? "")));
		await site.leaves(site.delivered()[0]?.text ?? "");
		site.pass(DAY + 1_000);
		await joins("ada");
		expect(ids).toEqual([...new Set(ids)].sort());
		site.answers(() => "sent");
		await site.work();
		expect(site.to()).toEqual(["ada@example.com", "cyd@example.com"]);
		expect(await site.state()).toMatchObject({ stage: "done", sent: 2 });
	}));

test("while nothing is taken the sending rests, then stops and says so, and the command run again has it go on where it stopped", () =>
	onSite(async (site) => {
		await listed(site, "ada", "bob", "cyd");
		site.answers((_, nth) => (nth === 1 ? "sent" : "held"));
		await site.issued("send");
		await site.work();
		expect(await site.state()).toMatchObject({ stage: "resting", unsent: 2 });
		for (let n = 0; n < 4; n += 1) {
			site.pass(3 * HOUR + 1_000);
			await site.work();
		}
		expect(await site.state()).toMatchObject({
			stage: "stopped",
			trouble: "held",
			sent: 1,
			unsent: 2,
		});
		expect(site.tries()).toBe(6);
		expect(await site.issued("send", { id: "another" })).toMatchObject({
			refused: "an issue is being sent and is not done yet",
		});
		site.pass(6 * DAY);
		await site.work();
		site.answers(() => "sent");
		await site.issued("send");
		expect(await site.state()).toMatchObject({ stage: "sending" });
		await site.work();
		expect(await site.state()).toMatchObject({
			stage: "done",
			sent: 3,
			unsent: 0,
		});
		expect(site.delivered()).toHaveLength(3);
	}));

test("a mail that may have been sent is not sent again once Resend would no longer drop the repeat, though a later try was not taken, and is told", () =>
	onSite(async (site) => {
		await listed(site, "ada", "bob");
		site.answers((_, nth) => (nth === 1 ? "crash" : "held"));
		await site.issued("send");
		await site.work();
		await site.work();
		expect(site.tries()).toBe(2);
		site.answers(() => "sent");
		site.pass(DAY + HOUR);
		await site.work();
		expect(site.to()).toEqual(["ada@example.com", "bob@example.com"]);
		expect(await site.state()).toMatchObject({
			stage: "done",
			sent: 1,
			unknown: 1,
		});
		await site.issued("send");
		await site.work();
		expect(site.delivered()).toHaveLength(2);
	}));

test("an issue takes another subject and text until a mail of it may have gone out, none after, and another name mails everybody again", () =>
	onSite(async (site) => {
		await listed(site, "ada", "bob");
		const mended = { subject: "Psytogen 1.2.3 is out", text: "Mended.\n" };
		const refused =
			"an issue of this name has gone out, or may have, or is done, with another subject or text";
		site.answers(() => "held");
		await site.issued("send");
		await site.work();
		expect(await site.issued("send", mended)).toMatchObject({
			refused: undefined,
		});
		site.pass(HOUR);
		site.answers((_, nth) => (nth === 2 ? "crash" : "held"));
		await site.work();
		expect(await site.issued("send")).toMatchObject({ refused });
		site.answers(() => "sent");
		await site.work();
		for (const { subject, text } of site.delivered()) {
			expect(subject).toBe(mended.subject);
			expect(text).toMatch(/^Mended/);
		}
		for (const words of [
			{ ...mended, subject: "Other" },
			{ ...mended, text: "Other" },
		]) {
			expect(await site.issued("send", words)).toMatchObject({ refused });
		}
		await site.issued("send", { ...mended, id: "1.2.4" });
		await site.work();
		expect(site.to()).toEqual([
			"ada@example.com",
			"ada@example.com",
			"bob@example.com",
			"bob@example.com",
		]);
	}));

test("an address refused while others are taken is not tried again and is deleted; where every mail is refused nobody is", () =>
	onSite(async (site) => {
		await listed(site, "ada", "bob", "cyd");
		site.answers(() => "refused");
		await site.issued("send");
		await site.work();
		expect(await site.addresses()).toHaveLength(3);
		expect(await site.state()).toMatchObject({
			stage: "resting",
			trouble: "refused",
			refused: 0,
			unsent: 3,
		});
		site.pass(HOUR);
		site.answers(({ to }) => (to.startsWith("bob") ? "refused" : "sent"));
		await site.work();
		expect(await site.addresses()).toEqual([
			"ada@example.com",
			"cyd@example.com",
		]);
		expect(await site.state()).toMatchObject({
			stage: "done",
			sent: 2,
			refused: 1,
			unsent: 0,
		});
		expect(site.tries()).toBe(6);
	}));

test("showing an issue and previewing it mail nobody on the list and record nothing, so the year of silence ends; a sending begins it again", () =>
	onSite(async (site) => {
		await listed(site, "ada");
		site.pass(300 * DAY);
		const { done } = await site.issued("show");
		expect(done).toMatchObject({ addresses: 1, last: null });
		expect(site.delivered()).toEqual([]);
		await site.issued("preview", { to: "eve@example.com" });
		const [preview] = site.delivered();
		expect(preview).toMatchObject({
			to: "eve@example.com",
			subject: "[Preview] Psytogen 1.2.3",
		});
		await site.leaves(preview?.text ?? "");
		expect(await site.sendings()).toEqual([]);
		expect(await site.started()).toBe(0);
		site.pass(66 * DAY);
		await site.tidy();
		expect(await site.addresses()).toEqual([]);

		await listed(site, "bob");
		site.pass(300 * DAY);
		await site.issued("send");
		await site.work();
		expect(site.to()).toEqual(["bob@example.com", "eve@example.com"]);
		site.pass(364 * DAY);
		await site.tidy();
		expect(await site.addresses()).toEqual(["bob@example.com"]);
		site.pass(2 * DAY);
		await site.tidy();
		expect(await site.addresses()).toEqual([]);
	}));

test("a sending that stopped and that nobody has go on is given up after seven days, its text forgotten, and another may begin", () =>
	onSite(async (site) => {
		await listed(site, "ada");
		site.answers(() => "unreachable");
		await site.issued("send");
		for (let n = 0; n < 5; n += 1) {
			await site.work();
			site.pass(3 * HOUR + 1_000);
		}
		expect(await site.state()).toMatchObject({ stage: "stopped" });
		site.pass(7 * DAY);
		await site.work();
		expect(await site.state()).toMatchObject({ stage: "done", unsent: 1 });
		expect(await site.sendings()).toEqual([{ text: null, at: null }]);
		expect(await site.issued("send", { id: "another" })).toMatchObject({
			done: { act: "send" },
		});
	}));

test("only a command sends, previews or reads an issue, whatever surface were to offer it", () =>
	onSite(async (site) => {
		await listed(site, "ada");
		const reason = "an issue is sent from a terminal alone";
		for (const source of ["trpc", "http", "mcp", "page", "agent", "step"]) {
			const caller = { ...OPERATOR, source } as Calling;
			for (const act of ["show", "preview", "send", "state"] as const) {
				expect(
					await site.issued(act, { to: "eve@example.com" }, caller),
				).toMatchObject({ refused: reason });
			}
			expect(await site.within(caller)).toEqual([reason, reason]);
		}
		expect(site.delivered()).toEqual([]);
		expect(await site.started()).toBe(0);
	}));
