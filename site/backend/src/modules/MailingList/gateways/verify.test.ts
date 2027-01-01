import { afterEach, expect, test, vi } from "vitest";
import { registration } from "../registration.ts";

afterEach(() => {
	vi.unstubAllEnvs();
});

const PRODUCTION = {
	NODE_ENV: "production",
	MAILING_LIST_SECRET: "not-a-real-secret-of-more-than-32-characters",
	SITE_ORIGIN: "https://site.example.com",
	MAILING_LIST_MAIL: "resend",
	RESEND_API_KEY: "a-key",
	MAIL_FROM: "no-reply@example.com",
};

const start = (given: Partial<typeof PRODUCTION> = {}) => {
	for (const [name, value] of Object.entries({ ...PRODUCTION, ...given })) {
		vi.stubEnv(name, value);
	}
	return () => registration.verify?.(undefined as never);
};

test.each([
	["MAILING_LIST_SECRET", ""],
	["MAILING_LIST_SECRET", "too-short"],
	["MAILING_LIST_SECRET", "development-alone-signs-links-by-this"],
	["SITE_ORIGIN", ""],
	["MAILING_LIST_MAIL", ""],
	["MAILING_LIST_MAIL", "development"],
	["MAILING_LIST_MAIL", "post"],
	["RESEND_API_KEY", ""],
	["MAIL_FROM", ""],
])('production does not start with %s as "%s"', (name, value) => {
	expect(start()).not.toThrow();
	expect(start({ [name]: value })).toThrow(name);
});
