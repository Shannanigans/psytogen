import type { FormName } from "../../forms.js";
import type { Page } from "../../vocabulary.js";
import type { AccessReader } from "../access.js";
import type { AnyNode, Source } from "../syntax.js";
import type { RoutePath } from "./helper.js";

export type PageCall = { surface: string; file: string };

export type PageSighting = Omit<Page, "calls"> & {
	calls?: readonly PageCall[];
};

export type ReadPage = PageSighting & Pick<RoutePath, "path" | "resolved">;

export type PageReading = {
	readonly accesses: Pick<AccessReader, "component" | "module">;
	unread(source: Source, node: AnyNode, form?: string): void;
	outside(file: string, text: string, form: FormName): void;
	route(file: string, path: string): void;
	resolve(from: string, specifier: string): string | undefined;
	serves(surface: string): boolean;
};

export type PageRule = (
	root: string,
	client: string,
	paths: string,
	reading: PageReading,
) => ReadPage[];
