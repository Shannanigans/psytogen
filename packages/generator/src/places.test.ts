import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PLACES, type PlaceName, placeOf } from "@psytogen/mapper";
import { afterAll, expect, test, vi } from "vitest";
import { filesUnder, fullProject, WITH_AUTH } from "./fixtures.support.js";
import {
	addAdapter,
	addClient,
	addEntity,
	addFlow,
	addGateway,
	addModule,
	addPage,
	addPort,
	addProvisioning,
	addService,
	addSurface,
	addTable,
	addTemplate,
	addWaysOfWorking,
	newProject,
} from "./index.js";

vi.setConfig({ testTimeout: 30_000 });

const made: string[] = [];
afterAll(() => {
	for (const dir of made) rmSync(dir, { recursive: true, force: true });
});

function fresh(): string {
	const dir = mkdtempSync(join(tmpdir(), "psytogen-places-"));
	made.push(dir);
	return dir;
}

const unplaced = (dir: string) =>
	filesUnder(dir).filter((file) => placeOf(file) === undefined);

test("every file the project after every add holds is in one of the places, and every place naming a file holds one", () => {
	const dir = fullProject(fresh(), "ssr");
	addGateway(dir, {
		module: "Order",
		name: "sms",
		reaches: "an SMS API",
		delivers: true,
		receives: "github",
	});
	addPort(dir, { module: "Order", name: "mailer" });
	addAdapter(dir, { module: "Order", port: "mailer", name: "smtp" });
	addTemplate(dir, { module: "Order", name: "receipt" });
	addTable(dir, { module: "Order", name: "notes" });
	addProvisioning(dir);
	addFlow(dir, {
		module: "Order",
		name: "noted",
		flow: "link:/f",
		runtime: "link:/r",
		on: ["OrderCreated"],
	});
	addService(dir, { module: "Order", name: "tick", stream: true });
	addWaysOfWorking(dir);
	expect(unplaced(dir)).toEqual([]);
	const held = new Set(filesUnder(dir).map(placeOf));
	const names = Object.keys(PLACES) as PlaceName[];
	expect(
		names.filter((name) => /[^/]$/.test(PLACES[name].path) && !held.has(name)),
	).toEqual([]);
});

test("every file of the spa project after every add, of a project without auth and of one without a server is in one of the places", () => {
	const spa = fullProject(fresh(), "spa");
	const noAuth = fresh();
	newProject(noAuth, { ...WITH_AUTH, auth: false });
	addClient(noAuth, { client: "web", form: "ssr", base: "/" });
	addModule(noAuth, { name: "Waitlist" });
	addEntity(noAuth, { name: "Waitlist" });
	addFlow(noAuth, {
		module: "Waitlist",
		name: "join",
		flow: "link:/f",
		runtime: "link:/r",
	});
	addPage(noAuth, {
		name: "about",
		path: "/about",
		access: "anyone",
		render: "server",
	});
	const noServer = fresh();
	newProject(noServer, { ...WITH_AUTH, server: false });
	addModule(noServer, { name: "Tool" });
	addService(noServer, { module: "Tool", name: "inspect" });
	addSurface(noServer, { module: "Tool", name: "inspect", binding: "command" });
	for (const dir of [spa, noAuth, noServer]) expect(unplaced(dir)).toEqual([]);
});
