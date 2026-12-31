import { type Listed, streamKinds } from "@psytogen/runtime";
import { holdings } from "./holdings.ts";
import { periodsIn } from "./keeping.ts";
import * as stated from "./retentions.ts";

export const verify = (registrations: readonly Listed[]): void => {
	periodsIn(stated, holdings, streamKinds(registrations));
};
