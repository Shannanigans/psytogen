function tool(spec: { name: string }): { name: string } {
	return spec;
}

export const refund = tool({ name: "refund" });
