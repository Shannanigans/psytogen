import { expect, test } from "vitest";
import { FILES } from "../explorer/files.ts";
import { CARDS } from "../hero/map.ts";
import { STEPS, WAY } from "./steps.ts";

test("the five steps are a page, a surface, a service, a repository function and an entity, each connected to the next on the printed map, the service answering with that repository function, and each shows a file of the project", () => {
	expect(WAY.cards.map((card) => CARDS[card]?.kind)).toEqual([
		"page",
		"surface",
		"service",
		"repository",
		"entity",
	]);
	expect(WAY.connectors).toHaveLength(4);
	expect(WAY.connectors).not.toContain(-1);
	expect(STEPS[2]?.code).toContain(
		`return yield* ${CARDS[STEPS[3]?.card ?? 0]?.name}(`,
	);
	for (const { file } of STEPS) expect(FILES).toContain(file);
});
