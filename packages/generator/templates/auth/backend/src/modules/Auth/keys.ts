import { createHash, randomBytes } from "node:crypto";

export const newKey = (): string => randomBytes(32).toString("base64url");

export const hashOf = (key: string): string =>
	createHash("sha256").update(key, "utf8").digest("hex");
