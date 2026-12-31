import type { FileStore } from "@psytogen/flow";
import { read } from "./gateways/read.ts";

export const files: FileStore = { read };
