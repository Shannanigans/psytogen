import {
	mkdirSync,
	mkdtempSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, test } from "vitest";
import { AccessReader } from "./access.js";

const GUARD = "src/components/AuthRequiredRoute.tsx";
const ANCHOR = "// psytogen:guards";

const roots: string[] = [];
afterEach(() => {
	for (const each of roots.splice(0)) {
		rmSync(each, { recursive: true, force: true });
	}
});

const written = (form: "spa" | "ssr"): string =>
	readFileSync(
		fileURLToPath(
			new URL(
				`../../../generator/templates/clients/${form}/client-auth/${GUARD}`,
				import.meta.url,
			),
		),
		"utf8",
	);

function read(form: "spa" | "ssr", edit: (text: string) => string) {
	const root = mkdtempSync(join(tmpdir(), "psytogen-access-"));
	roots.push(root);
	mkdirSync(dirname(join(root, GUARD)), { recursive: true });
	const text = written(form);
	expect(text).toContain(ANCHOR);
	writeFileSync(join(root, GUARD), edit(text));
	const reader = new AccessReader(root);
	return form === "spa"
		? reader.component(GUARD, "AuthRequiredRoute")
		: reader.module(GUARD);
}

const at = (line: string) => (text: string) => text.replace(ANCHOR, line);

describe("a client's guard", () => {
	test("as it is generated, and with the one line that asks for terms owed, is signed-in", () => {
		expect(read("spa", (text) => text)).toBe("signed-in");
		expect(read("ssr", (text) => text)).toBe("signed-in");
		expect(read("spa", at("useTermsAsked(data !== null);"))).toBe("signed-in");
		expect(read("ssr", at("termsAsked,"))).toBe("signed-in");
	});

	test("in any other form is unread", () => {
		for (const line of [
			"useTermsAsked(data === null);",
			"useTermsAsked(true);",
			"useTermsAsked();",
			"useOther(data !== null);",
			"if (useTermsAsked(data !== null)) return <Outlet />;",
			"useTermsAsked(data !== null);\n\tuseTermsAsked(data !== null);",
		]) {
			expect(read("spa", at(line)), line).toBeUndefined();
		}
		expect(
			read("spa", (text) =>
				text.replace(
					"if (isPending) return null;",
					"if (isPending) return null;\n\tuseTermsAsked(data !== null);",
				),
			),
		).toBeUndefined();
		for (const line of [
			"termsAsked(),",
			"...termsAsked,",
			"otherAsked,",
			"termsAsked,\n\ttermsAsked,",
			"async () => {},",
		]) {
			expect(read("ssr", at(line)), line).toBeUndefined();
		}
		expect(
			read("ssr", (text) => text.replace("[] = [", "[] = [\n\ttermsAsked,")),
		).toBeUndefined();
	});
});
