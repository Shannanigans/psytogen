const untried = new Set<string>();

const named = (id: string, entry: string): string => `${id}.${entry}`;

export const turnTaken = (id: string, entry: string): void => {
	untried.add(named(id, entry));
};

/** True once after each turn taken in this process: any other try of its mail may follow one that went out. */
export const isFirstTry = (id: string, entry: string): boolean =>
	untried.delete(named(id, entry));
