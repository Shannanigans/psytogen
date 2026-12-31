export function countedFiles(root?: string): string[];

export function difference(
	path: string,
	before: string,
	after: string,
): string | undefined;

export function numbers(
	root?: string,
): Record<
	string,
	Record<string, { readonly comments: number; readonly code: number }>
>;

export function read(
	path: string,
	text: string,
): {
	readonly bare: string;
	readonly comments: readonly {
		readonly start: number;
		readonly end: number;
		readonly directive: boolean;
	}[];
	readonly lines: readonly number[];
	readonly code: number;
};
