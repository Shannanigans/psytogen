import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
import {
	type Asked,
	AskedPolicies,
	answersOf,
	mayHaveChanged,
	saidOf,
} from "./AskedPolicies.tsx";

const rendered = (...asked: Asked[]) =>
	renderToString(
		<AskedPolicies
			asked={asked}
			onward="/somewhere"
			onAnswered={() => {}}
			onRefused={() => {}}
			signOut={async () => ({ error: null })}
			onSignedOut={() => {}}
		/>,
	);

const terms: Asked = {
	policy: "terms",
	asks: "acceptance",
	version: 2,
	again: true,
};
const news: Asked = {
	policy: "news",
	asks: "consent",
	version: 1,
	again: false,
};

test("terms are accepted, never declined, and a consent is chosen, neither answer beforehand", () => {
	const html = rendered(terms, news);
	expect(html).toContain("Before you go on</h1>");
	expect(html).toContain("version 2, changed since you answered it");
	expect(html).toContain("Accept and go on");
	expect(html).toContain("Sign out");
	expect(html).not.toContain("Go on without answering");
	expect(html.match(/<select/g)).toHaveLength(1);
	expect(html).toMatch(/<label>Your answer on News<select name="news"/);
	expect(html).toMatch(/<option value="" disabled="" selected="">/);
});

test("a consent declined is sent as declined, one agreed to beside the terms", () => {
	const form = new FormData();
	const [t, n] = [terms, news].map(({ policy, version }) => ({
		policy,
		version,
	}));
	const sent = (answer: string) => {
		form.set("news", answer);
		return answersOf([terms, news], form);
	};
	expect(sent("decline")).toEqual({ policies: [t], declined: [n] });
	expect(sent("agree")).toEqual({ policies: [t, n], declined: [] });
});

test("a consent alone is saved or left for later, and nothing says to accept or to sign out", () => {
	const html = rendered(news);
	expect(html).toContain("Save and go on");
	expect(html).toContain('<a href="/somewhere">Go on without answering</a>');
	expect(html).not.toMatch(/do not want to accept|Sign out/);
});

test("a refused answer is told in the page's own words, and one refused for now, or for want of a sign-in, in the server's, which the policies are not read again after", () => {
	const error = (code: string) =>
		Object.assign(new Error("next: read the policy"), { data: { code } });
	expect(saidOf(error("NOT_FOUND"))).toMatch(/^The policies have changed/);
	for (const other of [error("CONFLICT"), new TypeError("Failed to fetch")]) {
		expect(saidOf(other)).toBe("Your answer was not saved. Try again.");
	}
	for (const code of ["SERVICE_UNAVAILABLE", "UNAUTHORIZED"]) {
		expect(saidOf(error(code))).toBe("next: read the policy");
		expect(mayHaveChanged(error(code)), code).toBe(false);
	}
	expect(mayHaveChanged(new Error("not reached"))).toBe(false);
	expect(mayHaveChanged(error("NOT_FOUND"))).toBe(true);
});
