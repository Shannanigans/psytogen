import {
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
import { definition } from "../../src/modules/MailingList/flows/join.ts";
import { linkTo } from "../../src/modules/MailingList/gateways/links.ts";
import { mail } from "../../src/modules/MailingList/gateways/mail.ts";
import { CONFIRMATIONS_A_DAY } from "../../src/modules/MailingList/periods.ts";
import type {
	Message,
	Sent,
} from "../../src/modules/MailingList/ports/mail.ts";
import { confirm } from "../../src/modules/MailingList/services/confirm.ts";
import { joinStart } from "../../src/modules/MailingList/services/joinStart.ts";
import { leave } from "../../src/modules/MailingList/services/leave.ts";
import { tidy } from "../../src/modules/MailingList/services/tidy.ts";
import { insertSending } from "../../src/modules/MailingList/tables/sending.ts";
import { useFlowStore, useFlows } from "../../src/providers/offers/offers.ts";
import { callerOn } from "../callers.ts";
import { withTestDatabase } from "../database.ts";

const DAY = 24 * 60 * 60 * 1000;
const ADA = "ada@example.com";
const flow = definition(deps);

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
	useFlows([flow]);
	useFlowStore(store);
	const visitor = callerOn("trpc", undefined);
	const mails: Message[] = [];
	let answer: Sent = "sent";
	const ids = async () =>
		(
			await run(
				real.sql<{
					id: string;
				}>`SELECT id FROM instances WHERE flow = ${flow.name} ORDER BY started_at, id`,
			)
		).map(({ id }) => id.slice(flow.name.length + 1));
	return {
		mails,
		ids,
		pass: (ms: number) => {
			ahead += ms;
		},
		answers: (next: Sent) => {
			answer = next;
		},
		join: (email: string) =>
			run(runService(joinStart, { email }, visitor, store)),
		/** Runs each entry's flow as far as it goes now. */
		work: async () => {
			for (const id of await ids()) {
				await run(
					runFlow(flow, {
						store,
						id: flowOn(flow.name, id),
						input: { id },
						worker: "test",
						interval: 1_000,
					}).pipe(
						replaceGateway(mail, (message) =>
							Effect.sync(() => {
								mails.push(message);
								return answer;
							}),
						),
						Effect.exit,
					),
				);
			}
		},
		press: (
			use: { readonly run: typeof confirm.run | typeof leave.run },
			token: string,
		) =>
			run(
				Effect.match(
					runService(
						{ ...confirm, ...use } as typeof confirm,
						{ token },
						visitor,
						store,
					),
					{
						onSuccess: () => "done",
						onFailure: (error) => ("reason" in error ? error.reason : "broken"),
					},
				),
			),
		sent: (daysAgo: number) =>
			run(
				runService(
					{
						...tidy,
						run: () => insertSending("one", Date.now() + ahead - daysAgo * DAY),
					} as unknown as typeof tidy,
					{},
					visitor,
					store,
				),
			),
		tidy: () => run(runService(tidy, {}, visitor, store)),
		rows: () =>
			run(
				real.sql<{
					email: string;
					confirmed: boolean;
				}>`SELECT email, confirmed FROM "subscriber" ORDER BY email`,
			),
		marks: async () =>
			(await run(real.sql`SELECT 1 FROM "confirmation"`)).length,
		spend: (mails: number) =>
			run(
				real.sql`INSERT INTO "confirmation" (id, entry, mark, at) SELECT 'spent-' || n, 'spent', 'mark-' || n, now() FROM generate_series(1, ${mails}::int) AS n`,
			),
		/** Every table of the database that holds the text, in any column. */
		found: async (text: string) => {
			const names = await run(
				real.sql<{
					name: string;
				}>`SELECT table_name AS name FROM information_schema.tables WHERE table_schema = 'public' AND table_type = 'BASE TABLE'`,
			);
			const holding: string[] = [];
			for (const { name } of names) {
				const [held] = await run(
					real.sql<{
						n: number;
					}>`SELECT count(*)::int AS n FROM ${real.sql(name)} AS t WHERE strpos(lower(t::text), ${text}) > 0`,
				);
				if ((held?.n ?? 0) > 0) holding.push(name);
			}
			return holding;
		},
	};
}

const token = (message: Message | undefined, path: string) =>
	new RegExp(`https://site\\.example\\.com/mailing-list/${path}\\?token=(\\S+)`)
		.exec(message?.text ?? "")
		?.at(1) ?? "";

test("an address new, waiting or on the list is answered alike and mailed once in any day, however it is written", () =>
	onSite(async ({ join, work, press, mails, rows, pass, marks }) => {
		const answers = [await join("Ada@Example.com")];
		await work();
		answers.push(await join(ADA), await join("ada+other@example.com"));
		await work();
		expect(mails).toHaveLength(1);
		expect(await press(confirm, token(mails[0], "confirm"))).toBe("done");
		answers.push(await join(ADA));
		await work();
		expect(mails).toHaveLength(1);
		pass(DAY + 1_000);
		await join(ADA);
		await work();
		expect(mails).toHaveLength(1);
		expect(await marks()).toBe(1);
		expect(answers).toEqual(answers.map(() => ({ asked: true })));
		expect(await rows()).toEqual([
			{ email: "Ada@Example.com", confirmed: true },
		]);
		await join("bob@example.com");
		await work();
		pass(DAY - 60_000);
		await join("bob@example.com");
		await work();
		expect(mails.map(({ to }) => to)).toEqual([
			"Ada@Example.com",
			"bob@example.com",
		]);
	}));

test("an address asked for again a day later is mailed the same links, which die seven days after the first press, and presses at one moment are one mail", () =>
	onSite(async ({ join, work, press, mails, rows, pass }) => {
		const together = () =>
			Promise.all(
				Array.from({ length: 20 }, (_, n) => join(`ada+${n}@example.com`)),
			);
		await together();
		await work();
		expect(mails).toHaveLength(1);
		for (let day = 1; day < 7; day += 1) {
			pass(DAY + 1_000);
			await together();
			await work();
			expect(mails).toHaveLength(day + 1);
		}
		expect(new Set(mails.map(({ text }) => text)).size).toBe(1);
		expect(new Set(mails.map(({ key }) => key)).size).toBe(7);
		pass(DAY);
		expect(await press(confirm, token(mails[6], "confirm"))).not.toBe("done");
		await work();
		expect(await rows()).toEqual([]);
	}));

test("an address mailed again is confirmed and taken off by the links of either mail", () =>
	onSite(async ({ join, work, press, mails, rows, pass }) => {
		await join(ADA);
		await work();
		pass(DAY + 1_000);
		await join(ADA);
		await work();
		expect(await press(confirm, token(mails[1], "confirm"))).toBe("done");
		expect(await rows()).toMatchObject([{ confirmed: true }]);
		expect(await press(leave, token(mails[0], "leave"))).toBe("done");
		expect(await rows()).toEqual([]);
	}));

test("an address taken off is not mailed again that day, is not held while it is not mailed, and its mark is gone a day later", () =>
	onSite(
		async ({ join, work, press, mails, rows, pass, tidy: look, marks }) => {
			await join(ADA);
			await work();
			await press(leave, token(mails[0], "leave"));
			await join(ADA);
			await work();
			expect(mails).toHaveLength(1);
			expect(await rows()).toEqual([]);
			pass(DAY + 1_000);
			await look();
			expect(await marks()).toBe(0);
			await join(ADA);
			await work();
			expect(mails).toHaveLength(2);
		},
	));

test("past the day's ceiling a press is answered alike, mails nobody, holds no address and says so in the log without one", () =>
	onSite(async ({ join, work, mails, rows, pass, spend }) => {
		const log = vi.spyOn(console, "error").mockImplementation(() => {});
		await spend(CONFIRMATIONS_A_DAY - 1);
		await join("bob@example.com");
		expect(await join(ADA)).toEqual({ asked: true });
		await work();
		expect(mails.map(({ to }) => to)).toEqual(["bob@example.com"]);
		expect(await rows()).toMatchObject([{ email: "bob@example.com" }]);
		const said = log.mock.calls.flat().join("\n");
		expect(said).toContain("the most sent");
		expect(said).not.toContain("@");
		log.mockRestore();
		pass(DAY + 1_000);
		await join(ADA);
		await work();
		expect(mails).toHaveLength(2);
	}));

test("a link altered, made for the other purpose or used is refused in one wording and changes nothing", () =>
	onSite(async ({ join, work, press, mails, rows, ids }) => {
		await join(ADA);
		await work();
		const made = token(mails[0], "confirm");
		const off = token(mails[0], "leave");
		const [id = ""] = await ids();
		const refused = [];
		for (const bad of [
			off,
			"",
			id,
			`${id}.`,
			`${made}.x`,
			`${made.slice(0, -2)}AA`,
			(await Effect.runPromise(linkTo("confirm", "0".repeat(32)))).split(
				"=",
			)[1] ?? "",
		]) {
			refused.push(await press(confirm, bad));
		}
		expect(await rows()).toMatchObject([{ confirmed: false }]);
		expect(await press(confirm, made)).toBe("done");
		refused.push(await press(confirm, made));
		expect(new Set(refused)).toEqual(
			new Set(["this link no longer confirms an address"]),
		);
		expect(await press(leave, made)).not.toBe("done");
		expect(await rows()).toMatchObject([{ confirmed: true }]);
	}));

test("an address nobody confirms is deleted by its flow's own wait at seven days, and its link is dead by then, before the flow has run", () =>
	onSite(async ({ join, work, press, mails, rows, found, pass }) => {
		await join(ADA);
		await work();
		pass(7 * DAY - 60_000);
		await work();
		expect(await rows()).toHaveLength(1);
		pass(120_000);
		expect(await press(confirm, token(mails[0], "confirm"))).not.toBe("done");
		await work();
		expect(await found(ADA)).toEqual([]);
	}));

test("a confirmed address outlives its seven days; taken off it is in no table, its link again does no harm, and the facts kept name no address", () =>
	onSite(async ({ join, work, press, mails, rows, found, pass }) => {
		await join(ADA);
		await work();
		expect(await found(ADA)).toEqual(["subscriber"]);
		await press(confirm, token(mails[0], "confirm"));
		pass(8 * DAY);
		await work();
		expect(await rows()).toHaveLength(1);
		const off = token(mails[0], "leave");
		expect(await press(leave, off)).toBe("done");
		expect(await found(ADA)).toEqual([]);
		expect(await press(leave, off)).toBe("done");
		expect(await press(confirm, token(mails[0], "confirm"))).not.toBe("done");
	}));

test("an address the mail service refuses is deleted at once, and one it cannot be asked about is tried again, then deleted", () =>
	onSite(async ({ join, work, mails, rows, pass, answers }) => {
		answers("refused");
		await join(ADA);
		await work();
		expect(await rows()).toEqual([]);
		answers("unreachable");
		pass(DAY + 1_000);
		await join(ADA);
		await work();
		expect(await rows()).toHaveLength(1);
		for (let n = 0; n < 4; n += 1) {
			pass(4 * 60 * 60 * 1000);
			await work();
		}
		expect(mails).toHaveLength(6);
		expect(await rows()).toEqual([]);
	}));

test("the whole list is deleted a year after its last sending, or after its first address while nothing was sent, and not a day before", () =>
	onSite(async ({ join, work, press, mails, rows, pass, sent, tidy: look }) => {
		const listed = async () => {
			await join(ADA);
			await work();
			await press(confirm, token(mails.at(-1), "confirm"));
		};
		await listed();
		pass(364 * DAY);
		await look();
		expect(await rows()).toHaveLength(1);
		pass(2 * DAY);
		await look();
		expect(await rows()).toEqual([]);
		await listed();
		pass(300 * DAY);
		await sent(0);
		pass(364 * DAY);
		await look();
		expect(await rows()).toHaveLength(1);
		pass(2 * DAY);
		await look();
		expect(await rows()).toEqual([]);
	}));
