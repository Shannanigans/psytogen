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
	subject: "Confirm your address for Psytogen's releases",
	text: `Somebody, we hope you, asked for a mail at this address each time Psytogen has a release.

To confirm, open this link and press the button:
${links.confirm}

It works once, until ${UNTIL.format(links.until)} UTC. If you do nothing, your address is deleted then.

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
Psytogen sends you this because you asked, at ${new URL(issue.leave).origin}, for a mail each time it has a release.

To have your address deleted, open this link and press the button:
${issue.leave}
`,
	headers: oneClick(issue.leave),
});
