import { renderToString } from "react-dom/server";
import { expect, test, vi } from "vitest";
import { MyData } from "./MyData.tsx";

vi.mock("./trpc.ts", () => ({ trpc: {} }));

test("the page says how each policy was answered, and offers what may be changed", () => {
	const consent = { asks: "consent", version: 2 } as const;
	const html = renderToString(
		<MyData
			onChanged={() => undefined}
			standing={{
				policies: [
					{ policy: "terms", asks: "acceptance", version: 2, accepted: 1 },
					{ policy: "news", ...consent, accepted: 2 },
					{ policy: "offers", ...consent, accepted: null },
					{ policy: "calls", ...consent, accepted: 1 },
				],
				owed: [{ policy: "calls", ...consent, again: true }],
				request: {
					runsAt: "2026-01-16T23:30:00.000Z",
					open: true,
					mayCancel: true,
				},
			}}
		/>,
	);
	expect(html).toContain("You accepted version 1.");
	expect(html).toContain("16 January 2026 (UTC)");
	expect(html.match(/(?<=<button type="button">)[^<]+/g)).toEqual([
		"Save my data",
		"Withdraw my consent to News",
		"Agree to Offers",
		"Agree to Calls",
		"Withdraw my consent to Calls",
		"Call off my request",
	]);
});
