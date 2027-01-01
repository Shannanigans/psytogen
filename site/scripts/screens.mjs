import { realpathSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SITE = join(dirname(fileURLToPath(import.meta.url)), "..");
const cli = realpathSync(join(SITE, "node_modules/@psytogen/cli"));
const model = createRequire(join(cli, "package.json")).resolve(
	"@psytogen/observatory/model",
);

/** The titles of the installed observatory's screens, a line each. */
const { SCREENS } = await import(pathToFileURL(model).href);
for (const { title } of SCREENS) process.stdout.write(`${title}\n`);
