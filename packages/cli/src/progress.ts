export type Progress = { readonly done: number; readonly refused: number };

let heard: ((progress: Progress) => void) | undefined;

export const hearProgress = (listener: typeof heard): void => {
	heard = listener;
};

export const tellProgress = (progress: Progress): void => heard?.(progress);

const isCount = (value: unknown): value is number =>
	Number.isSafeInteger(value) && (value as number) >= 0;

export const progressIn = (message: unknown): Progress | undefined => {
	if (typeof message !== "object" || message === null) return undefined;
	const { done, refused } = message as Record<string, unknown>;
	return isCount(done) && isCount(refused) ? { done, refused } : undefined;
};
