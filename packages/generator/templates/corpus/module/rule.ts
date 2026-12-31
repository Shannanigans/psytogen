import {
	anyone,
	rule,
	// psytogen:rule-imports
} from "@psytogen/flow";

export const mayRead = rule(anyone);

export const REFUSED = {
	reason: (id: string) => `{{Module}} ${id}: you may not read it`,
	next: "ask whoever runs this project to let you",
};

export const QUERY_REFUSED = {
	reason: "you may read none of these documents",
	next: "start it as someone who may read one",
};

export const SCOPE_REFUSED = {
	reason: "you may no longer read every document this was started to read",
	next: "start it again, to read the documents you may read now",
};

export const mayWrite = rule(anyone);

export const WRITE_REFUSED = {
	reason: "you may not add a document",
	next: "ask whoever runs this project to let you",
};

export const mayChange = rule(anyone);

export const CHANGE_REFUSED = {
	reason: (id: string) => `{{Module}} ${id}: you may not change it`,
	next: "ask whoever runs this project to let you",
};

export const mayFollow = rule(anyone);

export const FOLLOW_REFUSED = {
	reason: (flow: string) => `${flow}: you may not follow it`,
	next: "ask whoever runs this project to let you",
};

export const mayRebuild = rule(anyone);

export const REBUILD_REFUSED = {
	reason: "you may not rebuild this",
	next: "ask whoever runs this project to let you",
};
// psytogen:rules
