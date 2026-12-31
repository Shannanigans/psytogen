import { noJournal } from "@psytogen/flow";
import { loadEnv } from "../../providers/env/env.ts";
import { runCommand } from "./commands.ts";

loadEnv();
process.exitCode = await runCommand(process.argv.slice(2), {
	stdout: process.stdout,
	stderr: process.stderr,
	store: noJournal,
});
