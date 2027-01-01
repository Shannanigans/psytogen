import { readFileSync } from "node:fs";
import { parseArgs } from "node:util";
import { type CommandIo, perform, runService } from "@psytogen/flow";
import { Schema } from "effect";
import type { Command } from "../../../providers/command/command.ts";
import { Email } from "../address.ts";
import { Name, Subject, Text } from "../issue.ts";
import { issue as mailingListIssue } from "../services/issue.ts";
import { told } from "../told.ts";

const USAGE = `pnpm command mailingList.issue --issue <name> --subject <subject> --text <file> [--preview <address> | --send]
  --issue <name>       the issue: 1 to 32 small letters, digits, dots and hyphens; an address is mailed an issue once
  with neither, shows the mail and to how many it would go, and sends nothing
  --preview <address>  mails it to that address alone, marked as a preview
  --send               mails it to every confirmed address, each once; run again, it goes on where it stopped
`;

const LOOK_EVERY_MS = 1000;

/** Longer than a batch takes, so one that has not moved by then has no server running it. */
const STILL_AT_MOST_MS = 2 * 60 * 1000;

/** A sending the engine held is seen held until the server has taken the word to go on. */
const GOES_ON_WITHIN_MS = 10_000;

const decodes = (
	schema: typeof Name | typeof Subject | typeof Text | typeof Email,
) => {
	const is = Schema.decodeUnknownResult(schema);
	return (given: string) => is(given)._tag === "Success";
};

type Input = typeof mailingListIssue.input.Type;

function asked(args: readonly string[]): Input {
	const { values } = parseArgs({
		args: [...args],
		options: {
			issue: { type: "string" },
			subject: { type: "string" },
			text: { type: "string" },
			preview: { type: "string" },
			send: { type: "boolean", default: false },
		},
	});
	const { issue: id, subject, text: file, preview, send } = values;
	if (id === undefined || subject === undefined || file === undefined) {
		throw new Error("--issue, --subject and --text are all needed");
	}
	if (send && preview !== undefined) {
		throw new Error("--preview and --send are two different things: give one");
	}
	if (!decodes(Name)(id)) {
		throw new Error(
			"the issue's name is 1 to 32 small letters, digits, dots and hyphens, such as 1.2.3",
		);
	}
	if (!decodes(Subject)(subject)) {
		throw new Error("the subject is one line of 1 to 150 characters");
	}
	const text = new TextDecoder("utf-8", { fatal: true }).decode(
		readFileSync(file),
	);
	if (!decodes(Text)(text)) {
		throw new Error("the text is empty, or longer than 50,000 characters");
	}
	if (preview === undefined) {
		return { id, subject, text, act: send ? "send" : "show" };
	}
	if (!decodes(Email)(preview)) {
		throw new Error("--preview takes one e-mail address");
	}
	return { id, subject, text, act: "preview", to: preview };
}

async function answered(io: CommandIo, input: Input) {
	let line = "";
	const write = (text: string) => {
		line += text;
	};
	const code = await perform(
		{ ...io, args: [JSON.stringify(input)], stdout: { write } },
		mailingListIssue,
		(given, calling, store) =>
			runService(mailingListIssue, given, calling, store),
	);
	return { code, answer: code === 0 ? JSON.parse(line) : undefined };
}

async function followed(io: CommandIo, input: Input): Promise<number> {
	const began = Date.now();
	let before = "";
	let moved = began;
	for (;;) {
		const { code, answer } = await answered(io, { ...input, act: "state" });
		if (code !== 0) return code;
		const now = JSON.stringify(answer);
		if (now !== before) moved = Date.now();
		before = now;
		const end = told(answer.state, Date.now() - moved > STILL_AT_MOST_MS);
		const early = Date.now() - began < GOES_ON_WITHIN_MS;
		if (end !== undefined && !(answer.state.held && early)) {
			io[end.code === 0 ? "stdout" : "stderr"].write(`${end.says}\n`);
			return end.code;
		}
		await new Promise((done) => setTimeout(done, LOOK_EVERY_MS));
	}
}

export const command: Command = {
	name: "mailingList.issue",
	run: async (io) => {
		let input: Input;
		try {
			input = asked(io.args);
		} catch (error) {
			const why = error instanceof Error ? error.message : String(error);
			io.stderr.write(`mailingList.issue: ${why}\n${USAGE}`);
			return 2;
		}
		const { code, answer } = await answered(io, input);
		if (code !== 0) return code;
		if (answer.act === "send") return followed(io, input);
		if (answer.act === "preview") {
			if (answer.came !== "sent") {
				io.stderr.write(`the preview was not sent: ${answer.came}\n`);
				return 1;
			}
			io.stdout.write(
				"one preview sent, to the address you named; nothing sent to the list\n",
			);
			return 0;
		}
		const { mail, addresses, last } = answer;
		const headers = { Subject: mail.subject, ...mail.headers };
		for (const [name, value] of Object.entries(headers)) {
			io.stdout.write(`${name}: ${value}\n`);
		}
		io.stdout.write(
			`\n${mail.text}\n=== nothing was sent. ${addresses} confirmed ${addresses === 1 ? "address" : "addresses"} would be mailed this, each with a link of its own; --send sends it\n`,
		);
		io.stdout.write(
			last === null
				? "=== no issue was sent before\n"
				: `=== the last issue was ${last.id}, "${last.subject}", begun ${last.began}, ${last.stage}\n`,
		);
		return 0;
	},
};
