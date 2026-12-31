export type Tone =
	| "holds"
	| "fails"
	| "notRun"
	| "unmanaged"
	| "added"
	| "removed"
	| "changed"
	| "label"
	| "bright";

export type Painter = (text: string, tone: Tone) => string;

export const PLAIN: Painter = (text) => text;

export type Marks = { holds: string; fails: string; notRun: string };

export const PLAIN_MARKS: Marks = { holds: "✓", fails: "✗", notRun: "·" };
