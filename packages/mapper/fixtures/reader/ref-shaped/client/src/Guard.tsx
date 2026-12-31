import type { ReactNode } from "react";

export function Guard({ children }: { children: ReactNode }) {
	return <section>{children}</section>;
}
