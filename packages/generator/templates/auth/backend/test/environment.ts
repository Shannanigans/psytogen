import { randomBytes } from "node:crypto";

export function testEnvironment(): void {
	process.env.NODE_ENV = "test";
	process.env.BETTER_AUTH_SECRET = randomBytes(32).toString("base64");
	process.env.BETTER_AUTH_URL = "http://127.0.0.1:3000";
	process.env.AUTH_MAIL = "development";
}
