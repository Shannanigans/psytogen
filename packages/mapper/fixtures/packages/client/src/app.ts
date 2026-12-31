import type { Router } from "@fixture/backend/router";

export function names(router: Router): string[] {
	return router.list();
}
