import { writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { generateSchema } from "auth/api";
import { getAdapter } from "better-auth/db/adapter";
import { prismaClient } from "../../providers/database/client.ts";
import { checkStart, loadEnv } from "../../providers/env/env.ts";
import { authProblem, createAuth } from "./auth.ts";

const SCHEMA = fileURLToPath(
	new URL("../../../prisma/schema.prisma", import.meta.url),
);
const { options } = await checkStart(async () => {
	loadEnv();
	const auth = createAuth(prismaClient(), { validateSchema: false });
	const problem = await authProblem(auth);
	if (problem !== undefined) throw new Error(`auth: ${problem}`);
	return auth;
});
const schema = await generateSchema({
	adapter: await getAdapter(options),
	file: SCHEMA,
	options,
});
if (schema.code) writeFileSync(SCHEMA, schema.code);
process.stdout.write(
	schema.code
		? "auth: the schema is written\n"
		: "auth: the schema is up to date\n",
);
for (const problem of schema.schemaProblems ?? [])
	process.stderr.write(`auth: ${problem}\n`);
