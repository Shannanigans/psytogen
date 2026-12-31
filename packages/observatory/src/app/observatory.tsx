import { Component, lazy, type ReactNode } from "react";
import { Navigate, Route, Routes } from "react-router";
import { SCREENS, type Screen } from "../frame.js";
import { AgentsScreen } from "./agents-screen.js";
import { FlowsScreen } from "./flows-screen.js";
import { Frame } from "./frame.js";
import { InstancesScreen } from "./instances-screen.js";
import { MapScreen } from "./map-screen.js";
import { drawsScreen, WRITTEN } from "./source.js";
import { UsersScreen } from "./users-screen.js";

const SettingsScreen = lazy(() =>
	import("./settings-screen.js").then((m) => ({ default: m.SettingsScreen })),
);

const EvalsScreen = lazy(() =>
	import("./evals-screen.js").then((m) => ({ default: m.EvalsScreen })),
);

class Stopped extends Component<
	{ children: ReactNode },
	{ error: Error | undefined }
> {
	override state: { error: Error | undefined } = { error: undefined };

	static getDerivedStateFromError(error: Error) {
		return { error };
	}

	override render() {
		const { error } = this.state;
		return error === undefined ? (
			this.props.children
		) : (
			<p role="alert">The page stopped: {String(error)}</p>
		);
	}
}

const DRAWN: Readonly<Record<Screen, ReactNode>> = WRITTEN
	? {
			map: <MapScreen />,
			flows: null,
			instances: null,
			instance: null,
			agents: null,
			users: null,
			evals: <EvalsScreen />,
			settings: <SettingsScreen />,
		}
	: served();

function served(): Readonly<Record<Screen, ReactNode>> {
	const InstanceScreen = lazy(() =>
		import("./instance-screen.js").then((m) => ({
			default: m.InstanceScreen,
		})),
	);
	return {
		map: <MapScreen />,
		flows: <FlowsScreen />,
		instances: <InstancesScreen />,
		instance: <InstanceScreen />,
		agents: <AgentsScreen />,
		users: <UsersScreen />,
		evals: <EvalsScreen />,
		settings: <SettingsScreen />,
	};
}

const drawn = (screen: Screen): ReactNode =>
	drawsScreen(screen) ? DRAWN[screen] : <Navigate to="../map" replace />;

export function Observatory() {
	return (
		<Stopped>
			<Routes>
				<Route path="/:project" element={<Frame />}>
					<Route index element={<Navigate to="map" replace />} />
					{SCREENS.map((s) => (
						<Route key={s.path} path={s.path} element={drawn(s.path)} />
					))}
					<Route path="flows/:flow" element={drawn("flows")} />
					<Route path="instances/:id" element={drawn("instance")} />
					<Route path="evals/:eval" element={drawn("evals")} />
				</Route>
			</Routes>
		</Stopped>
	);
}
