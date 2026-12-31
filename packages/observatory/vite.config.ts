import { fileURLToPath } from "node:url";
import react from "@vitejs/plugin-react";
import { defineConfig, type Plugin } from "vite";
import { ASSETS, PAGE } from "./src/frame.ts";
import { WRITTEN_PAGE, WRITTEN_SCRIPT, WRITTEN_SHEET } from "./src/written.ts";

const MARKS = fileURLToPath(new URL("./src/app/marks.ts", import.meta.url));
const SOURCE = fileURLToPath(new URL("./src/", import.meta.url));

const marks: Plugin = {
	name: "marks",
	enforce: "pre",
	resolveId: (id, importer) =>
		id === "react/jsx-runtime" &&
		importer?.startsWith(SOURCE) === true &&
		importer !== MARKS
			? MARKS
			: undefined,
};

const NOTICES = "notices.md";

const notices: Plugin = {
	name: "notices",
	generateBundle: {
		order: "post",
		handler(_, bundle) {
			const held = bundle[NOTICES];
			const [entry, another] = Object.values(bundle).flatMap((file) =>
				file.type === "chunk" && file.isEntry ? [file] : [],
			);
			if (held?.type !== "asset" || entry === undefined || another)
				return this.error("the bundled packages' notices have no one script");
			const text = String(held.source).trim().replaceAll("*/", "* /");
			entry.code = `/*!\n${text}\n*/\n${entry.code}`;
			delete bundle[NOTICES];
		},
	},
};

export default defineConfig(({ mode }) =>
	mode === "written"
		? {
				plugins: [marks, react(), notices],
				build: {
					outDir: WRITTEN_PAGE,
					assetsInlineLimit: 0,
					license: { fileName: NOTICES },
					cssCodeSplit: false,
					rolldownOptions: {
						input: "written.html",
						output: {
							codeSplitting: false,
							entryFileNames: WRITTEN_SCRIPT,
							assetFileNames: WRITTEN_SHEET,
						},
					},
				},
			}
		: {
				plugins: [marks, react(), notices],
				build: {
					outDir: PAGE,
					assetsDir: ASSETS,
					assetsInlineLimit: 0,
					license: { fileName: NOTICES },
				},
			},
);
