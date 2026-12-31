import { mountWorker as mount, type Registration } from "@psytogen/runtime";
import * as limits from "../../modules/Journal/limits.ts";
import { readConfig, WORKER } from "../../providers/env/env.ts";
import {
	mismatchLines,
	openStore,
	type StoreHost,
} from "../../providers/offers/offers.ts";

export const mountWorker = (
	registrations: readonly Registration[],
	host: StoreHost<Registration>,
): Promise<void> =>
	mount(registrations, host, {
		open: (required, served) =>
			openStore(host.url, registrations, {
				server: true,
				callerStatement: host.callerStatement,
				required,
				served,
			}),
		mismatchLines,
		limits,
		worker: readConfig(WORKER),
	});
