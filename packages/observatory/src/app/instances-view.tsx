import {
	createContext,
	type Dispatch,
	type ReactNode,
	type SetStateAction,
	useContext,
	useMemo,
	useState,
} from "react";
import type { Chosen } from "./instances.js";

export type InstancesView = {
	readonly chosen: Chosen;
	readonly flow: string | undefined;
	readonly holds: "instances" | "flows" | "coming";
	readonly befores: readonly string[];
	readonly afters: readonly {
		readonly after: string;
		readonly listed: number;
	}[];
	readonly pick: { readonly id: string | undefined; readonly at: number };
	readonly latest: "facts" | "messages";
	readonly party: string | undefined;
	readonly shown:
		| {
				readonly id: string;
				readonly head: number | undefined;
				readonly cases: boolean;
		  }
		| undefined;
	readonly trace: Trace;
};

export const TRACES = ["timeline", "diagram"] as const;

export type Trace = (typeof TRACES)[number];

const FIRST: InstancesView = {
	chosen: "every",
	flow: undefined,
	holds: "instances",
	befores: [],
	afters: [],
	pick: { id: undefined, at: 0 },
	latest: "facts",
	party: undefined,
	shown: undefined,
	trace: "timeline",
};

const setters = (setView: Dispatch<SetStateAction<InstancesView>>) => {
	const part =
		<K extends keyof InstancesView>(key: K) =>
		(to: SetStateAction<InstancesView[K]>) =>
			setView((was) => ({
				...was,
				[key]:
					typeof to === "function"
						? (to as (part: InstancesView[K]) => InstancesView[K])(was[key])
						: to,
			}));
	return {
		setChosen: part("chosen"),
		setFlow: part("flow"),
		setHolds: part("holds"),
		setBefores: part("befores"),
		setAfters: part("afters"),
		setPick: part("pick"),
		setLatest: part("latest"),
		setParty: part("party"),
		setShown: part("shown"),
		setTrace: part("trace"),
	};
};

type Kept = { readonly view: InstancesView } & ReturnType<typeof setters>;

const InstancesViewContext = createContext<Kept | undefined>(undefined);

export function InstancesViewProvider({ children }: { children: ReactNode }) {
	const [view, setView] = useState<InstancesView>(FIRST);
	const set = useMemo(() => setters(setView), []);
	const kept = useMemo(() => ({ view, ...set }), [view, set]);
	return (
		<InstancesViewContext.Provider value={kept}>
			{children}
		</InstancesViewContext.Provider>
	);
}

export function useInstancesView(): Kept {
	const kept = useContext(InstancesViewContext);
	if (kept === undefined)
		throw new Error("Instances' view is held by the frame");
	return kept;
}
