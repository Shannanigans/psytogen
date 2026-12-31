import { Link } from "react-router";
import { titleOf } from "./sections.ts";

export function PageLink({ to }: { to: string }) {
	return <Link to={to}>{titleOf(to)}</Link>;
}
