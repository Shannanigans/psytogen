import {
	existsSync,
	globSync,
	lstatSync,
	readdirSync,
	readFileSync,
	realpathSync,
	rmSync,
} from "node:fs";
import { dirname, join, sep } from "node:path";

// `pnpm install --prod` keeps a development package that another package names
// as a peer: this removes those, and what only they need. One that a package
// lists among its own dependencies stays.

const root = join(import.meta.dirname, "..");
const store = realpathSync(join(root, "node_modules/.pnpm"));
const packages = globSync(["*/package.json", "clients/*/package.json"], {
	cwd: root,
})
	.concat("package.json")
	.filter((path) => !path.startsWith("node_modules"))
	.map((path) => join(root, path));

const named = (field: "dependencies" | "devDependencies") =>
	packages.flatMap((path) =>
		Object.keys(JSON.parse(readFileSync(path, "utf8"))[field] ?? {}),
	);
const shipped = new Set(named("dependencies"));
const development = new Set(
	named("devDependencies").filter((name) => !shipped.has(name)),
);

const linked = (modules: string) =>
	existsSync(modules)
		? readdirSync(modules)
				.filter((entry) => !entry.startsWith("."))
				.flatMap((entry) =>
					entry.startsWith("@")
						? readdirSync(join(modules, entry)).map(
								(name) => `${entry}/${name}`,
							)
						: [entry],
				)
		: [];

const requiredIn = (modules: string) =>
	new Set(
		linked(modules)
			.filter((name) => !lstatSync(join(modules, name)).isSymbolicLink())
			.flatMap((name) => {
				const { dependencies, optionalDependencies } = JSON.parse(
					readFileSync(join(modules, name, "package.json"), "utf8"),
				);
				return Object.keys({ ...dependencies, ...optionalDependencies });
			}),
	);

const kept = new Set(["node_modules", "lock.yaml"]);
const reached = packages.map((path) => join(dirname(path), "node_modules"));
for (const modules of reached) {
	const required = requiredIn(modules);
	for (const name of linked(modules)) {
		const path = join(modules, name);
		if (!existsSync(path)) continue;
		if (development.has(name) && !required.has(name)) continue;
		const [entry, ...inside] = realpathSync(path)
			.slice(store.length + 1)
			.split(sep);
		if (entry === undefined || inside[0] !== "node_modules") continue;
		if (kept.has(entry)) continue;
		kept.add(entry);
		reached.push(join(store, entry, "node_modules"));
	}
}

const shed = readdirSync(store).filter((entry) => !kept.has(entry));
for (const entry of shed) rmSync(join(store, entry), { recursive: true });
console.log(`shed ${shed.length} packages of development`);
