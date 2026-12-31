import type { Screen } from "../frame.js";

export type Where = { readonly project: string; readonly worktree?: string };

export const whereOf = (
	project: string,
	worktree: string | null = null,
): Where => (worktree === null ? { project } : { project, worktree });

const part = (text: string): string => encodeURIComponent(text);

const chosen = (where: Where): string =>
	where.worktree === undefined ? "" : `?worktree=${part(where.worktree)}`;

export const screenAddress = (where: Where, screen: Screen): string =>
	`/${part(where.project)}/${screen}${chosen(where)}`;

export const readAddress = (
	where: Where,
	read: string,
	...rest: readonly string[]
): string =>
	`/api/${[where.project, read, ...rest].map(part).join("/")}${chosen(where)}`;

export const queryOf = (entries: Record<string, string | undefined>): string =>
	new URLSearchParams(
		Object.entries(entries).flatMap(([key, value]) =>
			value === undefined ? [] : [[key, value]],
		),
	).toString();

export const actAddress = (where: Where, act: string): string =>
	`/api/${[where.project, "act", act].map(part).join("/")}`;

export const flowAddress = (where: Where, flow: string): string =>
	`/${part(where.project)}/flows/${part(flow)}${chosen(where)}`;

export const instanceAddress = (where: Where, id: string): string =>
	`/${part(where.project)}/instances/${part(id)}${chosen(where)}`;

export const evalAddress = (where: Where, name: string): string =>
	`/${part(where.project)}/evals/${part(name)}${chosen(where)}`;
