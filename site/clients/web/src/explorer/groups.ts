export const GROUPS = [
	{ name: "Start", commands: ["new"] },
	{
		name: "Add",
		commands: [
			"add module",
			"add entity",
			"add flow",
			"add service",
			"add surface",
			"add adapter",
			"add agent-type",
			"add agent",
			"add backup",
			"add client",
			"add corpus",
			"add deploy",
			"add eval",
			"add files",
			"add gateway",
			"add gdpr",
			"add migration",
			"add page",
			"add policies",
			"add port",
			"add provisioning",
			"add read-model",
			"add seo",
			"add table",
			"add template",
			"add ways-of-working",
		],
	},
	{
		name: "Check and read",
		commands: [
			"check",
			"map",
			"diff",
			"view",
			"drift",
			"versions",
			"plan",
			"eval",
			"board",
		],
	},
	{
		name: "Run-time",
		commands: [
			"trace",
			"history",
			"end",
			"resume",
			"migrate",
			"backfill",
			"refold",
			"reprice",
		],
	},
] as const;

export type Command = (typeof GROUPS)[number]["commands"][number];

export const COMMANDS: readonly Command[] = GROUPS.flatMap(
	({ commands }): readonly Command[] => commands,
);

export const anchorOf = (command: string): string =>
	command.replaceAll(" ", "-");

export const commandAt = (anchor: string): Command | undefined =>
	COMMANDS.find((command) => anchorOf(command) === anchor);
