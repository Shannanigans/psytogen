import { defineEntity } from "@psytogen/mapper/declare";

export const entity = defineEntity({
	name: "MailingList",
	module: "MailingList",
	history: true,
	tables: ["facts"],
});
