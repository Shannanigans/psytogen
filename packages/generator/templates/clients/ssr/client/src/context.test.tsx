import { renderToString } from "react-dom/server";
import { afterEach, expect, test, vi } from "vitest";
import { Nonce, useNonce } from "./context.ts";

afterEach(() => vi.unstubAllGlobals());

function Shown() {
	return <p>{useNonce()}</p>;
}

test("on the server the nonce is the one entry.server.tsx was given", () => {
	expect(
		renderToString(
			<Nonce value="n-1">
				<Shown />
			</Nonce>,
		),
	).toBe("<p>n-1</p>");
});

test("in the browser it is the one the server wrote on the csp-nonce element, read from its property", () => {
	const querySelector = (selector: string) =>
		selector === 'meta[property="csp-nonce"]' ? { nonce: "n-2" } : null;
	vi.stubGlobal("document", { querySelector });
	expect(renderToString(<Shown />)).toBe("<p>n-2</p>");
});
