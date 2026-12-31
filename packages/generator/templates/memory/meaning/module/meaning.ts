import type { MemoryMeaning } from "@psytogen/runtime";
import { embed } from "../../providers/models/gateways/embed.ts";
import { dims, nearest } from "./readModels/meaningIndex.ts";

export const meaning: MemoryMeaning = { dims, embed, nearest };
