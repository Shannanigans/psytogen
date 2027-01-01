import { urls } from "@site/backend/paths/web";
import { LivePage } from "../docs/LivePage.tsx";
import { docPage } from "../docs/pages.ts";
import { Sample } from "../docs/Sample.tsx";
import { Word } from "../docs/Word.tsx";
import { PageLink } from "../PageLink.tsx";
import { pageMeta } from "../seo/site.ts";

const PAGE = docPage(urls.docpersonal());

export const meta = pageMeta(`Psytogen: ${PAGE.title}`, PAGE.says);

export default function DocpersonalPage() {
	return (
		<LivePage
			path={PAGE.path}
			what={
				<>
					<p>
						When a person asks for their data, or asks to be erased, your
						project can answer them. You add this with{" "}
						<code>psytogen add gdpr</code> to a project that has sign-in, and a
						project without it has none of this.
					</p>
					<p>
						The code does the work, but you still judge whether your project
						meets the law.
					</p>
				</>
			}
			example={
				<>
					<p>
						Each client gets a page, <code>my-data</code>, where a person can
						save their data, change a consent or ask to be erased. This is what
						one new person receives.
					</p>
					<Sample name="exported">
						JSON · a person's own data, as the server answers it
					</Sample>
					<p>
						You can also let data go by itself. This line keeps files for a year
						after their owner was last active.
					</p>
					<Sample name="retention">
						TypeScript · backend/src/modules/Erasure/retentions.ts, as an
						engineer fills it in
					</Sample>
				</>
			}
			how={
				<>
					<li>
						You mark which text belongs to a person, and the export and the
						erasure both follow the marks.
					</li>
					<li>
						A person must accept your terms before they use what needs a
						sign-in, and the project records which version they accepted.
					</li>
					<li>
						An erasure waits fourteen days, a number that you can change, and
						the person can call it off until then.
					</li>
					<li>
						The erasure signs the person out, ends their{" "}
						<Word id="flow">flows</Word>, empties their text, deletes their rows
						and files, and removes the account last. It tries again each hour
						until nothing is left.
					</li>
					<li>An admin can hand over a person's data, or erase it, at once.</li>
					<li>
						<code>psytogen check</code> names a table that holds a person's data
						and that no erasure reaches.
					</li>
				</>
			}
			not={
				<p>
					An erasure takes only the text that you marked. It does not reach a
					person's words quoted by somebody else, your logs and traces, your
					recorded <Word id="eval">evals</Word> or what an outside service
					keeps. An always-on agent that many people share keeps its memory. The
					project keeps each acceptance as proof. A backup holds the person
					until it expires, and a restore erases them again: see{" "}
					<PageLink to={urls.docbackups()} />.
				</p>
			}
			reference={[
				"commands/add-gdpr",
				"topics/project-gdpr",
				"topics/the-store",
				"commands/add-policies",
			]}
		/>
	);
}
