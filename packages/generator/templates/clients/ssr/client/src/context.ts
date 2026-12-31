import { createContext as createReactContext, useContext } from "react";
import { createContext, type RouterContext } from "react-router";

// This comment keeps the import below a chunk of its own, so the order holds
// whatever the project's name sorts as.

import type { AppRouter } from "@{{name}}/backend/router";

export type Caller = ReturnType<AppRouter["createCaller"]>;

type ServerContext = Exclude<
	Parameters<AppRouter["createCaller"]>[0],
	(...args: never[]) => unknown
>;

export type Session = ServerContext extends { readonly session: infer S }
	? S
	: null;

export const callerContext: RouterContext<Caller> = createContext<Caller>();

export const sessionContext: RouterContext<Session> = createContext<Session>();

export const nonceContext: RouterContext<string> = createContext<string>("");

export const Nonce = createReactContext("");

/** Read from the element's `nonce` property: a browser hides the attribute. */
export function useNonce(): string {
	const rendered = useContext(Nonce);
	if (rendered !== "" || typeof document === "undefined") return rendered;
	return (
		document.querySelector<HTMLMetaElement>('meta[property="csp-nonce"]')
			?.nonce ?? ""
	);
}
