import {
	createContext,
	type Dispatch,
	type ReactNode,
	type SetStateAction,
	useContext,
	useMemo,
	useState,
} from "react";
import type { CountedRead } from "../reads.js";

export type FlowsShown = {
	readonly flows: number;
	readonly open: CountedRead | undefined;
};

type FlowsView = {
	readonly shown: FlowsShown | undefined;
	readonly setShown: Dispatch<SetStateAction<FlowsShown | undefined>>;
};

const FlowsViewContext = createContext<FlowsView | undefined>(undefined);

export function FlowsViewProvider({ children }: { children: ReactNode }) {
	const [shown, setShown] = useState<FlowsShown | undefined>(undefined);
	const held = useMemo(() => ({ shown, setShown }), [shown]);
	return (
		<FlowsViewContext.Provider value={held}>
			{children}
		</FlowsViewContext.Provider>
	);
}

export function useFlowsView(): FlowsView {
	const held = useContext(FlowsViewContext);
	if (held === undefined) throw new Error("Flows' view is held by the frame");
	return held;
}
