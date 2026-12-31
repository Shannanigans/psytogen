import { g as h } from "./more.js";
import * as all from "./star.js";

export const a = 1,
	b = 2;
export function f(): void {}
export class C {}
export enum E {
	X = 0,
}
export type T = string;
export interface I {
	i: number;
}
export const Fact = 1;
export type Fact = number;

export * from "pkg";
export { z } from "pkg";
export type { U } from "./more.js";
export * as ns from "./more.js";
export { g, type V, w } from "./more.js";
export * from "./star.js";
export type * from "./typestar.js";

const local = 1;
type LocalType = number;

export { all, h, type LocalType as Renamed, local, local as "string name" };

export default function main(): void {}
