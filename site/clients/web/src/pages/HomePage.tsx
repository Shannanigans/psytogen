import { Link } from "react-router";
import { Hero } from "../hero/Hero.tsx";
import { JoinForm } from "../list/JoinForm.tsx";
import { headersFor, pageMeta } from "../seo/site.ts";
import { WALK } from "../walk/steps.ts";
import { Walk } from "../walk/Walk.tsx";

export const meta = pageMeta(
	"Psytogen: harnesses for agents, observatories for engineers",
	"One command starts a whole agentic stack. Every project is built in the same way, and Psytogen can draw it on one map and say what a change means.",
);

export const headers = headersFor("anyone");

export default function HomePage() {
	return (
		<main>
			<Hero />
			<Link className="below" to={`#${WALK}`}>
				<span>Scroll down to follow one request.</span>
				<span aria-hidden="true">↓</span>
				<kbd>w</kbd>
			</Link>
			<Walk />
			<JoinForm />
		</main>
	);
}
