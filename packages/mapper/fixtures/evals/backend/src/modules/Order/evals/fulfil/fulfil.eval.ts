export const points = {
	"after-start": {},
	"until-pause": { until: "pause" },
} satisfies Record<string, object>;

export const changes = {
	none: () => "the flow",
	"pause-2ms": () => "the flow, its wait longer",
};

export const pass = { differing: 0 };
