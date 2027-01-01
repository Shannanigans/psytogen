import { useRef } from "react";

/** On a narrow screen, the button over a list that is shut until it is pressed. */
export function useFold(open: boolean, turn: (open: boolean) => void) {
	const button = useRef<HTMLButtonElement>(null);
	return {
		shut() {
			turn(false);
			button.current?.focus({ preventScroll: true });
		},
		fold: (name: string, more: string) => (
			<button
				type="button"
				className="fold"
				aria-expanded={open}
				onClick={() => turn(!open)}
				ref={button}
			>
				<span>{name}</span>
				<span>{open ? "Close" : more}</span>
			</button>
		),
	};
}
