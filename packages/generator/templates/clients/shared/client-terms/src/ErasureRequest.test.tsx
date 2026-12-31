import { isValidElement, type ReactElement, type ReactNode } from "react";
import { renderToString } from "react-dom/server";
import { beforeEach, expect, test, vi } from "vitest";
import { type Asking, askingOf, ErasureRequest } from "./ErasureRequest.tsx";
import { trpc } from "./trpc.ts";

const { ask, cancel } = vi.hoisted(() => ({ ask: vi.fn(), cancel: vi.fn() }));
vi.mock("./trpc.ts", () => ({
	trpc: { erasure: { ask: { mutate: ask }, cancel: { mutate: cancel } } },
}));

type Button = ReactElement<{ children: ReactNode; onClick: () => unknown }>;

function buttons(node: ReactNode): Button[] {
	if (Array.isArray(node)) return node.flatMap(buttons);
	if (!isValidElement<{ children?: ReactNode }>(node)) return [];
	return node.type === "button"
		? [node as Button]
		: buttons(node.props.children);
}

const stages: Asking[] = [];
beforeEach(() => {
	stages.length = 0;
	ask.mockReset();
});

const shown = (asking: Asking) => {
	const onAsking = (next: Asking) => void stages.push(next);
	return ErasureRequest({ asking, onAsking });
};

async function press(asking: Asking, words: string) {
	const found = buttons(shown(asking)).find(
		({ props }) => props.children === words,
	);
	await found?.props.onClick();
	return stages.at(-1);
}

test("a request to be erased is filed only once it is confirmed, and says when it runs", async () => {
	const confirming = await press({ at: "offered" }, "Ask to be erased");
	expect(confirming).toEqual({ at: "confirming" });
	expect(ask).not.toHaveBeenCalled();
	const [first] = buttons(shown({ at: "confirming" }));
	expect(first?.props.children).toBe("Keep my data");
	expect(await press({ at: "confirming" }, "Keep my data")).toEqual({
		at: "offered",
	});
	expect(ask).not.toHaveBeenCalled();
	ask.mockResolvedValue({ state: "asked", runsAt: "2026-01-16T10:30:00.000Z" });
	const filed = await press({ at: "confirming" }, "Yes, erase my data");
	expect(trpc.erasure.ask.mutate).toHaveBeenCalledTimes(1);
	expect(renderToString(shown(filed as Asking))).toMatch(
		/role="status">Your request is filed\..* 16 January 2026/,
	);
});

test("a request that is not answered says it may not be filed, and may be made again, and one the server takes nothing for now says so in its words", async () => {
	ask.mockRejectedValue(new Error("next: sign in"));
	const left = await press({ at: "confirming" }, "Yes, erase my data");
	const html = renderToString(shown(left as Asking));
	expect(html).toContain('role="alert">Your request may not have been filed.');
	expect(html).toContain("Ask to be erased");
	const data = { code: "SERVICE_UNAVAILABLE" };
	ask.mockRejectedValue(Object.assign(new Error("try shortly"), { data }));
	expect(await press({ at: "confirming" }, "Yes, erase my data")).toEqual({
		at: "offered",
		problem: "try shortly",
	});
});

test("a filed request is called off only once that is confirmed, and one not answered still stands", async () => {
	const filed: Asking = { at: "filed", runsAt: "2026-01-16T10:30:00.000Z" };
	const doubting = await press(filed, "Call off my request");
	expect(doubting).toEqual({ ...filed, at: "doubting" });
	expect(cancel).not.toHaveBeenCalled();
	expect(await press(doubting as Asking, "Keep my request")).toEqual(filed);
	cancel.mockRejectedValueOnce(new Error("no answer"));
	const left = await press(doubting as Asking, "Yes, call it off");
	expect(left).toMatchObject(filed);
	expect(renderToString(shown(left as Asking))).toContain(
		'role="alert">Your request may not have been called off.',
	);
	cancel.mockResolvedValue({ state: "cancelled" });
	expect(await press(doubting as Asking, "Yes, call it off")).toEqual({
		at: "offered",
		calledOff: true,
	});
});

test("a request stands on the page as the server says it may go on", () => {
	const runsAt = "2026-01-16T10:30:00.000Z";
	expect(askingOf({ runsAt, open: true, mayCancel: true }).at).toBe("filed");
	expect(askingOf({ runsAt, open: true, mayCancel: false }).at).toBe("begun");
	const calledOff = askingOf({ runsAt, open: false, mayCancel: false });
	const html = renderToString(shown(calledOff));
	expect(html).toContain('role="status">Your request is called off');
	expect(html).toContain("ask again");
	expect(html).toContain("Ask to be erased");
	expect(askingOf(null).at).toBe("offered");
});
