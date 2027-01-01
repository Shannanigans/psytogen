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
