import { Hero } from "../hero/Hero.tsx";
import { JoinForm } from "../list/JoinForm.tsx";
import { headersFor, pageMeta } from "../seo/site.ts";
import { Walk } from "../walk/Walk.tsx";

export const meta = pageMeta(
	"Psytogen: harnesses for agents, observatories for engineers",
	"One command starts a whole agentic stack, built the same way every time, so the system is on one map and a change is read for what it means.",
);

export const headers = headersFor("anyone");

export default function HomePage() {
	return (
		<main>
			<Hero />
			<Walk />
			<JoinForm />
		</main>
	);
}
