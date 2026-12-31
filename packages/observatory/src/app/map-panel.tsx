import type { PageStatus } from "@psytogen/mapper";
import { Fragment, type PointerEvent, type ReactNode, useRef } from "react";
import {
	CARD_KINDS,
	type Card,
	CONNECTOR_KINDS,
	type Connector,
	type ConnectorKind,
	descriptionOf,
	type Fact,
	isPart,
	laneId,
	type MapModel,
	PERSONAL,
	partName,
	type StoreModel,
} from "../kinds.js";
import type { Placement } from "../layout.js";
import { type Camera, mapPoint, type View } from "./camera.js";
import { faces, keyOf, titleOf } from "./keys.js";
import { drawsAct } from "./source.js";
import { counted } from "./words.js";

const capital = (text: string) =>
	`${text.charAt(0).toUpperCase()}${text.slice(1)}`;

const KINDS = Object.keys(CONNECTOR_KINDS) as ConnectorKind[];

export const keyed = (texts: readonly string[]): string[] => {
	const met = new Map<string, number>();
	return texts.map((t) => {
		const n = (met.get(t) ?? 0) + 1;
		met.set(t, n);
		return n === 1 ? t : `${t} ${n}`;
	});
};

const NAMES = new Set(["values", "types"]);

function Facts({
	facts,
	red,
	open,
}: {
	facts: readonly Fact[];
	red?: string | undefined;
	open?: (() => void) | undefined;
}) {
	return facts.length === 0 ? null : (
		<div className="kv-grid">
			{facts.map((f) => (
				<Fragment key={f.name}>
					<span className="label">{f.name}</span>
					{f.name === "file" && open !== undefined ? (
						<button
							type="button"
							className="file-link"
							data-key={keyOf("open-file")}
							title={titleOf("open-file")}
							onClick={open}
						>
							{f.value}
						</button>
					) : (
						<span
							className={
								f.name === red
									? "deviates"
									: f.name === "input"
										? "cut"
										: undefined
							}
							title={f.name === "input" ? f.value : undefined}
						>
							{f.value}
						</span>
					)}
				</Fragment>
			))}
		</div>
	);
}

const SHORT: Readonly<Partial<Record<PageStatus, string>>> = {
	"sighted, not declared": "not declared",
	"declared, not sighted": "not read",
};

const statusOf = (model: MapModel, card: Card) => {
	if (card.status === undefined) return undefined;
	const red = model.deviations.some(
		(d) => d.at.kind === "card" && d.at.id === card.id,
	);
	const unread = card.status === "declared";
	return {
		mark: red
			? "▲"
			: card.status === "declared and sighted"
				? "●"
				: unread
					? ""
					: "○",
		words: unread ? "declared; its client's code was not read" : card.status,
		short: SHORT[card.status],
		red,
	};
};

const relationText = (c: Connector, cards: ReadonlyMap<string, Card>): string =>
	`${cards.get(c.from)?.name ?? c.from} ${(c.cardinality ?? "1-n").replace("-", "—")} ${cards.get(c.to)?.name ?? c.to}`;

function Linked({
	card,
	choose,
	kind,
	label,
	tag,
	children,
}: {
	card: Card;
	choose: (id: string) => void;
	kind?: string | undefined;
	label?: string | undefined;
	tag?: string | undefined;
	children?: ReactNode;
}) {
	return (
		<button type="button" className="lnk" onClick={() => choose(card.id)}>
			<span className="k">
				{kind ?? CARD_KINDS[card.kind].title.toLowerCase()}
			</span>
			{label ?? partName(card)}
			{(tag ?? card.tag) !== undefined && (
				<span className="tg">{tag ?? card.tag}</span>
			)}
			{children}
		</button>
	);
}

function Section({
	title,
	count,
	children,
}: {
	title: ReactNode;
	count: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="sect">
			<div className="label">
				{title}
				<span className="cnt">{count}</span>
			</div>
			{children}
		</div>
	);
}

function Relations({
	model,
	id,
	choose,
}: {
	model: MapModel;
	id: string;
	choose: (id: string) => void;
}) {
	const cards = new Map(model.cards.map((c) => [c.id, c]));
	const relations = model.connectors.filter(
		(c) => c.kind === "relation" && (c.from === id || c.to === id),
	);
	return relations.length === 0 ? null : (
		<Section title="Relations" count={relations.length}>
			{relations.map((r) => (
				<button
					type="button"
					className="lnk"
					key={r.id}
					onClick={() => choose(r.from === id ? r.to : r.from)}
				>
					{relationText(r, cards)}
					{r.held !== undefined && (
						<span className="tg">by a column, no key</span>
					)}
				</button>
			))}
		</Section>
	);
}

const WRITES: ReadonlySet<ConnectorKind> = new Set(["write", "rw"]);
const READS: ReadonlySet<ConnectorKind> = new Set(["read", "rw"]);
const TABLE_OWN: ReadonlySet<ConnectorKind> = new Set([
	"relation",
	"write",
	"read",
	"rw",
]);

function TableSections({
	model,
	card,
	choose,
}: {
	model: MapModel;
	card: Card;
	choose: (id: string) => void;
}) {
	const cards = new Map(model.cards.map((c) => [c.id, c]));
	const into = (id: string, kinds?: ReadonlySet<ConnectorKind>) =>
		model.connectors
			.filter((c) => c.to === id && (kinds === undefined || kinds.has(c.kind)))
			.flatMap((c) => cards.get(c.from) ?? []);
	const users = (title: string, kinds: ReadonlySet<ConnectorKind>) => {
		const by = into(card.id, kinds);
		return by.length === 0 ? null : (
			<Section title={title} count={by.length}>
				{by.map((f) => {
					const services =
						f.kind === "repository"
							? into(f.id).filter((s) => s.kind === "service")
							: [];
					return (
						<Linked card={f} choose={choose} key={f.id}>
							{services.length > 0 && (
								<span className="by">
									by {services.map(partName).join(", ")}
								</span>
							)}
						</Linked>
					);
				})}
			</Section>
		);
	};
	const keepers = into(card.id).filter((c) => c.kind === "read-model");
	const from = keepers.flatMap((k) =>
		into(k.id).filter((c) => c.kind === "entity" || c.kind === "read-model"),
	);
	return (
		<>
			<Relations model={model} id={card.id} choose={choose} />
			{card.columns !== undefined && card.columns.length > 0 && (
				<Section title="Columns" count={card.columns.length}>
					<Fields fields={card.columns} />
				</Section>
			)}
			{users("Written by", WRITES)}
			{users("Read by", READS)}
			{from.length > 0 && (
				<Section title="Kept from" count={from.length}>
					{from.map((f) => (
						<Linked card={f} choose={choose} key={f.id} />
					))}
				</Section>
			)}
		</>
	);
}

function Fields({ fields }: { fields: readonly Fact[] }) {
	return (
		<div className="kv-grid columns">
			{fields.map((c) => (
				<Fragment key={c.name}>
					<span>{c.name}</span>
					<span>
						<span className="dimv">{c.value}</span>
						{c.whose !== undefined && ` · ${c.whose}`}
					</span>
				</Fragment>
			))}
		</div>
	);
}

function FactSections({ card }: { card: Card }) {
	const facts = card.entityFacts;
	return facts === undefined ? null : (
		<Section title="Facts" count={facts.length}>
			{facts.map((f) => (
				<Fragment key={f.name}>
					<div className="fact-head">
						{f.name}
						<span className="tg">
							{f.version === undefined
								? "version not read"
								: `version ${f.version}`}
						</span>
					</div>
					{f.fields === undefined ? (
						<div className="file-line">its fields not read</div>
					) : f.fields.length === 0 ? (
						<div className="file-line">no field</div>
					) : (
						<Fields fields={f.fields} />
					)}
				</Fragment>
			))}
		</Section>
	);
}

function pagesOf(model: MapModel, client: string): Card[] {
	return model.cards
		.filter((c) => c.group === client && c.kind === "page")
		.sort((a, b) => (a.label < b.label ? -1 : a.label > b.label ? 1 : 0));
}

function ClientPanel({
	model,
	id,
	choose,
}: {
	model: MapModel;
	id: string;
	choose: (id: string) => void;
}) {
	const group = model.groups.find((g) => g.id === id);
	const pages = pagesOf(model, id);
	const undeclared = pages.filter(
		(p) => p.status === "sighted, not declared",
	).length;
	return (
		<>
			<div className="pane-head">
				<span className="title">{CLIENT}</span>
				<span className="meta">{counted(pages.length, "page")}</span>
			</div>
			<div className="pane-body">
				<div className="bigname">{group?.title}</div>
				<Facts facts={group?.facts ?? []} />
				<Section
					title="Pages, by path"
					count={
						<>
							{pages.length}
							{undeclared > 0 && (
								<span className="deviates"> · {undeclared} not declared</span>
							)}
						</>
					}
				>
					{pages.map((p) => {
						const status = statusOf(model, p);
						return (
							<button
								type="button"
								className={`lnk page-row${status?.red ? " deviates" : ""}`}
								key={p.id}
								onClick={() => choose(p.id)}
							>
								<span className={`k${status?.mark === "●" ? " read" : ""}`}>
									{status?.mark || "\u00a0"}
								</span>
								{p.label}
								<span className="tg">{status?.short ?? p.tag ?? ""}</span>
								{p.name !== p.label && <span className="tg nm">{p.name}</span>}
							</button>
						);
					})}
				</Section>
			</div>
		</>
	);
}

export const STORE = "Store";

export const CLIENT = "Client";

function StorePanel({
	model,
	placement,
	store,
	choose,
}: {
	model: MapModel;
	placement: Placement;
	store: StoreModel;
	choose: (id: string) => void;
}) {
	const cards = new Map(model.cards.map((c) => [c.id, c]));
	const tables = store.tables.flatMap((id) => cards.get(id) ?? []);
	const at = new Set(store.tables);
	const relations = model.connectors.filter(
		(c) => c.kind === "relation" && at.has(c.from),
	);
	const byColumn = relations.filter((r) => r.held !== undefined).length;
	const kinds = ["facts", "derived", "stateful"].map(
		(k) => `${tables.filter((t) => t.tag === k).length} ${k}`,
	);
	const lanes = moduleLanes(model, placement).map((l) => l.title);
	const rank = (m: string) =>
		lanes.includes(m) ? lanes.indexOf(m) : lanes.length;
	const modules = [
		...new Set(tables.map((t) => t.module ?? "in no module")),
	].sort((a, b) => rank(a) - rank(b));
	const count = (id: string, kind: ConnectorKind) =>
		model.connectors.filter(
			(c) => c.kind === kind && (c.from === id || c.to === id),
		).length;
	return (
		<>
			<div className="pane-head">
				<span className="title">{STORE}</span>
				<span className="meta">{store.engine}</span>
			</div>
			<div className="pane-body">
				<div className="bigname">{store.name}</div>
				<Facts
					facts={[
						{ name: "engine", value: store.engine },
						{
							name: "tables",
							value: `${tables.length} · ${kinds.join(", ")}`,
						},
						{
							name: "relations",
							value: `${relations.length} · ${byColumn} by a column, no key`,
						},
					]}
				/>
				<Section title="Tables, by module" count={tables.length}>
					{modules.map((m) => (
						<Fragment key={m}>
							<div className="sub-label">{m}</div>
							{tables
								.filter((t) => (t.module ?? "in no module") === m)
								.map((t) => (
									<Linked
										card={t}
										choose={choose}
										key={t.id}
										kind={t.tag}
										label={t.name}
										tag={[
											...(t.columns === undefined
												? []
												: [counted(t.columns.length, "column")]),
											counted(count(t.id, "relation"), "relation"),
										].join(" · ")}
									/>
								))}
						</Fragment>
					))}
				</Section>
				{relations.length > 0 && (
					<Section title="Relations" count={relations.length}>
						{relations.map((r) => (
							<button
								type="button"
								className="lnk"
								key={r.id}
								onClick={() => choose(r.from)}
							>
								{relationText(r, cards)}
								{r.held !== undefined && (
									<span className="tg">by a column, no key</span>
								)}
							</button>
						))}
					</Section>
				)}
			</div>
		</>
	);
}

export type ModuleLane = { readonly id: string; readonly title: string };

export function moduleLanes(
	model: MapModel,
	placement: Placement,
): ModuleLane[] {
	const lanes = new Map(model.lanes.map((l) => [l.id, l]));
	return placement.lanes.flatMap((l) => {
		const lane = lanes.get(l.id);
		return lane?.kind === "module" ? [{ id: lane.id, title: lane.title }] : [];
	});
}

function Nothing({
	model,
	placement,
	frameLane,
	choose,
}: {
	model: MapModel;
	placement: Placement;
	frameLane: (id: string) => void;
	choose: (id: string) => void;
}) {
	const lanes = moduleLanes(model, placement);
	const parts = model.cards.filter(isPart).length;
	const kinds = new Map(model.groups.map((g) => [g.id, g.kind]));
	const clientGroups = model.groups.filter((g) => g.kind === "client");
	const clients = clientGroups.length;
	const gateways = model.cards.filter((c) => c.kind === "gateway").length;
	const systems = model.groups.filter((g) => g.kind === "system").length;
	const unnamed = model.cards.filter(
		(c) => c.group !== undefined && kinds.get(c.group) === "unnamed",
	).length;
	const lost = [
		...model.unplaced.map((u) => `${u.part}: ${u.why}`),
		...model.unjoined.map(
			(u) => `${u.from} ${CONNECTOR_KINDS[u.kind].title} ${u.name}: ${u.why}`,
		),
	];
	const undrawn = model.undrawnImports.map(
		(u) => `${u.from} imports ${u.to}: ${u.why}`,
	);
	const stack = model.project.stack;
	const callers = model.project.callers ?? [];
	const takers = model.project.databaseTakers ?? [];
	const policies = model.project.policies ?? [];
	const configuration = model.project.configuration;
	const server = model.lanes.find((l) => l.id === stack?.lane)?.title;
	const inLane = (id: string) =>
		model.cards.filter(
			(c) => isPart(c) && c.module !== undefined && laneId(c.module) === id,
		).length;
	return (
		<>
			<div className="pane-head">
				<span className="title">Selected</span>
				<span className="meta">nothing</span>
			</div>
			<div className="pane-body">
				<div className="map-panel-empty">
					<p>
						{counted(parts, "part")} inside the project,{" "}
						{counted(clients, "client")}, {counted(gateways, "gateway")}{" "}
						reaching {counted(systems, "outside system")}
						{unnamed > 0 && `, ${unnamed} not naming what they reach`}.
					</p>
					<p>
						Click a card, or move with the arrow keys. The card, what runs
						because of it and what reaches it light up; the rest dims.
					</p>
					<p>
						<kbd>/</kbd> find a card, a client or an outside system by name ·{" "}
						<kbd>;</kbd> jump to one on screen
						{lanes.length === 1 && (
							<>
								{" "}
								· <kbd>1</kbd> a module
							</>
						)}
						{lanes.length > 1 && (
							<>
								{" "}
								· <kbd>1</kbd>–<kbd>{Math.min(9, lanes.length)}</kbd> a module
							</>
						)}
						{model.stores.length > 0 && (
							<>
								{" "}
								· <kbd>{faces(keyOf("tables")).join(" ")}</kbd> the tables
							</>
						)}
					</p>
				</div>
				<div className="sect">
					<div className="label">
						Modules<span className="cnt">{lanes.length}</span>
					</div>
					{lanes.map((l, i) => (
						<button
							type="button"
							className="lnk"
							key={l.id}
							onClick={() => frameLane(l.id)}
						>
							<span className="k">{i < 9 ? i + 1 : ""}</span>
							{l.title}
							<span className="tg">{counted(inLane(l.id), "part")}</span>
						</button>
					))}
				</div>
				{clientGroups.length > 0 && (
					<Section title="Clients" count={clientGroups.length}>
						{clientGroups.map((g) => (
							<button
								type="button"
								className="lnk"
								key={g.id}
								onClick={() => choose(g.id)}
							>
								{g.title}
								<span className="tg">
									{counted(pagesOf(model, g.id).length, "page")}
								</span>
							</button>
						))}
					</Section>
				)}
				{model.stores.length > 0 && (
					<Section title="Stores" count={model.stores.length}>
						{model.stores.map((st) => (
							<button
								type="button"
								className="lnk"
								key={st.id}
								onClick={() => choose(st.id)}
							>
								{st.name}
								<span className="tg">
									{[
										st.engine,
										counted(st.tables.length, "table"),
										counted(
											model.connectors.filter(
												(c) =>
													c.kind === "relation" && st.tables.includes(c.from),
											).length,
											"relation",
										),
									].join(" · ")}
								</span>
							</button>
						))}
					</Section>
				)}
				{configuration !== undefined && configuration.length > 0 && (
					<Section title="Configuration" count={configuration.length}>
						<div className="kv-grid columns">
							{configuration.map((c) => (
								<Fragment key={c.name}>
									<span>{c.name}</span>
									<span className="dimv">{c.value}</span>
								</Fragment>
							))}
						</div>
					</Section>
				)}
				{stack !== undefined && (
					<div className="sect">
						<div className="label">
							Request stack
							{server !== undefined && ` · ${server}`}
							<span className="cnt">{stack.entries.length}</span>
						</div>
						<div className="steps">
							{keyed(stack.entries.map((e) => `${e.kind} ${e.name}`)).map(
								(key, i) => {
									const e = stack.entries[i];
									return e === undefined ? null : (
										<div className="step" key={key}>
											{i + 1} · {e.kind} {e.name}
											{e.from !== undefined && ` (${e.from})`} · {e.at}
										</div>
									);
								},
							)}
						</div>
					</div>
				)}
				{callers.length > 0 && (
					<Section title="Callers written in code" count={callers.length}>
						<div className="steps">
							{keyed(callers.map((c) => `${c.who} ${c.at}`)).map((key, i) => (
								<div className="step" key={key}>
									{callers[i]?.who} · {callers[i]?.at}
								</div>
							))}
						</div>
					</Section>
				)}
				{takers.length > 0 && (
					<Section
						title="Files taking the database client"
						count={takers.length}
					>
						<div className="steps">
							{keyed(takers.map((t) => `${t.takes} ${t.at}`)).map((key, i) => (
								<div className="step" key={key}>
									{takers[i]?.takes} · {takers[i]?.at}
								</div>
							))}
						</div>
					</Section>
				)}
				{policies.length > 0 && (
					<Section title="Policy versions" count={policies.length}>
						<div className="steps">
							{keyed(policies.map((p) => `${p.what} ${p.at}`)).map((key, i) => (
								<div className="step" key={key}>
									{policies[i]?.what} · {policies[i]?.at}
								</div>
							))}
						</div>
					</Section>
				)}
				{lost.length > 0 && (
					<div className="sect">
						<div className="label">
							Not drawn whole<span className="cnt">{lost.length}</span>
						</div>
						{keyed(lost).map((key, i) => (
							<div className="note-line" key={key}>
								{lost[i]}
							</div>
						))}
					</div>
				)}
				{undrawn.length > 0 && (
					<div className="sect">
						<div className="label">
							Imports no line draws<span className="cnt">{undrawn.length}</span>
						</div>
						<div className="desc">
							In the code, but made by files on no card or by tests alone, so no
							line can draw them; nothing to fix.
						</div>
						{keyed(undrawn).map((key, i) => (
							<div className="file-line" key={key}>
								{undrawn[i]}
							</div>
						))}
					</div>
				)}
			</div>
		</>
	);
}

export const SYSTEM = "Outside system";

const has = (facts: readonly Fact[], name: string) =>
	facts.some((f) => f.name === name);

function System({
	model,
	id,
	choose,
}: {
	model: MapModel;
	id: string;
	choose: (id: string) => void;
}) {
	const group = model.groups.find((g) => g.id === id);
	const gateways = model.cards.filter((c) => c.group === id);
	const at = new Set(gateways.map((g) => g.id));
	const cards = new Map(model.cards.map((c) => [c.id, c]));
	const reaching = [
		...new Set(
			model.connectors
				.filter(
					(c) =>
						at.has(c.to) &&
						CONNECTOR_KINDS[c.kind].selection === "to a gateway",
				)
				.map((c) => c.from),
		),
	];
	const sections = [
		{ title: "Reached by", ids: reaching },
		{
			title: "Delivered to through",
			ids: gateways.filter((g) => has(g.facts, "delivers")).map((g) => g.id),
		},
		{
			title: "Calls in through",
			ids: gateways.filter((g) => has(g.facts, "receives")).map((g) => g.id),
		},
		{
			title: "Called through",
			ids: gateways
				.filter((g) => !has(g.facts, "delivers") && !has(g.facts, "receives"))
				.map((g) => g.id),
		},
	].filter((s) => s.ids.length > 0);
	return (
		<>
			<div className="pane-head">
				<span className="title">{SYSTEM}</span>
				<span className="meta">{counted(gateways.length, "gateway")}</span>
			</div>
			<div className="pane-body">
				<div className="bigname">{group?.title}</div>
				<div className="desc">
					Outside the project: its gateways are the project&apos;s doors to it.
				</div>
				{sections.map((s) => (
					<div className="sect" key={s.title}>
						<div className="label">
							{s.title}
							<span className="cnt">{s.ids.length}</span>
						</div>
						{s.ids.map((to) => {
							const card = cards.get(to);
							return card === undefined ? null : (
								<button
									type="button"
									className="lnk"
									key={to}
									onClick={() => choose(to)}
								>
									<span className="k">
										{CARD_KINDS[card.kind].title.toLowerCase()}
									</span>
									{partName(card)}
									{card.tag !== undefined && (
										<span className="tg">{card.tag}</span>
									)}
								</button>
							);
						})}
					</div>
				))}
			</div>
		</>
	);
}

export function MapPanel({
	model,
	placement,
	selected,
	choose,
	frameLane,
	openFile,
}: {
	model: MapModel;
	placement: Placement;
	selected: string | undefined;
	choose: (id: string) => void;
	frameLane: (id: string) => void;
	openFile?: () => void;
}) {
	const card =
		selected === undefined
			? undefined
			: model.cards.find((c) => c.id === selected);
	if (card === undefined) {
		const group = model.groups.find((g) => g.id === selected);
		const store = model.stores.find((s) => s.id === selected);
		return (
			<aside className="pane map-panel" aria-label="the selected card">
				{group?.kind === "system" ? (
					<System model={model} id={group.id} choose={choose} />
				) : group?.kind === "client" ? (
					<ClientPanel model={model} id={group.id} choose={choose} />
				) : store !== undefined ? (
					<StorePanel
						model={model}
						placement={placement}
						store={store}
						choose={choose}
					/>
				) : (
					<Nothing
						model={model}
						placement={placement}
						frameLane={frameLane}
						choose={choose}
					/>
				)}
			</aside>
		);
	}
	const cards = new Map(model.cards.map((c) => [c.id, c]));
	const group = model.groups.find((g) => g.id === card.group);
	const description = descriptionOf(card);
	const deviations = model.deviations.filter(
		(d) => d.at.kind === "card" && d.at.id === card.id,
	);
	const table = card.kind === "table";
	const keptBy = table
		? model.connectors
				.filter((c) => c.kind === "stored" && c.to === card.id)
				.flatMap((c) => {
					const by = cards.get(c.from);
					return by?.kind === "read-model" ? [by.name] : [];
				})
		: [];
	const status = statusOf(model, card);
	const facts = card.facts
		.filter(
			(f) =>
				f.name !== "description" &&
				!NAMES.has(f.name) &&
				!(table && ["columns", "relations", PERSONAL].includes(f.name)) &&
				!(
					card.entityFacts !== undefined && ["facts", PERSONAL].includes(f.name)
				),
		)
		.flatMap((f) =>
			f.name === "holds" && keptBy.length > 0
				? [{ name: f.name, value: `${f.value}, kept by ${keptBy.join(", ")}` }]
				: [f],
		);
	if (status !== undefined) {
		const at = Math.max(
			...["client", "directory", "path"].map((name) =>
				facts.findIndex((f) => f.name === name),
			),
		);
		facts.splice(at + 1, 0, {
			name: "status",
			value: `${status.mark} ${status.words}`.trim(),
		});
	}
	const names = card.facts.filter((f) => NAMES.has(f.name));
	const platform = card.kind === "provider" || card.kind === "wiring";
	const links = KINDS.filter((k) => !table || !TABLE_OWN.has(k))
		.flatMap((kind) => [
			{
				title: capital(CONNECTOR_KINDS[kind].title),
				key: `${kind} out`,
				ids: model.connectors
					.filter((c) => c.kind === kind && c.from === card.id)
					.map((c) => c.to),
			},
			{
				title: capital(CONNECTOR_KINDS[kind].by),
				key: `${kind} in`,
				ids: model.connectors
					.filter((c) => c.kind === kind && c.to === card.id)
					.map((c) => c.from),
			},
		])
		.filter((l) => l.ids.length > 0);
	return (
		<aside className="pane map-panel" aria-label="the selected card">
			<div className="pane-head">
				<span className="title">{CARD_KINDS[card.kind].title}</span>
				<span className="meta">
					{platform ? "Platform" : (card.module ?? group?.title ?? "")}
				</span>
			</div>
			<div className="pane-body">
				<div className="bigname">{partName(card)}</div>
				{description !== undefined && <div className="desc">{description}</div>}
				{keyed(deviations.map((d) => d.line)).map((key, i) => (
					<div className="note-line deviates" key={key}>
						{deviations[i]?.line}
					</div>
				))}
				<Facts
					facts={facts}
					red={status?.red ? "status" : undefined}
					open={openFile}
				/>
				{table && <TableSections model={model} card={card} choose={choose} />}
				<FactSections card={card} />
				{platform && (
					<div className="note-line">
						The map holds which of its files other modules import, not the names
						each file exports.
					</div>
				)}
				{card.steps !== undefined && card.steps.length > 0 && (
					<div className="sect">
						<div className="label">
							Steps<span className="cnt">{card.steps.length}</span>
						</div>
						<div className="steps">
							{keyed(card.steps.map((s) => `${s.depth} ${s.text}`)).map(
								(key, i) => {
									const s = card.steps?.[i];
									return s === undefined ? null : (
										<div className={`step in${Math.min(s.depth, 4)}`} key={key}>
											{s.text}
										</div>
									);
								},
							)}
						</div>
					</div>
				)}
				{links.map((l) => (
					<div className="sect" key={l.key}>
						<div className="label">
							{l.title}
							<span className="cnt">{l.ids.length}</span>
						</div>
						{l.ids.map((id) => {
							const to = cards.get(id);
							return to === undefined ? null : (
								<button
									type="button"
									className="lnk"
									key={id}
									onClick={() => choose(id)}
								>
									<span className="k">
										{CARD_KINDS[to.kind].title.toLowerCase()}
									</span>
									{partName(to)}
									{to.tag !== undefined && <span className="tg">{to.tag}</span>}
								</button>
							);
						})}
					</div>
				))}
				{card.exported?.map((x) => (
					<div className="sect" key={`exported ${x.module}`}>
						<div className="label">
							Exports, from {x.module}
							<span className="cnt">{x.files.length}</span>
						</div>
						{x.files.map((f) => (
							<div className="file-line" key={f}>
								{f}
							</div>
						))}
					</div>
				))}
				<Facts facts={names} />
				{card.kind === "flow" && drawsAct("open") && (
					<div className="note-line">
						<kbd>{faces(keyOf("open")).join(" ")}</kbd> its diagram
					</div>
				)}
			</div>
		</aside>
	);
}

export function Overview({
	model,
	placement,
	camera,
	view,
	selected,
	centre,
	status,
}: {
	model: MapModel;
	placement: Placement;
	camera: Camera;
	view: View;
	selected: string | undefined;
	centre: (x: number, y: number) => void;
	status: ReactNode;
}) {
	const svg = useRef<SVGSVGElement>(null);
	const groups = new Map(model.groups.map((g) => [g.id, g]));
	const b = placement.bounds;
	const [x0, y0] = mapPoint(camera, view, [0, 0]);
	const to = (e: PointerEvent<SVGSVGElement>) => {
		const m = svg.current?.getScreenCTM();
		if (m === null || m === undefined) return;
		const p = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse());
		centre(p.x, p.y);
	};
	return (
		<section className="pane map-overview" aria-label="the whole map, small">
			<div className="pane-head">
				<span className="title">Overview</span>
			</div>
			<div className="pane-body">
				<svg
					ref={svg}
					viewBox={`${b.x} ${b.y} ${b.w} ${b.h}`}
					onPointerDown={(e) => {
						e.currentTarget.setPointerCapture(e.pointerId);
						to(e);
					}}
					onPointerMove={(e) => {
						if (e.currentTarget.hasPointerCapture(e.pointerId)) to(e);
					}}
				>
					<title>the whole map, small: a click or a drag moves the view</title>
					{placement.arrangement === "bands" ? (
						<rect
							className="mm-frame"
							x={placement.fence.x}
							y={placement.fence.y}
							width={placement.fence.w}
							height={placement.fence.h}
						/>
					) : (
						<circle className="mm-frame" cx={0} cy={0} r={placement.fence.r} />
					)}
					{placement.groups.map(({ id, box }) => {
						const kind = groups.get(id)?.kind;
						return kind === undefined || kind === "access" ? null : (
							<rect
								key={id}
								className={`mm-box box-${kind}`}
								x={box.x}
								y={box.y}
								width={box.w}
								height={box.h}
							/>
						);
					})}
					{placement.cards.map(({ id, box }) => (
						<rect
							key={id}
							className={id === selected ? "mm-card sel" : "mm-card"}
							x={box.x}
							y={box.y}
							width={box.w}
							height={box.h}
						/>
					))}
					<rect
						className="mm-view"
						x={x0}
						y={y0}
						width={view.w / camera.k}
						height={view.h / camera.k}
					/>
				</svg>
			</div>
			<div className="map-status">{status}</div>
		</section>
	);
}
