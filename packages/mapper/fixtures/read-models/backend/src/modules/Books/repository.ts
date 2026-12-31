import { repository } from "@psytogen/flow";
import { add } from "./commands.ts";
import { listShelves } from "./readModels/Shelves.ts";
import { listSummaries } from "./readModels/Summaries.ts";

export const shelves = repository(() => listShelves());

export const summaries = repository(() => listSummaries());

export const addBook = repository((book: string) => add(book));
