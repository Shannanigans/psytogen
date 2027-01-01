/** Printed text whose `+` or `~` no narrow screen leaves on a line of its own. */
export const marked = (text: string): string =>
	text.replace(/^([~+]) /gm, "$1\u00a0");
