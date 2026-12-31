import { useState } from "react";
import { type Asked, mayHaveChanged, saidOf } from "./AskedPolicies.tsx";
import {
	type Asking,
	askingOf,
	ErasureRequest,
	type Requested,
} from "./ErasureRequest.tsx";
import { type Kept, keptOf, unsavedOf, wholeExport } from "./exporting.ts";
import { PolicyLink, titleOf } from "./PolicyLink.tsx";
import { trpc } from "./trpc.ts";

export type InForce = Pick<Asked, "policy" | "asks" | "version"> & {
	readonly accepted: number | null;
};

export type Standing = {
	readonly policies: readonly InForce[];
	readonly owed: readonly Asked[];
	readonly request: Requested;
};

type Saving =
	| { readonly at: "offered"; readonly problem?: string }
	| { readonly at: "collecting" }
	| { readonly at: "saved"; readonly files: readonly Kept[] };

function save(text: string) {
	const at = URL.createObjectURL(
		new Blob([text], { type: "application/json" }),
	);
	const link = document.createElement("a");
	link.href = at;
	link.download = "my-data.json";
	link.click();
	setTimeout(() => URL.revokeObjectURL(at), 60_000);
}

const sizeOf = (bytes: number): string =>
	bytes < 1000
		? `${bytes} bytes`
		: bytes < 1_000_000
			? `${Math.round(bytes / 1000)} kB`
			: `${(bytes / 1_000_000).toFixed(1)} MB`;

function SaveMyData() {
	const [saving, setSaving] = useState<Saving>({ at: "offered" });
	async function collect() {
		setSaving({ at: "collecting" });
		try {
			const { person, items } = await wholeExport((page) =>
				trpc.erasure.exported.query(page),
			);
			save(JSON.stringify({ person, items }, undefined, "\t"));
			setSaving({ at: "saved", files: keptOf(items) });
		} catch (error) {
			setSaving({ at: "offered", problem: unsavedOf(error) });
		}
	}
	return (
		<section>
			<h2>Save my data</h2>
			<p>Save what is held about you as one file.</p>
			<button
				type="button"
				disabled={saving.at === "collecting"}
				onClick={collect}
			>
				Save my data
			</button>
			{saving.at === "collecting" ? (
				<p role="status">Your data is being collected. Keep this page open.</p>
			) : null}
			{saving.at === "offered" && saving.problem !== undefined ? (
				<p role="alert">{saving.problem}</p>
			) : null}
			{saving.at === "saved" ? (
				<>
					<p role="status">Your data is in the file my-data.json.</p>
					{saving.files.length === 0 ? null : (
						<>
							<p>What you uploaded is not in that file. Save each here:</p>
							<ul>
								{saving.files.map(({ link, size }, i) => (
									<li key={link}>
										<a href={link}>{`File ${i + 1}, ${sizeOf(size)}`}</a>
									</li>
								))}
							</ul>
						</>
					)}
				</>
			) : null}
		</section>
	);
}

export function answerOf({ asks, version, accepted }: InForce): string {
	if (asks === "nothing") return "It asks nothing of you.";
	const verb = asks === "consent" ? "agreed to" : "accepted";
	if (accepted === null) return `You have not ${verb} it.`;
	return accepted === version
		? `You ${verb} this version.`
		: `You ${verb} version ${accepted}.`;
}

function Policies({
	policies,
	owed,
	onChanged,
}: Omit<Standing, "request"> & { onChanged: () => void }) {
	const [sending, setSending] = useState(false);
	const [problem, setProblem] = useState<string>();
	async function answer(send: () => Promise<unknown>) {
		setSending(true);
		setProblem(undefined);
		try {
			await send();
			onChanged();
		} catch (error) {
			setProblem(saidOf(error));
			if (mayHaveChanged(error)) onChanged();
		}
		setSending(false);
	}
	return (
		<section>
			<h2>Policies and consents</h2>
			<ul>
				{policies.map((each) => {
					const { policy, asks, version, accepted } = each;
					const agreed = accepted !== null;
					const again = agreed && owed.some((one) => one.policy === policy);
					return (
						<li key={policy}>
							<PolicyLink policy={policy} version={version} again={again} />
							<p>{answerOf(each)}</p>
							{asks === "consent" ? (
								<>
									<p>
										<button
											type="button"
											disabled={sending || (agreed && !again)}
											onClick={() =>
												answer(() =>
													trpc.acceptance.accept.mutate({
														policies: [{ policy, version }],
													}),
												)
											}
										>
											{`Agree to ${titleOf(policy)}`}
										</button>
									</p>
									<p>
										<button
											type="button"
											disabled={sending || !agreed}
											onClick={() =>
												answer(() =>
													trpc.acceptance.withdraw.mutate({ policy }),
												)
											}
										>
											{`Withdraw my consent to ${titleOf(policy)}`}
										</button>
									</p>
								</>
							) : null}
						</li>
					);
				})}
			</ul>
			{problem === undefined ? null : <p role="alert">{problem}</p>}
		</section>
	);
}

export function MyData({
	standing: { policies, owed, request },
	onChanged,
}: {
	standing: Standing;
	onChanged: () => void;
}) {
	const [asking, setAsking] = useState<Asking>(() => askingOf(request));
	return (
		<main>
			<h1>My data</h1>
			<SaveMyData />
			<Policies policies={policies} owed={owed} onChanged={onChanged} />
			<section>
				<h2>Erase my account</h2>
				<ErasureRequest asking={asking} onAsking={setAsking} />
			</section>
		</main>
	);
}
