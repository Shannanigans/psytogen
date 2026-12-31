import { useNavigate } from "react-router";
import { type ActOn, USERS_A_PAGE } from "../frame.js";
import { type Answered, inner, readOf } from "../reading.js";
import type { InboxRead, UserRow } from "../reads.js";
import { queryOf, screenAddress } from "./addresses.js";
import { useActs } from "./frame.js";
import { Pairs } from "./instances-screen.js";
import { useInstancesView } from "./instances-view.js";
import { ProjectList, useProjectPage } from "./parties.js";
import { useRead } from "./served.js";
import { useToast } from "./toast.js";

const dayOf = (at: string): string => at.slice(0, 10);

export function UsersScreen() {
	const navigate = useNavigate();
	const { setLatest, setParty } = useInstancesView();
	const { toast, say } = useToast();
	const paging = useProjectPage<UserRow>("users");
	const { where, tick, answering, listed, chosen: user } = paging;
	const party = user === undefined ? undefined : `user:${user.id}`;
	const inbox = readOf(
		inner(
			useRead<Answered<InboxRead>>(
				where,
				answering && party !== undefined ? tick : -1,
				party === undefined ? undefined : ["inbox"],
				queryOf({ party, limit: "1" }),
			),
		),
	);
	const acts: Record<ActOn<"users">, (press: string) => void> = {
		"user-up": paging.up,
		"user-down": paging.down,
		"user-messages": () => {
			if (party === undefined) return;
			setParty(party);
			setLatest("messages");
			navigate(screenAddress(where, "instances"));
		},
		"copy-user": () => {
			if (party === undefined) return;
			navigator.clipboard?.writeText(party).then(
				() => say(`copied ${party}`),
				() => say("the id could not be copied"),
			);
		},
	};
	useActs(acts);

	return (
		<main className="screen users-screen" aria-label="the users">
			<ProjectList
				paging={paging}
				title="Users"
				order="newest joined first"
				lists="users"
				cols="user-cols"
				head={
					<>
						<span>id</span>
						<span>role</span>
						<span className="num">joined</span>
					</>
				}
				cells={(row) => (
					<>
						<span className="v">{row.id}</span>
						<span className={row.role === null ? "lowv" : undefined}>
							{row.role ?? "none"}
						</span>
						<span className="num dimv" title={row.joined}>
							{dayOf(row.joined)}
						</span>
					</>
				)}
				empty={
					<div className="empty-state">
						<h2>No user is recorded</h2>
						<p>
							A person is recorded when they sign up on the project's own page;
							the roles they hold are given by an admin (
							<span className="v">auth.setRole</span>), the first admin by{" "}
							<span className="v">
								pnpm command auth.provision user &lt;email&gt; admin
							</span>
							.
						</p>
					</div>
				}
				none="nobody recorded"
				after="No user joined before these."
				holds={`a page holds ${USERS_A_PAGE}, after the last one's join`}
				pages={["‹ newer", "older ›"]}
			/>
			{listed !== undefined && user === undefined && (
				<section className="pane run-one" aria-label="the user chosen">
					<div className="note-line">no user to choose</div>
				</section>
			)}
			{user !== undefined && party !== undefined && (
				<section className="pane run-one" aria-label="the user chosen">
					<div className="card-main">
						<div className="card-id" title={party}>
							{party}
						</div>
						<div className="card-sub">
							role {user.role ?? "none"} · joined {dayOf(user.joined)}
						</div>
					</div>
					<Pairs
						pairs={[
							["role", user.role ?? "none"],
							[
								"inbox",
								inbox === undefined
									? "–"
									: `${inbox.head} messages to ${party}`,
							],
							[
								"joined",
								`${dayOf(user.joined)} · ${user.joined.slice(11, 19)}`,
							],
						]}
					/>
					<div className="card-acts">
						<button
							type="button"
							className="press"
							onClick={() => acts["user-messages"]("m")}
						>
							<kbd>m</kbd> messages
						</button>
						<button
							type="button"
							className="press"
							onClick={() => acts["copy-user"]("y")}
						>
							<kbd>y</kbd> copy id
						</button>
					</div>
				</section>
			)}
			{toast}
		</main>
	);
}
