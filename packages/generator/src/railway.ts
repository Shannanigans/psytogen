import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { by, insertAtAnchor, Unparsable } from "./write.js";

type FilesPart = "endpoint" | "region" | "bucket" | "key" | "secret";

export type SettingSource =
	| { readonly from: "database" }
	| { readonly from: "generated" }
	| { readonly from: "origin" }
	| { readonly from: "text"; readonly text: string }
	| { readonly from: "files"; readonly part: FilesPart }
	| { readonly from: "proxy" }
	| { readonly from: "hand" };

export const RAILWAY_FILE = ".railway/railway.ts";

const SETTINGS_ANCHOR = "settings";

export const RAILWAY_PACKAGE = { railway: "3.26.0" };

const ORIGIN = `"https://\${{RAILWAY_PUBLIC_DOMAIN}}"`;

const FILES: { readonly [P in FilesPart]: string } = {
	endpoint: "ENDPOINT",
	region: "REGION",
	bucket: "BUCKET",
	key: "ACCESS_KEY_ID",
	secret: "SECRET_ACCESS_KEY",
};

function written(setting: SettingSource): string {
	switch (setting.from) {
		case "database":
			return "db.env.DATABASE_URL";
		case "generated":
			return `{ generator: "\${{secret(44)}}", isSealed: true }`;
		case "origin":
			return ORIGIN;
		case "text":
			return JSON.stringify(setting.text);
		case "files":
			return `ref(files, "${FILES[setting.part]}")`;
		case "proxy":
			return `"true"`;
		case "hand":
			return "preserve()";
	}
}

function returned(name: string, resources: string): string {
	const line = `return project("${name}", {`;
	return line.length <= 78
		? `\t${line}\n\t\t${resources}\n\t});`
		: `\treturn project(\n\t\t"${name}",\n\t\t{\n\t\t\t${resources}\n\t\t},\n\t);`;
}

export function railwayText(
	name: string,
	stated: Readonly<Record<string, SettingSource>>,
): string {
	const settings = Object.entries(stated);
	const has = (from: SettingSource["from"]) =>
		settings.some(([, setting]) => setting.from === from);
	const imports = [
		...(has("files") ? ["bucket"] : []),
		"defineRailway",
		"postgres",
		...(has("hand") ? ["preserve"] : []),
		"project",
		...(has("files") ? ["ref"] : []),
		"service",
	];
	const line = `import { ${imports.join(", ")} } from "railway/iac";`;
	return `// biome-ignore-all lint/suspicious/noTemplateCurlyInString: Railway fills them
${line.length <= 80 ? line : `import {\n${imports.map((name) => `\t${name},\n`).join("")}} from "railway/iac";`}

// Applied by \`railway config apply\`, which deletes a variable of the server
// this file does not name: one set by hand is kept by \`preserve()\`.
export default defineRailway(() => {
	const db = postgres("postgres", {});
${has("files") ? '\tconst files = bucket("files", { region: "ams" });\n' : ""}	const server = service("server", {
		build: { builder: "DOCKERFILE", dockerfilePath: "Dockerfile" },
		preDeploy: "sh /app/deploy/pre-deploy.sh",
		healthcheck: "/health",
		healthcheckTimeout: 120,
		deploy: {
			restartPolicyType: "ON_FAILURE",
			restartPolicyMaxRetries: 3,
			drainingSeconds: 65,
		},
		env: {
${settings.map(([key, setting]) => `\t\t\t${key}: ${written(setting)},`).join("\n")}
			// psytogen:${SETTINGS_ANCHOR}
		},
	});
${returned(name, `resources: [db, ${has("files") ? "files, " : ""}server],`)}
});
`;
}

const KNOWN: Readonly<Record<string, SettingSource>> = {
	DATABASE_URL: { from: "database" },
	BETTER_AUTH_SECRET: { from: "generated" },
	BETTER_AUTH_URL: { from: "origin" },
	SITE_ORIGIN: { from: "origin" },
	AUTH_MAIL: { from: "text", text: "resend" },
	TRUST_PROXY: { from: "proxy" },
	S3_ENDPOINT: { from: "files", part: "endpoint" },
	S3_REGION: { from: "files", part: "region" },
	S3_BUCKET: { from: "files", part: "bucket" },
	S3_ACCESS_KEY_ID: { from: "files", part: "key" },
	S3_SECRET_ACCESS_KEY: { from: "files", part: "secret" },
};

const NOT_ASKED = /^(?:NODE_ENV|HOST|WORKER|(?:\w+_)?PORT)$/;

export function settingsNamed(
	names: readonly string[],
): Record<string, SettingSource> {
	return Object.fromEntries(
		names
			.filter((name) => !NOT_ASKED.test(name))
			.map((name) => [name, KNOWN[name] ?? { from: "hand" }]),
	);
}

export function deployedSettings(
	example: string,
): Record<string, SettingSource> {
	return settingsNamed([
		"DATABASE_URL",
		"TRUST_PROXY",
		...[...example.matchAll(/^(?:# )?([A-Z][A-Z0-9_]*)=/gm)].flatMap(
			([, name]) => name ?? [],
		),
	]);
}

const wordsOf = (text: string) =>
	new Set(text.replace(/^\s*\/\/.*$/gm, "").match(/\w+/g));

function linesLacking(
	stated: string,
	settings: Readonly<Record<string, SettingSource>>,
): string[] {
	const words = wordsOf(stated);
	if (Object.keys(settings).every((name) => words.has(name))) return [];
	return railwayText("", settings)
		.split("\n")
		.map((line) => line.trim())
		.filter((line) => {
			if (line.startsWith("//")) return false;
			const name = line.slice(0, line.indexOf(":"));
			return name in settings
				? !words.has(name)
				: line.match(/\w+/g)?.some((word) => !words.has(word));
		});
}

function namesUsed(setting: SettingSource): readonly string[] {
	switch (setting.from) {
		case "database":
			return ["db"];
		case "files":
			return ["files", "ref"];
		case "hand":
			return ["preserve"];
		default:
			return [];
	}
}

function inserted(file: string, name: string, setting: SettingSource): boolean {
	const line = `${name}: ${written(setting)},`;
	try {
		return (
			insertAtAnchor(file, SETTINGS_ANCHOR, line, by.property(name)) ===
			"inserted"
		);
	} catch (error) {
		if (error instanceof Unparsable) return false;
		throw error;
	}
}

export function stateSettings(
	root: string,
	settings: Readonly<Record<string, SettingSource>>,
): { written: boolean; byHand: string[] } {
	const file = join(root, ...RAILWAY_FILE.split("/"));
	if (!existsSync(file)) return { written: false, byHand: [] };
	const words = wordsOf(readFileSync(file, "utf8"));
	const stated = Object.entries(settings).filter(
		([name, setting]) =>
			!words.has(name) &&
			namesUsed(setting).every((used) => words.has(used)) &&
			inserted(file, name, setting),
	);
	return {
		written: stated.length > 0,
		byHand: linesLacking(readFileSync(file, "utf8"), settings).map(
			(line) => `add by hand to ${RAILWAY_FILE}: ${line}`,
		),
	};
}
