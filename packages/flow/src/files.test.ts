import { createHash } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Cause, Effect, Exit, Schema } from "effect";
import { describe, expect, it } from "vitest";
import { sentBy } from "../test/fixtures/callers.ts";
import {
	caseFiles,
	evaluate,
	FILES_DIR,
	modelJudge,
	recordHistory,
	scriptedPerson,
} from "./eval.js";
import { flow, replay, runFlow } from "./flow.js";
import { memoryStore } from "./memory.js";
import type { FileRead, FileStore, ModelMessage, SentFile } from "./model.js";
import { scriptedModel } from "./model.js";
import type { Fact } from "./store.js";
import { ask, ERASED_FILE } from "./tool.js";

const ID = "f:look-1";
const PNG = Uint8Array.from([137, 80, 78, 71, 13, 10, 26, 10, 1, 2, 3]);
const sha256 = (bytes: Uint8Array) =>
	createHash("sha256").update(bytes).digest("hex");
const FILE: SentFile = {
	by: "user:ada",
	sha256: sha256(PNG),
	mediaType: "image/png",
	size: PNG.length,
};

const held = (
	answers: Readonly<Record<string, FileRead>>,
): FileStore & { readonly reads: Array<string> } => {
	const reads: Array<string> = [];
	return {
		reads,
		read: (file) =>
			Effect.suspend(() => {
				reads.push(`${file.by} ${file.sha256}`);
				const answer = answers[file.sha256];
				return answer === undefined
					? Effect.fail("the store holds no such key")
					: Effect.succeed(answer);
			}),
	};
};

const looking = (
	model: ReturnType<typeof scriptedModel>,
	messages: ReadonlyArray<ModelMessage>,
) =>
	flow("look", () => ask("look", model, { messages: [...messages] }), {
		version: "1",
		input: Schema.Undefined,
	});

const facts = async (store: ReturnType<typeof memoryStore>) =>
	(await Effect.runPromise(store.load(ID))) as ReadonlyArray<Fact>;

const completed = (journal: ReadonlyArray<Fact>) =>
	journal.find((fact) => fact.kind === "step_completed")?.payload;

describe("a person's message carries files", () => {
	it("a live ask reads each file through Files, checks its hash and sends its bytes inline; the journal holds its hash alone, and a replay reads nothing", async () => {
		const store = memoryStore();
		const model = scriptedModel([{ text: "A red square." }]);
		const files = held({ [FILE.sha256]: { state: "present", bytes: PNG } });
		const definition = looking(model, [
			{ role: "user", text: "What is this?", files: [FILE] },
		]);
		const answer = await Effect.runPromise(
			runFlow(definition, {
				store,
				id: ID,
				input: undefined,
				worker: "w",
				files,
			}),
		);
		expect(answer).toMatchObject({ type: "model_answered" });
		expect(files.reads).toEqual([`user:ada ${FILE.sha256}`]);
		expect(model.calls[0]?.messages).toEqual([
			{
				role: "user",
				text: "What is this?",
				files: [{ type: "file", mediaType: "image/png", bytes: PNG }],
			},
		]);
		const journal = await facts(store);
		expect(completed(journal)).not.toHaveProperty("erased");
		expect(JSON.stringify(journal)).not.toContain(
			Buffer.from(PNG).toString("base64"),
		);
		expect(
			(await Effect.runPromise(replay(definition, { store, id: ID })))
				.divergence,
		).toBeUndefined();
		expect(files.reads).toHaveLength(1);
		expect(model.calls).toHaveLength(1);
	});

	it("a file Files reads erased is sent as one line in its place, and its hash recorded on the step as erased", async () => {
		const store = memoryStore();
		const model = scriptedModel([{ text: "I cannot see it." }]);
		const files = held({ [FILE.sha256]: { state: "erased" } });
		await Effect.runPromise(
			runFlow(
				looking(model, [
					{ role: "user", text: "And this?", files: [FILE, FILE] },
				]),
				{ store, id: ID, input: undefined, worker: "w", files },
			),
		);
		expect(model.calls[0]?.messages[0]).toEqual({
			role: "user",
			text: "And this?",
			files: [
				{ type: "text", text: ERASED_FILE },
				{ type: "text", text: ERASED_FILE },
			],
		});
		expect(completed(await facts(store))).toMatchObject({
			step: "look",
			erased: [FILE.sha256],
		});
	});

	it("bytes that hash to another, a store that fails, or a hash that is no SHA-256 in lowercase hex, refused before any read, fail the step FileUnread naming the file in bounded words, the model never asked and nothing recorded for it", async () => {
		const odd = `../${"x".repeat(5000)}`;
		for (const [files, file, read] of [
			[
				held({ [FILE.sha256]: { state: "present", bytes: PNG.slice(1) } }),
				FILE,
				1,
			],
			[held({}), FILE, 1],
			[held({}), { ...FILE, sha256: odd }, 0],
		] as const) {
			const store = memoryStore();
			const model = scriptedModel([{ text: "never" }]);
			const exit = await Effect.runPromise(
				Effect.exit(
					runFlow(
						looking(model, [{ role: "user", text: "Look", files: [file] }]),
						{ store, id: ID, input: undefined, worker: "w", files },
					),
				),
			);
			expect(Exit.isFailure(exit)).toBe(true);
			const failure = Exit.isFailure(exit)
				? Cause.squash(exit.cause)
				: undefined;
			expect(failure).toMatchObject({ _tag: "FileUnread", step: "look" });
			const words = String((failure as Error).message);
			expect(words).toMatch(
				file === FILE
					? new RegExp(`^ask look: the file ${FILE.sha256} was not sent: `)
					: /^ask look: the file "\.\.\/x+… \(5005 characters\) was not sent: its hash is no SHA-256 in lowercase hex; /,
			);
			expect(words.length).toBeLessThan(600);
			expect(files.reads).toHaveLength(read);
			expect(model.calls).toHaveLength(0);
			expect(completed(await facts(store))).toBeUndefined();
		}
	});

	it("a message that names a file with no Files in force dies naming it; one that names none reads nothing", async () => {
		const store = memoryStore();
		const exit = await Effect.runPromise(
			Effect.exit(
				runFlow(
					looking(scriptedModel([{ text: "never" }]), [
						{ role: "user", text: "Look", files: [FILE] },
					]),
					{ store, id: ID, input: undefined, worker: "w" },
				),
			),
		);
		expect(String(Exit.isFailure(exit) && Cause.squash(exit.cause))).toContain(
			"ask look: its messages name a file, and no Files is in force to read it",
		);
		const files = held({});
		const plain = scriptedModel([{ text: "Hello." }]);
		await Effect.runPromise(
			runFlow(looking(plain, [{ role: "user", text: "Hi" }]), {
				store: memoryStore(),
				id: ID,
				input: undefined,
				worker: "w",
				files,
			}),
		);
		expect(files.reads).toEqual([]);
		expect(plain.calls[0]?.messages).toEqual([{ role: "user", text: "Hi" }]);
	});
});

describe("an eval's case carries its files", () => {
	it("caseFiles: a file cases/files holds is present, one the history sent erased is erased, any other fails naming where its bytes go", async () => {
		const dir = mkdtempSync(join(tmpdir(), "case-files-"));
		mkdirSync(join(dir, "cases", FILES_DIR), { recursive: true });
		writeFileSync(join(dir, "cases", FILES_DIR, FILE.sha256), PNG);
		const gone = { ...FILE, sha256: "a".repeat(64) };
		const missing = { ...FILE, sha256: "b".repeat(64) };
		const files = caseFiles(dir, {
			id: ID,
			facts: [
				{
					entityId: ID,
					seq: 2,
					kind: "step_completed",
					payload: {
						type: "step_completed",
						step: "look",
						erased: [gone.sha256],
					},
					recordedAt: new Date(0),
					version: 1,
				},
			],
		});
		const read = (file: SentFile) =>
			Effect.runPromise(Effect.result(files.read(file)));
		expect(await read(FILE)).toMatchObject({
			success: { state: "present", bytes: PNG },
		});
		expect(await read(gone)).toMatchObject({ success: { state: "erased" } });
		expect(await read(missing)).toMatchObject({
			failure: `the eval holds no cases/files/${missing.sha256}, and its history sent the file; next: copy its bytes there`,
		});
		expect(await read({ ...FILE, sha256: "../../etc/passwd" })).toMatchObject({
			failure: "its hash is no SHA-256 in lowercase hex",
		});
		rmSync(dir, { recursive: true, force: true });
	});

	it("evaluate passes the case's files to the run forward: bytes present, and a file the recording sent erased, each differ nowhere; bytes missing fail the ask naming where they go", async () => {
		const record = async (answer: FileRead) => {
			const store = memoryStore();
			await Effect.runPromise(
				runFlow(
					looking(scriptedModel([{ text: "A red square." }]), [
						{ role: "user", text: "What is this?", files: [FILE] },
					]),
					{
						store,
						id: ID,
						input: undefined,
						worker: "w",
						files: held({ [FILE.sha256]: answer }),
					},
				),
			);
			return Effect.runPromise(recordHistory(store, ID));
		};
		const forward = (
			history: Awaited<ReturnType<typeof record>>,
			dir: string,
		) => {
			const model = scriptedModel([{ text: "A red square." }]);
			return Effect.runPromise(
				Effect.result(
					evaluate({
						name: "look",
						case: "recorded",
						history,
						flow: looking(model, [
							{ role: "user", text: "What is this?", files: [FILE] },
						]),
						point: { name: "after-start" },
						change: "none",
						person: scriptedPerson({}),
						judge: modelJudge(
							scriptedModel([{ text: '{"score": 1, "reason": "same"}' }]),
							"Score 1 when the run does what the recording did.",
						),
						files: caseFiles(dir, history),
					}).pipe(sentBy()),
				),
			).then((result) => ({ result, model }));
		};
		const dir = mkdtempSync(join(tmpdir(), "case-files-"));
		const sent = await record({ state: "present", bytes: PNG });
		const empty = await forward(sent, dir);
		expect(
			String(empty.result._tag === "Failure" && empty.result.failure),
		).toContain(
			`the file ${FILE.sha256} was not sent: the eval holds no cases/files/${FILE.sha256}`,
		);
		expect(empty.model.calls).toHaveLength(0);
		mkdirSync(join(dir, "cases", FILES_DIR), { recursive: true });
		writeFileSync(join(dir, "cases", FILES_DIR, FILE.sha256), PNG);
		const present = await forward(sent, dir);
		expect(present.result).toMatchObject({ success: { differing: [] } });
		expect(present.model.calls[0]?.messages[0]).toMatchObject({
			files: [{ type: "file", bytes: PNG }],
		});
		const gone = await forward(
			await record({ state: "erased" }),
			join(dir, "elsewhere"),
		);
		expect(gone.result).toMatchObject({ success: { differing: [] } });
		expect(gone.model.calls[0]?.messages[0]).toMatchObject({
			files: [{ type: "text", text: ERASED_FILE }],
		});
		rmSync(dir, { recursive: true, force: true });
	});
});
