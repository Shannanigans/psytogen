import { readOf } from "../reading.js";
import type { RootRead } from "../reads.js";
import type { Where } from "./addresses.js";
import { EDITORS, editorLink } from "./editor.js";
import { useLook } from "./look.js";
import { useRead } from "./served.js";
import { DRAWS_MACHINE } from "./source.js";

export function useOpenFile(
	where: Where,
	say: (line: string) => void,
): (file: string, line?: number) => void {
	const { editor } = useLook().settings;
	const named = DRAWS_MACHINE
		? EDITORS.find((e) => e.editor === editor)
		: undefined;
	const root = readOf(
		useRead<RootRead>(
			where,
			0,
			named?.scheme === undefined ? undefined : ["root"],
		),
	)?.root;
	return (file, line) => {
		const at = line === undefined ? file : `${file}:${line}`;
		if (named?.scheme === undefined) {
			(navigator.clipboard?.writeText(at) ?? Promise.reject()).then(
				() =>
					say(
						DRAWS_MACHINE
							? `copied ${at}; choose an editor in Settings to open it`
							: `copied ${at}; a written page opens no editor`,
					),
				() => say(`${at}: the path could not be copied`),
			);
			return;
		}
		const link = editorLink(editor, root, file, line);
		if (link === undefined)
			return say(
				root === undefined
					? "the root is not read yet; ask again"
					: `${at} is not a path under the root`,
			);
		location.assign(link);
		say(`opening ${at} in ${named.name}`);
	};
}
