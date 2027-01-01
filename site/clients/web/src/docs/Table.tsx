import type { ReactNode } from "react";
import { type Fact, journalOf } from "./flows.ts";

/** On a narrow screen each row is a block, its cells named by their columns. */
export function Table({
	caption,
	columns,
	rows,
}: {
	caption: string;
	columns: readonly string[];
	rows: readonly {
		readonly key: string;
		readonly cells: readonly ReactNode[];
	}[];
}) {
	return (
		<table className="table">
			<caption className="label">{caption}</caption>
			<thead>
				<tr>
					{columns.map((column) => (
						<th key={column} scope="col">
							{column}
						</th>
					))}
				</tr>
			</thead>
			<tbody>
				{rows.map(({ key, cells }) => (
					<tr key={key}>
						{columns.map((column, at) => (
							<td key={column} data-column={column}>
								<div>{cells[at]}</div>
							</td>
						))}
					</tr>
				))}
			</tbody>
		</table>
	);
}

const FIELDS = [
	"step",
	"name",
	"input",
	"result",
	"payload",
	"key",
	"timedOut",
	"took",
];

const seconds = (ms: number) => `${(ms / 1000).toFixed(2)} s`;

const BY: Readonly<Record<string, string>> = {
	flow_started: "the start",
	message_received: "the sender",
};

function heldBy({ payload }: Fact, from: number): string {
	const until =
		typeof payload.until === "number"
			? [`until: ${seconds(payload.until - from)}`]
			: [];
	return [
		...FIELDS.filter((field) => payload[field] !== undefined).map(
			(field) => `${field}: ${JSON.stringify(payload[field])}`,
		),
		...until,
	].join(", ");
}

/** A printed run's facts: a row each, the time counted from the first. */
export function Journal({ run, caption }: { run: string; caption: string }) {
	const facts = journalOf(run);
	const from = Date.parse(facts[0]?.recordedAt ?? "");
	return (
		<Table
			caption={`Journal · ${caption}`}
			columns={["Fact", "What it holds", "Written by", "After"]}
			rows={facts.map((fact, at) => ({
				key: String(at),
				cells: [
					<code key="kind">{`${fact.seq} ${fact.kind}`}</code>,
					<code key="holds">{heldBy(fact, from)}</code>,
					<span key="by" className="whole">
						{String(fact.payload.worker ?? BY[fact.kind])}
					</span>,
					<span key="after" className="whole">
						{seconds(Date.parse(fact.recordedAt) - from)}
					</span>,
				],
			}))}
		/>
	);
}
