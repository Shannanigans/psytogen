import { spawn } from "node:child_process";
import { accessSync, constants, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import type { Readable, Writable } from "node:stream";

export type Page = {
	evaluate: (expression: string) => Promise<unknown>;
	until: (expression: string) => Promise<void>;
	press: (key: string) => Promise<void>;
	click: (selector: string) => Promise<void>;
	size: (width: number, height: number) => Promise<void>;
};

type Answer = {
	id?: number;
	error?: unknown;
	result?: Record<string, unknown>;
};

const PLACES = [
	"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome",
	"/Applications/Chromium.app/Contents/MacOS/Chromium",
];

const NAMES = [
	"google-chrome",
	"google-chrome-stable",
	"chromium",
	"chromium-browser",
];

const runnable = (path: string): boolean => {
	try {
		accessSync(path, constants.X_OK);
		return statSync(path).isFile();
	} catch {
		return false;
	}
};

export function chromeFound(env: NodeJS.ProcessEnv = process.env): string {
	const given = env.PSYTOGEN_CHROME ?? "";
	if (given !== "") {
		if (runnable(given)) return given;
		throw new Error(`PSYTOGEN_CHROME names no executable file: ${given}`);
	}
	const found = [
		...PLACES,
		...(env.PATH ?? "")
			.split(delimiter)
			.filter((directory) => directory !== "")
			.flatMap((directory) => NAMES.map((name) => join(directory, name))),
	].find(runnable);
	if (found === undefined) {
		throw new Error(
			`no Chrome found: name its executable in PSYTOGEN_CHROME, or install Chrome or Chromium at ${PLACES.join(" or ")}, or as ${NAMES.join(", ")} on the PATH`,
		);
	}
	return found;
}

export async function browse<T>(
	chrome: string,
	url: string,
	act: (page: Page) => Promise<T>,
): Promise<T> {
	const profile = mkdtempSync(join(tmpdir(), "psytogen-chrome-"));
	const child = spawn(
		chrome,
		[
			"--headless=new",
			"--disable-gpu",
			"--no-first-run",
			`--user-data-dir=${profile}`,
			"--remote-debugging-pipe",
			"about:blank",
		],
		{ stdio: ["ignore", "ignore", "ignore", "pipe", "pipe"] },
	);
	const [toChrome, fromChrome] = [child.stdio[3], child.stdio[4]] as [
		Writable,
		Readable,
	];
	const waiting = new Map<number, (answer: Answer) => void>();
	let asked = 0;
	let buffer = "";
	fromChrome.on("data", (chunk: Buffer) => {
		buffer += chunk.toString("utf8");
		for (let at = buffer.indexOf("\0"); at >= 0; at = buffer.indexOf("\0")) {
			const answer = JSON.parse(buffer.slice(0, at)) as Answer;
			buffer = buffer.slice(at + 1);
			if (answer.id === undefined) continue;
			waiting.get(answer.id)?.(answer);
			waiting.delete(answer.id);
		}
	});
	const send = (
		method: string,
		params: Record<string, unknown> = {},
		sessionId?: string,
	) =>
		new Promise<Record<string, unknown>>((done, fail) => {
			const id = ++asked;
			waiting.set(id, (answer) =>
				answer.error === undefined
					? done(answer.result ?? {})
					: fail(new Error(JSON.stringify(answer.error))),
			);
			toChrome.write(
				`${JSON.stringify({ id, method, params, ...(sessionId === undefined ? {} : { sessionId }) })}\0`,
			);
		});
	try {
		const { targetId } = await send("Target.createTarget", {
			url: "about:blank",
		});
		const { sessionId } = (await send("Target.attachToTarget", {
			targetId,
			flatten: true,
		})) as { sessionId: string };
		const on = (method: string, params: Record<string, unknown>) =>
			send(method, params, sessionId);
		const evaluate = async (expression: string) =>
			(
				(
					await on("Runtime.evaluate", {
						expression,
						awaitPromise: true,
						returnByValue: true,
					})
				).result as { value?: unknown } | undefined
			)?.value;
		const page: Page = {
			evaluate,
			until: async (expression) => {
				const end = Date.now() + 30_000;
				while (!(await evaluate(`Boolean(${expression})`).catch(() => false))) {
					if (Date.now() > end) throw new Error(`never true: ${expression}`);
					await new Promise((done) => setTimeout(done, 100));
				}
			},
			press: async (key) => {
				await on("Input.dispatchKeyEvent", {
					type: "keyDown",
					key,
					...(key.length === 1 ? { text: key } : {}),
				});
				await on("Input.dispatchKeyEvent", { type: "keyUp", key });
			},
			click: async (selector) => {
				const centre = `(() => { const e = document.querySelector(${JSON.stringify(selector)}); if (e === null) return null; const r = e.getBoundingClientRect(); const at = [r.x + r.width / 2, r.y + r.height / 2]; return [...at, e.contains(document.elementFromPoint(at[0], at[1]))]; })()`;
				const read = async () =>
					(await evaluate(centre)) as [number, number, boolean] | null;
				const end = Date.now() + 30_000;
				let was = await read();
				let at: [number, number, boolean] | null = null;
				while (at === null) {
					if (was === null) throw new Error(`nothing to click: ${selector}`);
					if (Date.now() > end)
						throw new Error(`never still and uncovered: ${selector}`);
					await new Promise((done) => setTimeout(done, 250));
					const now = await read();
					if (now?.[2] && now[0] === was[0] && now[1] === was[1]) at = now;
					was = now;
				}
				for (const type of ["mousePressed", "mouseReleased"])
					await on("Input.dispatchMouseEvent", {
						type,
						x: at[0],
						y: at[1],
						button: "left",
						clickCount: 1,
					});
			},
			size: async (width, height) => {
				await on("Emulation.setDeviceMetricsOverride", {
					width,
					height,
					deviceScaleFactor: 1,
					mobile: false,
				});
			},
		};
		await on("Page.navigate", { url });
		return await act(page);
	} finally {
		const exited = new Promise((done) => child.once("exit", done));
		child.kill();
		await exited;
		rmSync(profile, {
			recursive: true,
			force: true,
			maxRetries: 10,
			retryDelay: 100,
		});
	}
}
