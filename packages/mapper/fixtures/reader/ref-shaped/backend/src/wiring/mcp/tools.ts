import { search as catalogSearch } from "../../modules/Catalog/services/search.ts";
import { list as ordersList } from "../../modules/Orders/services/list.ts";

type Tool = { readonly name: string; readonly service: unknown };

export function tool(definition: Tool): Tool {
	return definition;
}

export const tools: Tool[] = [
	tool({ name: "orders_list", service: ordersList }),
	tool({ name: "products_search", service: catalogSearch }),
];
