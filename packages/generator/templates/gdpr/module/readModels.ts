import * as psytogen from "@psytogen/mapper/declare";

export const acceptancesReadModel = psytogen.defineReadModel({
	name: "acceptances",
	module: "Acceptance",
	from: ["Acceptance"],
	kept: ["inline"],
	tables: ["acceptances", "acceptance_answers"],
	rebuild: "backend/src/modules/Acceptance/registration.ts",
});
// psytogen:read-model-declarations
