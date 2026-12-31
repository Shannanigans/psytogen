import { deployCommand } from "@psytogen/runtime";

const url = process.env.DATABASE_URL;
if (url === undefined || url === "") {
	console.error("deploy: DATABASE_URL is not set");
	process.exit(2);
}
process.exit(
	await deployCommand(
		process.argv.slice(2),
		url,
		new URL("../prisma/migrations/", import.meta.url),
	),
);
