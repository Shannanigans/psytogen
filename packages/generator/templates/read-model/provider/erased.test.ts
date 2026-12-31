import { expect, test } from "vitest";
import { entityId } from "../../src/modules/{{Module}}/facts.ts";
import { registration } from "../../src/modules/{{Module}}/registration.ts";
import { sampleFacts } from "../../src/modules/{{Module}}/samples.ts";
import { textsLeft } from "../erased.ts";

test("{{Module}}'s read models fold its facts emptied of a person, and show no text of theirs", async () => {
	expect(
		await textsLeft(registration, entityId("one"), sampleFacts("one", "ada")),
	).toEqual([]);
});
