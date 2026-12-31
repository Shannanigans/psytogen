import {
	createContext,
	type Dispatch,
	type ReactNode,
	type SetStateAction,
	useCallback,
	useContext,
	useRef,
	useState,
} from "react";
import type { Arrangement, Overlay } from "../frame.js";
import type { Deviated } from "../kinds.js";
import type { Camera, View } from "./camera.js";
import { pageSource } from "./source.js";

export type Selection = {
	readonly id: string | undefined;
	readonly anchor: string | undefined;
	readonly walk: number;
};

export const NONE: Selection = { id: undefined, anchor: undefined, walk: -1 };

type MapView = {
	readonly view: View;
	readonly setView: Dispatch<SetStateAction<View>>;
	readonly camera: Camera | undefined;
	readonly setCamera: Dispatch<SetStateAction<Camera | undefined>>;
	readonly selection: Selection;
	readonly setSelection: Dispatch<SetStateAction<Selection>>;
	readonly overlay: Overlay | undefined;
	readonly setOverlay: Dispatch<SetStateAction<Overlay | undefined>>;
	readonly mapped: number;
	readonly setMapped: Dispatch<SetStateAction<number>>;
	readonly deviations: readonly Deviated[] | undefined;
	readonly setDeviations: Dispatch<
		SetStateAction<readonly Deviated[] | undefined>
	>;
	readonly layOut: (arrangement: Arrangement) => Arrangement | undefined;
};

const MapViewContext = createContext<MapView | undefined>(undefined);

export function MapViewProvider({ children }: { children: ReactNode }) {
	const [view, setView] = useState<View>({ w: 1280, h: 760 });
	const [camera, setCamera] = useState<Camera | undefined>(undefined);
	const [selection, setSelection] = useState<Selection>(NONE);
	const [overlay, setOverlay] = useState<Overlay | undefined>(() => {
		const source = pageSource();
		return source.kind === "written" && source.by === "diff"
			? "changes"
			: undefined;
	});
	const [mapped, setMapped] = useState(0);
	const [deviations, setDeviations] = useState<readonly Deviated[] | undefined>(
		undefined,
	);
	const laidOut = useRef<Arrangement | undefined>(undefined);
	const layOut = useCallback((arrangement: Arrangement) => {
		const was = laidOut.current;
		laidOut.current = arrangement;
		return was;
	}, []);
	return (
		<MapViewContext.Provider
			value={{
				view,
				setView,
				camera,
				setCamera,
				selection,
				setSelection,
				overlay,
				setOverlay,
				mapped,
				setMapped,
				deviations,
				setDeviations,
				layOut,
			}}
		>
			{children}
		</MapViewContext.Provider>
	);
}

export function useMapView(): MapView {
	const held = useContext(MapViewContext);
	if (held === undefined)
		throw new Error("the map's view is held by the frame");
	return held;
}
