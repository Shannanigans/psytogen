import { randomUUID } from "node:crypto";
import { type Calling, runService, type Store } from "@psytogen/flow";
import { Effect, Redacted } from "effect";
import { afterEach, expect, test, vi } from "vitest";
import { store as copies } from "../../src/modules/Backup/adapters/backup/store/index.ts";
import { notesSince } from "../../src/modules/Backup/gateways/remembered.ts";
import { daysAfter } from "../../src/modules/Backup/schedule.ts";
import { restore } from "../../src/modules/Backup/services/restore.ts";
import { take } from "../../src/modules/Backup/services/take.ts";
import { ask } from "../../src/modules/Erasure/services/ask.ts";
import { asked as read } from "../../src/modules/Erasure/services/asked.ts";
import { cancel } from "../../src/modules/Erasure/services/cancel.ts";
import { eraseAgain } from "../../src/modules/Erasure/services/eraseAgain.ts";
import { erasePerson } from "../../src/modules/Erasure/services/erasePerson.ts";
import { keep } from "../../src/modules/Erasure/services/keep.ts";
import { openStore } from "../../src/providers/offers/offers.ts";
import { ADMIN } from "../../src/providers/procedures/roles.ts";
import { registrations } from "../../src/wiring/worker/registrations.ts";
import { TEST_ADDRESS } from "../callers.ts";
import { asked, given } from "../copied.ts";

const SHELL: Calling = { source: "command", user: undefined };

const root: Calling = {
	source: "trpc",
	address: TEST_ADDRESS,
	user: { id: "root", role: ADMIN },
};

const as = (id: string): Calling => ({
	source: "trpc",
	address: TEST_ADDRESS,
	user: { id, role: null },
});

const walk: Calling = {
	source: "step",
	user: undefined,
	flow: "Erasure.walk:standing",
};

const signUp = (url: string, id: string, address: string) =>
	asked(
		url,
		`INSERT INTO "user" (id, name, email, "emailVerified", "createdAt", "updatedAt")
		VALUES ('${id}', 'n', '${address}@example.com', true, now(), now());
		INSERT INTO "session" (id, token, "userId", "expiresAt", "createdAt", "updatedAt")
		VALUES ('${id}', '${id}', '${id}', now() + interval '1 day', now(), now())`,
	);

const people = async (url: string) =>
	(await asked<{ id: string }>(url, 'SELECT id FROM "user" ORDER BY id')).map(
		({ id }) => id,
	);

afterEach(() => {
	vi.restoreAllMocks();
	vi.unstubAllEnvs();
});

const using =
	(url: string) =>
	<A, E>(use: (store: Store) => Effect.Effect<A, E>) =>
		Effect.runPromise(
			Effect.scoped(
				Effect.flatMap(
					openStore(Redacted.make(url), registrations),
					({ store }) => use(store),
				),
			),
		);

const LATER_KEY = "an-obviously-fake-key-of-32-characters";

const requests = (url: string, own: string) =>
	asked(
		url,
		`SELECT person, state, asked_at, runs_at FROM erasure_request WHERE person LIKE '%-${own}' ORDER BY person`,
	);

test("a copy restored after a change of the key: whoever was erased since is gone, by either key, each request to be erased is as its person left it, then and as they call off after, and everybody signs in again", () =>
	given(async (url) => {
		const on = using(url);
		const id = randomUUID();
		const [ada, bob, cyd] = [`ada-${id}`, `bob-${id}`, `cyd-${id}`];
		const [dan, eve, fay] = [`dan-${id}`, `eve-${id}`, `fay-${id}`];
		for (const each of [ada, bob, cyd, dan, eve, fay]) {
			await signUp(url, each, each);
		}
		const does = (service: typeof ask | typeof cancel, who: string) =>
			on((store) => runService(service, {}, as(who), store));
		for (const each of [ada, bob, dan, fay]) await does(ask, each);
		const copy = await on((store) => runService(take, {}, SHELL, store));
		const erased = async (person: string) =>
			expect(
				await on((store) => runService(erasePerson, { person }, root, store)),
			).toMatchObject({ state: "erased" });
		await erased(ada);
		await does(ask, eve);
		await does(cancel, fay);
		vi.stubEnv("BACKUP_KEY_BEFORE", process.env.BACKUP_KEY);
		vi.stubEnv("BACKUP_KEY", LATER_KEY);
		await erased(cyd);
		await does(cancel, bob);
		await does(cancel, eve);
		await does(ask, eve);
		await does(ask, fay);
		await signUp(url, `${ada}-2`, ada);
		expect(await people(url)).toEqual([`${ada}-2`, bob, dan, eve, fay]);
		const left = await requests(url, id);
		expect(left).toMatchObject([
			{ person: bob, state: "cancelled" },
			{ person: dan, state: "asked" },
			{ person: eve, state: "asked" },
			{ person: fay, state: "asked" },
		]);

		const { before, drop, why } = await on((store) =>
			runService(restore, { id: copy.id }, SHELL, store),
		);
		expect(await people(url)).toEqual([bob, dan, eve, fay]);
		expect(await requests(url, id)).toEqual(left);
		expect(await asked(url, 'SELECT id FROM "session"')).toEqual([]);
		expect(
			await on((store) => runService(read, {}, as(bob), store)),
		).toMatchObject({ state: "cancelled", open: false });
		expect(drop).toEqual([`DROP DATABASE "${before}"`]);
		expect(why).toHaveLength(1);
		await does(cancel, eve);
		await asked(url, `DELETE FROM erasure_request WHERE person = '${eve}'`);
		await on((store) => runService(eraseAgain, {}, SHELL, store));
		expect(await requests(url, id)).toEqual(
			left.map((each) =>
				(each as { person: string }).person === eve
					? { ...(each as object), state: "cancelled" }
					: each,
			),
		);
	}));

test("where the file store does not answer, a request is not called off and still waits, and one asked is told as not noted, which the walk's next day does", () =>
	given(async (url) => {
		const on = using(url);
		const id = randomUUID();
		const [bob, cyd] = [`bob-${id}`, `cyd-${id}`];
		await on((store) => runService(ask, {}, as(bob), store));
		vi.spyOn(console, "error").mockReturnValue();
		vi.stubEnv("S3_ENDPOINT", "http://127.0.0.1:1");
		const refused = (service: typeof ask | typeof cancel, who: string) =>
			on((store) => Effect.flip(runService(service, {}, as(who), store)));
		expect(await refused(cancel, bob)).toMatchObject({ kind: "unavailable" });
		expect(await refused(ask, cyd)).toMatchObject({ kind: "unavailable" });
		vi.unstubAllEnvs();
		expect(await requests(url, id)).toMatchObject([
			{ person: bob, state: "asked" },
			{ person: cyd, state: "asked" },
		]);
		const noted = () =>
			Effect.runPromise(notesSince(new Date(0))).then((notes) =>
				notes.some(({ person }) => person === cyd),
			);
		vi.stubEnv("BACKUP_KEY_BEFORE", LATER_KEY);
		expect(await noted()).toBe(false);
		await on((store) => runService(keep, {}, walk, store));
		expect(await noted()).toBe(true);
	}));

test("a copy older than any is kept is refused until that is said, and one whose facts an older code wrote is read for whose they are before anybody is erased", () =>
	given(async (url) => {
		const on = using(url);
		const ada = `ada-${randomUUID()}`;
		await signUp(url, ada, ada);
		await asked(
			url,
			`INSERT INTO facts (entity_id, seq, kind, payload, recorded_at)
			VALUES ('Acceptance:${ada}', 1, 'ConsentWithdrawn', '${JSON.stringify({ type: "ConsentWithdrawn", policy: "news", at: new Date(), person: ada })}', now())`,
		);
		const { id } = await on((store) => runService(take, {}, SHELL, store));
		await asked(url, "DELETE FROM facts");
		await on((store) => runService(erasePerson, { person: ada }, root, store));
		vi.stubEnv("BACKUP_KEY_BEFORE", LATER_KEY);
		const takenAt = daysAfter(-29, new Date()).toISOString();
		const list = vi.spyOn(copies.make(), "list");
		list.mockReturnValue(
			Effect.succeed({
				copies: [{ id, takenAt, until: takenAt, bytes: 1 }],
			}),
		);
		const told = await on((store) =>
			Effect.flip(runService(restore, { id }, SHELL, store)),
		);
		expect(told).toMatchObject({
			kind: "conflict",
			next: expect.stringContaining(JSON.stringify({ id, pastKept: true })),
		});
		expect(await people(url)).toEqual([]);
		await on((store) =>
			runService(restore, { id, pastKept: true }, SHELL, store),
		);
		expect(list).toHaveBeenCalledOnce();
		expect(await people(url)).toEqual([]);
		expect(
			await asked(
				url,
				"SELECT 1 FROM person_marks WHERE kind = 'ConsentWithdrawn'",
			),
		).toHaveLength(1);
	}));
