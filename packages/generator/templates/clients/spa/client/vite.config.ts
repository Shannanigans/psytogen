import { readFileSync } from "node:fs";
import { parseEnv } from "node:util";
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

function rootEnv(): NodeJS.Dict<string> {
	try {
		return parseEnv(
			readFileSync(new URL("../../.env", import.meta.url), "utf8"),
		);
	} catch {
		return {};
	}
}

const PORT_VARIABLE = "{{portVariable}}";
const PORT_UNSET = "{{port}}";

function either(
	shell: string | undefined,
	file: string | undefined,
): string | undefined {
	return [shell, file].find((value) => (value ?? "").trim() !== "");
}

function clientPort(file: NodeJS.Dict<string>): number {
	const stated =
		either(process.env[PORT_VARIABLE], file[PORT_VARIABLE]) ?? PORT_UNSET;
	const port = Number(stated);
	if (!Number.isInteger(port) || port < 1 || port > 65535)
		throw new Error(`${PORT_VARIABLE} must be a port, 1 to 65535: ${stated}`);
	return port;
}

export default defineConfig(() => {
	const file = rootEnv();
	const port = either(process.env.PORT, file.PORT) ?? "3000";
	const host = either(process.env.HOST, file.HOST);
	const server = `http://127.0.0.1:${port}`;
	return {
		base: "{{assets}}",
		plugins: [react()],
		server: {
			...(host === undefined ? {} : { host }),
			port: clientPort(file),
			strictPort: true,
			cors: false,
			proxy: { "/trpc": server, "/api/": server },
		},
	};
});
