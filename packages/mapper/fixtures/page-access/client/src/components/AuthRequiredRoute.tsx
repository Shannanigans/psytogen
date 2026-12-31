import { Navigate, Outlet } from "react-router";
import { urls } from "../../../backend/src/paths/web.ts";
import { authClient } from "../auth.ts";

export function AuthRequiredRoute() {
	const { data, isPending } = authClient.useSession();
	if (isPending) return null;
	if (data === null) return <Navigate to={urls.signIn()} replace />;
	return <Outlet />;
}
