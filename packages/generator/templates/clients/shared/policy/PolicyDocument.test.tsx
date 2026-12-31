import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
import { PolicyDocument, versionAsked } from "./PolicyDocument.tsx";

const shown = (text: string, version = 2) =>
	renderToString(
		<PolicyDocument
			policy={{
				version,
				from: "2026-03-01",
				text,
				versions: [
					{ version: 2, from: "2026-03-01" },
					{ version: 1, from: "2026-01-01" },
				],
			}}
		/>,
	);

test("a policy's markdown is shown, its tables among it, with its version, its day and its earlier versions", () => {
	const html = shown("## Yours\n\n| a | b |\n|---|---|\n| c | d |\n");
	expect(html).toContain("<h2>Yours</h2>");
	expect(html).toContain("<td>c</td>");
	expect(html).toContain("Version 2, from 2026-03-01");
	expect(html).toContain('href="?version=1"');
	expect(html).not.toContain("is in force");
	expect(shown("text", 1)).toContain("Version 2 is in force");
});

test("raw HTML in a policy's file is shown as text, and an address that would run a script is emptied", () => {
	const html = shown(
		[
			"<script>alert(1)</script>",
			"",
			'one <img src="x" onerror="alert(2)"> two',
			"",
			"[run](javascript:alert(3)) [mixed](JaVaScRiPt:alert(4))",
			"",
			"[data](data:text/html,five) ![shown](javascript:alert(6))",
			"",
			"[safe](https://example.com)",
		].join("\n"),
	);
	expect(html).not.toMatch(/<script|<img[^>]*onerror/i);
	expect(html).toContain("&lt;script&gt;");
	expect(html).not.toMatch(/(?:href|src)="(?:javascript|data):/i);
	expect(html).toContain('href="https://example.com"');
	expect(html).not.toContain("target=");
});

test("an address asks for a version by a whole number alone", () => {
	const asked = (query: string) => versionAsked(new URLSearchParams(query));
	expect(asked("version=1")).toBe(1);
	for (const query of ["", "version=", "version=-1", "version=1.5"]) {
		expect(asked(query)).toBeUndefined();
	}
});
