export const points = { "after-pack": { after: "pack" } } as const;

export const changes = {
	none: () => "the flow",
	"no-pause": () => "the flow without its wait",
};
