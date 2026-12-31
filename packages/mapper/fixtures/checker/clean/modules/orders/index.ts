import { join } from "node:path";
import { db } from "../../providers/db/index.js";
import { quote } from "../pricing";
import type { Order } from "./order.js";

export const orders = { db, quote, at: join("a", "b") };
export type { Order };
