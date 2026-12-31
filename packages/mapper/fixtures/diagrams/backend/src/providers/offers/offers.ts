import { connect } from "../database/client.ts";

export const handle =
	<I, O>(offered: { run: (input: I) => O }) =>
	async (request: { query: I }) => {
		connect("");
		return offered.run(request.query);
	};
