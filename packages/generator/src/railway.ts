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
		},
	});
${returned(name, `resources: [db, ${has("files") ? "files, " : ""}server],`)}
});
`;
}
