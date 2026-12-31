import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter } from "react-router";
import { Observatory } from "./observatory.js";

const root = document.getElementById("root");
if (root === null) throw new Error("index.html has no #root");

createRoot(root).render(
	<StrictMode>
		<BrowserRouter>
			<Observatory />
		</BrowserRouter>
	</StrictMode>,
);
