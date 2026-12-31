import { flow } from "@psytogen/flow";
import { waitsFor } from "../steps.ts";

const waits = waitsFor("approval");

export const definition = flow("Order.fulfil", () => undefined, { waits });
