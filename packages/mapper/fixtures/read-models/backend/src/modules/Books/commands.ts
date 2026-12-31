import { stage } from "@psytogen/flow";
import { factOf } from "../../providers/facts.ts";
import { projectShelf } from "./readModels/Shelves.ts";
import { keepTally } from "./readModels/Tallies.ts";

export const registration = { inline: [projectShelf, keepTally] };

export const add = (book: string) =>
	stage({ entityId: book, facts: [factOf(book)] });
