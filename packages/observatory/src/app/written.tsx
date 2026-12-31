import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { HashRouter } from "react-router";
import { heldBy, WRITTEN_DATA, type Written } from "../written.js";
import { Observatory } from "./observatory.js";
import { writeFrom } from "./source.js";

const root = document.getElementById("root");
const data = document.getElementById(WRITTEN_DATA);
if (root === null || data === null)
	throw new Error("the written page has no #root or no data");
const written = JSON.parse(data.textContent ?? "") as Written;
writeFrom(written.by, heldBy(written));
const home = `#/${encodeURIComponent(written.project.toWellFormed())}`;
const kept = () => {
	if (location.hash !== home && !location.hash.startsWith(`${home}/`))
		location.replace(`${home}/map`);
};
kept();
addEventListener("hashchange", kept);

createRoot(root).render(
	<StrictMode>
		<HashRouter>
			<Observatory />
		</HashRouter>
	</StrictMode>,
);
