import type { CheckOutput, DiffOutput, Manifest } from "@psytogen/mapper";
import {
	changesOf,
	coverageRead,
	failedAs,
	mapModel,
	readAs,
	type Written,
} from "@psytogen/observatory/model";
import { changeLines } from "./diff-text.js";
import type { Theme } from "./themes.js";

const READS = [
	"offers",
	"map",
	"changes",
	"coverage",
	"check",
	"themes",
	"theme",
];

const themeReads = (themes: readonly Theme[]): Record<string, unknown> => ({
	themes: themes.map(({ name, place }) => ({ name, place })),
	...Object.fromEntries(themes.map((t) => [`theme/${t.name}`, t.css])),
});

const NOT_COMPARED = "a page psytogen map wrote compares with no branch";

export function writtenMap(
	manifest: Manifest,
	output: CheckOutput,
	themes: readonly Theme[],
	evals: Readonly<Record<string, unknown>>,
): Written {
	return {
		by: "map",
		project: manifest.service.name,
		model: mapModel(manifest, output),
		reads: {
			offers: { reads: [...READS, "evals", "eval", "evalRuns"] },
			check: output,
			coverage: coverageRead(manifest, output, failedAs(NOT_COMPARED)),
			...themeReads(themes),
			...evals,
		},
	};
}

export function writtenDiff(
	diff: DiffOutput,
	themes: readonly Theme[],
): Written {
	const { a, b } = diff;
	const compared = {
		name: a.ref,
		commit: a.commit ?? a.ref,
		head: b.commit === null ? null : b.ref,
	};
	const { model, changes } = changesOf(diff, changeLines(diff), compared);
	return {
		by: "diff",
		project: b.manifest.service.name,
		model: mapModel(b.manifest, b.check),
		changed: { model, changes: readAs(changes) },
		reads: {
			offers: { reads: READS },
			...(b.check === undefined
				? {}
				: {
						check: b.check,
						coverage: coverageRead(
							b.manifest,
							b.check,
							readAs({ ...compared, side: a }),
						),
					}),
			...themeReads(themes),
		},
	};
}
