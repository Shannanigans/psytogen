const UNTIL = new Intl.DateTimeFormat("en-GB", {
	dateStyle: "long",
	timeStyle: "short",
	timeZone: "UTC",
});

export const confirmation = (links: {
	readonly confirm: string;
	readonly leave: string;
	readonly until: number;
}) => ({
	subject: "Confirm your address for Psytogen's news",
	text: `Somebody asked us to email this address when there is a release, a new article or other Psytogen news. We hope that it was you.

To confirm, open this link and press the button:
${links.confirm}

The link works once, and it stops working at ${UNTIL.format(links.until)} UTC. If you do nothing, your address is deleted then.

To have your address deleted now, open this link and press the button:
${links.leave}
`,
});

/** What a mail program needs to take the address off by one press, without opening the page. */
const oneClick = (leave: string) => ({
	"List-Unsubscribe": `<${leave}>`,
	"List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
});

export const issued = (issue: {
	readonly subject: string;
	readonly text: string;
	readonly leave: string;
}) => ({
	subject: issue.subject,
	text: `${issue.text.trimEnd()}

---
Psytogen sends you this email because you asked for its news at ${new URL(issue.leave).origin}.

To have your address deleted, open this link and press the button:
${issue.leave}
`,
	headers: oneClick(issue.leave),
});
