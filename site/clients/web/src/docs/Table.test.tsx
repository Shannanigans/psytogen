import { renderToString } from "react-dom/server";
import { expect, test } from "vitest";
import { Table } from "./Table.tsx";

test("a cell of a marked word and plain text is one box, which a narrow screen sets beside its column's name", () => {
	const html = renderToString(
		<Table
			caption="Results"
			columns={["Result"]}
			rows={[
				{
					key: "one",
					cells: [
						<>
							<b>Holds in part</b>. The rest does not.
						</>,
					],
				},
			]}
		/>,
	);
	expect(html).toMatch(/<td[^>]*><div><b>.*<\/b>.*<\/div><\/td>/);
});
