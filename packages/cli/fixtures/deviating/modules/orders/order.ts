import { handle } from "../../routes/http/handler.ts";

export function total(prices: number[]): number {
	handle();
	return prices.reduce((sum, price) => sum + price, 0);
}
