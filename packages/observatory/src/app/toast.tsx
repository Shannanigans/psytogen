import { type ReactNode, useCallback, useRef, useState } from "react";

export function useToast(): {
	readonly toast: ReactNode;
	readonly say: (text: string) => void;
} {
	const [said, setSaid] = useState<string | undefined>(undefined);
	const told = useRef(0);
	const say = useCallback((text: string) => {
		window.clearTimeout(told.current);
		setSaid(text);
		told.current = window.setTimeout(() => setSaid(undefined), 1600);
	}, []);
	return {
		toast:
			said === undefined ? null : (
				<div className="toast" role="status">
					{said}
				</div>
			),
		say,
	};
}
